"""
Custom User Model for ARALert.
Single unified model with UUID primary key and role-based access.
All authentication is handled via Google OAuth (no passwords).
Students authenticate via Full Name + LRN.
"""

import uuid

from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin
from django.db import models
from django.utils import timezone

from .managers import CustomUserManager


class User(AbstractBaseUser, PermissionsMixin):
    """
    Custom User model for ARALert.

    Application roles: Admin, Principal, Tutor, Student.
    SuperAdmin is identified by is_superuser=True and role=None.

    All staff authenticate via Google OAuth — no passwords are stored.
    Students authenticate via Full Name + LRN.
    """

    class Role(models.TextChoices):
        ADMIN     = 'admin',     'Admin'
        PRINCIPAL = 'principal', 'Principal'
        TUTOR     = 'tutor',     'Tutor'
        STUDENT   = 'student',   'Student'

    # Primary key
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    # Identity fields
    email      = models.EmailField(max_length=254, unique=True)
    first_name = models.CharField(max_length=100)
    middle_name = models.CharField(max_length=100, blank=True, default='')
    last_name  = models.CharField(max_length=100)

    # Internal username — auto-generated from email; kept for Django compatibility
    username = models.CharField(max_length=254, unique=True, blank=True)

    # Google OAuth subject identifier
    google_sub = models.CharField(
        max_length=255,
        unique=True,
        null=True,
        blank=True,
        verbose_name='Google Subject ID',
        help_text='Unique Google account identifier (sub claim from ID token).',
    )

    # Role — nullable for SuperAdmin
    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        null=True,
        blank=True,
    )

    # Status flags
    is_active = models.BooleanField(default=True)
    is_staff  = models.BooleanField(default=False)

    # Controlled User Archiving fields
    is_archived = models.BooleanField(
        default=False,
        verbose_name='Archived Account',
        help_text='Indicates whether this account has been moved to the dedicated Archived Users view.',
    )
    archive_reason = models.CharField(
        max_length=150,
        blank=True,
        default='',
        verbose_name='Archive Reason',
        help_text='Predefined administrative reason selected when archiving this account.',
    )
    archived_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name='Archived At',
        help_text='Timestamp when this account was archived.',
    )

    # Student-specific fields — kept here for JWT-based student auth
    lrn = models.CharField(
        max_length=12,
        unique=True,
        null=True,
        blank=True,
        verbose_name='Learner Reference Number (LRN)',
        help_text='12-digit LRN. Required for student accounts.',
    )

    class AralLevel(models.TextChoices):
        BASIC     = 'basic',     'Basic'
        PLUS      = 'plus',      'Plus'
        SUMMER    = 'summer',    'Summer'
        GRADUATED = 'graduated', 'Graduated'

    aral_level = models.CharField(
        max_length=50,
        choices=AralLevel.choices,
        default=AralLevel.BASIC,
        verbose_name='ARAL Level',
        help_text='Student ARAL program level.',
    )

    # Tutor Assignment for Students
    assigned_tutor = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_students',
        limit_choices_to={'role': 'tutor'},
        verbose_name='Assigned Tutor',
    )

    class Subject(models.TextChoices):
        FILIPINO = 'Filipino', 'Filipino'
        SCIENCE  = 'Science',  'Science'
        MATH     = 'Math',     'Math'
        ENGLISH  = 'English',  'English'

    class TutorType(models.TextChoices):
        BASIC  = 'basic',  'Basic Tutor'
        PLUS   = 'plus',   'Plus Tutor'
        SUMMER = 'summer', 'Summer Tutor'

    # Subject handled by the tutor or student subject focus (Filipino, Science, Math, English)
    subject = models.CharField(
        max_length=50,
        choices=Subject.choices,
        null=True,
        blank=True,
        verbose_name='Assigned Subject / Focus',
        help_text='Subject handled by the tutor or student subject focus.',
    )

    # Additional student details for DepEd / ARAL Program compliance
    grade_level = models.CharField(
        max_length=100,
        blank=True,
        default='',
        verbose_name='Grade Level / Section',
        help_text='e.g. 7 - HYACINTH',
    )
    parent_guardian_name = models.CharField(
        max_length=200,
        blank=True,
        default='',
        verbose_name='Parent / Guardian Name',
    )
    contact_number = models.CharField(
        max_length=50,
        blank=True,
        default='',
        verbose_name='Contact Number',
    )
    has_bosy = models.BooleanField(
        default=True,
        verbose_name='Undergone BOSY Assessment',
    )
    has_mosy = models.BooleanField(
        default=False,
        verbose_name='Undergone MOSY Assessment',
    )
    has_eosy = models.BooleanField(
        default=False,
        verbose_name='Undergone EOSY Assessment',
    )
    has_summer = models.BooleanField(
        default=False,
        verbose_name='Undergone ARAL Summer Assessment',
    )

    tutor_type = models.CharField(
        max_length=50,
        choices=TutorType.choices,
        default=TutorType.BASIC,
        verbose_name='Tutor Type',
        help_text='Tutor specialization program level (Basic, Plus, or Summer).',
    )

    is_available_for_students = models.BooleanField(
        default=True,
        verbose_name='Available for Additional Students',
        help_text='Eligibility indicator indicating if tutor is accepting compatible students.',
    )

    # Tutor-customisable grading weights (only used if role='tutor')
    assessment_weight   = models.IntegerField(default=50, verbose_name='Assessment Weight (%)')
    weekly_tasks_weight = models.IntegerField(default=30, verbose_name='Weekly Tasks Weight (%)')
    attendance_weight   = models.IntegerField(default=20, verbose_name='Attendance Weight (%)')

    # Optional tutor-customized risk level remark displayed alongside automated remarks
    custom_risk_remark = models.TextField(
        blank=True,
        default='',
        verbose_name='Custom Risk Level Remark',
        help_text='Optional tutor-customized risk level remark displayed alongside automated remarks.',
    )

    # Timestamps & Regulatory Consent
    date_joined = models.DateTimeField(default=timezone.now)
    last_login  = models.DateTimeField(null=True, blank=True)
    privacy_consent_accepted_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name='Privacy Consent Accepted At',
        help_text='Timestamp when the user accepted the ARALert Data Privacy Statement & Terms.',
    )

    objects = CustomUserManager()

    USERNAME_FIELD  = 'email'
    REQUIRED_FIELDS = ['first_name', 'last_name']

    class Meta:
        db_table         = 'users'
        ordering         = ['-date_joined']
        verbose_name     = 'User'
        verbose_name_plural = 'Users'

    def __str__(self):
        return f'{self.email} ({self.get_full_name()})'

    def get_full_name(self, full_middle=False):
        """
        Return name formatted according to role:
        - student: LASTNAME, FIRSTNAME M.I. (or LASTNAME, FIRSTNAME FULL_MIDDLE when full_middle=True)
        - staff / faculty / others: FIRST_NAME [MIDDLE_INITIAL.] LAST_NAME
        Treats 'N/A' / 'NA' middle names as absent for display. All uppercase.
        """
        fn = self.first_name.upper().strip() if self.first_name else ''
        ln = self.last_name.upper().strip()  if self.last_name  else ''
        raw_mid = self.middle_name.upper().strip() if self.middle_name else ''
        is_na_mid = raw_mid in ('N/A', 'NA')
        mi = ''
        if raw_mid and not is_na_mid:
            mi = raw_mid if full_middle else f'{raw_mid[0]}.'

        if self.role == 'student':
            if ln and fn:
                return f"{ln}, {fn} {mi}".strip() if mi else f"{ln}, {fn}".strip()
            elif ln:
                return ln
            elif fn:
                return f"{fn} {mi}".strip() if mi else fn
            return ''

        return ' '.join(part for part in [fn, mi, ln] if part).strip()

    def get_short_name(self):
        return self.first_name.upper().strip() if self.first_name else ''

    @staticmethod
    def _normalize_tutor_levels(aral_level: str | None, tutor_type: str | None) -> str:
        raw = (aral_level or tutor_type or 'basic').lower().replace('_', ',')
        tokens = [t.strip() for t in raw.split(',') if t.strip() in ('basic', 'plus', 'summer')]
        if not tokens:
            combined = f"{tutor_type or ''} {aral_level or ''}".lower()
            for lvl in ('basic', 'plus', 'summer'):
                if lvl in combined:
                    tokens.append(lvl)
        if not tokens:
            return 'basic'
        return ','.join(tokens)

    def clean(self):
        super().clean()
        if self.role == 'tutor':
            level = self._normalize_tutor_levels(self.aral_level, self.tutor_type)
            self.aral_level = level
            self.tutor_type = level

    def save(self, *args, **kwargs):
        """Normalise name fields to uppercase; auto-generate username from email; enforce valid tutor level."""
        if self.first_name:
            self.first_name = self.first_name.upper().strip()
        if self.middle_name:
            self.middle_name = self.middle_name.upper().strip()
        if self.last_name:
            self.last_name = self.last_name.upper().strip()
        if self.role == 'tutor':
            level = self._normalize_tutor_levels(self.aral_level, self.tutor_type)
            self.aral_level = level
            self.tutor_type = level
        if self.subject and self.subject.strip().lower() == 'reading':
            is_plus_only = self.aral_level == 'plus' or self.tutor_type == 'plus'
            is_basic_plus = self.aral_level in ('basic,plus', 'basic_plus') or self.tutor_type in ('basic,plus', 'basic_plus')
            if is_basic_plus:
                self.subject = 'Filipino, English'
            elif is_plus_only:
                self.subject = 'English'
            else:
                self.subject = 'Filipino'
        # Auto-generate username from email for Django internal compatibility
        if not self.username:
            self.username = self.email
        super().save(*args, **kwargs)

    @property
    def is_superadmin(self):
        """Check if this user is the SuperAdmin."""
        return self.is_superuser and self.role is None


