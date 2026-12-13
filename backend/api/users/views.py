"""
Users API Views.
SuperAdmin and Admin endpoints for user management with audit logging, bulk tutor assignment,
and user login/logout activity history.
"""

import json
import logging
import re
import threading
import uuid
from django.db import transaction
from django.db.models import Avg, Case, Count, IntegerField, Q, Value, When
from django.db.models.functions import Lower
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import AuditLog, User, StudentEditRequest
from permissions.role_permissions import IsAdmin, IsTutor, role_required
from utilities.audit import log_audit_event
from utilities.pagination import StandardResultsSetPagination

logger = logging.getLogger(__name__)


def _is_non_student_staff_with_email(user_obj) -> bool:
    """Return True only when user_obj is a non-student staff account with a real email address."""
    if not user_obj:
        return False
    is_super = bool(getattr(user_obj, 'is_superuser', False))
    role = str(getattr(user_obj, 'role', '') or '').strip().lower()
    if not is_super and role == 'student':
        return False
    email = str(getattr(user_obj, 'email', '') or '').strip().lower()
    if not email or email.endswith('@aralert.local') or email.startswith('student-'):
        return False
    return True


def _dispatch_staff_lifecycle_email(email_fn, *args) -> None:
    """Schedule a non-blocking staff lifecycle email after the surrounding DB transaction commits."""
    from services.email_service import dispatch_email_async
    dispatch_email_async(email_fn, *args)

from .serializers import (
    BulkAssignTutorSerializer,
    DANGEROUS_INJECTION_PATTERN,
    StudentEditRequestCreateSerializer,
    StudentEditRequestReviewSerializer,
    StudentEditRequestSerializer,
    UserCreateSerializer,
    UserListSerializer,
    UserUpdateSerializer,
    sanitize_input_text,
)


class UserStatsView(APIView):
    """
    GET /api/users/stats/
    Return dashboard statistics (user counts by role and status).
    """

    permission_classes = [IsAdmin]

    def get(self, request):
        base_qs = User.objects.filter(is_superuser=False, is_archived=False, is_active=True)
        if not request.user.is_superuser:
            base_qs = base_qs.exclude(role='admin')

        user_aggregates = base_qs.aggregate(
            total_users=Count('id'),
            active_users=Count('id', filter=Q(is_active=True)),
            inactive_users=Count('id', filter=Q(is_active=False)),
            admins=Count('id', filter=Q(role='admin')),
            principals=Count('id', filter=Q(role='principal')),
            faculty=Count('id', filter=Q(role='faculty')),
            tutors=Count('id', filter=Q(role='tutor')),
            students=Count('id', filter=Q(role='student', is_active=True) & ~Q(aral_level='graduated')),
            assigned_students=Count('id', filter=Q(role='student', is_active=True, assigned_tutor__isnull=False) & ~Q(aral_level='graduated')),
            unassigned_students=Count('id', filter=Q(role='student', is_active=True, assigned_tutor__isnull=True) & ~Q(aral_level='graduated')),
        )

        total_att = 0
        present_att = 0
        absent_att = 0
        att_rate = 0.0
        avg_score = 0.0
        total_assessments = 0

        try:
            from apps.academics.models import ApiAttendance, ApiGrade

            att_aggregates = ApiAttendance.objects.exclude(
                Q(role='student') & (Q(user__is_active=False) | Q(user__is_archived=True))
            ).aggregate(
                total_logs=Count('id'),
                present=Count('id', filter=Q(status__iexact='present')),
                absent=Count('id', filter=Q(status__iexact='absent')),
            )
            total_att = att_aggregates['total_logs'] or 0
            present_att = att_aggregates['present'] or 0
            absent_att = att_aggregates['absent'] or 0

            score_aggregates = ApiGrade.objects.filter(
                score__isnull=False,
                student__is_active=True,
                student__is_archived=False,
            ).aggregate(
                avg_score=Avg('score'),
                total_assessments=Count('id'),
            )
            total_assessments = score_aggregates['total_assessments'] or 0
            avg_score = round(float(score_aggregates['avg_score']), 1) if score_aggregates['avg_score'] is not None else 0

            att_rate = round((present_att / total_att * 100.0), 1) if total_att > 0 else 0
        except Exception:
            pass

        stats = {
            'total_users': user_aggregates['total_users'] or 0,
            'active_users': user_aggregates['active_users'] or 0,
            'inactive_users': user_aggregates['inactive_users'] or 0,
            'admins': user_aggregates['admins'] or 0,
            'principals': user_aggregates['principals'] or 0,
            'faculty': user_aggregates['faculty'] or 0,
            'tutors': user_aggregates['tutors'] or 0,
            'students': user_aggregates['students'] or 0,
            'assigned_students': user_aggregates['assigned_students'] or 0,
            'unassigned_students': user_aggregates['unassigned_students'] or 0,
            'attendance_summary': {
                'total_logs': total_att,
                'present': present_att,
                'absent': absent_att,
            },
            'academic_summary': {
                'average_score': avg_score,
                'average_attendance_rate': att_rate,
                'total_assessments': total_assessments,
            },
        }
        return Response(stats)


