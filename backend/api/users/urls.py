"""
Users API URL configuration.
"""

from django.urls import path

from .ticket_views import (
    ReportProblemView,
    SupportTicketListView,
    SupportTicketActionView,
    SupportTicketDismissView,
    SystemAnnouncementListCreateView,
    SystemAnnouncementDetailView,
)
from .views import (
    AuditLogListView,
    BulkAssignTutorView,
    CheckExistingLrnsView,
    StudentEditRequestDetailView,
    StudentEditRequestListCreateView,
    StudentEditRequestReviewView,
    ExistingSectionsView,
    StudentRiskRemarkUpdateView,
    TutorListView,
    UserActivateView,
    UserActivityHistoryView,
    UserArchiveView,
    UserDeactivateView,
    UserDetailView,
    UserListCreateView,
    UserRestoreView,
    UserStatsView,
)

urlpatterns = [
    path('check-lrns/', CheckExistingLrnsView.as_view(), name='check-lrns'),
    path('report-problem/', ReportProblemView.as_view(), name='report-problem'),
    path('tickets/', SupportTicketListView.as_view(), name='support-ticket-list'),
    path('tickets/<str:ticket_id>/action/', SupportTicketActionView.as_view(), name='support-ticket-action'),
    path('tickets/<str:ticket_id>/dismiss-user/', SupportTicketDismissView.as_view(), name='support-ticket-dismiss-user'),
    path('announcements/', SystemAnnouncementListCreateView.as_view(), name='system-announcements-list-create'),
    path('announcements/<int:id>/', SystemAnnouncementDetailView.as_view(), name='system-announcement-detail'),
    path('stats/', UserStatsView.as_view(), name='user-stats'),
    path('sections/', ExistingSectionsView.as_view(), name='existing-sections'),
    path('tutors/', TutorListView.as_view(), name='tutor-list'),
    path('bulk-assign-tutor/', BulkAssignTutorView.as_view(), name='bulk-assign-tutor'),
    path('audit-logs/', AuditLogListView.as_view(), name='audit-log-list'),
    path('student-edit-requests/', StudentEditRequestListCreateView.as_view(), name='student-edit-requests-list'),
    path('student-edit-requests/<uuid:id>/', StudentEditRequestDetailView.as_view(), name='student-edit-requests-detail'),
    path('student-edit-requests/<uuid:id>/review/', StudentEditRequestReviewView.as_view(), name='student-edit-requests-review'),
    path('', UserListCreateView.as_view(), name='user-list'),
    path('<uuid:id>/', UserDetailView.as_view(), name='user-detail'),
    path('<uuid:id>/risk-remark/', StudentRiskRemarkUpdateView.as_view(), name='student-risk-remark-update'),
    path('<uuid:id>/activity/', UserActivityHistoryView.as_view(), name='user-activity-history'),
    path('<uuid:id>/activate/', UserActivateView.as_view(), name='user-activate'),
    path('<uuid:id>/deactivate/', UserDeactivateView.as_view(), name='user-deactivate'),
    path('<uuid:id>/archive/', UserArchiveView.as_view(), name='user-archive'),
    path('<uuid:id>/restore/', UserRestoreView.as_view(), name='user-restore'),
]