class AllowedEmail(models.Model):
    """
    Personal or non-standard emails that the SuperAdmin has explicitly approved
    for Google OAuth login access.
    """
    email         = models.EmailField(unique=True, verbose_name='Allowed Email')
    note          = models.CharField(
        max_length=255,
        blank=True,
        default='',
        verbose_name='Note',
        help_text='Optional reason this email was approved.',
    )
    added_by      = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='allowed_emails_added',
        limit_choices_to={'is_superuser': True},
    )
    date_added    = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table     = 'allowed_emails'
        verbose_name = 'Allowed Email'
        verbose_name_plural = 'Allowed Emails'
        ordering     = ['-date_added']

    def __str__(self):
        return self.email


class AuditLog(models.Model):
    """
    Audit Log model for accountability, security auditing, and non-repudiation.
    """
    id         = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user       = models.ForeignKey(
        'User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='audit_logs',
    )
    username   = models.CharField(max_length=254, blank=True, default='')
    action     = models.CharField(max_length=100, db_index=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(blank=True, default='')
    details    = models.JSONField(default=dict, blank=True)
    timestamp  = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'audit_logs'
        ordering = ['-timestamp']

    def __str__(self):
        actor = self.username or (str(self.user) if self.user else 'Anonymous')
        return f'[{self.timestamp:%Y-%m-%d %H:%M:%S}] {self.action} by {actor}'


class StudentEditRequest(models.Model):
    """
    Formal change request for student or staff identity details.
    - If student profile: submitted by student or tutor, reviewed by School Admin or Super Admin.
    - If staff profile (tutor, faculty, principal): reviewed by School Admin or Super Admin.
    - If admin profile: reviewed strictly by Super Admin.
    """

    class Status(models.TextChoices):
        PENDING  = 'pending',  'Pending'
        APPROVED = 'approved', 'Approved'
        REJECTED = 'rejected', 'Rejected'

    class RequestType(models.TextChoices):
        STUDENT = 'student', 'Student Profile'
        STAFF   = 'staff',   'Staff Profile'

    class ReviewerRole(models.TextChoices):
        ADMIN      = 'admin',      'School Admin'
        SUPERADMIN = 'superadmin', 'Super Admin'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    request_type = models.CharField(
        max_length=20,
        choices=RequestType.choices,
        default=RequestType.STUDENT,
        db_index=True,
        verbose_name='Request Type',
    )
    student = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='edit_requests',
        limit_choices_to={'role': 'student'},
        verbose_name='Student',
    )
    requested_by = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='requested_student_edits',
        verbose_name='Requested By',
    )
    required_reviewer_role = models.CharField(
        max_length=20,
        choices=ReviewerRole.choices,
        default=ReviewerRole.ADMIN,
        db_index=True,
        verbose_name='Required Reviewer Role',
    )
    proposed_first_name = models.CharField(max_length=100, verbose_name='Proposed First Name')
    proposed_middle_name = models.CharField(max_length=100, blank=True, default='', verbose_name='Proposed Middle Name')
    proposed_last_name = models.CharField(max_length=100, verbose_name='Proposed Last Name')
    proposed_lrn = models.CharField(max_length=12, blank=True, null=True, verbose_name='Proposed LRN')
    proposed_aral_level = models.CharField(
        max_length=15,
        choices=User.AralLevel.choices,
        default=User.AralLevel.BASIC,
        blank=True,
        verbose_name='Proposed ARAL Level',
    )
    reason = models.TextField(blank=True, default='', verbose_name='Reason for Edit Request')
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
        verbose_name='Status',
    )
    reviewed_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='reviewed_student_edits',
        verbose_name='Reviewed By',
    )
    rejection_reason = models.TextField(blank=True, default='', verbose_name='Rejection Reason')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'profile_edit_requests'
        ordering = ['-created_at']
        verbose_name = 'Profile Edit Request'
        verbose_name_plural = 'Profile Edit Requests'

    def __str__(self):
        target = self.student.get_full_name() if self.student else self.requested_by.get_full_name()
        return f'Edit Request for {target} ({self.status}) by {self.requested_by.get_full_name()}'