class UserListCreateView(generics.ListCreateAPIView):
    pagination_class = StandardResultsSetPagination
    """
    GET  /api/users/     — List users (paginated, searchable, sortable, filterable).
    POST /api/users/     — Create a new user (SuperAdmin registers staff; Admin registers students).
    """

    def get_permissions(self):
        user = getattr(self.request, 'user', None)
        if self.request.method == 'POST':
            if user and user.is_authenticated and getattr(user, 'role', None) == 'tutor':
                return [IsTutor()]
            return [IsAdmin()]
        if user and user.is_authenticated and getattr(user, 'role', None) == 'tutor':
            return [IsTutor()]
        if user and user.is_authenticated and getattr(user, 'role', None) == 'principal':
            return [role_required('principal')()]
        return [IsAdmin()]

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return UserCreateSerializer
        return UserListSerializer

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        if not user or not user.is_authenticated:
            return User.objects.none()

        role = self.request.query_params.get('role', '').strip()
        archived_only = self.request.query_params.get('archived', '').strip().lower() in ('true', '1')

        # Dedicated Archived Users view (Admin / SuperAdmin only) — includes archived and any legacy inactive users
        if archived_only:
            archived_filter = Q(is_archived=True) | Q(is_active=False)
            if user.is_superuser:
                queryset = User.objects.filter(archived_filter).select_related('assigned_tutor')
            elif getattr(user, 'role', None) == 'admin':
                queryset = User.objects.filter(archived_filter, is_superuser=False).exclude(role='admin').select_related('assigned_tutor')
            else:
                return User.objects.none()
        else:
            # Main User Management and active directory queries return Active, non-archived users only
            if user.is_superuser:
                if role == 'superadmin':
                    queryset = User.objects.filter(is_superuser=True, is_archived=False, is_active=True).select_related('assigned_tutor')
                else:
                    queryset = User.objects.filter(is_superuser=False, is_archived=False, is_active=True).select_related('assigned_tutor')
            else:
                # School Admins and lower cannot view SuperAdmins or Admins
                queryset = User.objects.filter(is_superuser=False, is_archived=False, is_active=True).exclude(role='admin').select_related('assigned_tutor')

        if not user.is_superuser and getattr(user, 'role', None) == 'tutor':
            if role == 'principal':
                return queryset.filter(role='principal', is_active=True, is_archived=False)
            return queryset.filter(assigned_tutor=user, role='student', is_active=True, is_archived=False)

        role = self.request.query_params.get('role', '').strip()

        assigned_tutor = self.request.query_params.get('assigned_tutor', '').strip()
        if assigned_tutor:
            if assigned_tutor == 'none':
                queryset = queryset.filter(assigned_tutor__isnull=True)
            else:
                queryset = queryset.filter(assigned_tutor_id=assigned_tutor)

        subject = self.request.query_params.get('subject', '').strip()
        aral_level = self.request.query_params.get('aral_level', '').strip()
        if subject:
            if subject.lower() == 'reading':
                if aral_level and 'plus' in aral_level.lower():
                    queryset = queryset.filter(Q(subject__icontains='English') | Q(subject__icontains='Reading') | Q(aral_level__icontains='plus'))
                else:
                    queryset = queryset.filter(Q(subject__icontains='Filipino') | Q(subject__icontains='Reading') | Q(aral_level__icontains='basic'))
            elif subject.lower() == 'filipino':
                queryset = queryset.filter(Q(subject__icontains='Filipino') | Q(subject__icontains='Reading') | Q(aral_level__icontains='basic'))
            else:
                queryset = queryset.filter(Q(subject__icontains=subject) | (Q(aral_level__icontains='plus') if subject.lower() == 'english' else Q()))

        include_graduated = self.request.query_params.get('include_graduated', '').strip().lower() in ('true', '1')

        aral_level = self.request.query_params.get('aral_level', '').strip()
        if aral_level:
            queryset = queryset.filter(aral_level__icontains=aral_level)
        elif not archived_only and (role == 'student' or not role) and not include_graduated:
            # Graduated students are archived and must not appear in active student user management
            queryset = queryset.exclude(aral_level='graduated')

        grade_level = self.request.query_params.get('grade_level', '').strip()
        if grade_level:
            queryset = queryset.filter(grade_level__icontains=grade_level)

        section = self.request.query_params.get('section', '').strip()
        if section:
            queryset = queryset.filter(grade_level__icontains=section)

        search = self.request.query_params.get('search', '').strip()
        if search:
            for token in search.split():
                token_clean = token.strip()
                if token_clean:
                    queryset = queryset.filter(
                        Q(first_name__istartswith=token_clean)
                        | Q(first_name__icontains=' ' + token_clean)
                        | Q(middle_name__istartswith=token_clean)
                        | Q(middle_name__icontains=' ' + token_clean)
                        | Q(last_name__istartswith=token_clean)
                        | Q(last_name__icontains=' ' + token_clean)
                        | Q(username__istartswith=token_clean)
                        | Q(email__istartswith=token_clean)
                        | Q(lrn__istartswith=token_clean)
                    )

        if role:
            if role == 'superadmin':
                if user.is_superuser:
                    queryset = queryset.filter(is_superuser=True)
            elif role == 'staff':
                queryset = queryset.filter(role__in=['admin', 'principal', 'faculty', 'tutor'])
            else:
                queryset = queryset.filter(role=role)

        status_filter = self.request.query_params.get('status', '').strip()
        if status_filter == 'active':
            queryset = queryset.filter(is_active=True)
        elif status_filter in ('inactive', 'dropped'):
            queryset = queryset.filter(is_active=False)

        ordering = self.request.query_params.get('ordering', '-archived_at' if archived_only else 'last_name')
        if ordering in ['last_name', 'first_name', 'name']:
            queryset = queryset.order_by('last_name', 'first_name')
        elif ordering in ['-last_name', '-first_name', '-name']:
            queryset = queryset.order_by('-last_name', '-first_name')
        elif ordering == 'assigned_tutor':
            queryset = queryset.order_by('assigned_tutor__last_name', 'assigned_tutor__first_name')
        elif ordering == '-assigned_tutor':
            queryset = queryset.order_by('-assigned_tutor__last_name', '-assigned_tutor__first_name')
        elif ordering in ['status', 'is_active']:
            queryset = queryset.order_by('-is_active', 'last_name', 'first_name')
        elif ordering in ['-status', '-is_active']:
            queryset = queryset.order_by('is_active', 'last_name', 'first_name')
        elif ordering in ['grade_level', '-grade_level']:
            grade_cases = []
            for g in range(12, 0, -1):
                grade_cases.append(When(grade_level__istartswith=f'Grade {g}', then=Value(g)))
                grade_cases.append(When(grade_level__icontains=f'Grade {g}', then=Value(g)))
                grade_cases.append(When(grade_level__startswith=f'{g} ', then=Value(g)))
                grade_cases.append(When(grade_level__startswith=f'{g}-', then=Value(g)))
                grade_cases.append(When(grade_level__startswith=f'{g} -', then=Value(g)))
                grade_cases.append(When(grade_level=f'{g}', then=Value(g)))

            queryset = queryset.annotate(
                grade_num=Case(
                    *grade_cases,
                    default=Value(99),
                    output_field=IntegerField()
                )
            )
            order_prefix = '-' if ordering.startswith('-') else ''
            queryset = queryset.order_by(f'{order_prefix}grade_num', 'last_name', 'first_name')
        elif ordering in ['section', '-section']:
            order_prefix = '-' if ordering.startswith('-') else ''
            queryset = queryset.order_by(f'{order_prefix}grade_level', 'last_name', 'first_name')
        else:
            allowed_orderings = [
                'role', '-role',
                'lrn', '-lrn',
                'aral_level', '-aral_level',
                'subject', '-subject',
                'email', '-email',
                'date_joined', '-date_joined',
                'last_login', '-last_login',
                'username', '-username',
                'archived_at', '-archived_at',
                'archive_reason', '-archive_reason',
            ]
            if ordering in allowed_orderings:
                queryset = queryset.order_by(ordering)
            else:
                queryset = queryset.order_by('last_name', 'first_name')

        return queryset

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())

        page = self.paginate_queryset(queryset)
        users = page if page is not None else list(queryset)

        # Batch preload student metadata to eliminate N+1 queries in UserListSerializer
        student_users = [u for u in users if getattr(u, 'role', None) == 'student']
        if student_users:
            student_ids = [u.id for u in student_users]
            try:
                from apps.academics.models import SchoolYear, StudentEnrollment, TutorAssignmentHistory

                active_sy = SchoolYear.objects.filter(is_active=True).first()
                request._cached_active_sy = active_sy

                enrollments_map = {}
                if active_sy:
                    enrs = StudentEnrollment.objects.filter(
                        student_id__in=student_ids,
                        school_year=active_sy,
                    ).select_related('assigned_tutor')
                    for e in enrs:
                        enrollments_map[e.student_id] = e

                # History fallback only for students without an assigned tutor
                unassigned_ids = [
                    u.id for u in student_users
                    if not u.assigned_tutor_id and (u.id not in enrollments_map or not enrollments_map[u.id].assigned_tutor)
                ]
                history_map = {}
                if unassigned_ids:
                    histories = TutorAssignmentHistory.objects.filter(
                        student_id__in=unassigned_ids,
                        is_active=True,
                    ).select_related('tutor').order_by('start_date')
                    for h in histories:
                        history_map[h.student_id] = h

                request._cached_enrollments_map = enrollments_map
                request._cached_history_map = history_map

                # Precompute duplicate student (last_name, first_name) pairs across active students
                # so UserListSerializer automatically expands full middle names even across pages.
                dup_rows = (
                    User.objects.filter(role='student', is_active=True)
                    .annotate(ln_l=Lower('last_name'), fn_l=Lower('first_name'))
                    .values('ln_l', 'fn_l')
                    .annotate(name_count=Count('id'))
                    .filter(name_count__gt=1)
                )
                request._duplicate_student_base_names = {
                    ((row['ln_l'] or '').strip(), (row['fn_l'] or '').strip())
                    for row in dup_rows
                    if row['ln_l'] and row['fn_l']
                }
            except Exception:
                pass

        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        serializer = self.get_serializer(users, many=True)
        return Response(serializer.data)

    def create(self, request, *args, **kwargs):
        target_role = request.data.get('role')
        is_creating_superadmin = (target_role == 'superadmin' or request.data.get('is_superuser') is True)
        is_tutor_actor = (not request.user.is_superuser and getattr(request.user, 'role', None) == 'tutor')

        if is_tutor_actor and (target_role != 'student' or is_creating_superadmin):
            return Response(
                {'detail': 'Tutors can only enroll student accounts into their handled classes.'},
                status=status.HTTP_403_FORBIDDEN
            )

        if is_creating_superadmin:
            if not request.user.is_superuser:
                return Response(
                    {'detail': 'Only SuperAdmin can register SuperAdmin accounts.'},
                    status=status.HTTP_403_FORBIDDEN
                )

        if target_role == 'admin' and not request.user.is_superuser:
            return Response(
                {'detail': 'Only SuperAdmin can register School Admin accounts.'},
                status=status.HTTP_403_FORBIDDEN
            )

        data = request.data.copy()
        if is_creating_superadmin:
            data['is_superuser'] = True
            data['role'] = None
        elif is_tutor_actor:
            data['is_superuser'] = False
            data['role'] = 'student'
            data['assigned_tutor'] = str(request.user.id)

        serializer = UserCreateSerializer(data=data)
        serializer.is_valid(raise_exception=True)

        try:
            user = serializer.save()
        except Exception as exc:
            logger.exception("Failed to save user in UserListCreateView: %s", exc)
            err_msg = str(exc)
            if 'duplicate key' in err_msg.lower() or 'unique constraint' in err_msg.lower():
                if 'email' in err_msg.lower():
                    clean_msg = 'A user with this email already exists.'
                elif 'username' in err_msg.lower():
                    clean_msg = 'A user with this username already exists.'
                elif 'lrn' in err_msg.lower():
                    clean_msg = 'A student with this LRN already exists.'
                else:
                    clean_msg = 'A user with these unique credentials already exists.'
                return Response({'detail': clean_msg}, status=status.HTTP_400_BAD_REQUEST)
            return Response({'detail': f'Failed to create user: {err_msg}'}, status=status.HTTP_400_BAD_REQUEST)

        target_full_name = user.get_full_name().strip()
        if not target_full_name:
            if user.role == 'student' and user.lrn:
                target_full_name = f"STUDENT {user.lrn}"
            elif user.role == 'student':
                target_full_name = "STUDENT"
            else:
                raw_u = (user.username or user.email or '').split('@')[0]
                target_full_name = raw_u.replace('.', ' ').replace('_', ' ').strip().upper()

        log_audit_event(
            'USER_CREATED',
            user=request.user,
            request=request,
            details={
                'target_user_id': str(user.id),
                'target_username': user.username if (user.role != 'student' and not user.username.endswith('@aralert.local')) else (user.lrn or user.username),
                'target_name': target_full_name,
                'target_role': 'superadmin' if user.is_superuser else user.role,
                'target_lrn': getattr(user, 'lrn', '') or None,
                'role': 'superadmin' if user.is_superuser else user.role,
                'email': user.email if (user.role != 'student' and not user.email.endswith('@aralert.local') and not user.email.startswith('student-')) else None,
                'lrn': user.lrn if user.role == 'student' else None,
            }
        )
        # Send account welcome / creation email for non-student staff (non-blocking after DB commit)
        if _is_non_student_staff_with_email(user):
            from django.conf import settings
            from services.email_service import send_account_invitation_email
            frontend_url = (getattr(settings, 'FRONTEND_URL', 'http://localhost:5173') or 'http://localhost:5173').rstrip('/')
            _dispatch_staff_lifecycle_email(send_account_invitation_email, user, f"{frontend_url}/login")

        return Response(
            UserListSerializer(user).data,
            status=status.HTTP_201_CREATED,
        )


class CheckExistingLrnsView(APIView):
    """
    POST /api/users/check-lrns/
    Checks a batch of LRNs (and optionally student names) against existing database users.
    Returns:
      {
        "existing_lrns": ["123456789012", ...],
        "duplicate_names": [
          {"id": "...", "first_name": "...", "middle_name": "...", "last_name": "...", "existing_lrn": "...", "existing_full_name": "..."}
        ]
      }
    """
    permission_classes = [IsAdmin]

    def post(self, request, *args, **kwargs):
        from .serializers import find_duplicate_student_by_name

        lrns = request.data.get('lrns', [])
        students_payload = request.data.get('students', [])
        if not isinstance(lrns, list):
            return Response({'error': 'lrns must be a list of strings.'}, status=status.HTTP_400_BAD_REQUEST)
        if students_payload is not None and not isinstance(students_payload, list):
            return Response({'error': 'students must be a list of objects.'}, status=status.HTTP_400_BAD_REQUEST)

        clean_lrns = [str(l).strip() for l in lrns if str(l).strip()]
        existing = (
            list(User.objects.filter(lrn__in=clean_lrns, role='student').values_list('lrn', flat=True))
            if clean_lrns
            else []
        )

        duplicate_names = []
        if students_payload:
            for item in students_payload:
                if not isinstance(item, dict):
                    continue
                fn = str(item.get('first_name') or '').strip()
                ln = str(item.get('last_name') or '').strip()
                mn = str(item.get('middle_name') or '').strip()
                if not fn or not ln:
                    continue
                matched = find_duplicate_student_by_name(fn, ln, mn)
                if matched:
                    duplicate_names.append({
                        'id': item.get('id'),
                        'first_name': fn.upper(),
                        'middle_name': mn.upper(),
                        'last_name': ln.upper(),
                        'existing_lrn': matched.lrn or '',
                        'existing_full_name': matched.get_full_name(full_middle=True),
                        'existing_middle_name': matched.middle_name or '',
                    })

        return Response(
            {
                'existing_lrns': existing,
                'duplicate_names': duplicate_names,
            },
            status=status.HTTP_200_OK,
        )


ROOT_SUPERADMIN_EMAIL = 'lro2023-4992-68567@bicol-u.edu.ph'
PROTECTED_ROOT_SUPERADMIN_EMAILS = {
    'lro2023-4992-68567@bicol-u.edu.ph',
    'ro2023-4992-68567@bicol-u.edu.ph',
}


def is_root_superadmin(user_obj) -> bool:
    if not user_obj:
        return False
    email = getattr(user_obj, 'email', '') or ''
    return email.strip().lower() in PROTECTED_ROOT_SUPERADMIN_EMAILS


class UserDetailView(generics.RetrieveUpdateAPIView):
    """
    GET   /api/users/{id}/   — Retrieve a single user.
    PATCH /api/users/{id}/   — Update a user.
    """

    lookup_field = 'id'

    def get_permissions(self):
        user = getattr(self.request, 'user', None)
        if user and user.is_authenticated and getattr(user, 'role', None) == 'tutor':
            return [IsTutor()]
        return [IsAdmin()]

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        if not user or not user.is_authenticated:
            return User.objects.none()
        if user.is_superuser:
            return User.objects.filter(is_archived=False).select_related('assigned_tutor')
        if getattr(user, 'role', None) == 'tutor':
            return User.objects.filter(role='student', is_active=True, is_archived=False, assigned_tutor=user, is_superuser=False).select_related('assigned_tutor')
        return User.objects.filter(is_superuser=False, is_archived=False).exclude(role='admin').select_related('assigned_tutor')

    def get_serializer_class(self):
        if self.request.method in ('PATCH', 'PUT'):
            return UserUpdateSerializer
        return UserListSerializer

    def perform_update(self, serializer):
        if getattr(self.request.user, 'role', None) == 'tutor':
            # Tutors can update identity and academic details of their assigned students.
            # Disallow changing sensitive security, administrative, or reassignment fields.
            for restricted_field in ['role', 'is_superuser', 'is_staff', 'is_active', 'assigned_tutor']:
                if restricted_field in serializer.validated_data:
                    from rest_framework.exceptions import PermissionDenied
                    raise PermissionDenied(f'Tutors are not permitted to modify {restricted_field}.')

        target_user = serializer.instance

        # 1. Do not let admin or superadmin deactivate their own account
        if (str(target_user.id) == str(self.request.user.id) or (
            target_user.email and self.request.user.email and target_user.email.strip().lower() == self.request.user.email.strip().lower()
        )) and serializer.validated_data.get('is_active') is False:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({'is_active': 'You cannot deactivate your own account.'})

        # 2. Do not allow anyone to deactivate or alter the role of the Primary Root SuperAdmin account
        if is_root_superadmin(target_user):
            if serializer.validated_data.get('is_active') is False:
                from rest_framework.exceptions import ValidationError
                raise ValidationError({'is_active': f'The Primary Root SuperAdmin account ({ROOT_SUPERADMIN_EMAIL}) cannot be deactivated.'})
            if 'role' in serializer.validated_data and serializer.validated_data['role'] != target_user.role:
                from rest_framework.exceptions import ValidationError
                raise ValidationError({'role': 'The Primary Root SuperAdmin role cannot be changed.'})

        prev_level = (getattr(target_user, 'aral_level', '') or '').lower()
        prev_tutor = target_user.assigned_tutor
        updated_user = serializer.save()
        new_level = (getattr(updated_user, 'aral_level', '') or '').lower()

        # If ARAL level is changed from graduated back to basic/plus/summer (reverting a mistake)
        if updated_user.role == 'student' and prev_level == 'graduated' and new_level in ('basic', 'plus', 'summer'):
            try:
                from apps.academics.models import StudentEnrollment
                StudentEnrollment.objects.filter(
                    student=updated_user,
                    graduation_status='graduated'
                ).update(
                    graduation_status='not_eligible',
                    enrollment_status='active',
                    final_result=''
                )
            except Exception:
                pass

        # If ARAL level is manually set to graduated
        if updated_user.role == 'student' and new_level == 'graduated' and prev_level != 'graduated':
            try:
                from apps.academics.models import StudentEnrollment
                latest_enr = StudentEnrollment.objects.filter(
                    student=updated_user
                ).order_by('-school_year__start_date', '-id').first()
                if latest_enr:
                    latest_enr.graduation_status = 'graduated'
                    latest_enr.final_result = 'Graduated'
                    latest_enr.enrollment_status = 'completed'
                    latest_enr.save(update_fields=['graduation_status', 'final_result', 'enrollment_status'])
            except Exception:
                pass

        # Log individual tutor assignment if changed
        if 'assigned_tutor' in serializer.validated_data and updated_user.assigned_tutor != prev_tutor:
            tutor_obj = updated_user.assigned_tutor
            from services.tutor_service import assign_tutor_to_student, get_active_milestone_period
            assign_tutor_to_student(
                student=updated_user,
                tutor=tutor_obj,
                assigned_by=self.request.user,
                period=get_active_milestone_period(),
                notes='Individual tutor assignment'
            )
            log_audit_event(
                'TUTOR_ASSIGNED',
                user=self.request.user,
                request=self.request,
                details={
                    'student_id': str(updated_user.id),
                    'student_name': updated_user.get_full_name(),
                    'student_lrn': updated_user.lrn,
                    'tutor_id': str(tutor_obj.id) if tutor_obj else None,
                    'tutor_name': tutor_obj.get_full_name() if tutor_obj else 'TBA'
                }
            )

        target_full_name = updated_user.get_full_name().strip()
        if not target_full_name:
            if updated_user.role == 'student' and updated_user.lrn:
                target_full_name = f"STUDENT {updated_user.lrn}"
            elif updated_user.role == 'student':
                target_full_name = "STUDENT"
            else:
                raw_u = (updated_user.username or updated_user.email or '').split('@')[0]
                target_full_name = raw_u.replace('.', ' ').replace('_', ' ').strip().upper()

        target_display_username = updated_user.lrn if (updated_user.role == 'student' and updated_user.lrn) else updated_user.username
        if updated_user.role == 'student' and (not target_display_username or str(target_display_username).startswith('student-') or '@' in str(target_display_username)):
            target_display_username = updated_user.lrn or 'Student'

        target_role = 'superadmin' if updated_user.is_superuser else updated_user.role
        target_lrn = getattr(updated_user, 'lrn', '') or None

        log_audit_event(
            'USER_UPDATED',
            user=self.request.user,
            request=self.request,
            details={
                'target_user_id': str(updated_user.id),
                'target_username': target_display_username,
                'target_name': target_full_name,
                'target_role': target_role,
                'target_lrn': target_lrn,
                'updated_fields': list(serializer.validated_data.keys())
            }
        )