class SupportTicket(models.Model):
    """
    Support Ticket / Problem Report Model for ARALert.
    Enables users to track their submitted reports, and allows Super Admins
    to triage, claim, and resolve issues with resolution notes.
    """
    class Status(models.TextChoices):
        UNDER_REVIEW = 'UNDER_REVIEW', 'Under Review'
        IN_PROGRESS  = 'IN_PROGRESS',  'In Progress'
        RESOLVED     = 'RESOLVED',     'Resolved'
        DISMISSED    = 'DISMISSED',    'Dismissed'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket_id = models.CharField(max_length=32, unique=True, db_index=True, verbose_name='Ticket Reference ID')
    submitter = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='submitted_support_tickets',
        verbose_name='Submitter Account',
    )
    submitter_name = models.CharField(max_length=255, verbose_name='Submitter Name')
    submitter_role = models.CharField(max_length=50, verbose_name='Submitter Role')
    contact_email = models.EmailField(verbose_name='Contact Email')
    description = models.TextField(verbose_name='Problem Description')

    # Student-specific academic metadata captured at time of report
    lrn = models.CharField(max_length=20, null=True, blank=True, verbose_name='Learner LRN')
    grade_level = models.CharField(max_length=50, null=True, blank=True, verbose_name='Grade Level')
    section = models.CharField(max_length=50, null=True, blank=True, verbose_name='Section')
    tutor_name = models.CharField(max_length=255, null=True, blank=True, verbose_name='Assigned Tutor')

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.UNDER_REVIEW,
        db_index=True,
        verbose_name='Ticket Status',
    )
    admin_reply = models.TextField(blank=True, default='', verbose_name='Admin Resolution Note')
    claimed_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='claimed_support_tickets',
        verbose_name='Claimed By Admin',
    )
    resolved_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='resolved_support_tickets',
        verbose_name='Resolved By Admin',
    )
    is_dismissed_by_user = models.BooleanField(default=False, db_index=True, verbose_name='Dismissed from Bell by Submitter')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'support_tickets'
        ordering = ['-created_at']
        verbose_name = 'Support Ticket'
        verbose_name_plural = 'Support Tickets'

    def __str__(self):
        return f'{self.ticket_id} ({self.status}) - {self.submitter_name}'