class StudentRiskRemarkUpdateView(APIView):
    """
    PATCH /api/users/{id}/risk-remark/
    Allow an assigned tutor (or Admin/SuperAdmin) to set or clear a student's
    custom risk level remark, which is displayed alongside automated remarks.
    """

    permission_classes = [IsAuthenticated]

    def patch(self, request, id):
        from rest_framework.exceptions import PermissionDenied

        actor = request.user
        actor_role = str(getattr(actor, 'role', '') or '').strip().lower()
        is_admin_or_super = bool(getattr(actor, 'is_superuser', False) or actor_role == 'admin')
        is_tutor = actor_role == 'tutor'

        if not (is_admin_or_super or is_tutor):
            raise PermissionDenied('Only tutors or administrators can update custom risk remarks.')

        student = get_object_or_404(User, id=id, role='student', is_active=True, is_superuser=False)

        if is_tutor and str(student.assigned_tutor_id or '') != str(actor.id):
            raise PermissionDenied('You can only update risk remarks for students assigned to you.')

        raw_remark = request.data.get('custom_risk_remark', '')
        if raw_remark is None:
            raw_remark = ''
        if not isinstance(raw_remark, str):
            return Response(
                {'custom_risk_remark': ['Custom remark must be text.']},
                status=status.HTTP_400_BAD_REQUEST,
            )

        cleaned = sanitize_input_text(raw_remark)
        if len(cleaned) > 300:
            return Response(
                {'custom_risk_remark': ['Custom remark must be 300 characters or fewer.']},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if cleaned and DANGEROUS_INJECTION_PATTERN.search(cleaned):
            return Response(
                {'custom_risk_remark': ['Custom remark contains disallowed characters.']},
                status=status.HTTP_400_BAD_REQUEST,
            )

        previous_remark = student.custom_risk_remark or ''
        student.custom_risk_remark = cleaned
        student.save(update_fields=['custom_risk_remark'])

        action = 'CUSTOM_RISK_REMARK_UPDATED' if cleaned else 'CUSTOM_RISK_REMARK_CLEARED'
        log_audit_event(
            action,
            user=actor,
            request=request,
            details={
                'target_user_id': str(student.id),
                'target_name': student.get_full_name(),
                'target_lrn': student.lrn,
                'previous_remark': previous_remark,
                'custom_risk_remark': cleaned,
            },
        )

        return Response({
            'id': str(student.id),
            'custom_risk_remark': student.custom_risk_remark,
            'detail': 'Custom risk remark updated successfully.' if cleaned else 'Custom risk remark cleared.',
        })


ALLOWED_ARCHIVE_REASONS_BY_ROLE = {
    'student': [
        'Transferred to Another School',
        'Dropped / Withdrawn',
        'Graduated / Completed ARAL Program',
        'Deceased',
        'Duplicate / Erroneous Record',
    ],
    'tutor': [
        'Reassigned Out of ARAL Program',
        'Transferred to Another School',
        'Resigned / Separated from Service',
        'Retired',
        'Deceased',
        'Duplicate / Erroneous Record',
    ],
    'principal': [
        'End of Term / Replaced as Principal',
        'Transferred / Reassigned to Another School',
        'Retired',
        'Resigned / Separated from Service',
        'Deceased',
        'Duplicate / Erroneous Record',
    ],
    'admin': [
        'Reassigned / Change of Role',
        'Transferred to Another School',
        'Resigned / Separated from Service',
        'Retired',
        'Deceased',
        'Duplicate / Erroneous Record',
    ],
    'superadmin': [
        'Reassigned / Change of Role',
        'Transferred to Another School',
        'Resigned / Separated from Service',
        'Retired',
        'Deceased',
        'Duplicate / Erroneous Record',
    ],
}


def _get_target_role_key(user_obj) -> str:
    if getattr(user_obj, 'is_superuser', False):
        return 'superadmin'
    return str(getattr(user_obj, 'role', '') or 'student').strip().lower()


def _format_audit_target_meta(user_obj):
    target_full_name = user_obj.get_full_name().strip()
    if not target_full_name:
        if user_obj.role == 'student' and user_obj.lrn:
            target_full_name = f"STUDENT {user_obj.lrn}"
        elif user_obj.role == 'student':
            target_full_name = "STUDENT"
        else:
            raw_u = (user_obj.username or user_obj.email or '').split('@')[0]
            target_full_name = raw_u.replace('.', ' ').replace('_', ' ').strip().upper()

    target_display_username = user_obj.lrn if (user_obj.role == 'student' and user_obj.lrn) else user_obj.username
    if user_obj.role == 'student' and (
        not target_display_username or str(target_display_username).startswith('student-') or '@' in str(target_display_username)
    ):
        target_display_username = user_obj.lrn or 'Student'

    target_role = 'superadmin' if user_obj.is_superuser else (user_obj.role or '')
    target_lrn = getattr(user_obj, 'lrn', '') or None
    return target_full_name, target_display_username, target_role, target_lrn


class UserActivateView(APIView):
    """PATCH /api/users/{id}/activate/ — Set non-archived user is_active=True."""

    permission_classes = [IsAdmin]

    def patch(self, request, id):
        if request.user.is_superuser:
            user = get_object_or_404(User, id=id)
        else:
            user = get_object_or_404(User, id=id, is_superuser=False)
            if getattr(user, 'role', None) == 'admin':
                from rest_framework.exceptions import PermissionDenied
                raise PermissionDenied('Only SuperAdmin can activate School Admin accounts.')

        if getattr(user, 'is_archived', False):
            return Response(
                {'detail': 'This account is archived. Please restore it from the Archived Users view.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.is_active = True
        user.save(update_fields=['is_active'])

        actor_role = getattr(request.user, 'role', '')
        action = 'USER_ACTIVATED_BY_SUPERADMIN' if (actor_role == 'superadmin' or request.user.is_superuser) else 'USER_ACTIVATED_BY_ADMIN'
        target_full_name, target_display_username, target_role, target_lrn = _format_audit_target_meta(user)

        log_audit_event(
            action,
            user=request.user,
            request=request,
            details={
                'target_user_id': str(user.id),
                'target_username': target_display_username,
                'target_name': target_full_name,
                'target_role': target_role,
                'target_lrn': target_lrn,
            }
        )
        return Response({'detail': 'Student reactivated successfully.' if user.role == 'student' else 'User activated successfully.'})


class UserDeactivateView(APIView):
    """PATCH /api/users/{id}/deactivate/ — Set user is_active=False (Dropped for students, Inactive for staff)."""

    permission_classes = [IsAdmin]

    def patch(self, request, id):
        from rest_framework.exceptions import PermissionDenied

        if request.user.is_superuser:
            user = get_object_or_404(User, id=id)
        else:
            user = get_object_or_404(User, id=id, is_superuser=False)
            if getattr(user, 'role', None) == 'admin':
                raise PermissionDenied('Only SuperAdmin can deactivate School Admin accounts.')

        # 1. Do not let admin or superadmin deactivate their own account
        if str(user.id) == str(request.user.id) or (
            user.email and request.user.email and user.email.strip().lower() == request.user.email.strip().lower()
        ):
            raise PermissionDenied('You cannot deactivate your own account.')

        # 2. Do not allow other superadmin to deactivate the Primary Root SuperAdmin account
        if is_root_superadmin(user):
            raise PermissionDenied(f'The Primary Root SuperAdmin account ({ROOT_SUPERADMIN_EMAIL}) is protected and cannot be deactivated.')

        user.is_active = False
        user.save(update_fields=['is_active'])

        # Blacklist any outstanding JWT tokens so the user is forcibly logged out immediately
        try:
            from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
            for ot in OutstandingToken.objects.filter(user=user):
                BlacklistedToken.objects.get_or_create(token=ot)
        except Exception:
            pass

        actor_role = getattr(request.user, 'role', '')
        action = 'USER_DEACTIVATED_BY_SUPERADMIN' if (actor_role == 'superadmin' or request.user.is_superuser) else 'USER_DEACTIVATED_BY_ADMIN'
        target_full_name, target_display_username, target_role, target_lrn = _format_audit_target_meta(user)

        log_audit_event(
            action,
            user=request.user,
            request=request,
            details={
                'target_user_id': str(user.id),
                'target_username': target_display_username,
                'target_name': target_full_name,
                'target_role': target_role,
                'target_lrn': target_lrn,
                'target_status': 'Dropped' if user.role == 'student' else 'Inactive',
            }
        )
        return Response({'detail': 'Student marked as Dropped.' if user.role == 'student' else 'User deactivated successfully.'})


class UserArchiveView(APIView):
    """PATCH /api/users/{id}/archive/ — Move user to Archived Users view with a required predefined reason."""

    permission_classes = [IsAdmin]

    def patch(self, request, id):
        from rest_framework.exceptions import PermissionDenied

        if request.user.is_superuser:
            user = get_object_or_404(User, id=id)
        else:
            user = get_object_or_404(User, id=id, is_superuser=False)
            if getattr(user, 'role', None) == 'admin':
                raise PermissionDenied('Only SuperAdmin can archive School Admin accounts.')

        if str(user.id) == str(request.user.id) or (
            user.email and request.user.email and user.email.strip().lower() == request.user.email.strip().lower()
        ):
            raise PermissionDenied('You cannot archive your own account.')

        if is_root_superadmin(user):
            raise PermissionDenied(f'The Primary Root SuperAdmin account ({ROOT_SUPERADMIN_EMAIL}) is protected and cannot be archived.')

        role_key = _get_target_role_key(user)
        allowed_reasons = ALLOWED_ARCHIVE_REASONS_BY_ROLE.get(role_key, ALLOWED_ARCHIVE_REASONS_BY_ROLE['student'])
        reason = str(request.data.get('reason') or '').strip()
        if not reason or reason not in allowed_reasons:
            return Response(
                {
                    'detail': 'Please select a valid predefined archive reason.',
                    'allowed_reasons': allowed_reasons,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.is_archived = True
        user.is_active = False
        user.archive_reason = reason
        user.archived_at = timezone.now()
        user.save(update_fields=['is_archived', 'is_active', 'archive_reason', 'archived_at'])

        # Force logout any active sessions
        try:
            from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
            for ot in OutstandingToken.objects.filter(user=user):
                BlacklistedToken.objects.get_or_create(token=ot)
        except Exception:
            pass

        actor_role = getattr(request.user, 'role', '')
        action = 'USER_ARCHIVED_BY_SUPERADMIN' if (actor_role == 'superadmin' or request.user.is_superuser) else 'USER_ARCHIVED_BY_ADMIN'
        target_full_name, target_display_username, target_role, target_lrn = _format_audit_target_meta(user)

        log_audit_event(
            action,
            user=request.user,
            request=request,
            details={
                'target_user_id': str(user.id),
                'target_username': target_display_username,
                'target_name': target_full_name,
                'target_role': target_role,
                'target_lrn': target_lrn,
                'archive_reason': reason,
            }
        )
        return Response({'detail': 'Account archived successfully.', 'archive_reason': reason})


class UserRestoreView(APIView):
    """PATCH /api/users/{id}/restore/ — Restore an archived user back to active User Management."""

    permission_classes = [IsAdmin]

    def patch(self, request, id):
        from rest_framework.exceptions import PermissionDenied

        if request.user.is_superuser:
            user = get_object_or_404(User, id=id)
        else:
            user = get_object_or_404(User, id=id, is_superuser=False)
            if getattr(user, 'role', None) == 'admin':
                raise PermissionDenied('Only SuperAdmin can restore School Admin accounts.')

        if not getattr(user, 'is_archived', False) and user.is_active:
            return Response({'detail': 'This account is already active.'}, status=status.HTTP_400_BAD_REQUEST)

        previous_reason = user.archive_reason or ''
        user.is_archived = False
        user.is_active = True
        user.archive_reason = ''
        user.archived_at = None
        user.save(update_fields=['is_archived', 'is_active', 'archive_reason', 'archived_at'])

        actor_role = getattr(request.user, 'role', '')
        action = 'USER_RESTORED_BY_SUPERADMIN' if (actor_role == 'superadmin' or request.user.is_superuser) else 'USER_RESTORED_BY_ADMIN'
        target_full_name, target_display_username, target_role, target_lrn = _format_audit_target_meta(user)

        log_audit_event(
            action,
            user=request.user,
            request=request,
            details={
                'target_user_id': str(user.id),
                'target_username': target_display_username,
                'target_name': target_full_name,
                'target_role': target_role,
                'target_lrn': target_lrn,
                'previous_archive_reason': previous_reason,
            }
        )
        return Response({'detail': 'Account restored successfully.'})


class BulkAssignTutorView(APIView):
    """
    POST /api/users/bulk-assign-tutor/
    Multi-select students and assign them to a tutor in a single request.
    If tutor_id is null/blank, sets assignment to TBA (null).
    Accessible by Admin and SuperAdmin.
    """

    permission_classes = [IsAdmin]

    def post(self, request):
        serializer = BulkAssignTutorSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        student_ids = serializer.validated_data['student_ids']
        tutor = serializer.validated_data.get('tutor_id')  # User instance or None

        students = list(User.objects.filter(id__in=student_ids, role='student', is_active=True, is_superuser=False))

        from services.tutor_service import assign_tutor_to_student, validate_tutor_compatibility, get_active_milestone_period
        from django.core.exceptions import ValidationError as DjangoValidationError
        from rest_framework.exceptions import ValidationError as RestValidationError

        # Compatibility pre-check for all selected students
        if tutor:
            for s in students:
                s_prog = (s.aral_level or 'basic').lower().strip()
                try:
                    validate_tutor_compatibility(tutor, s_prog)
                except DjangoValidationError as e:
                    t_name = tutor.get_full_name() or tutor.email or 'This tutor'
                    s_name = s.get_full_name() or s.email or 'this student'
                    raw_msg = ''
                    if hasattr(e, 'message_dict') and 'tutor' in e.message_dict:
                        raw_msg = e.message_dict['tutor'][0]
                    else:
                        raw_msg = str(getattr(e, 'message', None) or e)
                    err_msg = f"Cannot assign {t_name} to {s_name}: {raw_msg}"
                    raise RestValidationError({
                        'detail': err_msg,
                        'tutor_id': err_msg,
                    })

        # Process assignments
        active_period = get_active_milestone_period()
        for s in students:
            try:
                assign_tutor_to_student(
                    student=s,
                    tutor=tutor,
                    assigned_by=request.user,
                    period=active_period,
                    notes='Bulk tutor assignment',
                )
            except DjangoValidationError as e:
                err_msg = str(getattr(e, 'message', None) or e)
                raise RestValidationError({
                    'detail': err_msg,
                    'tutor_id': err_msg,
                })

        updated_count = len(students)
        tutor_name = tutor.get_full_name() if tutor else 'TBA'
        log_audit_event(
            'BULK_TUTOR_ASSIGNED',
            user=request.user,
            request=request,
            details={
                'updated_count': updated_count,
                'tutor': tutor_name,
                'student_ids': [str(s.id) for s in students],
            },
        )

        return Response({
            'detail': f'Successfully assigned {updated_count} student(s) to {tutor_name}.',
            'updated_count': updated_count,
            'tutor_name': tutor_name,
        }, status=status.HTTP_200_OK)


class UserActivityHistoryView(APIView):
    """
    GET /api/users/{id}/activity/
    Return full login and logout history for a specific user with dates, times, and IP.
    Accessible by Admin and SuperAdmin.
    """

    permission_classes = [IsAdmin]

    def get(self, request, id):
        target_user = get_object_or_404(User, id=id)
        if not request.user.is_superuser and target_user.role == 'admin':
            return Response({'detail': 'Forbidden.'}, status=status.HTTP_403_FORBIDDEN)

        # Match by user FK, or email/username
        qs = AuditLog.objects.filter(
            Q(user=target_user)
            | Q(username__iexact=target_user.email)
            | Q(username__iexact=target_user.username)
        ).order_by('-timestamp')

        login_logout_actions = [
            'GOOGLE_LOGIN_SUCCESS',
            'STUDENT_LOGIN_SUCCESS',
            'LOGOUT_SUCCESS',
            'LOGIN_SUCCESS',
        ]

        auth_only = request.query_params.get('auth_only', 'true').lower() == 'true'
        if auth_only:
            qs = qs.filter(action__in=login_logout_actions)

        from django.utils.timezone import localtime

        logs = qs[:100]

        results = [
            {
                'id': str(log.id),
                'timestamp': log.timestamp.isoformat(),
                'formatted_time': localtime(log.timestamp).strftime('%B %d, %Y at %I:%M %p'),
                'action': log.action,
                'event_type': 'LOGIN' if 'LOGIN' in log.action else ('LOGOUT' if 'LOGOUT' in log.action else 'OTHER'),
                'ip_address': str(log.ip_address) if log.ip_address else 'N/A',
                'user_agent': log.user_agent[:100] if log.user_agent else '',
                'details': log.details,
            }
            for log in logs
        ]

        return Response({
            'user_id': str(target_user.id),
            'full_name': target_user.get_full_name(),
            'email': target_user.email,
            'count': len(results),
            'activities': results,
        })


class TutorListView(generics.ListAPIView):
    """GET /api/users/tutors/ — List active tutors for assignment dropdowns."""

    permission_classes = [role_required('admin', 'principal')]
    serializer_class = UserListSerializer
    pagination_class = None

    def get_queryset(self):
        return User.objects.filter(role='tutor', is_active=True, is_archived=False, is_superuser=False)


class ExistingSectionsView(APIView):
    """
    GET /api/users/sections/
    Returns the distinct list of sections currently existing in the system
    from student and tutor grade_level fields.
    Optionally accepts ?grade=... to filter sections for a specific grade.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request):
        grade_param = (request.query_params.get('grade') or '').strip().upper()
        clean_grade_num = re.sub(r'[^0-9]', '', grade_param)

        qs = User.objects.filter(is_active=True, role__in=['student', 'tutor']).exclude(grade_level='')
        raw_grade_levels = qs.values_list('grade_level', flat=True).distinct()

        sections = set()
        for raw in raw_grade_levels:
            if not raw:
                continue
            for chunk in raw.split(','):
                chunk = chunk.strip().upper()
                if not chunk:
                    continue
                # Normalize unicode dashes to standard hyphen
                chunk = re.sub(r'[\u2010\u2011\u2012\u2013\u2014\u2015]', '-', chunk)
                if '-' in chunk:
                    parts = [p.strip() for p in chunk.split('-') if p.strip()]
                    grade_part = parts[0] if parts else ''
                    sec_part = parts[-1] if parts else ''
                    if clean_grade_num:
                        g_num = re.sub(r'[^0-9]', '', grade_part)
                        if g_num and g_num != clean_grade_num:
                            continue
                    clean_sec = re.sub(r'^(?:GRADE\s*\d+|\d+)\s*[-–—:\s]?\s*', '', sec_part, flags=re.IGNORECASE).strip()
                    clean_sec = re.sub(r'^[-–—:\s]+|[-–—:\s]+$', '', clean_sec).strip()
                    if clean_sec and clean_sec != '—' and not re.match(r'^GRADE\s*\d+$', clean_sec) and not clean_sec.isdigit():
                        sections.add(clean_sec)
                else:
                    if clean_grade_num:
                        g_num = re.sub(r'[^0-9]', '', chunk)
                        if g_num and g_num != clean_grade_num:
                            continue
                    clean = re.sub(r'^(?:GRADE\s*\d+|\d+)\s*[-–—:\s]?\s*', '', chunk, flags=re.IGNORECASE).strip()
                    clean = re.sub(r'^[-–—:\s]+|[-–—:\s]+$', '', clean).strip()
                    if clean and clean != '—' and not clean.isdigit() and not re.match(r'^GRADE\s*\d+$', clean):
                        sections.add(clean)

        return Response({'sections': sorted(list(sections))})


class AuditLogListView(APIView):
    """GET /api/users/audit-logs/ — Return paginated audit logs for SuperAdmin."""

    def get_permissions(self):
        from rest_framework.permissions import IsAuthenticated
        return [IsAuthenticated()]

    def get(self, request):
        if not (request.user.is_superuser or request.user.role == 'admin'):
            return Response({'detail': 'Forbidden.'}, status=status.HTTP_403_FORBIDDEN)

        from django.db.models import Q
        from django.utils.timezone import localtime

        action_filter = request.query_params.get('action', '').strip()
        search_filter = (request.query_params.get('search') or request.query_params.get('username') or '').strip()
        date_filter = request.query_params.get('date', '').strip()
        date_from = request.query_params.get('date_from', '').strip()
        date_to = request.query_params.get('date_to', '').strip()
        page = max(1, int(request.query_params.get('page', 1)))
        try:
            page_size = int(request.query_params.get('page_size', 30))
        except (TypeError, ValueError):
            page_size = 30
        page_size = max(1, min(page_size, 100))

        qs = (
            AuditLog.objects.select_related('user')
            .exclude(action__in=['ATTENDANCE_STAFF_CLOCK_IN', 'ATTENDANCE_STAFF_CLOCK_OUT'])
            .order_by('-timestamp')
        )
        if action_filter:
            af_upper = action_filter.upper()
            if af_upper == 'LOGIN_SUCCESS':
                qs = qs.filter(action__in=['LOGIN_SUCCESS', 'GOOGLE_LOGIN_SUCCESS', 'STUDENT_LOGIN_SUCCESS'])
            elif af_upper in ('LOGIN_FAILED', 'LOGIN_FAILURE'):
                qs = qs.filter(action__in=['STUDENT_LOGIN_FAILED', 'GOOGLE_LOGIN_INVALID_TOKEN', 'GOOGLE_LOGIN_UNREGISTERED_EMAIL', 'LOGIN_FAILED', 'LOGOUT_FAILED'])
            elif af_upper == 'LOGIN_RATE_LIMITED':
                qs = qs.filter(action__in=['GOOGLE_LOGIN_RATE_LIMITED', 'STUDENT_LOGIN_RATE_LIMITED', 'LOGIN_RATE_LIMITED'])
            elif af_upper in ('LOGOUT_SUCCESS', 'LOGOUT'):
                qs = qs.filter(action__in=['LOGOUT_SUCCESS', 'LOGOUT_FAILED'])
            elif af_upper in ('STUDENT_EDIT_REQUEST_SUBMITTED', 'PROFILE_EDIT_REQUEST_SUBMITTED'):
                qs = qs.filter(action__in=['STUDENT_EDIT_REQUEST_SUBMITTED', 'PROFILE_EDIT_REQUEST_SUBMITTED'])
            elif af_upper in ('STUDENT_EDIT_REQUEST_APPROVED', 'PROFILE_EDIT_REQUEST_APPROVED'):
                qs = qs.filter(action__in=['STUDENT_EDIT_REQUEST_APPROVED', 'PROFILE_EDIT_REQUEST_APPROVED'])
            elif af_upper in ('STUDENT_EDIT_REQUEST_REJECTED', 'PROFILE_EDIT_REQUEST_REJECTED'):
                qs = qs.filter(action__in=['STUDENT_EDIT_REQUEST_REJECTED', 'PROFILE_EDIT_REQUEST_REJECTED'])
            elif af_upper in ('STUDENT_EDIT_REQUEST_CANCELLED', 'PROFILE_EDIT_REQUEST_CANCELLED'):
                qs = qs.filter(action__in=['STUDENT_EDIT_REQUEST_CANCELLED', 'PROFILE_EDIT_REQUEST_CANCELLED'])
            elif af_upper in ('STUDENT_EDIT', 'PROFILE_EDIT'):
                qs = qs.filter(action__icontains='EDIT_REQUEST')
            elif af_upper == 'ATTENDANCE_QR_SCANNED':
                qs = qs.filter(action__in=['ATTENDANCE_QR_SCANNED', 'ATTENDANCE_STUDENT_SCANNED_BY_TUTOR'])
            elif af_upper == 'ATTENDANCE_RECORD_DELETED':
                qs = qs.filter(action__in=['ATTENDANCE_RECORD_DELETED', 'ATTENDANCE_RECORDS_DELETED'])
            elif af_upper == 'USER_UPDATED':
                qs = qs.filter(action__in=['USER_UPDATED', 'PROFILE_UPDATED'])
            elif af_upper == 'LOGIN':
                qs = qs.filter(
                    Q(action__icontains='LOGIN')
                    | Q(action__icontains='LOGOUT')
                    | Q(action='PRIVACY_CONSENT_ACCEPTED')
                )
            elif af_upper == 'ATTENDANCE':
                qs = qs.filter(action__icontains='ATTENDANCE')
            elif af_upper == 'GRADE':
                qs = qs.filter(Q(action__icontains='GRADE') | Q(action='ARAL_LEVEL_PROGRESSION_UPDATED'))
            elif af_upper == 'RISK':
                qs = qs.filter(
                    Q(action__icontains='RISK')
                    | Q(action__icontains='INTERVENTION')
                    | Q(action='PRINCIPAL_NOTE_ACKNOWLEDGED')
                )
            elif af_upper == 'USER':
                qs = qs.filter(
                    Q(action__icontains='USER')
                    | Q(action__icontains='TUTOR_ASSIGNED')
                    | Q(action__icontains='ALLOWED_EMAIL')
                    | Q(action='PROFILE_UPDATED')
                )
            elif af_upper == 'TRANSITION':
                qs = qs.filter(
                    Q(action__icontains='TRANSITION')
                    | Q(action__icontains='MOSY')
                    | Q(action__icontains='SUMMER')
                    | Q(action='ARAL_LEVEL_PROGRESSION_UPDATED')
                )
            elif af_upper == 'TICKET':
                qs = qs.filter(action__icontains='PROBLEM_TICKET')
            elif af_upper == 'ANNOUNCEMENT':
                qs = qs.filter(action__icontains='SYSTEM_ANNOUNCEMENT')
            elif af_upper == 'CONFIG':
                qs = qs.filter(
                    action__in=[
                        'PROGRAM_CONFIGURATION_UPDATED',
                        'SCHOOL_YEAR_MANAGED',
                        'ASSESSMENT_WINDOW_TOGGLED',
                    ]
                )
            else:
                qs = qs.filter(Q(action__iexact=action_filter) | Q(action__icontains=action_filter))
        if date_filter:
            qs = qs.filter(timestamp__date=date_filter)
        else:
            if date_from:
                qs = qs.filter(timestamp__date__gte=date_from)
            if date_to:
                qs = qs.filter(timestamp__date__lte=date_to)
        if search_filter:
            for token in search_filter.split():
                token_clean = token.strip()
                if token_clean:
                    qs = qs.filter(
                        Q(username__istartswith=token_clean)
                        | Q(user__first_name__istartswith=token_clean)
                        | Q(user__first_name__icontains=' ' + token_clean)
                        | Q(user__middle_name__istartswith=token_clean)
                        | Q(user__middle_name__icontains=' ' + token_clean)
                        | Q(user__last_name__istartswith=token_clean)
                        | Q(user__last_name__icontains=' ' + token_clean)
                        | Q(user__email__istartswith=token_clean)
                        | Q(user__lrn__istartswith=token_clean)
                    )

        total = qs.count()
        offset = (page - 1) * page_size
        logs = qs[offset: offset + page_size]

        # Batch resolve target users for older or target_user_id-only logs
        target_user_ids = set()
        for log in logs:
            if isinstance(log.details, dict) and log.details.get('target_user_id'):
                t_name = str(log.details.get('target_name') or '').strip()
                if not t_name or '@' in t_name or t_name.startswith('student-'):
                    try:
                        target_user_ids.add(uuid.UUID(str(log.details['target_user_id'])))
                    except (ValueError, TypeError):
                        pass

        target_users_map = {}
        if target_user_ids:
            for u in User.objects.filter(id__in=target_user_ids):
                u_full = u.get_full_name().strip()
                if not u_full:
                    if u.role == 'student' and u.lrn:
                        u_full = f"STUDENT {u.lrn}"
                    elif u.role == 'student':
                        u_full = "STUDENT"
                    else:
                        u_full = (u.username or u.email or '').split('@')[0].replace('.', ' ').replace('_', ' ').strip().upper()
                target_users_map[str(u.id)] = {
                    'name': u_full,
                    'role': 'superadmin' if u.is_superuser else (u.role or ''),
                    'lrn': getattr(u, 'lrn', '') or None,
                }

        results = []
        for log in logs:
            # 1. Role
            if log.user:
                if log.user.is_superuser:
                    role = 'SuperAdmin'
                elif log.user.role:
                    role = log.user.get_role_display() if hasattr(log.user, 'get_role_display') else log.user.role.capitalize()
                else:
                    role = 'SuperAdmin'
            elif isinstance(log.details, dict) and log.details.get('role'):
                role = str(log.details.get('role')).capitalize()
            elif isinstance(log.details, dict) and log.details.get('target_role') and not log.user:
                role = str(log.details.get('target_role')).capitalize()
            else:
                role = 'System'

            # 2. Name
            if log.user and (log.user.first_name or log.user.last_name):
                name = log.user.get_full_name()
            elif isinstance(log.details, dict) and (log.details.get('student_name') or log.details.get('user_name') or log.details.get('name')):
                name = log.details.get('student_name') or log.details.get('user_name') or log.details.get('name')
            elif log.username and not log.username.endswith('@aralert.local') and not log.username.startswith('student-'):
                name = log.username
            elif log.user and log.user.lrn:
                name = log.user.lrn
            else:
                name = 'System'

            # 3. LRN
            if log.user and log.user.lrn:
                lrn = log.user.lrn
            elif isinstance(log.details, dict) and (log.details.get('lrn') or log.details.get('student_lrn') or log.details.get('proposed_lrn')):
                lrn = log.details.get('lrn') or log.details.get('student_lrn') or log.details.get('proposed_lrn')
            else:
                lrn = '—'

            # 4. Email:
            # Students only have an LRN and MUST NOT have any email in the audit log.
            # Also never display dummy/placeholder @aralert.local / student-* emails.
            is_student = (
                role.lower() == 'student' or
                (log.user and (log.user.role == 'student' or bool(log.user.lrn))) or
                (isinstance(log.details, dict) and str(log.details.get('role', '')).lower() == 'student')
            )

            if is_student:
                email = '—'
            else:
                raw_email = ''
                if log.user and log.user.email:
                    raw_email = log.user.email
                elif isinstance(log.details, dict) and log.details.get('email'):
                    raw_email = str(log.details.get('email'))

                if raw_email and not raw_email.endswith('@aralert.local') and not raw_email.startswith('student-'):
                    email = raw_email
                else:
                    email = '—'

            # 5. Target (The user or entity created, updated, or affected by this event)
            # Only put the target name (not email) and omit the [role] tag to save space.
            target = '—'
            if isinstance(log.details, dict):
                target_id = str(log.details.get('target_user_id') or '')
                cached_target = target_users_map.get(target_id)

                raw_target_name = None
                t_detail_name = str(log.details.get('target_name') or '').strip()
                if t_detail_name and '@' not in t_detail_name and not t_detail_name.startswith('student-'):
                    raw_target_name = t_detail_name
                elif cached_target and cached_target.get('name'):
                    raw_target_name = cached_target['name']
                elif t_detail_name:
                    raw_target_name = t_detail_name.split('@')[0].replace('.', ' ').replace('_', ' ').strip().upper()

                if not raw_target_name:
                    raw_target_name = (
                        log.details.get('student_name') or
                        log.details.get('user_name') or
                        log.details.get('name')
                    )

                if not raw_target_name:
                    cand = str(log.details.get('target_username') or '')
                    if cand and not cand.startswith('student-'):
                        raw_target_name = cand.split('@')[0].replace('.', ' ').replace('_', ' ').strip().upper()
                    elif log.details.get('target_lrn') or log.details.get('lrn'):
                        raw_target_name = f"STUDENT {log.details.get('target_lrn') or log.details.get('lrn')}"
                    elif log.action == 'PROGRAM_CONFIGURATION_UPDATED':
                        sy_lbl = log.details.get('school_year') or ''
                        att_p = log.details.get('attendance_weight_pct')
                        scr_p = log.details.get('score_weight_pct')
                        if att_p is not None and scr_p is not None:
                            raw_target_name = f"SY {sy_lbl} ({att_p}/{scr_p})".strip()
                        else:
                            raw_target_name = 'ARAL Program Config'
                    elif log.details.get('ticket_id'):
                        raw_target_name = f"Ticket {log.details.get('ticket_id')}"
                    elif log.details.get('title'):
                        raw_target_name = str(log.details.get('title'))
                    elif log.action in ('ALLOWED_EMAIL_ADDED', 'ALLOWED_EMAIL_REMOVED') and log.details.get('email'):
                        raw_target_name = str(log.details.get('email'))
                    elif log.details.get('school_year'):
                        raw_target_name = f"SY {log.details.get('school_year')}"
                    elif log.details.get('batch_date'):
                        raw_target_name = f"Digest {log.details.get('batch_date')}"

                if raw_target_name:
                    clean_name = re.sub(r'\s*\[.*?\]$', '', str(raw_target_name)).strip()
                    if '@' in clean_name:
                        clean_name = clean_name.split('@')[0].replace('.', ' ').replace('_', ' ').strip().upper()
                    if clean_name.startswith('student-'):
                        clean_name = '—'
                    target = clean_name or '—'

            # Sanitize username so placeholder student emails are not exposed
            clean_username = log.username or (str(log.user) if log.user else 'Anonymous')
            if clean_username.endswith('@aralert.local') or clean_username.startswith('student-'):
                clean_username = lrn if lrn != '—' else (log.user.lrn if (log.user and log.user.lrn) else 'Student')

            results.append({
                'id': str(log.id),
                'timestamp': localtime(log.timestamp).strftime('%Y-%m-%d %I:%M:%S %p PHT'),
                'action': log.action,
                'target': target,
                'name': name,
                'role': role,
                'email': email,
                'lrn': lrn,
                'username': clean_username,
                'ip_address': log.ip_address or '—',
                'user_agent': log.user_agent or '—',
                'details': log.details or {},
            })

        return Response({
            'count': total,
            'page': page,
            'page_size': page_size,
            'total_pages': max(1, (total + page_size - 1) // page_size),
            'results': results,
        })


class StudentEditRequestListCreateView(APIView):
    """
    GET  /api/users/student-edit-requests/ — List profile/student edit requests.
    POST /api/users/student-edit-requests/ — Submit an edit request.
    """

    def get_permissions(self):
        from rest_framework.permissions import IsAuthenticated
        return [IsAuthenticated()]

    def get(self, request):
        user = request.user
        queryset = StudentEditRequest.objects.select_related('student', 'requested_by', 'reviewed_by').exclude(
            student__role='student',
            student__is_active=False,
        )

        if user.is_superuser:
            # Super Admin sees all requests
            pass
        elif getattr(user, 'role', None) == 'admin':
            # School Admin sees requests destined for admin review (not admin profile requests)
            queryset = queryset.filter(required_reviewer_role='admin')
        else:
            # All other users (tutor, faculty, principal, student) see only requests submitted by them or for them
            from django.db.models import Q
            queryset = queryset.filter(Q(requested_by=user) | Q(student=user))

        status_param = request.query_params.get('status', '').strip()
        if status_param:
            queryset = queryset.filter(status=status_param)

        student_id = request.query_params.get('student_id', '').strip()
        if student_id:
            queryset = queryset.filter(student_id=student_id)

        request_items = list(queryset)

        # Batch preload audit logs for requests lacking an embedded JSON snapshot
        unfrozen_ids = [
            str(r.id) for r in request_items
            if r.status != 'pending' and not (r.reason and r.reason.strip().startswith('{') and '"before"' in r.reason)
        ]
        audit_logs_map = {}
        if unfrozen_ids:
            try:
                from apps.accounts.models import AuditLog
                for log in AuditLog.objects.filter(
                    action='PROFILE_EDIT_REQUEST_SUBMITTED',
                    details__request_id__in=unfrozen_ids,
                ):
                    req_id = str(log.details.get('request_id') or '')
                    if req_id and req_id not in audit_logs_map:
                        audit_logs_map[req_id] = log
            except Exception:
                pass

        request._cached_edit_audit_logs = audit_logs_map
        serializer = StudentEditRequestSerializer(request_items, many=True, context={'request': request})
        
        if user.is_superuser:
            pending_count = StudentEditRequest.objects.filter(status='pending').exclude(student__role='student', student__is_active=False).count()
        elif getattr(user, 'role', None) == 'admin':
            pending_count = StudentEditRequest.objects.filter(status='pending', required_reviewer_role='admin').exclude(student__role='student', student__is_active=False).count()
        else:
            pending_count = sum(1 for r in request_items if r.status == 'pending')

        return Response({
            'count': len(request_items),
            'pending_count': pending_count,
            'results': serializer.data,
        })

    def post(self, request):
        user = request.user
        role = getattr(user, 'role', None)

        serializer = StudentEditRequestCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        student = serializer.validated_data.get('student')
        request_type = serializer.validated_data.get('request_type', 'student')

        # Determine reviewer role:
        # If an admin is editing their profile -> strictly SuperAdmin
        # If student/tutor/faculty/principal -> School Admin
        if role == 'admin':
            required_reviewer_role = 'superadmin'
            request_type = 'staff'
        elif role != 'student' and not student:
            required_reviewer_role = 'admin'
            request_type = 'staff'
        else:
            required_reviewer_role = 'admin'

        if student:
            if role == 'tutor' and student.assigned_tutor != user:
                return Response(
                    {'detail': 'You can only submit edit requests for students assigned to you.'},
                    status=status.HTTP_403_FORBIDDEN
                )
            if role == 'student' and student != user:
                return Response(
                    {'detail': 'You can only submit edit requests for your own profile.'},
                    status=status.HTTP_403_FORBIDDEN
                )

        target = student if student else user
        snapshot = {
            'first_name': getattr(target, 'first_name', '') or '',
            'middle_name': getattr(target, 'middle_name', '') or '',
            'last_name': getattr(target, 'last_name', '') or '',
            'lrn': getattr(target, 'lrn', '') or '',
            'aral_level': getattr(target, 'aral_level', '') or '',
        }

        edit_request = serializer.save(
            requested_by=user,
            request_type=request_type,
            required_reviewer_role=required_reviewer_role,
            reason=json.dumps({'before': snapshot, 'reason': request.data.get('reason', '') or ''}),
        )

        target_name = student.get_full_name() if student else user.get_full_name()
        log_audit_event(
            'PROFILE_EDIT_REQUEST_SUBMITTED',
            user=user,
            request=request,
            details={
                'request_id': str(edit_request.id),
                'target_name': target_name,
                'request_type': request_type,
                'required_reviewer_role': required_reviewer_role,
                'proposed_name': f"{edit_request.proposed_last_name}, {edit_request.proposed_first_name}",
                'proposed_lrn': edit_request.proposed_lrn,
                'proposed_aral_level': edit_request.proposed_aral_level,
                'before': snapshot,
            }
        )

        return Response(
            StudentEditRequestSerializer(edit_request).data,
            status=status.HTTP_201_CREATED
        )


class StudentEditRequestReviewView(APIView):
    """
    PATCH /api/users/student-edit-requests/{id}/review/ — Approve or reject an edit request.
    - School Admin can approve staff & student requests.
    - Super Admin can approve all requests, and is REQUIRED for Admin profile requests.
    """

    permission_classes = [IsAdmin]

    def patch(self, request, id):
        edit_req = get_object_or_404(StudentEditRequest, id=id)

        if edit_req.status != 'pending':
            return Response(
                {'detail': f'This request has already been {edit_req.status}.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Permission check: If request requires SuperAdmin approval, enforce is_superuser
        if edit_req.required_reviewer_role == 'superadmin' and not request.user.is_superuser:
            return Response(
                {'detail': 'School Admin profile edit requests can only be approved by the Super Admin.'},
                status=status.HTTP_403_FORBIDDEN
            )

        serializer = StudentEditRequestReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        action = serializer.validated_data['action']
        rejection_reason = serializer.validated_data.get('rejection_reason', '').strip()

        from django.utils import timezone

        if action == 'approve':
            # Target is student if student is set, otherwise the requesting user themselves (staff/admin profile)
            target_user = edit_req.student if edit_req.student else edit_req.requested_by

            # Freeze the pre-modification snapshot into edit_req.reason BEFORE target_user attributes are modified
            has_snapshot = False
            if edit_req.reason and edit_req.reason.strip().startswith('{'):
                try:
                    d = json.loads(edit_req.reason)
                    if isinstance(d, dict) and 'before' in d:
                        has_snapshot = True
                except Exception:
                    pass

            if not has_snapshot:
                snapshot = {
                    'first_name': getattr(target_user, 'first_name', '') or '',
                    'middle_name': getattr(target_user, 'middle_name', '') or '',
                    'last_name': getattr(target_user, 'last_name', '') or '',
                    'lrn': getattr(target_user, 'lrn', '') or '',
                    'aral_level': getattr(target_user, 'aral_level', '') or '',
                }
                edit_req.reason = json.dumps({'before': snapshot, 'reason': edit_req.reason or ''})

            target_user.first_name = edit_req.proposed_first_name
            target_user.middle_name = edit_req.proposed_middle_name
            target_user.last_name = edit_req.proposed_last_name
            if edit_req.proposed_lrn and target_user.role == 'student':
                target_user.lrn = edit_req.proposed_lrn
            if edit_req.proposed_aral_level and target_user.role == 'student':
                target_user.aral_level = edit_req.proposed_aral_level
            target_user.save()

            edit_req.status = 'approved'
            edit_req.reviewed_by = request.user
            edit_req.reviewed_at = timezone.now()
            edit_req.save()

            log_audit_event(
                'PROFILE_EDIT_REQUEST_APPROVED',
                user=request.user,
                request=request,
                details={
                    'request_id': str(edit_req.id),
                    'target_user_id': str(target_user.id),
                    'target_user_name': target_user.get_full_name(),
                    'requested_by': edit_req.requested_by.get_full_name(),
                    'approved_by': request.user.get_full_name(),
                }
            )

            return Response({
                'detail': f'Edit request for {target_user.get_full_name()} has been approved.',
                'request': StudentEditRequestSerializer(edit_req).data
            })

        else:
            # Also freeze snapshot on rejection if not already frozen
            has_snapshot = False
            if edit_req.reason and edit_req.reason.strip().startswith('{'):
                try:
                    d = json.loads(edit_req.reason)
                    if isinstance(d, dict) and 'before' in d:
                        has_snapshot = True
                except Exception:
                    pass

            if not has_snapshot:
                target_user = edit_req.student if edit_req.student else edit_req.requested_by
                snapshot = {
                    'first_name': getattr(target_user, 'first_name', '') or '',
                    'middle_name': getattr(target_user, 'middle_name', '') or '',
                    'last_name': getattr(target_user, 'last_name', '') or '',
                    'lrn': getattr(target_user, 'lrn', '') or '',
                    'aral_level': getattr(target_user, 'aral_level', '') or '',
                }
                edit_req.reason = json.dumps({'before': snapshot, 'reason': edit_req.reason or ''})

            edit_req.status = 'rejected'
            edit_req.rejection_reason = rejection_reason
            edit_req.reviewed_by = request.user
            edit_req.reviewed_at = timezone.now()
            edit_req.save()

            target_name = edit_req.student.get_full_name() if edit_req.student else edit_req.requested_by.get_full_name()
            log_audit_event(
                'PROFILE_EDIT_REQUEST_REJECTED',
                user=request.user,
                request=request,
                details={
                    'request_id': str(edit_req.id),
                    'target_name': target_name,
                    'requested_by': edit_req.requested_by.get_full_name(),
                    'rejected_by': request.user.get_full_name(),
                    'rejection_reason': rejection_reason,
                }
            )

            return Response({
                'detail': f'Edit request for {target_name} was rejected.',
                'request': StudentEditRequestSerializer(edit_req).data
            })


class StudentEditRequestDetailView(APIView):
    """
    DELETE /api/users/student-edit-requests/{id}/ — Cancel/withdraw a pending edit request.
    - Requester can withdraw their own pending request.
    - School Admin or Super Admin can cancel any pending request.
    """

    permission_classes = [IsAuthenticated]

    def delete(self, request, id):
        edit_req = get_object_or_404(StudentEditRequest, id=id)

        is_owner = (edit_req.requested_by == request.user)
        is_admin = (getattr(request.user, 'role', None) == 'admin' or request.user.is_superuser)

        if not (is_owner or is_admin):
            return Response(
                {'detail': 'You do not have permission to cancel this edit request.'},
                status=status.HTTP_403_FORBIDDEN
            )

        if edit_req.status != 'pending':
            return Response(
                {'detail': f'Cannot cancel a request that has already been {edit_req.status}.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        target_name = edit_req.student.get_full_name() if edit_req.student else edit_req.requested_by.get_full_name()
        req_id = str(edit_req.id)
        edit_req.delete()

        log_audit_event(
            'PROFILE_EDIT_REQUEST_CANCELLED',
            user=request.user,
            request=request,
            details={
                'request_id': req_id,
                'target_name': target_name,
                'cancelled_by': request.user.get_full_name(),
            }
        )

        return Response(
            {'detail': 'Edit request has been successfully cancelled.'},
            status=status.HTTP_200_OK
        )