class SystemAnnouncement(models.Model):
    """
    Platform-wide announcements broadcasted directly into user notification bells.
    Super Admins can publish, schedule, or deactivate announcements for system updates or maintenance.
    """
    class AnnouncementType(models.TextChoices):
        INFO = 'INFO', 'Information'
        UPDATE = 'UPDATE', 'Platform Update'
        MAINTENANCE = 'MAINTENANCE', 'Scheduled Maintenance'

    class TargetRole(models.TextChoices):
        ALL = 'ALL', 'All Users'
        TUTORS = 'TUTORS', 'Tutors & Faculty'
        STUDENTS = 'STUDENTS', 'Students'
        PRINCIPALS = 'PRINCIPALS', 'Principals'

    title = models.CharField(max_length=200, verbose_name='Announcement Title')
    message = models.TextField(verbose_name='Announcement Message')
    announcement_type = models.CharField(
        max_length=20,
        choices=AnnouncementType.choices,
        default=AnnouncementType.INFO,
        db_index=True,
        verbose_name='Type',
    )
    target_role = models.CharField(
        max_length=20,
        choices=TargetRole.choices,
        default=TargetRole.ALL,
        db_index=True,
        verbose_name='Target Audience',
    )
    is_active = models.BooleanField(default=True, db_index=True, verbose_name='Is Active')
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_system_announcements',
        verbose_name='Created By Super Admin',
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    expires_at = models.DateTimeField(null=True, blank=True, db_index=True, verbose_name='Optional Expiration Date')

    class Meta:
        db_table = 'system_announcements'
        ordering = ['-created_at']
        verbose_name = 'System Announcement'
        verbose_name_plural = 'System Announcements'

    def __str__(self):
        return f'[{self.announcement_type}] {self.title}'


