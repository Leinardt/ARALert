import React, { useEffect, useState, useMemo, useRef, Suspense, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import {
  LayoutDashboard, Users, User as UserIcon, UserCheck, LogOut, QrCode, Scan,
  Award, Bell, ChevronDown, ChevronUp, ChevronLeft, Shield, BookOpen, X, FileText, Moon, Sun,
  Menu, AlertTriangle, Calendar, Check, HelpCircle,
  Clock, CheckCircle2, XCircle, AlertCircle, RefreshCw, Archive, History,
} from 'lucide-react';
import { userService } from '../services/userService';
import { academicService } from '../services/academicService';
import { RISK_THRESHOLDS } from '../config/academicConfig';
import { computeStudentRiskRows, type StudentRiskRow } from '../utils/analyticsHelpers';
import { parseTutorRoleDetailsFromUser, isStudentInCohort, buildTutorClassSections, parseStudentGradeAndSection } from '../utils/tutorCohortHelpers';
import { getReviewerLabel, formatStudentName } from '../utils/studentFormatters';
import {
  parsePrincipalTutorNote,
  formatPrincipalTutorNote,
  formatTutorStudentNote,
  formatStudentClassContext,
  formatStudentSectionOnly,
  parseAcademicRiskNote,
} from '../utils/academicRiskNotes';

import type { AcademicRisk, StudentEditRequest, User } from '../types';
import { TutorGreetingIntro, checkGreetingEligibility } from '../components/TutorGreetingIntro';
import { ThemeToggle } from '../components/ThemeToggle';
import { StudentEditRequestsModal } from '../components/StudentEditRequestsModal';
import { ReportProblemModal } from '../components/ReportProblemModal';
import { ticketService, SupportTicketItem } from '../services/ticketService';
import { announcementService, SystemAnnouncementItem } from '../services/announcementService';
import { SystemUpdateNotification, SYSTEM_UPDATES } from '../components/SystemUpdateNotification';
import { PageFallback } from '../components/PageFallback';
import { ErrorBoundary } from '../components/ErrorBoundary';
import dashboardDarkDefault from '../assets/icons/dashboard_dark.png';
import dashboardDarkActive from '../assets/icons/dashboard_dark_active.png';
import dashboardLightDefault from '../assets/icons/dashboard_light.png';
import dashboardLightActive from '../assets/icons/dashboard_light_active.png';
import studentsDarkDefault from '../assets/icons/students_dark.png';
import studentsDarkActive from '../assets/icons/students_dark_active.png';
import studentsLightDefault from '../assets/icons/students_light.png';
import studentsLightActive from '../assets/icons/students_light_active.png';
import analyticsDarkDefault from '../assets/icons/data_analytics_dark.png';
import analyticsDarkActive from '../assets/icons/data_analytics_dark_active.png';
import analyticsLightDefault from '../assets/icons/data_analytics_light.png';
import analyticsLightActive from '../assets/icons/data_analytics_light_active.png';
import qrDarkDefault from '../assets/icons/qr_attendance_dark.png';
import qrDarkActive from '../assets/icons/qr_attendance_dark_active.png';
import qrLightDefault from '../assets/icons/qr_attendance_light.png';
import qrLightActive from '../assets/icons/qr_attendance_light_active.png';
import scoreDarkDefault from '../assets/icons/score_entry_dark.png';
import scoreDarkActive from '../assets/icons/score_entry_dark_active.png';
import scoreLightDefault from '../assets/icons/score_entry_light.png';
import scoreLightActive from '../assets/icons/score_entry_light_active.png';
import aralertLogo from '../assets/ARALert_Logo_LIGHT.png';

const SidebarIcon: React.FC<{
  Icon: React.ComponentType<{ className?: string; size?: number; strokeWidth?: number; fill?: string; style?: React.CSSProperties }>;
  active?: boolean;
}> = ({ Icon, active = false }) => (
  <Icon
    className="sidebar-icon"
    size={18}
    strokeWidth={2.1}
    fill={active ? 'currentColor' : 'none'}
    style={{ background: 'transparent' }}
  />
);

const AssessmentNavIcon: React.FC<{ active?: boolean; theme?: 'light' | 'dark'; size?: number }> = ({
  active = false,
  theme = 'light',
  size = 18,
}) => {
  if (!active) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="sidebar-icon"
        style={{ width: size, height: size, flexShrink: 0 }}
      >
        <circle cx="12" cy="8.5" r="5.5" />
        <path d="M8.21 13.89L7 22l5-3 5 3-1.21-8.11" />
      </svg>
    );
  }

  const isDark = theme === 'dark';
  const fillColor = isDark ? '#FFFFFF' : '#0052B7';
  const detailColor = isDark ? '#000000' : '#FFFFFF';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="sidebar-icon active"
      style={{ width: size, height: size, flexShrink: 0 }}
    >
      <path
        d="M8.21 13.5L6.5 22l5.5-3 5.5 3-1.71-8.5"
        fill={fillColor}
        stroke={fillColor}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M12 14.5v3.5"
        stroke={detailColor}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="12" cy="8.5" r="5.8" fill={fillColor} stroke={fillColor} strokeWidth="0.8" />
      <path
        d="M12 5.2l.9 1.9 2.1.3-1.5 1.5.35 2.1-1.85-1-1.85 1 .35-2.1-1.5-1.5 2.1-.3z"
        fill={detailColor}
      />
    </svg>
  );
};

const ArchiveNavIcon: React.FC<{ active?: boolean; theme?: 'light' | 'dark'; size?: number }> = ({
  active = false,
  theme = 'light',
  size = 18,
}) => {
  if (!active) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="sidebar-icon"
        style={{ width: size, height: size, flexShrink: 0 }}
      >
        <rect x="3" y="3.5" width="18" height="4.5" rx="1.5" />
        <path d="M4.5 8v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8" />
        <line x1="10" y1="13" x2="14" y2="13" />
      </svg>
    );
  }

  const isDark = theme === 'dark';
  const fillColor = isDark ? '#FFFFFF' : '#0052B7';
  const detailColor = isDark ? '#000000' : '#FFFFFF';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="sidebar-icon active"
      style={{ width: size, height: size, flexShrink: 0 }}
    >
      <path
        d="M4.5 8.5v10.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8.5z"
        fill={fillColor}
        stroke={fillColor}
        strokeWidth="0.8"
      />
      <rect x="3" y="3.5" width="18" height="5" rx="1.5" fill={fillColor} stroke={fillColor} strokeWidth="0.8" />
      <line x1="3" y1="8.5" x2="21" y2="8.5" stroke={detailColor} strokeWidth="1.3" />
      <rect x="9.5" y="12.5" width="5" height="2.2" rx="1" fill={detailColor} />
    </svg>
  );
};

const AuditLogNavIcon: React.FC<{ active?: boolean; theme?: 'light' | 'dark'; size?: number }> = ({
  active = false,
  theme = 'light',
  size = 18,
}) => {
  if (!active) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="sidebar-icon"
        style={{ width: size, height: size, flexShrink: 0 }}
      >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <line x1="10" y1="9" x2="8" y2="9" />
      </svg>
    );
  }

  const isDark = theme === 'dark';
  const fillColor = isDark ? '#FFFFFF' : '#0052B7';
  const detailColor = isDark ? '#000000' : '#FFFFFF';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="sidebar-icon active"
      style={{ width: size, height: size, flexShrink: 0 }}
    >
      <path
        d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
        fill={fillColor}
        stroke={fillColor}
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      <path
        d="M14 2v6h6"
        fill="none"
        stroke={detailColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line x1="16" y1="12.5" x2="8" y2="12.5" stroke={detailColor} strokeWidth="1.8" strokeLinecap="round" />
      <line x1="16" y1="16.5" x2="8" y2="16.5" stroke={detailColor} strokeWidth="1.8" strokeLinecap="round" />
      <line x1="10.5" y1="8.5" x2="8" y2="8.5" stroke={detailColor} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
};

const TicketsNavIcon: React.FC<{ active?: boolean; theme?: 'light' | 'dark'; size?: number }> = ({
  active = false,
  theme = 'light',
  size = 18,
}) => {
  const ticketOutlinePath =
    'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z';

  if (!active) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="sidebar-icon"
        style={{ width: size, height: size, flexShrink: 0 }}
      >
        <path d={ticketOutlinePath} />
        <line x1="14.5" y1="8" x2="14.5" y2="9" />
        <line x1="14.5" y1="11.5" x2="14.5" y2="12.5" />
        <line x1="14.5" y1="15" x2="14.5" y2="16" />
      </svg>
    );
  }

  const isDark = theme === 'dark';
  const fillColor = isDark ? '#FFFFFF' : '#0052B7';
  const detailColor = isDark ? '#000000' : '#FFFFFF';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="sidebar-icon active"
      style={{ width: size, height: size, flexShrink: 0 }}
    >
      <path
        d={ticketOutlinePath}
        fill={fillColor}
        stroke={fillColor}
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      <line x1="14.5" y1="8" x2="14.5" y2="9" stroke={detailColor} strokeWidth="1.9" strokeLinecap="round" />
      <line x1="14.5" y1="11.5" x2="14.5" y2="12.5" stroke={detailColor} strokeWidth="1.9" strokeLinecap="round" />
      <line x1="14.5" y1="15" x2="14.5" y2="16" stroke={detailColor} strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
};

const SettingsNavIcon: React.FC<{ active?: boolean; theme?: 'light' | 'dark'; size?: number }> = ({
  active = false,
  theme = 'light',
  size = 18,
}) => {
  if (!active) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="sidebar-icon"
        style={{ width: size, height: size, flexShrink: 0 }}
      >
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    );
  }

  const isDark = theme === 'dark';
  const fillColor = isDark ? '#FFFFFF' : '#0052B7';
  const detailColor = isDark ? '#000000' : '#FFFFFF';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="sidebar-icon active"
      style={{ width: size, height: size, flexShrink: 0 }}
    >
      <path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"
        fill={fillColor}
        stroke={fillColor}
        strokeWidth="0.8"
      />
      <circle cx="12" cy="12" r="3" fill={detailColor} />
    </svg>
  );
};

const AssetSidebarIcon: React.FC<{
  darkSrc: string;
  darkActiveSrc?: string;
  lightSrc: string;
  lightActiveSrc?: string;
  active?: boolean;
  alt?: string;
  size?: number;
  theme?: 'light' | 'dark';
}> = ({
  darkSrc,
  darkActiveSrc,
  lightSrc,
  lightActiveSrc,
  active = false,
  alt = 'sidebar icon',
  size = 18,
  theme = 'light',
}) => {
    const source = active
      ? (theme === 'dark' ? (darkActiveSrc ?? darkSrc) : (lightActiveSrc ?? lightSrc))
      : (theme === 'dark' ? darkSrc : lightSrc);

    return (
      <img
        src={source}
        alt={alt}
        className={`sidebar-asset-icon ${active ? 'active' : ''}`}
        style={{
          width: size,
          height: size,
          objectFit: 'contain',
          display: 'block',
          background: 'transparent',
          opacity: active ? 1 : 0.9,
        }}
      />
    );
  };

const SynchronizedPulseBadge: React.FC<{
  count: number;
}> = ({ count }) => {
  const delayRef = useRef<string>(`-${Math.floor(Date.now() % 2000)}ms`);

  return (
    <span
      className={`animate-badge-pulse transition-all duration-200 ${count > 0 ? 'opacity-100 scale-100' : 'opacity-0 scale-75 pointer-events-none'
        }`}
      style={{
        position: 'absolute',
        top: '-4px',
        right: '-4px',
        minWidth: '18px',
        height: '18px',
        padding: '0 4px',
        borderRadius: '99px',
        background: '#EF4444',
        color: '#fff',
        fontSize: '10px',
        fontWeight: 800,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: '2px solid #fff',
        animationDelay: delayRef.current,
        transformOrigin: 'center center',
      }}
      aria-hidden={count <= 0}
    >
      {count > 0 ? count : ''}
    </span>
  );
};

export const DashboardLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [hasGreetingPending, setHasGreetingPending] = useState<boolean>(() => {
    return checkGreetingEligibility(user).show;
  });

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aralert_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('aralert_sidebar_collapsed', String(next));
      } catch { }
      return next;
    });
    setHasGreetingPending(false);
  };

  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState<boolean>(false);
  const [showReportProblemModal, setShowReportProblemModal] = useState<boolean>(false);

  const isUserMgmtRoute =
    location.pathname.startsWith('/admin/students') ||
    location.pathname.startsWith('/admin/tutors') ||
    location.pathname.startsWith('/admin/principals') ||
    location.pathname.startsWith('/admin/users') ||
    location.pathname.startsWith('/superadmin/users') ||
    location.pathname.startsWith('/superadmin/students') ||
    location.pathname.startsWith('/superadmin/tutors') ||
    location.pathname.startsWith('/superadmin/principals') ||
    location.pathname.startsWith('/superadmin/admins') ||
    location.pathname.startsWith('/superadmin/superadmins');

  const [isUserMgmtOpen, setIsUserMgmtOpen] = useState<boolean>(isUserMgmtRoute);

  const isTutorAttendanceRoute = location.pathname.startsWith('/tutor/attendance');
  const [isTutorAttendanceOpen, setIsTutorAttendanceOpen] = useState<boolean>(isTutorAttendanceRoute);

  const isTutorScoresRoute = location.pathname.startsWith('/tutor/scores');
  const [isTutorScoresOpen, setIsTutorScoresOpen] = useState<boolean>(isTutorScoresRoute);

  const isTutorAnalyticsRoute = location.pathname.startsWith('/tutor/analytics');
  const [isTutorAnalyticsOpen, setIsTutorAnalyticsOpen] = useState<boolean>(isTutorAnalyticsRoute);

  const isPrincipalAnalyticsRoute = location.pathname.startsWith('/principal/analytics');
  const [isPrincipalAnalyticsOpen, setIsPrincipalAnalyticsOpen] = useState<boolean>(isPrincipalAnalyticsRoute);

  const activeTutorAnalyticsTab = useMemo<'overall' | 'attendance' | 'score'>(() => {
    const requestedTab = new URLSearchParams(location.search).get('tab');
    return requestedTab === 'attendance' || requestedTab === 'score' ? requestedTab : 'overall';
  }, [location.search]);

  useEffect(() => {
    setIsUserMgmtOpen(isUserMgmtRoute);
  }, [location.pathname, isUserMgmtRoute]);

  useEffect(() => {
    setIsTutorAttendanceOpen(isTutorAttendanceRoute);
  }, [location.pathname, isTutorAttendanceRoute]);

  useEffect(() => {
    setIsTutorScoresOpen(isTutorScoresRoute);
  }, [location.pathname, isTutorScoresRoute]);

  useEffect(() => {
    setIsTutorAnalyticsOpen(isTutorAnalyticsRoute);
  }, [location.pathname, isTutorAnalyticsRoute]);

  useEffect(() => {
    setIsPrincipalAnalyticsOpen(isPrincipalAnalyticsRoute);
  }, [location.pathname, isPrincipalAnalyticsRoute]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const getRoleLabel = () => {
    if (!user) return '';
    if (user.is_superuser) return 'Super Admin';
    return user.role ? user.role.charAt(0).toUpperCase() + user.role.slice(1) : 'User';
  };

  const getProfilePath = () => {
    if (user?.is_superuser) return '/superadmin/profile';
    if (user?.role === 'admin') return '/admin/profile';
    return '/profile';
  };

  const getSettingsPath = () => {
    if (user?.is_superuser) return '/superadmin/settings';
    if (user?.role === 'admin') return '/admin/settings';
    return '/profile';
  };

  const getDisplayName = () => {
    if (!user) return 'User';
    if (user.first_name && user.last_name) {
      return `${user.first_name} ${user.last_name}`;
    }
    if (user.first_name) return user.first_name;
    if (user.full_name) return user.full_name;
    return user.username || 'User';
  };

  const getGreetingName = () => {
    if (!user) return 'User';
    const first = user.first_name?.trim();
    if (first) return first;
    const fullFirst = user.full_name?.trim().split(/\s+/)[0];
    if (fullFirst) return fullFirst;
    return user.username || 'User';
  };

  const isDashboardHomeRoute =
    Boolean(user) &&
    (location.pathname === '/admin' ||
      location.pathname === '/admin/' ||
      location.pathname === '/superadmin' ||
      location.pathname === '/superadmin/' ||
      location.pathname === '/tutor' ||
      location.pathname === '/tutor/' ||
      location.pathname === '/principal' ||
      location.pathname === '/principal/' ||
      location.pathname === '/student' ||
      location.pathname === '/student/');

  const getUserInitials = () => {
    if (!user) return 'U';
    if (user.first_name && user.last_name) {
      return `${user.first_name[0]}${user.last_name[0]}`.toUpperCase();
    }
    if (user.first_name) return user.first_name[0].toUpperCase();
    if (user.username) return user.username[0].toUpperCase();
    return 'U';
  };

  const getPageTitle = () => {
    const p = location.pathname;
    if (p.includes('/tickets')) return 'Tickets';
    if (p.includes('/audit-logs')) return 'Audit Log';
    if (p.includes('/users/archived')) return 'Archived Users';
    if (p.includes('/archive')) return 'Archive';
    if (p.includes('/evaluations')) return 'Assessment';
    if (
      p.includes('/superadmin/users') ||
      p.includes('/superadmin/students') ||
      p.includes('/superadmin/tutors') ||
      p.includes('/superadmin/principals') ||
      p.includes('/superadmin/admins') ||
      p.includes('/superadmin/superadmins')
    ) return 'User Management';
    if (p.includes('/admin/students') || p.includes('/admin/tutors') || p.includes('/admin/principals') || p.includes('/admin/users')) return 'User Management';
    if (p.includes('/tutor/students')) return 'Assigned Students';
    if (p.includes('/student/attendance')) return 'QR Attendance';
    if (p.includes('/tutor/attendance')) return 'QR Attendance';
    if (p.includes('/profile')) return user?.role === 'tutor' ? 'Tutor Profile' : 'Profile';
    if (p.includes('/settings')) return 'System Settings';
    if (p.includes('/analytics')) return 'Data Analytics';
    if (p.includes('/tutor/scores')) return 'Score';
    if (p.includes('/academic-records') || p.includes('/scores')) return user?.role === 'student' ? 'Academic Records' : 'Score';
    return 'Dashboard';
  };

  const getStudentPageTitleBikol = () => {
    const p = location.pathname;
    if (p.includes('/student/attendance')) return 'Pag-attend (QR)';
    if (p.includes('/academic-records') || p.includes('/scores')) return 'Mga Record san Score';
    if (p.includes('/analytics')) return 'Analitika san Progreso';
    if (p.includes('/profile')) return 'Imo Profile';
    return 'Pangunahan';
  };

  const [highRiskStudents, setHighRiskStudents] = useState<StudentRiskRow[]>([]);
  const [acknowledgedAlerts, setAcknowledgedAlerts] = useState<Record<string, boolean>>(() => {
    try {
      const currentUserId = user?.id ? String(user.id) : (user?.username ? user.username : 'user');
      const raw = localStorage.getItem(`aralert_ack_alerts_${currentUserId}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [acknowledgedRiskIds, setAcknowledgedRiskIds] = useState<Record<string, number>>({});
  const [studentAlertNotes, setStudentAlertNotes] = useState<Record<string, string>>({});
  const [studentNoteRecipientAck, setStudentNoteRecipientAck] = useState<Record<string, boolean>>({});
  const [studentNoteInputByStudent, setStudentNoteInputByStudent] = useState<Record<string, string>>({});
  const [editingStudentNoteId, setEditingStudentNoteId] = useState<string | null>(null);
  const [confirmCancelStudentNoteId, setConfirmCancelStudentNoteId] = useState<string | null>(null);
  const [principalTutorNotes, setPrincipalTutorNotes] = useState<
    Record<string, { riskId?: number; note: string; classLabel?: string; studentId?: string; acknowledgedByTutor?: boolean }>
  >(() => {
    try {
      const currentUserId = user?.id ? String(user.id) : (user?.username ? user.username : 'user');
      const raw = localStorage.getItem(`aralert_principal_tutor_notes_${currentUserId}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [tutorNoteInputByTutor, setTutorNoteInputByTutor] = useState<Record<string, string>>({});
  const [tutorNoteClassByTutor, setTutorNoteClassByTutor] = useState<Record<string, string>>({});
  const [editingTutorNoteId, setEditingTutorNoteId] = useState<string | null>(null);
  const [confirmCancelTutorNoteId, setConfirmCancelTutorNoteId] = useState<string | null>(null);
  const [rawRiskRecords, setRawRiskRecords] = useState<AcademicRisk[]>([]);
  const [studentProfileMeta, setStudentProfileMeta] = useState<{ classLabel?: string; tutorName?: string } | null>(null);
  const [acknowledgingRiskId, setAcknowledgingRiskId] = useState<number | null>(null);
  const [alertNoteToast, setAlertNoteToast] = useState<{
    title: string;
    message: string;
    tone: 'success' | 'error';
  } | null>(null);
  const alertNoteToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showAlertNoteToast = useCallback(
    (title: string, message: string, tone: 'success' | 'error' = 'success') => {
      if (alertNoteToastTimerRef.current) {
        clearTimeout(alertNoteToastTimerRef.current);
      }
      setAlertNoteToast({ title, message, tone });
      alertNoteToastTimerRef.current = setTimeout(() => {
        setAlertNoteToast(null);
        alertNoteToastTimerRef.current = null;
      }, 4500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (alertNoteToastTimerRef.current) {
        clearTimeout(alertNoteToastTimerRef.current);
      }
    };
  }, []);
  const [submittingAlertKey, setSubmittingAlertKey] = useState<string | null>(null);
  const [moderateRiskStudents, setModerateRiskStudents] = useState<StudentRiskRow[]>([]);
  const [showRiskList, setShowRiskList] = useState(false);
  const [riskAlertTab, setRiskAlertTab] = useState<'primary' | 'inbox' | 'history'>('primary');
  const [selectedAlertClass, setSelectedAlertClass] = useState<string>('all');
  const [selectedAlertTutor, setSelectedAlertTutor] = useState<string>('all');
  const [principalTutors, setPrincipalTutors] = useState<User[]>([]);
  const [principalDisplayName, setPrincipalDisplayName] = useState<string>('');
  const [tutorAssignedStudents, setTutorAssignedStudents] = useState<User[]>([]);
  const [expandedPrincipalTutorId, setExpandedPrincipalTutorId] = useState<string | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const profileMenuEnterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleProfileMouseEnter = () => {
    if (profileMenuHoverTimerRef.current) {
      clearTimeout(profileMenuHoverTimerRef.current);
      profileMenuHoverTimerRef.current = null;
    }
    // Gentle 60ms debounce on enter to avoid accidental flicker when passing over
    if (!profileMenuOpen && !profileMenuEnterTimerRef.current) {
      profileMenuEnterTimerRef.current = setTimeout(() => {
        setProfileMenuOpen(true);
        profileMenuEnterTimerRef.current = null;
      }, 60);
    }
  };

  const handleProfileMouseLeave = () => {
    if (profileMenuEnterTimerRef.current) {
      clearTimeout(profileMenuEnterTimerRef.current);
      profileMenuEnterTimerRef.current = null;
    }
    if (profileMenuHoverTimerRef.current) {
      clearTimeout(profileMenuHoverTimerRef.current);
    }
    profileMenuHoverTimerRef.current = setTimeout(() => {
      setProfileMenuOpen(false);
    }, 240);
  };

  const handleProfileButtonClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (profileMenuHoverTimerRef.current) {
      clearTimeout(profileMenuHoverTimerRef.current);
      profileMenuHoverTimerRef.current = null;
    }
    if (profileMenuEnterTimerRef.current) {
      clearTimeout(profileMenuEnterTimerRef.current);
      profileMenuEnterTimerRef.current = null;
    }
    setProfileMenuOpen(true);
  };

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        !target.closest('#sidebar-profile-button') &&
        !target.closest('#profile-dropdown-menu') &&
        !target.closest('#mobile-drawer-profile-button')
      ) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    return () => {
      if (profileMenuHoverTimerRef.current) {
        clearTimeout(profileMenuHoverTimerRef.current);
      }
      if (profileMenuEnterTimerRef.current) {
        clearTimeout(profileMenuEnterTimerRef.current);
      }
    };
  }, []);
  const [showStudentEditRequests, setShowStudentEditRequests] = useState(false);
  const [pendingEditRequestsCount, setPendingEditRequestsCount] = useState<number>(0);
  const [myTickets, setMyTickets] = useState<SupportTicketItem[]>([]);
  const [pendingTicketsCount, setPendingTicketsCount] = useState<number>(0);
  const [systemAnnouncements, setSystemAnnouncements] = useState<SystemAnnouncementItem[]>([]);
  const [userNotificationFilter, setUserNotificationFilter] = useState<'all' | 'tickets' | 'edits' | 'updates'>('all');
  const [isClearingResolved, setIsClearingResolved] = useState<boolean>(false);
  const activeTicketNotificationCount =
    user?.is_superuser || user?.role === 'admin'
      ? 0
      : myTickets.length;
  const totalNotificationsCount = pendingEditRequestsCount + activeTicketNotificationCount + systemAnnouncements.length + SYSTEM_UPDATES.length;
  const [myEditRequests, setMyEditRequests] = useState<StudentEditRequest[]>([]);
  const [isLoadingEditRequests, setIsLoadingEditRequests] = useState<boolean>(false);
  const [showEditRequestsModal, setShowEditRequestsModal] = useState<boolean>(false);
  const [isBellRinging, setIsBellRinging] = useState<boolean>(false);
  const [bellRingKey, setBellRingKey] = useState<number>(0);
  const [isEditBellRinging, setIsEditBellRinging] = useState<boolean>(false);
  const [editBellRingKey, setEditBellRingKey] = useState<number>(0);
  const [showTutorNotifications, setShowTutorNotifications] = useState<boolean>(false);
  const { shouldRender: shouldRenderRiskList, isClosing: isRiskListClosing } =
    useAnimatedPresence(showRiskList, 170);
  const { shouldRender: shouldRenderTutorNotif, isClosing: isTutorNotifClosing } =
    useAnimatedPresence(showTutorNotifications, 170);
  const { shouldRender: shouldRenderStudentNotif, isClosing: isStudentNotifClosing } =
    useAnimatedPresence(showStudentEditRequests, 170);
  const [isRiskShaking, setIsRiskShaking] = useState<boolean>(false);
  const [riskShakeKey, setRiskShakeKey] = useState<number>(0);

  // Scoped to the authenticated user ID so view status and acknowledgments persist across logout, laptop restart, and page refresh
  const userId = user?.id ? String(user.id) : (user?.username ? user.username : 'user');
  const ackStorageKey = `aralert_ack_alerts_${userId}`;
  const principalTutorNoteStorageKey = `aralert_principal_tutor_notes_${userId}`;
  const notifStorageKey = `aralert_seen_notif_ids_${userId}`;
  const notifTimeStorageKey = `aralert_notif_last_seen_${userId}`;

  // Set of notification item IDs already seen by this user
  const [seenNotifItemIds, setSeenNotifItemIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(notifStorageKey);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
      return new Set();
    }
  });

  // Last timestamp when notifications drawer was opened
  const [lastSeenNotifTimestamp, setLastSeenNotifTimestamp] = useState<string>(() => {
    try {
      return localStorage.getItem(notifTimeStorageKey) || '';
    } catch {
      return '';
    }
  });

  // Re-sync on user switch
  useEffect(() => {
    try {
      const rawAck = localStorage.getItem(ackStorageKey);
      if (rawAck) {
        setAcknowledgedAlerts(JSON.parse(rawAck));
      } else {
        setAcknowledgedAlerts({});
      }

      const rawPrincipalTutorNotes = localStorage.getItem(principalTutorNoteStorageKey);
      if (rawPrincipalTutorNotes) {
        setPrincipalTutorNotes(JSON.parse(rawPrincipalTutorNotes));
      } else {
        setPrincipalTutorNotes({});
      }

      const rawNotif = localStorage.getItem(notifStorageKey);
      setSeenNotifItemIds(new Set(rawNotif ? JSON.parse(rawNotif).map(String) : []));

      const rawTime = localStorage.getItem(notifTimeStorageKey);
      setLastSeenNotifTimestamp(rawTime || '');
    } catch {
      // ignore
    }
  }, [ackStorageKey, principalTutorNoteStorageKey, notifStorageKey, notifTimeStorageKey]);

  interface RiskNoteNotificationItem {
    id: number;
    authorLabel: string;
    targetLabel?: string;
    classLabel?: string;
    tutorLabel?: string;
    note: string;
    created_at: string;
    acknowledged_at?: string | null;
    student_acknowledged: boolean;
    risk_level: AcademicRisk['risk_level'];
    direction?: 'received' | 'sent';
    canAcknowledge?: boolean;
  }

  const riskNoteNotifications = useMemo<RiskNoteNotificationItem[]>(() => {
    if (!user || (user.role !== 'tutor' && user.role !== 'student' && user.role !== 'principal')) return [];
    const tutorIdStr = String(user.id || '');
    const items: RiskNoteNotificationItem[] = [];
    const getActivityTime = (r: AcademicRisk) => {
      const createdTs = r.date_created ? new Date(r.date_created).getTime() : 0;
      const ackTs = r.acknowledged_at ? new Date(r.acknowledged_at).getTime() : 0;
      return Math.max(createdTs, ackTs);
    };
    const sorted = [...rawRiskRecords].sort(
      (a, b) => getActivityTime(b) - getActivityTime(a) || b.id - a.id
    );

    const tutorStudentMap = new Map<string, User>();
    tutorAssignedStudents.forEach((s) => tutorStudentMap.set(String(s.id), s));

    const principalTutorMap = new Map<string, User>();
    principalTutors.forEach((t) => principalTutorMap.set(String(t.id), t));

    const getTutorStudentFallbackClass = (studentId?: string | number | null): string => {
      if (!studentId) return '';
      const found = tutorStudentMap.get(String(studentId));
      return found ? formatStudentClassContext(found) : '';
    };

    const tutorSelfClassFallback =
      user.role === 'tutor'
        ? Array.from(
          new Set(
            tutorAssignedStudents
              .map((s) => formatStudentSectionOnly(s))
              .filter(Boolean)
          )
        ).join(', ') || (user.grade_level || '').trim()
        : '';

    for (const risk of sorted) {
      const parsed = parseAcademicRiskNote(risk);
      if (!parsed || !parsed.note) continue;

      if (user.role === 'student') {
        if (parsed.kind !== 'tutor_student' || risk.risk_level !== 'high') continue;
        const resolvedClass =
          parsed.classLabel ||
          studentProfileMeta?.classLabel ||
          formatStudentClassContext(user);
        const resolvedTutorRaw =
          parsed.tutorName ||
          studentProfileMeta?.tutorName ||
          '';
        const resolvedTutorFormal = resolvedTutorRaw ? formatStudentName(resolvedTutorRaw) : '';
        items.push({
          id: risk.id,
          authorLabel: resolvedTutorFormal ? `Note from Tutor ${resolvedTutorFormal}` : 'Note from Tutor',
          classLabel: resolvedClass || undefined,
          note: parsed.note,
          created_at: risk.date_created,
          acknowledged_at: risk.acknowledged_at ?? null,
          student_acknowledged: Boolean(risk.student_acknowledged),
          risk_level: risk.risk_level,
          direction: 'received',
          canAcknowledge: true,
        });
      } else if (user.role === 'tutor') {
        if (parsed.kind === 'principal_tutor' && parsed.tutorId === tutorIdStr) {
          const resolvedClass =
            parsed.classLabel ||
            getTutorStudentFallbackClass(risk.student) ||
            tutorSelfClassFallback;
          const resolvedPrincipalRaw = parsed.principalName || principalDisplayName || '';
          const resolvedPrincipalFormal = resolvedPrincipalRaw ? formatStudentName(resolvedPrincipalRaw) : '';
          items.push({
            id: risk.id,
            authorLabel: resolvedPrincipalFormal
              ? `Note from Principal ${resolvedPrincipalFormal}`
              : 'Note from Principal',
            classLabel: resolvedClass || undefined,
            note: parsed.note,
            created_at: risk.date_created,
            acknowledged_at: risk.acknowledged_at ?? null,
            student_acknowledged: Boolean(risk.student_acknowledged),
            risk_level: risk.risk_level,
            direction: 'received',
            canAcknowledge: true,
          });
        } else if (parsed.kind === 'tutor_student') {
          const studentObj = tutorStudentMap.get(String(risk.student));
          const studentFormal = studentObj
            ? formatStudentName(studentObj)
            : (risk.student_name ? formatStudentName(risk.student_name) : '');
          const resolvedClass = parsed.classLabel || getTutorStudentFallbackClass(risk.student);
          items.push({
            id: risk.id,
            authorLabel: studentFormal ? `Note to Student ${studentFormal}` : 'Note to Student',
            classLabel: resolvedClass || undefined,
            note: parsed.note,
            created_at: risk.date_created,
            acknowledged_at: risk.acknowledged_at ?? null,
            student_acknowledged: Boolean(risk.student_acknowledged),
            risk_level: risk.risk_level,
            direction: 'sent',
            canAcknowledge: false,
          });
        }
      } else if (user.role === 'principal') {
        if (parsed.kind === 'principal_tutor') {
          const tutorObj = principalTutorMap.get(String(parsed.tutorId || ''));
          const tutorFormal = tutorObj ? formatStudentName(tutorObj) : '';
          items.push({
            id: risk.id,
            authorLabel: tutorFormal ? `Note to Tutor ${tutorFormal}` : 'Note to Tutor',
            classLabel: parsed.classLabel || undefined,
            note: parsed.note,
            created_at: risk.date_created,
            acknowledged_at: risk.acknowledged_at ?? null,
            student_acknowledged: Boolean(risk.student_acknowledged),
            risk_level: risk.risk_level,
            direction: 'sent',
            canAcknowledge: false,
          });
        }
      }
    }
    return items;
  }, [rawRiskRecords, user, tutorAssignedStudents, principalTutors, principalDisplayName, studentProfileMeta]);

  const tutorInboxNotes = useMemo(
    () => riskNoteNotifications.filter((n) => n.direction === 'received' && !n.student_acknowledged),
    [riskNoteNotifications]
  );

  const tutorHistoryNotes = useMemo(
    () =>
      riskNoteNotifications.filter(
        (n) => n.direction === 'sent' || (n.direction === 'received' && n.student_acknowledged)
      ),
    [riskNoteNotifications]
  );

  const principalHistoryNotes = useMemo(
    () => (user?.role === 'principal' ? riskNoteNotifications : []),
    [user?.role, riskNoteNotifications]
  );

  const studentOrderedNotes = useMemo(() => {
    if (user?.role !== 'student') return [];
    const unacked = riskNoteNotifications.filter((n) => !n.student_acknowledged);
    const acked = riskNoteNotifications.filter((n) => n.student_acknowledged);
    return [...unacked, ...acked];
  }, [user?.role, riskNoteNotifications]);

  const studentUnackedNotesCount = useMemo(
    () => (user?.role === 'student' ? riskNoteNotifications.filter((n) => !n.student_acknowledged).length : 0),
    [user?.role, riskNoteNotifications]
  );

  // Helper to get a stable unique ID for any notification item
  const getInboxItemId = (item: { itemKind: string; id?: any; ticket_id?: any }) => {
    if (item.itemKind === 'ticket') return `ticket_${item.ticket_id || item.id}`;
    if (item.itemKind === 'edit') return `edit_${item.id}`;
    if (item.itemKind === 'announcement') return `announcement_${item.id}`;
    if (item.itemKind === 'system') return `system_${item.id}`;
    return `item_${item.id}`;
  };

  // Mark all current notifications as seen (persisted in localStorage)
  const markNotificationsAsSeen = useCallback(() => {
    const nowIso = new Date().toISOString();
    const items = [
      ...systemAnnouncements.map((a) => ({ ...a, itemKind: 'announcement' as const })),
      ...SYSTEM_UPDATES.map((u) => ({ ...u, itemKind: 'system' as const })),
      ...myEditRequests.map((req) => ({ ...req, itemKind: 'edit' as const })),
      ...(user?.role === 'admin' || user?.is_superuser ? [] : myTickets.map((t) => ({ ...t, itemKind: 'ticket' as const }))),
    ];
    const currentIds = items.map(getInboxItemId);
    setSeenNotifItemIds((prev) => {
      const updated = new Set([...prev, ...currentIds]);
      try {
        localStorage.setItem(notifStorageKey, JSON.stringify(Array.from(updated)));
        localStorage.setItem(notifTimeStorageKey, nowIso);
      } catch { }
      return updated;
    });
    setLastSeenNotifTimestamp(nowIso);
  }, [systemAnnouncements, myEditRequests, myTickets, notifStorageKey, notifTimeStorageKey, user?.role, user?.is_superuser]);

  const isAnyNotificationOpen = showTutorNotifications || showEditRequestsModal || showStudentEditRequests;

  // When any notification window is open, automatically mark currently loaded notifications as seen
  useEffect(() => {
    if (isAnyNotificationOpen) {
      markNotificationsAsSeen();
    }
  }, [isAnyNotificationOpen, systemAnnouncements, myEditRequests, myTickets, markNotificationsAsSeen]);

  // Notifications unread count (general notifications only; High-Risk notes live in High Risk Alerts)
  const unreadNotificationsCount = useMemo(() => {
    const items = [
      ...systemAnnouncements.map((a) => ({ ...a, itemKind: 'announcement' as const })),
      ...SYSTEM_UPDATES.map((u) => ({ ...u, itemKind: 'system' as const })),
      ...myEditRequests.map((req) => ({ ...req, itemKind: 'edit' as const })),
      ...(user?.role === 'admin' || user?.is_superuser ? [] : myTickets.map((t) => ({ ...t, itemKind: 'ticket' as const }))),
    ];

    if (items.length === 0) return 0;

    const lastSeenTime = lastSeenNotifTimestamp ? new Date(lastSeenNotifTimestamp).getTime() : 0;

    return items.filter((item) => {
      const itemId = getInboxItemId(item);
      if (seenNotifItemIds.has(itemId)) return false;
      if (lastSeenTime > 0 && item.created_at) {
        const itemTime = new Date(item.created_at).getTime();
        if (itemTime <= lastSeenTime) return false;
      }
      return true;
    }).length;
  }, [systemAnnouncements, myEditRequests, myTickets, seenNotifItemIds, lastSeenNotifTimestamp, user?.role, user?.is_superuser]);

  const displayNotifBadgeCount = isAnyNotificationOpen ? 0 : unreadNotificationsCount;

  const formatAralLevel = (level?: string) => {
    if (!level) return 'Unspecified';
    if (level === 'basic') return 'ARAL Basic';
    if (level === 'plus') return 'ARAL Plus';
    if (level === 'summer') return 'ARAL Summer';
    if (level === 'graduated') return 'Graduated';
    return level.charAt(0).toUpperCase() + level.slice(1);
  };

  const isActive = (path: string) => location.pathname === path;
  const isActivePrefix = (prefix: string) => location.pathname.startsWith(prefix);
  const isProfileActive = location.pathname === getProfilePath() || location.pathname === '/profile' || location.pathname.endsWith('/profile');

  const navLinkClass = (active: boolean, collapsed: boolean = isSidebarCollapsed) =>
    `sidebar-item ${active ? 'active' : ''} ${collapsed ? 'justify-center !p-0 w-10 h-10 mx-auto' : ''}`;

  const fetchRiskStudents = async () => {
    if (!user) return;
    if (user.role === 'student') {
      try {
        const [risks, myProf] = await Promise.all([
          academicService.getAcademicRisks({ student_id: user.id }).catch(() => [] as AcademicRisk[]),
          academicService.getMyProfile().catch(() => null),
        ]);
        setRawRiskRecords(Array.isArray(risks) ? risks : []);
        if (myProf?.student) {
          setStudentProfileMeta({
            classLabel: formatStudentClassContext(myProf.student),
            tutorName: myProf.assigned_tutor?.name || '',
          });
        }
      } catch (error) {
        console.error('Failed to load student risk notes', error);
      }
      return;
    }
    if (user.role !== 'tutor' && user.role !== 'principal') return;
    try {
      const isPrincipal = user.role === 'principal';
      const [studentRes, gradesRaw, attRaw, risksRaw, tutorsRes, principalsRes] = await Promise.all([
        isPrincipal
          ? userService.getAllUsers({ role: 'student' }).catch(() => [] as User[])
          : userService.getAllUsers({ role: 'student', assigned_tutor: user.id }).catch(() => [] as User[]),
        academicService.getGrades().catch(() => [] as any),
        academicService.getAttendanceHistory().catch(() => [] as any),
        academicService.getAcademicRisks().catch(() => [] as any),
        isPrincipal
          ? userService.getAllUsers({ role: 'tutor' }).catch(() => [] as User[])
          : Promise.resolve([] as User[]),
        !isPrincipal
          ? userService.getAllUsers({ role: 'principal' }).catch(() => [] as User[])
          : Promise.resolve([] as User[]),
      ]);

      const students = Array.isArray(studentRes) ? studentRes : [];
      const grades = Array.isArray(gradesRaw) ? gradesRaw : (gradesRaw as any)?.results ?? [];
      const attendanceLogs = Array.isArray(attRaw) ? attRaw : (attRaw as any)?.results ?? [];
      const riskRecords: AcademicRisk[] = Array.isArray(risksRaw) ? risksRaw : (risksRaw as any)?.results ?? [];
      const tutors = Array.isArray(tutorsRes) ? tutorsRes : [];
      const principals = Array.isArray(principalsRes) ? principalsRes : [];

      setRawRiskRecords(riskRecords);

      if (isPrincipal) {
        setPrincipalTutors(tutors);
      } else {
        setTutorAssignedStudents(students);
        if (principals.length > 0) {
          setPrincipalDisplayName(formatStudentName(principals[0]));
        }
      }

      const rows = computeStudentRiskRows(students, grades, attendanceLogs);
      const highRiskRows = rows.filter((r) => r.riskTier === 'High').sort((a, b) => b.compositeScore - a.compositeScore);

      const sortedRisks = [...riskRecords].sort(
        (a: AcademicRisk, b: AcademicRisk) =>
          new Date(b.date_created).getTime() - new Date(a.date_created).getTime() || b.id - a.id
      );

      const latestResolvedRiskByStudent: Record<string, AcademicRisk> = {};
      const latestStudentAckByStudent: Record<string, boolean> = {};
      const latestPrincipalNoteByTutor: Record<
        string,
        { riskId: number; note: string; classLabel?: string; studentId: string; acknowledgedByTutor: boolean }
      > = {};

      for (const risk of sortedRisks) {
        const parsedTutorNote = parsePrincipalTutorNote(risk.details);
        if (parsedTutorNote) {
          if (!latestPrincipalNoteByTutor[parsedTutorNote.tutorId]) {
            latestPrincipalNoteByTutor[parsedTutorNote.tutorId] = {
              riskId: risk.id,
              note: parsedTutorNote.note,
              classLabel: parsedTutorNote.classLabel,
              studentId: String(risk.student),
              acknowledgedByTutor: Boolean(risk.student_acknowledged),
            };
          }
          continue;
        }

        if (!risk.details?.startsWith('[PRINCIPAL_STUDENT_NOTE')) {
          const stId = String(risk.student);
          if (risk.resolved && !latestResolvedRiskByStudent[stId]) {
            latestResolvedRiskByStudent[stId] = risk;
          }
          if (risk.student_acknowledged) {
            latestStudentAckByStudent[stId] = true;
          }
        }
      }

      setHighRiskStudents(highRiskRows);
      setModerateRiskStudents([]);

      const backendResolvedMap = Object.fromEntries(
        Object.keys(latestResolvedRiskByStudent).map((id) => [id, true])
      );
      setAcknowledgedAlerts(() => {
        try {
          localStorage.setItem(ackStorageKey, JSON.stringify(backendResolvedMap));
        } catch { }
        return backendResolvedMap;
      });
      setAcknowledgedRiskIds(
        Object.fromEntries(
          Object.entries(latestResolvedRiskByStudent).map(([id, r]: [string, AcademicRisk]) => [id, r.id])
        )
      );
      setStudentAlertNotes(
        Object.fromEntries(
          Object.entries(latestResolvedRiskByStudent).map(([id, r]: [string, AcademicRisk]) => [
            id,
            parseAcademicRiskNote(r)?.note || r.details || '',
          ])
        )
      );
      setStudentNoteRecipientAck(
        Object.fromEntries(
          Object.entries(latestResolvedRiskByStudent).map(([id, r]: [string, AcademicRisk]) => [
            id,
            Boolean(r.student_acknowledged),
          ])
        )
      );
      setPrincipalTutorNotes(() => {
        try {
          localStorage.setItem(principalTutorNoteStorageKey, JSON.stringify(latestPrincipalNoteByTutor));
        } catch { }
        return latestPrincipalNoteByTutor;
      });
    } catch (error) {
      console.error('Failed to load risk alerts', error);
    }
  };

  const tutorClassSections = useMemo(() => {
    if (!user || user.role !== 'tutor') return [];
    const highRiskById = new Map<string, StudentRiskRow>(
      highRiskStudents.map((r) => [String(r.student.id), r])
    );
    const sourceList = tutorAssignedStudents.length > 0 ? tutorAssignedStudents : [];
    const allSections = buildTutorClassSections(user, sourceList as any[]);
    return allSections.map((sec) => ({
      ...sec,
      students: (sec.students || [])
        .map((st: any) => {
          const id = st?.student?.id ?? st?.rawStudent?.id ?? st?.id;
          return id ? highRiskById.get(String(id)) : undefined;
        })
        .filter((r): r is StudentRiskRow => Boolean(r)),
    }));
  }, [user, tutorAssignedStudents, highRiskStudents]);

  const allPrincipalTutorGroups = useMemo(() => {
    if (!user || user.role !== 'principal') return [];

    const isStudentAssignedToTutor = (s: any, tutorId: string, tutorFullName?: string): boolean => {
      const assigned = s.assigned_tutor;
      const assignedId =
        typeof assigned === 'object' && assigned !== null
          ? String(assigned.id ?? assigned.pk ?? '')
          : String(assigned ?? s.assigned_tutor_id ?? '');
      if (assignedId && assignedId === tutorId) return true;
      if (
        tutorFullName &&
        s.assigned_tutor_name &&
        s.assigned_tutor_name.trim().toLowerCase() === tutorFullName.trim().toLowerCase()
      ) {
        return true;
      }
      return false;
    };

    const groups = principalTutors.map((tutor) => {
      const tutorIdStr = String(tutor.id);
      const tutorFullName = tutor.full_name || `${tutor.first_name || ''} ${tutor.last_name || ''}`.trim() || 'Tutor';

      const assignedStudents = highRiskStudents.filter((r) =>
        isStudentAssignedToTutor(r.student, tutorIdStr, tutorFullName)
      );

      const classesSet = new Set<string>();
      assignedStudents.forEach((r) => {
        const classLabel = formatStudentClassContext(r.student);
        if (classLabel) {
          classesSet.add(classLabel);
        }
      });
      if (classesSet.size === 0 && tutor.grade_level) {
        tutor.grade_level.split(',').forEach((c: string) => {
          const trimmed = c.trim();
          if (trimmed) classesSet.add(trimmed);
        });
      }
      const classesList = Array.from(classesSet).sort();
      const classesHandled = classesList.length > 0 ? classesList.join(', ') : 'No Section Specified';

      return {
        tutor,
        tutorId: tutorIdStr,
        tutorName: tutorFullName,
        classesHandled,
        classesList,
        students: assignedStudents,
      };
    });

    // Group any unassigned high-risk students so nothing is omitted
    const assignedStudentIds = new Set(groups.flatMap((g) => g.students.map((s) => s.student.id)));
    const unassignedStudents = highRiskStudents.filter((r) => !assignedStudentIds.has(r.student.id));
    if (unassignedStudents.length > 0) {
      const unassignedClasses = Array.from(
        new Set(unassignedStudents.map((r) => formatStudentClassContext(r.student)).filter(Boolean))
      ).sort();
      groups.push({
        tutor: { id: 'unassigned', full_name: 'Unassigned Students' } as any,
        tutorId: 'unassigned',
        tutorName: 'Unassigned Students',
        classesHandled: unassignedClasses.length > 0 ? unassignedClasses.join(', ') : 'General',
        classesList: unassignedClasses,
        students: unassignedStudents,
      });
    }

    groups.sort((a, b) => {
      if (a.tutorId === 'unassigned' && b.tutorId !== 'unassigned') return 1;
      if (b.tutorId === 'unassigned' && a.tutorId !== 'unassigned') return -1;
      if (b.students.length !== a.students.length) return b.students.length - a.students.length;
      return a.tutorName.localeCompare(b.tutorName);
    });
    return groups;
  }, [user, principalTutors, highRiskStudents]);

  const principalTutorGroups = useMemo(() => {
    const withHighRisk = allPrincipalTutorGroups.filter((g) => g.students.length > 0);
    if (selectedAlertTutor === 'all') return withHighRisk;
    return withHighRisk.filter((g) => g.tutorId === selectedAlertTutor);
  }, [allPrincipalTutorGroups, selectedAlertTutor]);

  const principalUnnotedTutorsCount = useMemo(
    () =>
      allPrincipalTutorGroups.filter(
        (g) => g.students.length > 0 && !principalTutorNotes[g.tutorId]?.note
      ).length,
    [allPrincipalTutorGroups, principalTutorNotes]
  );

  const tutorUnnotedStudentsCount = useMemo(
    () =>
      highRiskStudents.filter(
        (r) => !acknowledgedAlerts[String(r.student.id)] && !studentAlertNotes[String(r.student.id)]
      ).length,
    [highRiskStudents, acknowledgedAlerts, studentAlertNotes]
  );

  const highRiskCount = useMemo(() => {
    if (user?.role === 'principal') {
      return principalUnnotedTutorsCount;
    }
    if (user?.role === 'student') {
      return studentUnackedNotesCount;
    }
    return tutorUnnotedStudentsCount + tutorInboxNotes.length;
  }, [user?.role, principalUnnotedTutorsCount, studentUnackedNotesCount, tutorUnnotedStudentsCount, tutorInboxNotes.length]);

  // Disappear instantly while open; keep count of unacknowledged alerts when closed
  const displayRiskBadgeCount = showRiskList ? 0 : highRiskCount;

  const [isAlertClassDropdownOpen, setIsAlertClassDropdownOpen] = useState(false);
  const alertClassDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (alertClassDropdownRef.current && !alertClassDropdownRef.current.contains(e.target as Node)) {
        setIsAlertClassDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsAlertClassDropdownOpen(false);
    };

    if (isAlertClassDropdownOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAlertClassDropdownOpen]);

  const alertFilterConfig = useMemo(() => {
    if (user?.role === 'principal') {
      if (allPrincipalTutorGroups.length === 0) return null;
      const selectedGroup = selectedAlertTutor === 'all'
        ? null
        : allPrincipalTutorGroups.find((g) => g.tutorId === selectedAlertTutor);
      return {
        selectedValue: selectedAlertTutor,
        selectedLabel: selectedGroup
          ? `${selectedGroup.tutorName.toUpperCase()} (${selectedGroup.students.length})`
          : `ALL TUTORS (${highRiskStudents.length} high-risk)`,
        allLabel: `ALL TUTORS (${highRiskStudents.length} high-risk)`,
        ariaLabel: 'Filter high-risk students by tutor',
        listboxAriaLabel: 'Filter tutors',
        options: allPrincipalTutorGroups.map((g) => ({
          key: g.tutorId,
          label: `${g.tutorName.toUpperCase()} (${g.students.length})`,
        })),
        onSelect: (value: string) => {
          setSelectedAlertTutor(value);
          setExpandedPrincipalTutorId(value === 'all' ? null : value);
          setIsAlertClassDropdownOpen(false);
        },
      };
    }

    if (user?.role === 'tutor' && tutorClassSections.length > 0) {
      const totalHigh = tutorClassSections.reduce((s, c) => s + c.students.length, 0);
      const match = selectedAlertClass === 'all'
        ? null
        : tutorClassSections.find((c) => c.key === selectedAlertClass);
      return {
        selectedValue: selectedAlertClass,
        selectedLabel: match ? `${match.label} (${match.students.length})` : `ALL CLASSES (${totalHigh} high-risk)`,
        allLabel: `ALL CLASSES (${totalHigh} high-risk)`,
        ariaLabel: 'Filter high-risk students by class',
        listboxAriaLabel: 'Filter classes',
        options: tutorClassSections.map((cls) => ({
          key: cls.key,
          label: `${cls.label} (${cls.students.length})`,
        })),
        onSelect: (value: string) => {
          setSelectedAlertClass(value);
          setIsAlertClassDropdownOpen(false);
        },
      };
    }

    return null;
  }, [user?.role, allPrincipalTutorGroups, selectedAlertTutor, highRiskStudents.length, tutorClassSections, selectedAlertClass]);

  const handleSaveStudentAlertNote = async (row: StudentRiskRow) => {
    const studentId = String(row.student.id);
    const noteText = (studentNoteInputByStudent[studentId] ?? studentAlertNotes[studentId] ?? '').trim();
    if (!noteText) return;

    const existingRiskId = acknowledgedRiskIds[studentId];
    const studentRiskLevel: AcademicRisk['risk_level'] =
      row.riskTier === 'High' ? 'high'
        : (row.riskTier === 'Moderate' || row.riskTier === 'Medium') ? 'moderate'
          : 'low';
    const classLabel = formatStudentClassContext(row.student);
    const tutorName = formatStudentName(user) || user?.full_name || 'Tutor';
    const formattedDetails = formatTutorStudentNote(noteText, classLabel, tutorName);

    setSubmittingAlertKey(`student_${studentId}`);
    try {
      const isLatestAcknowledged = Boolean(studentNoteRecipientAck[studentId]);
      if (existingRiskId && !isLatestAcknowledged) {
        const updatedRisk = await academicService.updateAcademicRisk(existingRiskId, {
          resolved: true,
          details: formattedDetails,
          student_acknowledged: false,
        });
        setRawRiskRecords((prev) =>
          prev.map((r) => (r.id === existingRiskId ? { ...r, ...updatedRisk } : r))
        );
      } else {
        const newRisk = await academicService.createAcademicRisk({
          student: row.student.id,
          risk_level: studentRiskLevel,
          details: formattedDetails,
          resolved: true,
        });
        setAcknowledgedRiskIds((prev) => ({ ...prev, [studentId]: newRisk.id }));
        setRawRiskRecords((prev) => [newRisk, ...prev.filter((r) => r.id !== newRisk.id)]);
      }
      setStudentAlertNotes((prev) => ({ ...prev, [studentId]: noteText }));
      setStudentNoteRecipientAck((prev) => ({ ...prev, [studentId]: false }));
      setAcknowledgedAlerts((prev) => {
        const updated = { ...prev, [studentId]: true };
        try {
          localStorage.setItem(ackStorageKey, JSON.stringify(updated));
        } catch { }
        return updated;
      });
      setEditingStudentNoteId((prev) => (prev === studentId ? null : prev));
      window.dispatchEvent(new CustomEvent('aralert:refresh-risk-alerts'));
      const studentDisplayName = row.student.full_name || 'Student';
      showAlertNoteToast(
        'Note Saved',
        classLabel
          ? `Note to ${studentDisplayName} (${classLabel}) has been saved.`
          : `Note to ${studentDisplayName} has been saved.`
      );
    } catch (error) {
      console.error('Failed to save student risk alert note', error);
      showAlertNoteToast(
        'Save Failed',
        'Could not save the note. Please try again.',
        'error'
      );
    } finally {
      setSubmittingAlertKey(null);
    }
  };

  const handleSavePrincipalTutorNote = async (group: {
    tutorId: string;
    tutorName: string;
    classesHandled: string;
    classesList: string[];
    students: StudentRiskRow[];
  }) => {
    const tutorId = String(group.tutorId);
    const noteText = (tutorNoteInputByTutor[tutorId] ?? principalTutorNotes[tutorId]?.note ?? '').trim();
    if (!noteText) return;

    const existingEntry = principalTutorNotes[tutorId];
    const targetClassLabel =
      (tutorNoteClassByTutor[tutorId] ?? existingEntry?.classLabel ?? group.classesHandled ?? '').trim();
    const anchorStudentId = existingEntry?.studentId || String(group.students[0]?.student?.id || '');
    const principalFormalName = formatStudentName(user) || user?.full_name || '';
    const formattedDetails = formatPrincipalTutorNote(tutorId, noteText, targetClassLabel, principalFormalName);

    setSubmittingAlertKey(`tutor_${tutorId}`);
    try {
      const isLatestAcknowledged = Boolean(existingEntry?.acknowledgedByTutor);
      let savedRiskId = existingEntry?.riskId;
      if (savedRiskId && !isLatestAcknowledged) {
        const updatedRisk = await academicService.updateAcademicRisk(savedRiskId, {
          resolved: true,
          details: formattedDetails,
          student_acknowledged: false,
        });
        setRawRiskRecords((prev) =>
          prev.map((r) => (r.id === savedRiskId ? { ...r, ...updatedRisk } : r))
        );
      } else if (anchorStudentId) {
        const newRisk = await academicService.createAcademicRisk({
          student: anchorStudentId,
          risk_level: 'high',
          details: formattedDetails,
          resolved: true,
        });
        savedRiskId = newRisk.id;
        setRawRiskRecords((prev) => [newRisk, ...prev.filter((r) => r.id !== newRisk.id)]);
      }

      setPrincipalTutorNotes((prev) => {
        const updated = {
          ...prev,
          [tutorId]: {
            riskId: savedRiskId,
            note: noteText,
            classLabel: targetClassLabel || undefined,
            studentId: anchorStudentId || undefined,
            acknowledgedByTutor: false,
          },
        };
        try {
          localStorage.setItem(principalTutorNoteStorageKey, JSON.stringify(updated));
        } catch { }
        return updated;
      });
      setEditingTutorNoteId((prev) => (prev === tutorId ? null : prev));
      window.dispatchEvent(new CustomEvent('aralert:refresh-risk-alerts'));
      showAlertNoteToast(
        'Note Saved',
        targetClassLabel
          ? `Note to ${group.tutorName} (${targetClassLabel}) has been saved.`
          : `Note to ${group.tutorName} has been saved.`
      );
    } catch (error) {
      console.error('Failed to save principal tutor note', error);
      showAlertNoteToast(
        'Save Failed',
        'Could not save the note. Please try again.',
        'error'
      );
    } finally {
      setSubmittingAlertKey(null);
    }
  };

  const handleCancelStudentAlertNote = async (row: StudentRiskRow) => {
    const studentId = String(row.student.id);
    const existingRiskId = acknowledgedRiskIds[studentId];
    if (!existingRiskId) return;

    setSubmittingAlertKey(`student_cancel_${studentId}`);
    try {
      await academicService.deleteAcademicRisk(existingRiskId);
      setRawRiskRecords((prev) => prev.filter((r) => r.id !== existingRiskId));
      setConfirmCancelStudentNoteId(null);
      setEditingStudentNoteId((prev) => (prev === studentId ? null : prev));
      setStudentNoteInputByStudent((prev) => ({ ...prev, [studentId]: '' }));
      window.dispatchEvent(new CustomEvent('aralert:refresh-risk-alerts'));
      await fetchRiskStudents();
      showAlertNoteToast('Note Cancelled', 'The pending note has been cancelled.');
    } catch (error) {
      console.error('Failed to cancel student risk alert note', error);
      showAlertNoteToast('Cancel Failed', 'Could not cancel the note. Please try again.', 'error');
    } finally {
      setSubmittingAlertKey(null);
    }
  };

  const handleCancelPrincipalTutorNote = async (tutorId: string) => {
    const existingEntry = principalTutorNotes[tutorId];
    if (!existingEntry?.riskId) return;

    setSubmittingAlertKey(`tutor_cancel_${tutorId}`);
    try {
      await academicService.deleteAcademicRisk(existingEntry.riskId);
      setRawRiskRecords((prev) => prev.filter((r) => r.id !== existingEntry.riskId));
      setConfirmCancelTutorNoteId(null);
      setEditingTutorNoteId((prev) => (prev === tutorId ? null : prev));
      setTutorNoteInputByTutor((prev) => ({ ...prev, [tutorId]: '' }));
      window.dispatchEvent(new CustomEvent('aralert:refresh-risk-alerts'));
      await fetchRiskStudents();
      showAlertNoteToast('Note Cancelled', 'The pending note has been cancelled.');
    } catch (error) {
      console.error('Failed to cancel principal tutor note', error);
      showAlertNoteToast('Cancel Failed', 'Could not cancel the note. Please try again.', 'error');
    } finally {
      setSubmittingAlertKey(null);
    }
  };

  const handleAcknowledgeStudentRiskNote = async (riskId: number) => {
    setAcknowledgingRiskId(riskId);
    try {
      const updated = await academicService.updateAcademicRisk(riskId, { student_acknowledged: true });
      const ackAt = updated?.acknowledged_at || new Date().toISOString();
      setRawRiskRecords((prev) =>
        prev.map((r) =>
          r.id === riskId
            ? { ...r, ...updated, student_acknowledged: true, acknowledged_at: ackAt }
            : r
        )
      );
      window.dispatchEvent(new CustomEvent('aralert:refresh-risk-alerts'));
      showAlertNoteToast(
        'Note Acknowledged',
        user?.role === 'tutor'
          ? 'Principal advisory note has been marked as acknowledged.'
          : 'Your tutor note has been marked as acknowledged.'
      );
    } catch (error) {
      console.error('Failed to acknowledge note', error);
      showAlertNoteToast(
        'Action Failed',
        'Could not acknowledge the note. Please try again.',
        'error'
      );
    } finally {
      setAcknowledgingRiskId(null);
    }
  };

  const fetchEditRequests = async () => {
    if (!user) return;
    try {
      setIsLoadingEditRequests(true);
      if (user.role === 'admin' || user.is_superuser) {
        const data = await userService.getStudentEditRequests({ status: 'pending' });
        setPendingEditRequestsCount(data.pending_count ?? data.results.length);
        setMyEditRequests(data.results || []);
      } else {
        const data = await userService.getStudentEditRequests();
        const results = data.results || [];
        setMyEditRequests(results);
        setPendingEditRequestsCount(results.filter((r) => r.status === 'pending').length);
      }
    } catch (err) {
      console.error('Failed to load student edit requests', err);
    } finally {
      setIsLoadingEditRequests(false);
    }
  };

  const fetchTickets = useCallback(async () => {
    if (!user || user.role === 'admin') return;
    try {
      const data = await ticketService.getTickets();
      setMyTickets(data.results || []);
      setPendingTicketsCount(data.pending_count || 0);
    } catch (err) {
      console.error('Failed to load tickets', err);
    }
  }, [user]);

  const fetchAnnouncements = useCallback(async () => {
    if (!user) return;
    try {
      const data = await announcementService.getAnnouncements();
      setSystemAnnouncements(data.results || []);
    } catch (err) {
      console.error('Failed to load system announcements', err);
    }
  }, [user]);

  const handleDismissTicket = async (ticketId: string) => {
    try {
      await ticketService.dismissTicketForUser(ticketId);
      await fetchTickets();
    } catch (err) {
      console.error('Failed to dismiss ticket', err);
    }
  };

  const handleClearResolvedTickets = async () => {
    const resolvedOrDismissed = myTickets.filter(
      (t) => t.status === 'RESOLVED' || t.status === 'DISMISSED'
    );
    if (resolvedOrDismissed.length === 0) return;
    setIsClearingResolved(true);
    try {
      await Promise.all(
        resolvedOrDismissed.map((t) => ticketService.dismissTicketForUser(t.ticket_id))
      );
      await fetchTickets();
    } catch (err) {
      console.error('Failed to clear resolved tickets', err);
    } finally {
      setIsClearingResolved(false);
    }
  };

  const renderSystemAnnouncementCard = (a: SystemAnnouncementItem) => {
    const isMaintenance = a.announcement_type === 'MAINTENANCE';
    const isUpdate = a.announcement_type === 'UPDATE';

    const cardBg = isMaintenance
      ? 'rgba(245, 158, 11, 0.05)'
      : isUpdate
        ? 'rgba(34, 197, 94, 0.05)'
        : 'rgba(0, 82, 183, 0.05)';

    const cardBorder = isMaintenance
      ? 'rgba(245, 158, 11, 0.3)'
      : isUpdate
        ? 'rgba(34, 197, 94, 0.3)'
        : 'rgba(0, 82, 183, 0.25)';

    const badgeColor = isMaintenance ? '#D97706' : isUpdate ? '#16A34A' : '#0052B7';
    const badgeBg = isMaintenance ? 'rgba(245, 158, 11, 0.15)' : isUpdate ? 'rgba(34, 197, 94, 0.15)' : 'rgba(0, 82, 183, 0.12)';

    return (
      <div
        key={`ann-${a.id}`}
        style={{
          background: cardBg,
          border: `1px solid ${cardBorder}`,
          borderRadius: '10px',
          padding: '0.75rem 0.85rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.35rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.5rem' }}>
          <div>
            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {a.title}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '3px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', background: badgeBg, color: badgeColor, fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                {a.announcement_type_display}
              </span>
            </div>
          </div>
          <span style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
            {new Date(a.created_at).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </span>
        </div>

        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', background: 'var(--surface-muted)', borderRadius: '6px', padding: '6px 8px', lineHeight: 1.4, whiteSpace: 'pre-wrap' }}>
          {a.message}
        </div>
      </div>
    );
  };

  const renderTicketNotificationCard = (t: SupportTicketItem) => {
    const isPending = t.status === 'UNDER_REVIEW';
    const isInProgress = t.status === 'IN_PROGRESS';
    const isResolved = t.status === 'RESOLVED';
    const isDismissed = t.status === 'DISMISSED';

    const cardBg = isPending
      ? 'rgba(100, 116, 139, 0.05)'
      : isInProgress
        ? 'rgba(245, 158, 11, 0.05)'
        : isResolved
          ? 'rgba(34, 197, 94, 0.05)'
          : 'rgba(100, 116, 139, 0.05)';

    const cardBorder = isPending
      ? 'rgba(100, 116, 139, 0.25)'
      : isInProgress
        ? 'rgba(245, 158, 11, 0.3)'
        : isResolved
          ? 'rgba(34, 197, 94, 0.3)'
          : 'rgba(100, 116, 139, 0.3)';

    return (
      <div
        key={`tkt-${t.id}`}
        style={{
          background: cardBg,
          border: `1px solid ${cardBorder}`,
          borderRadius: '10px',
          padding: '0.75rem 0.85rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.35rem',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
            <p style={{ margin: 0, fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'monospace', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Ticket #{t.ticket_id}
            </p>
            <div style={{ flexShrink: 0 }}>
              {isPending && (
                <span style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(100, 116, 139, 0.12)', color: '#475569', fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                  Under Review
                </span>
              )}
              {isInProgress && (
                <span style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(245, 158, 11, 0.15)', color: '#D97706', fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                  In Progress
                </span>
              )}
              {isResolved && (
                <span style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(34, 197, 94, 0.15)', color: '#16A34A', fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                  Resolved
                </span>
              )}
              {isDismissed && (
                <span style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(100, 116, 139, 0.15)', color: '#64748B', fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                  Closed
                </span>
              )}
            </div>
          </div>
          <span style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
            {new Date(t.created_at).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })} • {new Date(t.created_at).toLocaleTimeString(undefined, {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>

        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', background: 'var(--surface-muted)', borderRadius: '6px', padding: '6px 8px', lineHeight: 1.4, whiteSpace: 'pre-wrap' }}>
          {t.description}
        </div>

        {isPending && (
          <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--text-muted)' }}>
            Your problem report has been logged and is pending review by the Super Admin team.
          </p>
        )}

        {isInProgress && (
          <p style={{ margin: 0, fontSize: '0.7rem', color: '#D97706', fontWeight: 600 }}>
            A Super Admin is actively investigating this report.{t.claimed_by_name ? ` (Handled by: ${t.claimed_by_name})` : ''}
          </p>
        )}

        {isResolved && (
          <div style={{ fontSize: '0.72rem', color: '#166534', background: 'rgba(34, 197, 94, 0.1)', padding: '6px 8px', borderRadius: '6px' }}>
            <strong>Super Admin Response:</strong> {t.admin_reply}{t.resolved_by_name ? ` — by ${t.resolved_by_name}` : ''}
          </div>
        )}

        {isDismissed && (
          <div style={{ fontSize: '0.72rem', color: '#475569', background: 'rgba(100, 116, 139, 0.1)', padding: '6px 8px', borderRadius: '6px' }}>
            <strong>Admin Note:</strong> {t.admin_reply}
          </div>
        )}

        {(isResolved || isDismissed) && (
          <button
            type="button"
            onClick={() => handleDismissTicket(t.ticket_id)}
            className="text-[10px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 self-end mt-0.5 cursor-pointer"
          >
            Dismiss
          </button>
        )}
      </div>
    );
  };

  const renderRiskNoteNotificationCard = (
    item: RiskNoteNotificationItem,
    allowStudentAcknowledge: boolean
  ) => {
    const isSent = item.direction === 'sent';
    const canAck = item.canAcknowledge ?? allowStudentAcknowledge;
    const isAcknowledging = acknowledgingRiskId === item.id;

    return (
      <div
        key={`risk-note-${item.id}`}
        className="shrink-0 min-w-0 max-w-full rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] p-3.5 space-y-2.5 shadow-2xs"
      >
        <div className="space-y-1">
          <div className="flex items-start justify-between gap-2">
            <p className="m-0 font-bold text-[11px] leading-snug text-slate-900 dark:text-white break-words min-w-0 flex-1">
              {item.targetLabel ? `${item.authorLabel} ${item.targetLabel}` : item.authorLabel}
            </p>
            <div className="shrink-0 flex items-center gap-1">
              {item.student_acknowledged ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60">
                  Acknowledged
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60">
                  {isSent ? 'Sent' : 'Unacknowledged'}
                </span>
              )}
            </div>
          </div>

          {(item.classLabel || item.tutorLabel) && (
            <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {item.classLabel && (
                <span className="truncate">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Class:</span> {item.classLabel}
                </span>
              )}
              {item.tutorLabel && (
                <span className="truncate">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Tutor:</span> {item.tutorLabel}
                </span>
              )}
            </div>
          )}

          {(item.created_at || (item.student_acknowledged && item.acknowledged_at)) && (
            <div className="space-y-0.5">
              {item.created_at && (
                <p className="m-0 text-[10.5px] font-medium text-slate-400 dark:text-slate-500">
                  Sent{' '}
                  {new Date(item.created_at).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}{' '}
                  •{' '}
                  {new Date(item.created_at).toLocaleTimeString(undefined, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              )}
              {item.student_acknowledged && item.acknowledged_at && (
                <p className="m-0 text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400">
                  Acknowledged{' '}
                  {new Date(item.acknowledged_at).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}{' '}
                  •{' '}
                  {new Date(item.acknowledged_at).toLocaleTimeString(undefined, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-100 dark:border-neutral-800 bg-slate-50/70 dark:bg-[#121212] px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
          {item.note}
        </div>

        {canAck && !item.student_acknowledged && (
          <div className="pt-1 border-t border-slate-100 dark:border-neutral-800">
            <button
              type="button"
              disabled={isAcknowledging}
              onClick={() => handleAcknowledgeStudentRiskNote(item.id)}
              className="w-full py-1.5 px-3 rounded-lg text-xs font-bold text-white bg-[var(--brand)] hover:bg-[var(--brand-dark)] transition-colors cursor-pointer disabled:opacity-50 shadow-2xs"
            >
              {isAcknowledging ? 'Acknowledging...' : 'Acknowledge Note'}
            </button>
          </div>
        )}
      </div>
    );
  };

  // Sync active ARAL Program Configuration and auto-refresh high risk student alerts
  useEffect(() => {
    if (!user) return;
    academicService.getCurrentSchoolYear().then(() => {
      fetchRiskStudents();
    }).catch(() => {
      fetchRiskStudents();
    });
    const handleConfigChange = () => {
      fetchRiskStudents();
    };
    window.addEventListener('aralert:weights-changed', handleConfigChange);
    window.addEventListener('system_semester_changed', handleConfigChange);
    if (user?.role === 'tutor' || user?.role === 'principal' || user?.role === 'student') {
      const interval = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          fetchRiskStudents();
        }
      }, 60000);
      const handleCustomRefresh = () => {
        fetchRiskStudents();
      };
      window.addEventListener('aralert:refresh-risk-alerts', handleCustomRefresh);
      return () => {
        clearInterval(interval);
        window.removeEventListener('aralert:refresh-risk-alerts', handleCustomRefresh);
        window.removeEventListener('aralert:weights-changed', handleConfigChange);
        window.removeEventListener('system_semester_changed', handleConfigChange);
      };
    }
    return () => {
      window.removeEventListener('aralert:weights-changed', handleConfigChange);
      window.removeEventListener('system_semester_changed', handleConfigChange);
    };
  }, [user?.id, user?.role]);

  useEffect(() => { if (!showRiskList) return; fetchRiskStudents(); }, [showRiskList]);

  useEffect(() => {
    fetchEditRequests();
    fetchTickets();
    fetchAnnouncements();
  }, [user, location.pathname, fetchTickets, fetchAnnouncements]);

  useEffect(() => {
    const handleRefreshTickets = () => {
      fetchTickets();
    };
    window.addEventListener('aralert:refresh-tickets', handleRefreshTickets);
    return () => window.removeEventListener('aralert:refresh-tickets', handleRefreshTickets);
  }, [fetchTickets]);

  useEffect(() => {
    if (showTutorNotifications || showStudentEditRequests || showEditRequestsModal) {
      fetchEditRequests();
      fetchTickets();
      fetchAnnouncements();
    }
  }, [showTutorNotifications, showStudentEditRequests, showEditRequestsModal, fetchTickets, fetchAnnouncements]);
  useEffect(() => {
    setProfileMenuOpen(false);
    setIsMobileDrawerOpen(false);
    setShowRiskList(false);
    setShowTutorNotifications(false);
    setShowStudentEditRequests(false);
    setShowEditRequestsModal(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);


  const NavSectionHeader: React.FC<{ label: string; collapsed?: boolean; isFirst?: boolean }> = ({
    label,
    collapsed = false,
    isFirst = false,
  }) => {
    if (collapsed) return null;
    return (
      <div
        className={`sidebar-section-label ${isFirst ? '!mt-0 !pt-1' : '!mt-2.5 !pt-1'} !pb-1 select-none`}
      >
        {label}
      </div>
    );
  };

  const renderNavItems = (collapsed: boolean = false, onItemClick?: () => void) => {
    const handleOtherNavClick = () => {
      setIsUserMgmtOpen(false);
      setIsTutorAttendanceOpen(false);
      setIsTutorScoresOpen(false);
      setIsTutorAnalyticsOpen(false);
      onItemClick?.();
    };
    return (
      <>
        {/* SuperAdmin nav */}
        {user?.is_superuser && (
          <>
            <NavSectionHeader label="Operations" collapsed={collapsed} isFirst />
            <Link to="/superadmin" onClick={handleOtherNavClick} className={navLinkClass(isActive('/superadmin'), collapsed)} title="Dashboard">
              <AssetSidebarIcon
                darkSrc={dashboardDarkDefault}
                darkActiveSrc={dashboardDarkActive}
                lightSrc={dashboardLightDefault}
                lightActiveSrc={dashboardLightActive}
                active={isActive('/superadmin')}
                alt="Dashboard"
                size={18}
                theme={theme}
              />
              {!collapsed && <span className="truncate">Dashboard</span>}
            </Link>
            {collapsed ? (
              <Link
                to="/superadmin/students"
                onClick={onItemClick}
                className={navLinkClass(
                  isActivePrefix('/superadmin/users') ||
                  isActivePrefix('/superadmin/students') ||
                  isActivePrefix('/superadmin/tutors') ||
                  isActivePrefix('/superadmin/principals') ||
                  isActivePrefix('/superadmin/admins') ||
                  isActivePrefix('/superadmin/superadmins'),
                  collapsed
                )}
                title="User Management"
              >
                <AssetSidebarIcon
                  darkSrc={studentsDarkDefault}
                  darkActiveSrc={studentsDarkActive}
                  lightSrc={studentsLightDefault}
                  lightActiveSrc={studentsLightActive}
                  active={
                    isActivePrefix('/superadmin/users') ||
                    isActivePrefix('/superadmin/students') ||
                    isActivePrefix('/superadmin/tutors') ||
                    isActivePrefix('/superadmin/principals') ||
                    isActivePrefix('/superadmin/admins') ||
                    isActivePrefix('/superadmin/superadmins')
                  }
                  alt="User Management"
                  size={18}
                  theme={theme}
                />
              </Link>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => setIsUserMgmtOpen((prev) => !prev)}
                  className={`${navLinkClass(
                    isActivePrefix('/superadmin/users') ||
                    isActivePrefix('/superadmin/students') ||
                    isActivePrefix('/superadmin/tutors') ||
                    isActivePrefix('/superadmin/principals') ||
                    isActivePrefix('/superadmin/admins') ||
                    isActivePrefix('/superadmin/superadmins'),
                    false
                  )} w-full cursor-pointer`}
                  aria-expanded={isUserMgmtOpen}
                  title="User Management"
                >
                  <AssetSidebarIcon
                    darkSrc={studentsDarkDefault}
                    darkActiveSrc={studentsDarkActive}
                    lightSrc={studentsLightDefault}
                    lightActiveSrc={studentsLightActive}
                    active={
                      isActivePrefix('/superadmin/users') ||
                      isActivePrefix('/superadmin/students') ||
                      isActivePrefix('/superadmin/tutors') ||
                      isActivePrefix('/superadmin/principals') ||
                      isActivePrefix('/superadmin/admins') ||
                      isActivePrefix('/superadmin/superadmins')
                    }
                    alt="User Management"
                    size={18}
                    theme={theme}
                  />
                  <span className="truncate">User Management</span>
                </button>
                <div
                  aria-hidden={!isUserMgmtOpen}
                  className={`grid transition-[grid-template-rows,margin,opacity] duration-300 ease-out ${
                    isUserMgmtOpen
                      ? 'grid-rows-[1fr] mt-1 opacity-100'
                      : 'grid-rows-[0fr] mt-0 opacity-0 pointer-events-none'
                  }`}
                  style={{
                    transitionDelay: isUserMgmtOpen ? '0ms' : '140ms',
                  }}
                >
                  <div className="overflow-hidden">
                    <div className="ml-4 pl-3 py-0.5 space-y-1 border-l border-gray-200 dark:border-[#222222]">
                      {[
                        {
                          label: 'Students',
                          to: '/superadmin/students',
                          active: isActivePrefix('/superadmin/students') || isActive('/superadmin/users'),
                        },
                        { label: 'Tutors', to: '/superadmin/tutors', active: isActivePrefix('/superadmin/tutors') },
                        { label: 'Principals', to: '/superadmin/principals', active: isActivePrefix('/superadmin/principals') },
                        { label: 'Admins', to: '/superadmin/admins', active: isActivePrefix('/superadmin/admins') },
                        { label: 'Super Admins', to: '/superadmin/superadmins', active: isActivePrefix('/superadmin/superadmins') },
                        { label: 'Archived Users', to: '/superadmin/users/archived', active: isActivePrefix('/superadmin/users/archived') },
                      ].map((sub, idx, arr) => (
                        <Link
                          key={sub.to}
                          to={sub.to}
                          onClick={onItemClick}
                          tabIndex={isUserMgmtOpen ? 0 : -1}
                          style={{
                            transitionDelay: isUserMgmtOpen
                              ? `${idx * 45}ms`
                              : `${(arr.length - 1 - idx) * 35}ms`,
                          }}
                          className={`sidebar-item ${sub.active ? 'active' : ''} !py-1.5 !px-3 !text-xs truncate transform ${
                            isUserMgmtOpen
                              ? 'opacity-100 translate-y-0 scale-100'
                              : 'opacity-0 -translate-y-1.5 scale-[0.97]'
                          }`}
                        >
                          {sub.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
            <Link
              to="/superadmin/evaluations"
              onClick={handleOtherNavClick}
              className={navLinkClass(isActivePrefix('/superadmin/evaluations') || isActivePrefix('/admin/evaluations'), collapsed)}
              title="Assessment"
            >
              <AssessmentNavIcon active={isActivePrefix('/superadmin/evaluations') || isActivePrefix('/admin/evaluations')} theme={theme} />
              {!collapsed && <span className="truncate">Assessment</span>}
            </Link>

            <NavSectionHeader label="Records & Audit" collapsed={collapsed} />
            <Link
              to="/superadmin/archive"
              onClick={handleOtherNavClick}
              className={navLinkClass(isActivePrefix('/superadmin/archive'), collapsed)}
              title="Archive"
            >
              <ArchiveNavIcon active={isActivePrefix('/superadmin/archive')} theme={theme} />
              {!collapsed && <span className="truncate">Archive</span>}
            </Link>
            <Link
              to="/superadmin/audit-logs"
              onClick={handleOtherNavClick}
              className={navLinkClass(isActivePrefix('/superadmin/audit-logs'), collapsed)}
              title="Audit Log"
            >
              <AuditLogNavIcon active={isActivePrefix('/superadmin/audit-logs')} theme={theme} />
              {!collapsed && <span className="truncate">Audit Log</span>}
            </Link>

            <NavSectionHeader label="Support" collapsed={collapsed} />
            <Link
              to="/superadmin/tickets"
              onClick={handleOtherNavClick}
              className={navLinkClass(isActivePrefix('/superadmin/tickets'), collapsed)}
              title="Tickets"
            >
              <TicketsNavIcon active={isActivePrefix('/superadmin/tickets')} theme={theme} />
              {!collapsed && (
                <span className="flex-1 flex items-center justify-between gap-2 min-w-0">
                  <span className="truncate">Tickets</span>
                  {pendingTicketsCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none bg-amber-500 text-white shrink-0">
                      {pendingTicketsCount > 99 ? '99+' : pendingTicketsCount}
                    </span>
                  )}
                </span>
              )}
            </Link>

            <NavSectionHeader label="System" collapsed={collapsed} />
            <Link
              to="/superadmin/settings"
              onClick={handleOtherNavClick}
              className={navLinkClass(isActivePrefix('/superadmin/settings'), collapsed)}
              title="Settings"
            >
              <SettingsNavIcon active={isActivePrefix('/superadmin/settings')} theme={theme} />
              {!collapsed && <span className="truncate">Settings</span>}
            </Link>
          </>
        )}

        {/* Admin nav */}
        {user?.role === 'admin' && (
          <>
            <NavSectionHeader label="Operations" collapsed={collapsed} isFirst />
            <Link to="/admin" onClick={handleOtherNavClick} className={navLinkClass(isActive('/admin'), collapsed)} title="Dashboard">
              <AssetSidebarIcon
                darkSrc={dashboardDarkDefault}
                darkActiveSrc={dashboardDarkActive}
                lightSrc={dashboardLightDefault}
                lightActiveSrc={dashboardLightActive}
                active={isActive('/admin')}
                alt="Dashboard"
                size={18}
                theme={theme}
              />
              {!collapsed && <span className="truncate">Dashboard</span>}
            </Link>
            {collapsed ? (
              <Link
                to="/admin/students"
                onClick={onItemClick}
                className={navLinkClass(
                  isActivePrefix('/admin/students') ||
                  isActivePrefix('/admin/tutors') ||
                  isActivePrefix('/admin/principals') ||
                  isActivePrefix('/admin/users'),
                  collapsed
                )}
                title="User Management"
              >
                <AssetSidebarIcon
                  darkSrc={studentsDarkDefault}
                  darkActiveSrc={studentsDarkActive}
                  lightSrc={studentsLightDefault}
                  lightActiveSrc={studentsLightActive}
                  active={
                    isActivePrefix('/admin/students') ||
                    isActivePrefix('/admin/tutors') ||
                    isActivePrefix('/admin/principals') ||
                    isActivePrefix('/admin/users')
                  }
                  alt="User Management"
                  size={18}
                  theme={theme}
                />
              </Link>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => setIsUserMgmtOpen((prev) => !prev)}
                  className={`${navLinkClass(
                    isActivePrefix('/admin/students') ||
                    isActivePrefix('/admin/tutors') ||
                    isActivePrefix('/admin/principals') ||
                    isActivePrefix('/admin/users'),
                    false
                  )} w-full cursor-pointer`}
                  aria-expanded={isUserMgmtOpen}
                  title="User Management"
                >
                  <AssetSidebarIcon
                    darkSrc={studentsDarkDefault}
                    darkActiveSrc={studentsDarkActive}
                    lightSrc={studentsLightDefault}
                    lightActiveSrc={studentsLightActive}
                    active={
                      isActivePrefix('/admin/students') ||
                      isActivePrefix('/admin/tutors') ||
                      isActivePrefix('/admin/principals') ||
                      isActivePrefix('/admin/users')
                    }
                    alt="User Management"
                    size={18}
                    theme={theme}
                  />
                  <span className="truncate">User Management</span>
                </button>
                <div
                  aria-hidden={!isUserMgmtOpen}
                  className={`grid transition-[grid-template-rows,margin,opacity] duration-300 ease-out ${
                    isUserMgmtOpen
                      ? 'grid-rows-[1fr] mt-1 opacity-100'
                      : 'grid-rows-[0fr] mt-0 opacity-0 pointer-events-none'
                  }`}
                  style={{
                    transitionDelay: isUserMgmtOpen ? '0ms' : '90ms',
                  }}
                >
                  <div className="overflow-hidden">
                    <div className="ml-4 pl-3 py-0.5 space-y-1 border-l border-gray-200 dark:border-[#222222]">
                      {[
                        {
                          label: 'Students',
                          to: '/admin/students',
                          active: isActivePrefix('/admin/students') || isActive('/admin/users'),
                        },
                        { label: 'Tutors', to: '/admin/tutors', active: isActivePrefix('/admin/tutors') },
                        { label: 'Principals', to: '/admin/principals', active: isActivePrefix('/admin/principals') },
                        { label: 'Archived Users', to: '/admin/users/archived', active: isActivePrefix('/admin/users/archived') },
                      ].map((sub, idx, arr) => (
                        <Link
                          key={sub.to}
                          to={sub.to}
                          onClick={onItemClick}
                          tabIndex={isUserMgmtOpen ? 0 : -1}
                          style={{
                            transitionDelay: isUserMgmtOpen
                              ? `${idx * 45}ms`
                              : `${(arr.length - 1 - idx) * 35}ms`,
                          }}
                          className={`sidebar-item ${sub.active ? 'active' : ''} !py-1.5 !px-3 !text-xs truncate transform ${
                            isUserMgmtOpen
                              ? 'opacity-100 translate-y-0 scale-100'
                              : 'opacity-0 -translate-y-1.5 scale-[0.97]'
                          }`}
                        >
                          {sub.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
            <Link
              to="/admin/evaluations"
              onClick={handleOtherNavClick}
              className={navLinkClass(isActivePrefix('/admin/evaluations') || isActivePrefix('/superadmin/evaluations'), collapsed)}
              title="Assessment"
            >
              <AssessmentNavIcon active={isActivePrefix('/admin/evaluations') || isActivePrefix('/superadmin/evaluations')} theme={theme} />
              {!collapsed && <span className="truncate">Assessment</span>}
            </Link>

            <NavSectionHeader label="Records & Audit" collapsed={collapsed} />
            <Link
              to="/admin/archive"
              onClick={handleOtherNavClick}
              className={navLinkClass(isActivePrefix('/admin/archive'), collapsed)}
              title="Archive"
            >
              <ArchiveNavIcon active={isActivePrefix('/admin/archive')} theme={theme} />
              {!collapsed && <span className="truncate">Archive</span>}
            </Link>
            <Link
              to="/admin/audit-logs"
              onClick={handleOtherNavClick}
              className={navLinkClass(isActivePrefix('/admin/audit-logs'), collapsed)}
              title="Audit Log"
            >
              <AuditLogNavIcon active={isActivePrefix('/admin/audit-logs')} theme={theme} />
              {!collapsed && <span className="truncate">Audit Log</span>}
            </Link>

            <NavSectionHeader label="System" collapsed={collapsed} />
            <Link
              to="/admin/settings"
              onClick={handleOtherNavClick}
              className={navLinkClass(isActivePrefix('/admin/settings'), collapsed)}
              title="Settings"
            >
              <SettingsNavIcon active={isActivePrefix('/admin/settings')} theme={theme} />
              {!collapsed && <span className="truncate">Settings</span>}
            </Link>
          </>
        )}

        {/* Tutor nav */}
        {user?.role === 'tutor' && (
          <>
            <NavSectionHeader label="Classroom" collapsed={collapsed} isFirst />
            <Link to="/tutor" onClick={handleOtherNavClick} className={navLinkClass(isActive('/tutor'), collapsed)} title="Dashboard">
              <AssetSidebarIcon
                darkSrc={dashboardDarkDefault}
                darkActiveSrc={dashboardDarkActive}
                lightSrc={dashboardLightDefault}
                lightActiveSrc={dashboardLightActive}
                active={isActive('/tutor')}
                alt="Dashboard"
                size={18}
                theme={theme}
              />
              {!collapsed && <span className="truncate">Dashboard</span>}
            </Link>

            {collapsed ? (
              <Link
                to="/tutor/attendance/generate"
                onClick={onItemClick}
                className={navLinkClass(isTutorAttendanceRoute, collapsed)}
                title="QR Attendance"
              >
                <AssetSidebarIcon
                  darkSrc={qrDarkDefault}
                  darkActiveSrc={qrDarkActive}
                  lightSrc={qrLightDefault}
                  lightActiveSrc={qrLightActive}
                  active={isTutorAttendanceRoute}
                  alt="QR Attendance"
                  size={18}
                  theme={theme}
                />
              </Link>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setIsTutorAttendanceOpen((prev) => !prev);
                    setIsTutorScoresOpen(false);
                    setIsTutorAnalyticsOpen(false);
                  }}
                  className={`${navLinkClass(isTutorAttendanceRoute, false)} w-full cursor-pointer`}
                  aria-expanded={isTutorAttendanceOpen}
                  title="QR Attendance"
                >
                  <AssetSidebarIcon
                    darkSrc={qrDarkDefault}
                    darkActiveSrc={qrDarkActive}
                    lightSrc={qrLightDefault}
                    lightActiveSrc={qrLightActive}
                    active={isTutorAttendanceRoute}
                    alt="QR Attendance"
                    size={18}
                    theme={theme}
                  />
                  <span className="truncate">QR Attendance</span>
                </button>
                <div
                  aria-hidden={!isTutorAttendanceOpen}
                  className={`grid transition-[grid-template-rows,margin,opacity] duration-300 ease-out ${
                    isTutorAttendanceOpen
                      ? 'grid-rows-[1fr] mt-1 opacity-100'
                      : 'grid-rows-[0fr] mt-0 opacity-0 pointer-events-none'
                  }`}
                  style={{
                    transitionDelay: isTutorAttendanceOpen ? '0ms' : '105ms',
                  }}
                >
                  <div className="overflow-hidden">
                    <div className="ml-4 pl-3 py-0.5 space-y-1 border-l border-gray-200 dark:border-[#222222]">
                      {[
                        {
                          label: 'QR Session',
                          to: '/tutor/attendance/generate',
                          active: isActive('/tutor/attendance') || isActive('/tutor/attendance/generate'),
                        },
                        {
                          label: 'Manual Session',
                          to: '/tutor/attendance/manual',
                          active: isActive('/tutor/attendance/manual'),
                        },
                        {
                          label: 'Attendance History',
                          to: '/tutor/attendance/history',
                          active: isActive('/tutor/attendance/history'),
                        },
                      ].map((sub, idx, arr) => (
                        <Link
                          key={sub.to}
                          to={sub.to}
                          onClick={onItemClick}
                          tabIndex={isTutorAttendanceOpen ? 0 : -1}
                          style={{
                            transitionDelay: isTutorAttendanceOpen
                              ? `${idx * 45}ms`
                              : `${(arr.length - 1 - idx) * 35}ms`,
                          }}
                          className={`sidebar-item ${sub.active ? 'active' : ''} !py-1.5 !px-3 !text-xs truncate transform ${
                            isTutorAttendanceOpen
                              ? 'opacity-100 translate-y-0 scale-100'
                              : 'opacity-0 -translate-y-1.5 scale-[0.97]'
                          }`}
                        >
                          {sub.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {collapsed ? (
              <Link
                to="/tutor/scores/entry"
                onClick={onItemClick}
                className={navLinkClass(isTutorScoresRoute, collapsed)}
                title="Score"
              >
                <AssetSidebarIcon
                  darkSrc={scoreDarkDefault}
                  darkActiveSrc={scoreDarkActive}
                  lightSrc={scoreLightDefault}
                  lightActiveSrc={scoreLightActive}
                  active={isTutorScoresRoute}
                  alt="Score"
                  size={18}
                  theme={theme}
                />
              </Link>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setIsTutorScoresOpen((prev) => !prev);
                    setIsTutorAttendanceOpen(false);
                    setIsTutorAnalyticsOpen(false);
                  }}
                  className={`${navLinkClass(isTutorScoresRoute, false)} w-full cursor-pointer`}
                  aria-expanded={isTutorScoresOpen}
                  title="Score"
                >
                  <AssetSidebarIcon
                    darkSrc={scoreDarkDefault}
                    darkActiveSrc={scoreDarkActive}
                    lightSrc={scoreLightDefault}
                    lightActiveSrc={scoreLightActive}
                    active={isTutorScoresRoute}
                    alt="Score"
                    size={18}
                    theme={theme}
                  />
                  <span className="truncate">Score</span>
                </button>
                <div
                  aria-hidden={!isTutorScoresOpen}
                  className={`grid transition-[grid-template-rows,margin,opacity] duration-300 ease-out ${
                    isTutorScoresOpen
                      ? 'grid-rows-[1fr] mt-1 opacity-100'
                      : 'grid-rows-[0fr] mt-0 opacity-0 pointer-events-none'
                  }`}
                  style={{
                    transitionDelay: isTutorScoresOpen ? '0ms' : '70ms',
                  }}
                >
                  <div className="overflow-hidden">
                    <div className="ml-4 pl-3 py-0.5 space-y-1 border-l border-gray-200 dark:border-[#222222]">
                      {[
                        {
                          label: 'Score Entry',
                          to: '/tutor/scores/entry',
                          active: isActive('/tutor/scores') || isActive('/tutor/scores/entry'),
                        },
                        {
                          label: 'Score History',
                          to: '/tutor/scores/history',
                          active: isActive('/tutor/scores/history'),
                        },
                      ].map((sub, idx, arr) => (
                        <Link
                          key={sub.to}
                          to={sub.to}
                          onClick={onItemClick}
                          tabIndex={isTutorScoresOpen ? 0 : -1}
                          style={{
                            transitionDelay: isTutorScoresOpen
                              ? `${idx * 45}ms`
                              : `${(arr.length - 1 - idx) * 35}ms`,
                          }}
                          className={`sidebar-item ${sub.active ? 'active' : ''} !py-1.5 !px-3 !text-xs truncate transform ${
                            isTutorScoresOpen
                              ? 'opacity-100 translate-y-0 scale-100'
                              : 'opacity-0 -translate-y-1.5 scale-[0.97]'
                          }`}
                        >
                          {sub.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <Link to="/tutor/students" onClick={handleOtherNavClick} className={navLinkClass(isActivePrefix('/tutor/students'), collapsed)} title="Assigned Students">
              <AssetSidebarIcon
                darkSrc={studentsDarkDefault}
                darkActiveSrc={studentsDarkActive}
                lightSrc={studentsLightDefault}
                lightActiveSrc={studentsLightActive}
                active={isActivePrefix('/tutor/students')}
                alt="Assigned Students"
                size={18}
                theme={theme}
              />
              {!collapsed && <span className="truncate">Assigned Students</span>}
            </Link>

            <NavSectionHeader label="Progress & History" collapsed={collapsed} />
            {collapsed ? (
              <Link
                to="/tutor/analytics?tab=overall"
                onClick={onItemClick}
                className={navLinkClass(isTutorAnalyticsRoute, collapsed)}
                title="Data Analytics"
              >
                <AssetSidebarIcon
                  darkSrc={analyticsDarkDefault}
                  darkActiveSrc={analyticsDarkActive}
                  lightSrc={analyticsLightDefault}
                  lightActiveSrc={analyticsLightActive}
                  active={isTutorAnalyticsRoute}
                  alt="Data Analytics"
                  size={18}
                  theme={theme}
                />
              </Link>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setIsTutorAnalyticsOpen((prev) => !prev);
                    setIsTutorAttendanceOpen(false);
                    setIsTutorScoresOpen(false);
                  }}
                  className={`${navLinkClass(isTutorAnalyticsRoute, false)} w-full cursor-pointer`}
                  aria-expanded={isTutorAnalyticsOpen}
                  title="Data Analytics"
                >
                  <AssetSidebarIcon
                    darkSrc={analyticsDarkDefault}
                    darkActiveSrc={analyticsDarkActive}
                    lightSrc={analyticsLightDefault}
                    lightActiveSrc={analyticsLightActive}
                    active={isTutorAnalyticsRoute}
                    alt="Data Analytics"
                    size={18}
                    theme={theme}
                  />
                  <span className="truncate">Data Analytics</span>
                </button>
                <div
                  aria-hidden={!isTutorAnalyticsOpen}
                  className={`grid transition-[grid-template-rows,margin,opacity] duration-300 ease-out ${
                    isTutorAnalyticsOpen
                      ? 'grid-rows-[1fr] mt-1 opacity-100'
                      : 'grid-rows-[0fr] mt-0 opacity-0 pointer-events-none'
                  }`}
                  style={{
                    transitionDelay: isTutorAnalyticsOpen ? '0ms' : '105ms',
                  }}
                >
                  <div className="overflow-hidden">
                    <div className="ml-4 pl-3 py-0.5 space-y-1 border-l border-gray-200 dark:border-[#222222]">
                      {[
                        {
                          label: 'Overall',
                          to: '/tutor/analytics?tab=overall',
                          active: isTutorAnalyticsRoute && activeTutorAnalyticsTab === 'overall',
                        },
                        {
                          label: 'Attendance',
                          to: '/tutor/analytics?tab=attendance',
                          active: isTutorAnalyticsRoute && activeTutorAnalyticsTab === 'attendance',
                        },
                        {
                          label: 'Score',
                          to: '/tutor/analytics?tab=score',
                          active: isTutorAnalyticsRoute && activeTutorAnalyticsTab === 'score',
                        },
                      ].map((sub, idx, arr) => (
                        <Link
                          key={sub.to}
                          to={sub.to}
                          onClick={onItemClick}
                          tabIndex={isTutorAnalyticsOpen ? 0 : -1}
                          style={{
                            transitionDelay: isTutorAnalyticsOpen
                              ? `${idx * 45}ms`
                              : `${(arr.length - 1 - idx) * 35}ms`,
                          }}
                          className={`sidebar-item ${sub.active ? 'active' : ''} !py-1.5 !px-3 !text-xs truncate transform ${
                            isTutorAnalyticsOpen
                              ? 'opacity-100 translate-y-0 scale-100'
                              : 'opacity-0 -translate-y-1.5 scale-[0.97]'
                          }`}
                        >
                          {sub.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <Link to="/tutor/archive" onClick={handleOtherNavClick} className={navLinkClass(isActive('/tutor/archive'), collapsed)} title="Archive">
              <ArchiveNavIcon active={isActive('/tutor/archive')} theme={theme} />
              {!collapsed && <span className="truncate">Archive</span>}
            </Link>
          </>
        )}

        {/* Principal nav */}
        {user?.role === 'principal' && (
          <>
            <NavSectionHeader label="Overview" collapsed={collapsed} isFirst />
            <Link
              to="/principal"
              onClick={() => {
                setIsPrincipalAnalyticsOpen(false);
                if (onItemClick) onItemClick();
              }}
              className={navLinkClass(isActive('/principal'), collapsed)}
              title="Dashboard"
            >
              <AssetSidebarIcon
                darkSrc={dashboardDarkDefault}
                darkActiveSrc={dashboardDarkActive}
                lightSrc={dashboardLightDefault}
                lightActiveSrc={dashboardLightActive}
                active={isActive('/principal')}
                alt="Dashboard"
                size={18}
                theme={theme}
              />
              {!collapsed && <span className="truncate">Dashboard</span>}
            </Link>

            {collapsed ? (
              <Link
                to="/principal/analytics?tab=overall"
                onClick={onItemClick}
                className={navLinkClass(isPrincipalAnalyticsRoute, collapsed)}
                title="Data Analytics"
              >
                <AssetSidebarIcon
                  darkSrc={analyticsDarkDefault}
                  darkActiveSrc={analyticsDarkActive}
                  lightSrc={analyticsLightDefault}
                  lightActiveSrc={analyticsLightActive}
                  active={isPrincipalAnalyticsRoute}
                  alt="Data Analytics"
                  size={18}
                  theme={theme}
                />
              </Link>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => setIsPrincipalAnalyticsOpen((prev) => !prev)}
                  className={`${navLinkClass(isPrincipalAnalyticsRoute, false)} w-full cursor-pointer`}
                  aria-expanded={isPrincipalAnalyticsOpen}
                  title="Data Analytics"
                >
                  <AssetSidebarIcon
                    darkSrc={analyticsDarkDefault}
                    darkActiveSrc={analyticsDarkActive}
                    lightSrc={analyticsLightDefault}
                    lightActiveSrc={analyticsLightActive}
                    active={isPrincipalAnalyticsRoute}
                    alt="Data Analytics"
                    size={18}
                    theme={theme}
                  />
                  <span className="truncate">Data Analytics</span>
                </button>
                <div
                  aria-hidden={!isPrincipalAnalyticsOpen}
                  className={`grid transition-[grid-template-rows,margin,opacity] duration-300 ease-out ${
                    isPrincipalAnalyticsOpen
                      ? 'grid-rows-[1fr] mt-1 opacity-100'
                      : 'grid-rows-[0fr] mt-0 opacity-0 pointer-events-none'
                  }`}
                  style={{
                    transitionDelay: isPrincipalAnalyticsOpen ? '0ms' : '105ms',
                  }}
                >
                  <div className="overflow-hidden">
                    <div className="ml-4 pl-3 py-0.5 space-y-1 border-l border-gray-200 dark:border-[#222222]">
                      {[
                        {
                          label: 'Overall',
                          to: '/principal/analytics?tab=overall',
                          active: isPrincipalAnalyticsRoute && activeTutorAnalyticsTab === 'overall',
                        },
                        {
                          label: 'Attendance',
                          to: '/principal/analytics?tab=attendance',
                          active: isPrincipalAnalyticsRoute && activeTutorAnalyticsTab === 'attendance',
                        },
                        {
                          label: 'Score',
                          to: '/principal/analytics?tab=score',
                          active: isPrincipalAnalyticsRoute && activeTutorAnalyticsTab === 'score',
                        },
                      ].map((sub, idx, arr) => (
                        <Link
                          key={sub.to}
                          to={sub.to}
                          onClick={onItemClick}
                          tabIndex={isPrincipalAnalyticsOpen ? 0 : -1}
                          style={{
                            transitionDelay: isPrincipalAnalyticsOpen
                              ? `${idx * 45}ms`
                              : `${(arr.length - 1 - idx) * 35}ms`,
                          }}
                          className={`sidebar-item ${sub.active ? 'active' : ''} !py-1.5 !px-3 !text-xs truncate transform ${
                            isPrincipalAnalyticsOpen
                              ? 'opacity-100 translate-y-0 scale-100'
                              : 'opacity-0 -translate-y-1.5 scale-[0.97]'
                          }`}
                        >
                          {sub.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* Student nav */}
        {user?.role === 'student' && (
          <>
            <NavSectionHeader label="Pag-aram · Learning" collapsed={collapsed} isFirst />
            <Link to="/student" onClick={onItemClick} className={navLinkClass(isActive('/student'), collapsed)} title="Pangunahan — Dashboard">
              <AssetSidebarIcon
                darkSrc={dashboardDarkDefault}
                darkActiveSrc={dashboardDarkActive}
                lightSrc={dashboardLightDefault}
                lightActiveSrc={dashboardLightActive}
                active={isActive('/student')}
                alt="Dashboard"
                size={18}
                theme={theme}
              />
              {!collapsed && (
                <span className="min-w-0 flex flex-col leading-tight">
                  <span className="truncate font-bold text-[12.5px]">Pangunahan</span>
                  <span className="truncate text-[9.5px] font-medium opacity-75">Dashboard</span>
                </span>
              )}
            </Link>

            <Link to="/student/scores" onClick={onItemClick} className={navLinkClass(isActive('/student/scores') || isActive('/student/academic-records'), collapsed)} title="Mga Record san Score — Academic Records">
              <AssetSidebarIcon
                darkSrc={scoreDarkDefault}
                darkActiveSrc={scoreDarkActive}
                lightSrc={scoreLightDefault}
                lightActiveSrc={scoreLightActive}
                active={isActive('/student/scores') || isActive('/student/academic-records')}
                alt="Academic Records"
                size={18}
                theme={theme}
              />
              {!collapsed && (
                <span className="min-w-0 flex flex-col leading-tight">
                  <span className="truncate font-bold text-[12.5px]">Mga Score</span>
                  <span className="truncate text-[9.5px] font-medium opacity-75">Academic Records</span>
                </span>
              )}
            </Link>

            <Link to="/student/attendance" onClick={onItemClick} className={navLinkClass(isActive('/student/attendance'), collapsed)} title="Pag-attend (QR) — QR Attendance">
              <AssetSidebarIcon
                darkSrc={qrDarkDefault}
                darkActiveSrc={qrDarkActive}
                lightSrc={qrLightDefault}
                lightActiveSrc={qrLightActive}
                active={isActive('/student/attendance')}
                alt="QR Attendance"
                size={18}
                theme={theme}
              />
              {!collapsed && (
                <span className="min-w-0 flex flex-col leading-tight">
                  <span className="truncate font-bold text-[12.5px]">Pag-attend (QR)</span>
                  <span className="truncate text-[9.5px] font-medium opacity-75">QR Attendance</span>
                </span>
              )}
            </Link>

            <NavSectionHeader label="Pag-uswag · Progress" collapsed={collapsed} />
            <Link to="/student/analytics" onClick={onItemClick} className={navLinkClass(isActive('/student/analytics'), collapsed)} title="Analitika — Data Analytics">
              <AssetSidebarIcon
                darkSrc={analyticsDarkDefault}
                darkActiveSrc={analyticsDarkActive}
                lightSrc={analyticsLightDefault}
                lightActiveSrc={analyticsLightActive}
                active={isActive('/student/analytics')}
                alt="Data Analytics"
                size={18}
                theme={theme}
              />
              {!collapsed && (
                <span className="min-w-0 flex flex-col leading-tight">
                  <span className="truncate font-bold text-[12.5px]">Analitika</span>
                  <span className="truncate text-[9.5px] font-medium opacity-75">Data Analytics</span>
                </span>
              )}
            </Link>
          </>
        )}
      </>
    );
  };

  return (
    <div
      className="fixed inset-0 flex h-full w-full overflow-hidden"
      style={{
        display: 'flex',
        height: '100vh',
        maxHeight: '100dvh',
        background: 'var(--surface-bg)',
        overflow: 'hidden',
        fontFamily: 'var(--font-body)',
      }}
    >

      {/* ── System Greeting Intro (Chat Bubble + Flying Mascot) ───── */}
      <TutorGreetingIntro
        user={user}
        sidebarLogoId="sidebar-brand-logo"
        sidebarTextId="sidebar-brand-text"
        onComplete={() => setHasGreetingPending(false)}
      />

      {/* ── Desktop Sidebar (Collapsible & Minimizable, hidden on <1024px) ───────────────────────── */}
      <aside
        className="hidden lg:flex"
        style={{
          width: isSidebarCollapsed ? '68px' : '260px',
          transition: 'width 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
          background: 'var(--sidebar-bg)',
          flexDirection: 'column',
          flexShrink: 0,
          borderRight: '1px solid var(--slate-200)',
          zIndex: 25,
          position: 'relative',
          overflow: 'visible',
        }}
      >
        {/* Folder-Tab Sidebar Toggle (centered vertically on the sidebar right edge) */}
        <button
          type="button"
          onClick={toggleSidebar}
          className="group/tab hidden lg:flex items-center justify-center absolute top-1/2 left-full -translate-y-1/2 z-30 w-[18px] h-12 rounded-r-lg border border-l-0 border-slate-200 bg-[var(--sidebar-bg)] text-slate-400 dark:text-zinc-500 hover:text-[var(--brand)] dark:hover:text-white shadow-[2px_0_6px_-2px_rgba(15,23,42,0.08)] dark:shadow-none transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
          title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!isSidebarCollapsed}
        >
          <ChevronLeft
            size={14}
            strokeWidth={2.25}
            className={`transition-transform duration-200 ${isSidebarCollapsed ? 'rotate-180' : ''}`}
          />
        </button>

        {/* Brand Header */}
        <div
          style={{
            padding: isSidebarCollapsed ? '0 0.5rem' : '0 1rem 0 1.25rem',
            minHeight: '64px',
            borderBottom: '1px solid var(--slate-100)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: isSidebarCollapsed ? 'center' : 'space-between',
            flexShrink: 0,
            position: 'relative',
            overflow: 'hidden',
            transition: 'padding 0.25s ease',
          }}
        >
          {isSidebarCollapsed ? (
            /* Collapsed State: Show centered ARALert logo */
            <Link
              to={user?.is_superuser ? '/superadmin' : user?.role ? `/${user.role}` : '/'}
              className="group/brand flex items-center justify-center w-10 h-10 no-underline"
              title={`ARALert / ${getRoleLabel()}`}
            >
              <div
                id="sidebar-brand-logo-collapsed"
                className="w-8 h-8 flex items-center justify-center select-none transition-transform duration-200 group-hover/brand:scale-105"
              >
                <img
                  src={aralertLogo}
                  alt="ARALert"
                  className="w-full h-full object-contain block"
                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                />
              </div>
            </Link>
          ) : (
            /* Expanded State: Show ARALert logo + brand text */
            <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
              <Link
                to={user?.is_superuser ? '/superadmin' : user?.role ? `/${user.role}` : '/'}
                className="group/brand flex items-center gap-1.5 no-underline min-w-0"
                title={`ARALert / ${getRoleLabel()}`}
              >
                <div
                  id="sidebar-brand-logo"
                  style={{
                    opacity: hasGreetingPending ? 0 : 1,
                    transition: 'opacity 0.25s ease-in-out',
                  }}
                  className="w-7 h-7 flex items-center justify-center shrink-0 select-none group-hover/brand:scale-105 will-change-transform"
                >
                  <img
                    src={aralertLogo}
                    alt="ARALert"
                    className="w-full h-full object-contain block"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                  />
                </div>
                <div
                  id="sidebar-brand-text"
                  className="flex items-center gap-1 min-w-0 select-none whitespace-nowrap will-change-transform"
                  style={{
                    fontFamily: 'var(--font-heading)',
                    fontWeight: 700,
                    fontSize: '0.825rem',
                    letterSpacing: '-0.02em',
                    lineHeight: 1.2,
                    transform: hasGreetingPending ? 'translateX(-34px)' : 'none',
                    transformOrigin: 'left center',
                  }}
                >
                  <span className="text-black dark:text-white shrink-0">
                    ARALert
                  </span>
                  {getRoleLabel() && (
                    <span className="flex items-center gap-1 min-w-0 select-none whitespace-nowrap">
                      <span className="text-black dark:text-white opacity-40 shrink-0">
                        /
                      </span>
                      <span className="text-black dark:text-white whitespace-nowrap">
                        {getRoleLabel()}
                      </span>
                    </span>
                  )}
                </div>
              </Link>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav
          style={{
            flex: 1,
            overflowY: 'auto',
            overflowX: 'hidden',
            padding: isSidebarCollapsed ? '0.875rem 0.35rem' : '0.875rem 0.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          {renderNavItems(isSidebarCollapsed)}
        </nav>

        {/* Sidebar Footer Profile */}
        <div
          className="p-2 shrink-0 w-full relative after:content-[''] after:absolute after:-top-4 after:left-0 after:right-0 after:h-4 after:pointer-events-auto"
          onMouseEnter={handleProfileMouseEnter}
          onMouseLeave={handleProfileMouseLeave}
        >
          {isSidebarCollapsed ? (
            <button
              type="button"
              id="sidebar-profile-button"
              onClick={handleProfileButtonClick}
              title={getDisplayName()}
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
              aria-label="Profile and account menu"
              className={`sidebar-item ${isProfileActive ? 'active' : ''} w-10 h-10 mx-auto !p-0 justify-center rounded-xl flex items-center border transition-all duration-150 cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${profileMenuOpen
                ? 'border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 shadow-xs'
                : isProfileActive
                  ? ''
                  : 'border-transparent hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-slate-300'
                }`}
            >
              {user?.avatar ? (
                <img
                  src={user.avatar}
                  alt={getDisplayName()}
                  className={`w-7 h-7 rounded-full object-cover border transition-colors ${isProfileActive
                    ? 'border-[var(--brand)] ring-1 ring-[var(--brand)]/30'
                    : 'border-slate-200 dark:border-zinc-700'
                    }`}
                />
              ) : (
                <div className={`w-7 h-7 rounded-full flex items-center justify-center font-medium text-xs border transition-colors ${isProfileActive
                  ? 'bg-[var(--brand)]/10 text-[var(--sidebar-active-text)] border-[var(--sidebar-active-border)]'
                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border-slate-200 dark:border-zinc-700'
                  }`}>
                  <UserIcon size={14} strokeWidth={isProfileActive ? 2.2 : 1.8} />
                </div>
              )}
            </button>
          ) : (
            <button
              type="button"
              id="sidebar-profile-button"
              onClick={handleProfileButtonClick}
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
              aria-label="Profile and account menu"
              className={`sidebar-item ${isProfileActive ? 'active' : ''} w-full flex items-center gap-2.5 p-2 rounded-xl border transition-all duration-150 cursor-pointer select-none text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${profileMenuOpen
                ? 'border-slate-300 dark:border-zinc-700 bg-slate-100/90 dark:bg-zinc-800/80 shadow-xs'
                : isProfileActive
                  ? ''
                  : 'border-transparent hover:border-slate-200 dark:hover:border-zinc-800 hover:bg-slate-100/80 dark:hover:bg-zinc-800/60'
                }`}
            >
              {user?.avatar ? (
                <img
                  src={user.avatar}
                  alt={getDisplayName()}
                  className={`w-8 h-8 rounded-full object-cover border shrink-0 transition-colors ${isProfileActive
                    ? 'border-[var(--brand)] ring-1 ring-[var(--brand)]/30'
                    : 'border-slate-200/80 dark:border-zinc-700'
                    }`}
                />
              ) : (
                <div className={`w-8 h-8 rounded-full flex items-center justify-center font-medium text-xs border shrink-0 transition-colors ${isProfileActive
                  ? 'bg-[var(--brand)]/10 text-[var(--sidebar-active-text)] border-[var(--sidebar-active-border)]'
                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border-slate-200/80 dark:border-zinc-700'
                  }`}>
                  <UserIcon size={15} strokeWidth={isProfileActive ? 2.2 : 1.8} />
                </div>
              )}
              <div className="flex-1 min-w-0 flex flex-col justify-center">
                <span className={`text-xs truncate leading-tight transition-colors ${isProfileActive
                  ? 'font-bold text-[var(--sidebar-active-text)]'
                  : 'font-semibold text-slate-800 dark:text-slate-200'
                  }`}>
                  {getDisplayName()}
                </span>
              </div>
            </button>
          )}
        </div>
      </aside>

      {/* ── Mobile Sidebar Drawer (< 1024px) ───────────────────────── */}
      {isMobileDrawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/25 lg:hidden animate-fade-in"
          onClick={() => setIsMobileDrawerOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] flex flex-col lg:hidden transition-transform duration-300 ease-in-out shadow-2xl ${isMobileDrawerOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none'
          }`}
        style={{
          background: 'var(--sidebar-bg)',
          borderRight: '1px solid var(--slate-200)',
          overflow: 'visible',
        }}
      >
        {/* Mobile Folder-Tab Close Button (centered vertically on the drawer right edge) */}
        <button
          type="button"
          onClick={() => setIsMobileDrawerOpen(false)}
          className={`flex lg:hidden items-center justify-center absolute top-1/2 left-full -translate-y-1/2 z-30 w-[18px] h-12 rounded-r-lg border border-l-0 border-slate-200 bg-[var(--sidebar-bg)] text-slate-400 dark:text-zinc-500 hover:text-[var(--brand)] dark:hover:text-white shadow-[2px_0_6px_-2px_rgba(15,23,42,0.08)] dark:shadow-none transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${isMobileDrawerOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
          title="Close navigation"
          aria-label="Close navigation"
        >
          <ChevronLeft size={14} strokeWidth={2.25} />
        </button>

        {/* Mobile Drawer Header */}
        <div
          style={{
            minHeight: '64px',
            borderBottom: '1px solid var(--slate-100)',
            display: 'flex',
            alignItems: 'center',
            padding: '0 1rem 0 1.25rem',
            flexShrink: 0,
            overflow: 'hidden',
          }}
        >
          <Link
            to={user?.is_superuser ? '/superadmin' : user?.role ? `/${user.role}` : '/'}
            onClick={() => setIsMobileDrawerOpen(false)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.65rem',
              textDecoration: 'none',
            }}
          >
            <img
              src={aralertLogo}
              alt="ARALert"
              style={{
                width: '32px',
                height: '32px',
                objectFit: 'contain',
              }}
              onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
            />
            <div className="flex items-center gap-1.5 min-w-0 whitespace-nowrap">
              <span
                style={{
                  fontSize: '0.825rem',
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  fontFamily: 'var(--font-heading)',
                  lineHeight: 1.2,
                }}
                className="text-black dark:text-white select-none whitespace-nowrap shrink-0"
              >
                ARALert
              </span>
              {getRoleLabel() && (
                <span className="flex items-center gap-1 min-w-0 select-none whitespace-nowrap">
                  <span
                    style={{
                      fontSize: '0.825rem',
                      fontWeight: 700,
                      letterSpacing: '-0.02em',
                      fontFamily: 'var(--font-heading)',
                      lineHeight: 1.2,
                    }}
                    className="text-black dark:text-white opacity-40 shrink-0"
                  >
                    /
                  </span>
                  <span
                    style={{
                      fontSize: '0.825rem',
                      fontWeight: 700,
                      letterSpacing: '-0.02em',
                      fontFamily: 'var(--font-heading)',
                      lineHeight: 1.2,
                    }}
                    className="text-black dark:text-white whitespace-nowrap"
                  >
                    {getRoleLabel()}
                  </span>
                </span>
              )}
            </div>
          </Link>
        </div>

        {/* Mobile Navigation */}
        <nav
          style={{
            flex: 1,
            overflowY: 'auto',
            overflowX: 'hidden',
            padding: '0.875rem 0.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          {renderNavItems(false, () => setIsMobileDrawerOpen(false))}
        </nav>

        {/* Mobile Sidebar Footer Profile */}
        <div className="p-2.5 shrink-0 w-full">
          <button
            type="button"
            id="mobile-drawer-profile-button"
            onClick={handleProfileButtonClick}
            aria-expanded={profileMenuOpen}
            aria-haspopup="menu"
            aria-label="Profile and account menu"
            className={`sidebar-item ${isProfileActive ? 'active' : ''} w-full flex items-center gap-2.5 p-2 rounded-xl border transition-all duration-150 cursor-pointer select-none text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${profileMenuOpen
              ? 'border-slate-300 dark:border-zinc-700 bg-slate-100/90 dark:bg-zinc-800/80 shadow-xs'
              : isProfileActive
                ? ''
                : 'border-transparent hover:border-slate-200 dark:hover:border-zinc-800 hover:bg-slate-100/80 dark:hover:bg-zinc-800/60'
              }`}
          >
            {user?.avatar ? (
              <img
                src={user.avatar}
                alt={getDisplayName()}
                className={`w-8 h-8 rounded-full object-cover border shrink-0 transition-colors ${isProfileActive
                  ? 'border-[var(--brand)] ring-1 ring-[var(--brand)]/30'
                  : 'border-slate-200/80 dark:border-zinc-700'
                  }`}
              />
            ) : (
              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-medium text-xs border shrink-0 transition-colors ${isProfileActive
                ? 'bg-[var(--brand)]/10 text-[var(--sidebar-active-text)] border-[var(--sidebar-active-border)]'
                : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border-slate-200/80 dark:border-zinc-700'
                }`}>
                <UserIcon size={15} strokeWidth={isProfileActive ? 2.2 : 1.8} />
              </div>
            )}
            <div className="flex-1 min-w-0 flex flex-col justify-center">
              <span className={`text-xs truncate leading-tight transition-colors ${isProfileActive
                ? 'font-bold text-[var(--sidebar-active-text)]'
                : 'font-semibold text-slate-800 dark:text-slate-200'
                }`}>
                {getDisplayName()}
              </span>
            </div>
          </button>
        </div>
      </aside>

      {/* ── Main Panel ─────────────────────────────────────── */}
      <div
        className="flex flex-col flex-1 h-full min-h-0 min-w-0 overflow-hidden relative"
        style={{
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          height: '100%',
          overflow: 'hidden',
        }}
      >

        {/* ── Top Bar ── */}
        <header
          className={`h-16 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-2.5 xs:px-3 sm:px-6 lg:px-8 shrink-0 sticky top-0 transition-colors duration-150 ${shouldRenderRiskList || shouldRenderTutorNotif || shouldRenderStudentNotif || (profileMenuOpen && !isMobileDrawerOpen)
            ? 'z-[80]'
            : 'z-30'
            }`}
          style={{
            background: 'var(--glass-bg)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
          }}
        >
          {/* Page title & Mobile Menu Toggle */}
          <div className="flex items-center gap-1.5 xs:gap-2 sm:gap-3 min-w-0 flex-1 mr-2">
            <button
              type="button"
              onClick={() => {
                setShowRiskList(false);
                setShowTutorNotifications(false);
                setShowStudentEditRequests(false);
                setShowEditRequestsModal(false);
                setProfileMenuOpen(false);
                setIsMobileDrawerOpen(true);
              }}
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
              title="Open Navigation"
              aria-label="Open Navigation"
            >
              <Menu size={20} />
            </button>
            {user?.role === 'student' ? (
              <div className="shrink-0 min-w-0 flex flex-col leading-tight py-0.5">
                <h1
                  className="truncate text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight"
                  style={{
                    margin: 0,
                    fontFamily: 'var(--font-heading)',
                    letterSpacing: '-0.02em',
                    lineHeight: 1.2,
                  }}
                >
                  {getStudentPageTitleBikol()}
                </h1>
                <span className="truncate text-[10px] font-medium text-slate-500 dark:text-slate-400 leading-tight">
                  {getPageTitle()}
                </span>
              </div>
            ) : (
              <h1
                className="shrink-0 truncate text-sm sm:text-base md:text-lg font-bold text-slate-900 dark:text-white tracking-tight py-1"
                style={{
                  margin: 0,
                  fontFamily: 'var(--font-heading)',
                  letterSpacing: '-0.02em',
                  lineHeight: 1.35,
                }}
              >
                {getPageTitle()}
              </h1>
            )}
            <div id="tutor-topbar-class-slot" className="flex items-center min-w-0 flex-1" />
          </div>

          {/* Right controls */}
          <div className="flex items-center gap-1.5 xs:gap-2 sm:gap-3 relative shrink-0">
            {isDashboardHomeRoute && (
              <span
                className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate max-w-[130px] sm:max-w-[220px] select-none mr-1"
                title={`Hello, ${getDisplayName()}`}
              >
                Hello,{' '}
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {getGreetingName()}
                </span>
              </span>
            )}
            {/* High Risk Alert (Warning Triangle Icon - Tutor, Principal & Student roles) */}
            {(user?.role === 'tutor' || user?.role === 'principal' || user?.role === 'student') && (
              <div style={{ position: 'relative', zIndex: shouldRenderRiskList ? 80 : 1 }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowRiskList((prev) => {
                      const next = !prev;
                      if (next) {
                        setExpandedPrincipalTutorId(null);
                        setRiskAlertTab('primary');
                      }
                      return next;
                    });
                    setSelectedAlertClass('all');
                    setSelectedAlertTutor('all');
                    setIsAlertClassDropdownOpen(false);
                    setShowTutorNotifications(false);
                    setShowStudentEditRequests(false);
                    setProfileMenuOpen(false);
                    setIsRiskShaking(true);
                    setRiskShakeKey((prev) => prev + 1);
                  }}
                  aria-label="High Risk Alerts"
                  title={
                    user?.role === 'student'
                      ? highRiskCount > 0
                        ? `${highRiskCount} Unacknowledged High Risk Note(s)`
                        : 'High Risk Alerts'
                      : highRiskCount > 0
                        ? `${highRiskCount} High Risk Alert(s)`
                        : 'High Risk Students Alert'
                  }
                  style={{
                    position: 'relative',
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    background: showRiskList ? 'var(--brand)' : 'var(--surface-muted)',
                    border: `1px solid ${showRiskList ? 'var(--brand)' : 'var(--slate-200)'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: showRiskList ? '#FFFFFF' : 'var(--text-secondary)',
                    transition: 'var(--transition-fast)',
                  }}
                  onMouseDown={(e) => {
                    e.currentTarget.style.transform = 'scale(0.93)';
                  }}
                  onMouseUp={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                  }}
                  onMouseEnter={(e) => {
                    if (!showRiskList) {
                      e.currentTarget.style.background = 'var(--brand-light)';
                      e.currentTarget.style.color = 'var(--brand-dark)';
                      e.currentTarget.style.borderColor = 'var(--brand-border)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                    if (!showRiskList) {
                      e.currentTarget.style.background = 'var(--surface-muted)';
                      e.currentTarget.style.color = 'var(--text-secondary)';
                      e.currentTarget.style.borderColor = 'var(--slate-200)';
                    } else {
                      e.currentTarget.style.background = 'var(--brand)';
                      e.currentTarget.style.color = '#FFFFFF';
                      e.currentTarget.style.borderColor = 'var(--brand)';
                    }
                  }}
                >
                  <span
                    key={riskShakeKey}
                    className={isRiskShaking ? 'animate-bell-shake' : ''}
                    onAnimationEnd={() => setIsRiskShaking(false)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transformOrigin: 'center center',
                    }}
                  >
                    <AlertTriangle size={17} />
                  </span>
                  <SynchronizedPulseBadge count={displayRiskBadgeCount} />
                </button>

                {/* Risk dropdown */}
                {shouldRenderRiskList && (
                  <>
                    {/* Mobile Backdrop */}
                    <div
                      className={`fixed inset-0 z-[75] bg-transparent sm:hidden ${isRiskListClosing ? 'pointer-events-none' : ''
                        }`}
                      onClick={() => {
                        if (!isRiskListClosing) setShowRiskList(false);
                      }}
                      aria-hidden="true"
                    />

                    {/* Notification Panel */}
                    <div
                      className={`${isRiskListClosing ? 'popover-pop-out' : 'popover-pop-in'
                        } fixed inset-x-2.5 top-16 sm:absolute sm:inset-auto sm:right-0 sm:top-[calc(100%+8px)] ${user?.role === 'principal' ? 'sm:w-[410px]' : 'sm:w-[380px]'} max-w-[calc(100vw-20px)] bg-[var(--surface-card)] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-xl shadow-2xl sm:shadow-xl z-[80] overflow-visible`}
                    >
                      {/* Dropdown header */}
                      <div
                        className="rounded-t-2xl sm:rounded-t-xl"
                        style={{
                          padding: '1rem 1.25rem 0.625rem',
                          background: 'var(--surface-card)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                          {user?.role === 'student' ? 'High Risk Alerts' : 'High Risk Students Alert'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowRiskList(false)}
                          aria-label="Close alerts"
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '8px',
                            border: 'none',
                            background: 'transparent',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            color: 'var(--text-muted)',
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--slate-100)'; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                        >
                          <X size={16} />
                        </button>
                      </div>

                      {/* Tabs Bar (Principal: TUTORS | HISTORY, Tutor: CLASSES | INBOX | HISTORY) */}
                      {(user?.role === 'principal' || user?.role === 'tutor') && (
                        <div
                          className="no-scrollbar"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.4rem',
                            padding: '0.4rem 1.25rem 0.625rem',
                            background: 'var(--surface-card)',
                            overflowX: 'auto',
                            flexWrap: 'nowrap',
                            WebkitOverflowScrolling: 'touch',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setRiskAlertTab('primary');
                              setIsAlertClassDropdownOpen(false);
                            }}
                            style={{
                              position: 'relative',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              border: 'none',
                              cursor: 'pointer',
                              flexShrink: 0,
                              background: riskAlertTab === 'primary' ? '#0052B7' : 'var(--slate-100)',
                              color: riskAlertTab === 'primary' ? '#FFFFFF' : 'var(--text-secondary)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {user?.role === 'principal'
                              ? `CLASSES (${allPrincipalTutorGroups.filter((g) => g.students.length > 0).length})`
                              : `CLASSES (${highRiskStudents.length})`}
                            {((user?.role === 'principal' && principalUnnotedTutorsCount > 0) ||
                              (user?.role === 'tutor' && tutorUnnotedStudentsCount > 0)) && (
                                <span
                                  aria-hidden="true"
                                  className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-[#0A0A0A]"
                                />
                              )}
                          </button>
                          {user?.role === 'tutor' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRiskAlertTab('inbox');
                                setIsAlertClassDropdownOpen(false);
                              }}
                              style={{
                                position: 'relative',
                                padding: '3px 8px',
                                borderRadius: '6px',
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                border: 'none',
                                cursor: 'pointer',
                                flexShrink: 0,
                                background: riskAlertTab === 'inbox' ? '#0052B7' : 'var(--slate-100)',
                                color: riskAlertTab === 'inbox' ? '#FFFFFF' : 'var(--text-secondary)',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              INBOX ({tutorInboxNotes.length})
                              {tutorInboxNotes.length > 0 && (
                                <span
                                  aria-hidden="true"
                                  className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-[#0A0A0A]"
                                />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setRiskAlertTab('history');
                              setIsAlertClassDropdownOpen(false);
                            }}
                            style={{
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              border: 'none',
                              cursor: 'pointer',
                              flexShrink: 0,
                              background: riskAlertTab === 'history' ? '#0052B7' : 'var(--slate-100)',
                              color: riskAlertTab === 'history' ? '#FFFFFF' : 'var(--text-secondary)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            HISTORY ({user?.role === 'principal' ? principalHistoryNotes.length : tutorHistoryNotes.length})
                          </button>
                        </div>
                      )}

                      {/* Alert filter dropdown (Tutor: by class, Principal: by tutor — shown only on primary tab) */}
                      {riskAlertTab === 'primary' && alertFilterConfig && (
                        <div style={{ position: 'relative', zIndex: 30, padding: '0.25rem 1.25rem 0.625rem', background: 'var(--surface-card)' }}>
                          <div ref={alertClassDropdownRef} className="relative w-full max-w-full">
                            <button
                              type="button"
                              onClick={() => setIsAlertClassDropdownOpen((prev) => !prev)}
                              aria-haspopup="listbox"
                              aria-expanded={isAlertClassDropdownOpen}
                              aria-label={alertFilterConfig.ariaLabel}
                              className="w-full min-h-[36px] flex items-center justify-between rounded-lg border border-slate-200 dark:border-neutral-800 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 shadow-2xs focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/20 focus:outline-none transition-all cursor-pointer text-left"
                            >
                              <span className="truncate pr-2">{alertFilterConfig.selectedLabel}</span>
                              <ChevronDown className={`shrink-0 w-3.5 h-3.5 text-slate-400 dark:text-slate-500 transition-transform duration-150 ${isAlertClassDropdownOpen ? 'rotate-180' : ''}`} />
                            </button>

                            {isAlertClassDropdownOpen && (
                              <div
                                className="absolute left-0 right-0 top-full mt-1.5 z-50 w-full max-w-full rounded-xl border border-slate-200 dark:border-neutral-800 bg-[var(--surface-card)] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100"
                              >
                                <div
                                  role="listbox"
                                  aria-label={alertFilterConfig.listboxAriaLabel}
                                  className="max-h-56 overflow-y-auto dropdown-scroll p-1.5 flex flex-col gap-0.5"
                                >
                                  <button
                                    type="button"
                                    role="option"
                                    aria-selected={alertFilterConfig.selectedValue === 'all'}
                                    onClick={() => alertFilterConfig.onSelect('all')}
                                    className={`w-full max-w-full flex items-center justify-between text-left rounded-lg px-2.5 py-2 text-xs font-bold transition-colors cursor-pointer ${alertFilterConfig.selectedValue === 'all'
                                      ? 'bg-[var(--brand-light)] text-[var(--brand-dark)] dark:bg-blue-950/60 dark:text-blue-300'
                                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-neutral-800'
                                      }`}
                                    title={alertFilterConfig.allLabel}
                                  >
                                    <span className="truncate">{alertFilterConfig.allLabel}</span>
                                    {alertFilterConfig.selectedValue === 'all' && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--brand)] dark:text-blue-400 ml-2" />}
                                  </button>
                                  {alertFilterConfig.options.map((opt) => {
                                    const isSelected = alertFilterConfig.selectedValue === opt.key;
                                    return (
                                      <button
                                        key={opt.key}
                                        type="button"
                                        role="option"
                                        aria-selected={isSelected}
                                        onClick={() => alertFilterConfig.onSelect(opt.key)}
                                        className={`w-full max-w-full flex items-center justify-between text-left rounded-lg px-2.5 py-2 text-xs font-bold transition-colors cursor-pointer ${isSelected
                                          ? 'bg-[var(--brand-light)] text-[var(--brand-dark)] dark:bg-blue-950/60 dark:text-blue-300'
                                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-neutral-800'
                                          }`}
                                        title={opt.label}
                                      >
                                        <span className="truncate">{opt.label}</span>
                                        {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--brand)] dark:text-blue-400 ml-2" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Risk list body */}
                      <div
                        className="rounded-b-2xl sm:rounded-b-xl"
                        style={{
                          height: '420px',
                          maxHeight: 'calc(100vh - 140px)',
                          overflowY: 'auto',
                          scrollbarGutter: 'stable',
                          background: 'var(--surface-card)',
                          padding: '0.5rem 1.25rem 1rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.75rem',
                        }}
                      >
                        {user?.role === 'student' ? (
                          studentOrderedNotes.length === 0 ? (
                            <p style={{ margin: 'auto', fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                              No high-risk alerts or notes yet.
                            </p>
                          ) : (
                            <div className="flex flex-col gap-2.5">
                              {studentOrderedNotes.map((item) => renderRiskNoteNotificationCard(item, true))}
                            </div>
                          )
                        ) : user?.role === 'principal' ? (
                          riskAlertTab === 'history' ? (
                            principalHistoryNotes.length === 0 ? (
                              <p style={{ margin: 'auto', fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                                No sent notes yet.
                              </p>
                            ) : (
                              <div className="flex flex-col gap-2.5">
                                {principalHistoryNotes.map((item) => renderRiskNoteNotificationCard(item, false))}
                              </div>
                            )
                          ) : principalTutorGroups.length === 0 ? (
                            <div style={{ background: 'var(--surface-card)', border: '1px solid var(--risk-high-border)', borderRadius: '8px', padding: '0.75rem', textAlign: 'center' }}>
                              <p style={{ fontSize: '0.8rem', color: 'var(--risk-high-text)', margin: 0 }}>
                                {selectedAlertTutor === 'all'
                                  ? 'No high-risk students detected across all tutors.'
                                  : `No high-risk students detected for ${allPrincipalTutorGroups.find((g) => g.tutorId === selectedAlertTutor)?.tutorName || 'the selected tutor'}.`}
                              </p>
                            </div>
                          ) : (
                            <div key={`principal-risk-list-${selectedAlertTutor}`} className="flex flex-col gap-2.5">
                              {principalTutorGroups.map((group, groupIdx) => {
                                const isExpanded = expandedPrincipalTutorId === group.tutorId;
                                const groupCascadeDelay = Math.min(groupIdx * 50, 500);
                                const tutorIdStr = String(group.tutorId);
                                const savedTutorNoteEntry = principalTutorNotes[tutorIdStr];
                                const savedTutorNote = savedTutorNoteEntry?.note || '';
                                const savedTutorClass = savedTutorNoteEntry?.classLabel || group.classesHandled;
                                const selectedTutorNoteClass = tutorNoteClassByTutor[tutorIdStr] ?? savedTutorClass;
                                const hasTutorNote = Boolean(savedTutorNote);
                                const isTutorConfirmed = Boolean(savedTutorNoteEntry?.acknowledgedByTutor);
                                const isEditingTutor = editingTutorNoteId === tutorIdStr;
                                const draftTutorNote = tutorNoteInputByTutor[tutorIdStr] ?? savedTutorNote;
                                const isSubmittingTutor = submittingAlertKey === `tutor_${tutorIdStr}`;

                                return (
                                  <div
                                    key={`principal-tutor-${group.tutorId}`}
                                    className="risk-card-cascade rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] overflow-hidden shadow-2xs transition-all"
                                    style={{ animationDelay: `${groupCascadeDelay}ms` }}
                                  >
                                    {/* Tutor Header Row - Clickable Dropdown Trigger */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setExpandedPrincipalTutorId((prev) => (prev === group.tutorId ? null : group.tutorId));
                                      }}
                                      className="w-full flex items-center justify-between p-3.5 text-left hover:bg-slate-50/70 dark:hover:bg-neutral-900/60 transition-colors cursor-pointer select-none"
                                      aria-expanded={isExpanded}
                                      aria-label={`Toggle high-risk students handled by ${group.tutorName}`}
                                    >
                                      <div className="min-w-0 flex-1 pr-2">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span className="font-extrabold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                                            {group.tutorName}
                                          </span>
                                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60">
                                            {group.students.length} HIGH RISK
                                          </span>
                                        </div>
                                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                          {group.classesHandled}
                                        </p>
                                      </div>
                                      <div className="shrink-0 flex items-center gap-1.5">
                                        <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider hidden xs:inline">
                                          {isExpanded ? 'Hide' : 'View'}
                                        </span>
                                        <ChevronDown
                                          className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${isExpanded ? 'rotate-180 text-[var(--brand)]' : ''
                                            }`}
                                        />
                                      </div>
                                    </button>

                                    {/* Principal Note & Acknowledge Section per Tutor */}
                                    <div className="px-3.5 pb-3 pt-2.5 border-t border-slate-100 dark:border-neutral-800/80 bg-white dark:bg-[#0A0A0A]">
                                      {isEditingTutor ? (
                                        <div className="space-y-2">
                                          <div className="space-y-1">
                                            <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                              Referring to Class
                                            </label>
                                            {group.classesList.length > 1 ? (
                                              <select
                                                value={selectedTutorNoteClass}
                                                onChange={(e) =>
                                                  setTutorNoteClassByTutor((prev) => ({
                                                    ...prev,
                                                    [tutorIdStr]: e.target.value,
                                                  }))
                                                }
                                                className="w-full rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-[#121212] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15 outline-none"
                                              >
                                                <option value={group.classesHandled}>
                                                  All High-Risk Classes ({group.classesHandled})
                                                </option>
                                                {group.classesList.map((clsLabel) => (
                                                  <option key={clsLabel} value={clsLabel}>
                                                    {clsLabel}
                                                  </option>
                                                ))}
                                              </select>
                                            ) : (
                                              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-neutral-800 rounded-lg px-2.5 py-1.5 m-0">
                                                {group.classesHandled}
                                              </p>
                                            )}
                                          </div>
                                          <textarea
                                            rows={2}
                                            value={draftTutorNote}
                                            onChange={(e) =>
                                              setTutorNoteInputByTutor((prev) => ({
                                                ...prev,
                                                [tutorIdStr]: e.target.value,
                                              }))
                                            }
                                            placeholder="Add a note"
                                            className="w-full rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-[#121212] px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15 outline-none resize-none"
                                          />
                                          <div className="flex items-center justify-end gap-2">
                                            <button
                                              type="button"
                                              disabled={isSubmittingTutor}
                                              onClick={() => setEditingTutorNoteId(null)}
                                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
                                            >
                                              Cancel
                                            </button>
                                            <button
                                              type="button"
                                              disabled={!draftTutorNote.trim() || isSubmittingTutor}
                                              onClick={() => handleSavePrincipalTutorNote(group)}
                                              className="py-1.5 px-3 rounded-lg text-xs font-bold text-white bg-[var(--brand)] hover:bg-[var(--brand-dark)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-2xs"
                                            >
                                              {isSubmittingTutor
                                                ? 'Saving...'
                                                : 'Save Note'}
                                            </button>
                                          </div>
                                        </div>
                                      ) : (
                                        <div className="space-y-2">
                                          {hasTutorNote && (
                                            <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] p-3 space-y-2 shadow-2xs">
                                              <div className="flex items-start justify-between gap-2">
                                                <span className="text-[11px] font-bold leading-snug text-slate-900 dark:text-white break-words min-w-0 flex-1">
                                                  Note to Tutor {formatStudentName(principalTutors.find((t) => String(t.id) === tutorIdStr) || group.tutorName)}
                                                </span>
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                  {isTutorConfirmed ? (
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60 shrink-0">
                                                      Acknowledged
                                                    </span>
                                                  ) : (
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60 shrink-0">
                                                      Sent
                                                    </span>
                                                  )}
                                                </div>
                                              </div>
                                              {savedTutorClass && (
                                                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 m-0">
                                                  <span className="font-semibold text-slate-600 dark:text-slate-300">Class:</span> {savedTutorClass}
                                                </p>
                                              )}
                                              <div className="rounded-lg border border-slate-100 dark:border-neutral-800 bg-slate-50/70 dark:bg-[#121212] px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
                                                {savedTutorNote}
                                              </div>
                                            </div>
                                          )}
                                          {hasTutorNote && !isTutorConfirmed ? (
                                            confirmCancelTutorNoteId === tutorIdStr ? (
                                              <div className="rounded-lg border border-blue-200 dark:border-blue-900/50 bg-blue-50/60 dark:bg-blue-950/25 p-2.5 space-y-2">
                                                <p className="m-0 text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                                                  Cancel and remove this pending note?
                                                </p>
                                                <div className="grid grid-cols-2 gap-2">
                                                  <button
                                                    type="button"
                                                    disabled={submittingAlertKey === `tutor_cancel_${tutorIdStr}`}
                                                    onClick={() => setConfirmCancelTutorNoteId(null)}
                                                    className="py-1.5 px-3 rounded-lg border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors cursor-pointer disabled:opacity-50"
                                                  >
                                                    Keep Note
                                                  </button>
                                                  <button
                                                    type="button"
                                                    disabled={submittingAlertKey === `tutor_cancel_${tutorIdStr}`}
                                                    onClick={() => handleCancelPrincipalTutorNote(tutorIdStr)}
                                                    className="py-1.5 px-3 rounded-lg text-xs font-bold text-white bg-[var(--brand)] hover:bg-[var(--brand-dark)] transition-colors cursor-pointer disabled:opacity-50"
                                                  >
                                                    {submittingAlertKey === `tutor_cancel_${tutorIdStr}` ? 'Cancelling...' : 'Confirm Cancel'}
                                                  </button>
                                                </div>
                                              </div>
                                            ) : (
                                              <div className="grid grid-cols-2 gap-2">
                                                <button
                                                  type="button"
                                                  onClick={() => setConfirmCancelTutorNoteId(tutorIdStr)}
                                                  className="py-1.5 px-3 rounded-lg border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer flex items-center justify-center shadow-2xs"
                                                >
                                                  Cancel
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setConfirmCancelTutorNoteId(null);
                                                    setTutorNoteInputByTutor((prev) => ({
                                                      ...prev,
                                                      [tutorIdStr]: savedTutorNote,
                                                    }));
                                                    setTutorNoteClassByTutor((prev) => ({
                                                      ...prev,
                                                      [tutorIdStr]: savedTutorClass,
                                                    }));
                                                    setEditingTutorNoteId(tutorIdStr);
                                                  }}
                                                  className="py-1.5 px-3 rounded-lg text-xs font-bold text-white bg-[var(--brand)] hover:bg-[var(--brand-dark)] transition-colors cursor-pointer flex items-center justify-center shadow-2xs"
                                                >
                                                  Edit Note
                                                </button>
                                              </div>
                                            )
                                          ) : (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setConfirmCancelTutorNoteId(null);
                                                setTutorNoteInputByTutor((prev) => ({
                                                  ...prev,
                                                  [tutorIdStr]: '',
                                                }));
                                                setTutorNoteClassByTutor((prev) => ({
                                                  ...prev,
                                                  [tutorIdStr]: group.classesHandled,
                                                }));
                                                setEditingTutorNoteId(tutorIdStr);
                                              }}
                                              className="w-full py-1.5 px-3 rounded-lg text-xs font-bold text-white bg-[var(--brand)] hover:bg-[var(--brand-dark)] transition-colors cursor-pointer flex items-center justify-center shadow-2xs"
                                            >
                                              {hasTutorNote ? 'Add New Note' : 'Add Note'}
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </div>

                                    {/* Collapsible Dropdown of Handled High-Risk Students */}
                                    {isExpanded && (
                                      <div className="border-t border-slate-100 dark:border-neutral-800/80 bg-slate-50/50 dark:bg-black/30 p-3 space-y-2.5 animate-in fade-in slide-in-from-top-1 duration-150">
                                        <div className="flex items-center justify-between px-0.5 pb-0.5">
                                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                            Handled Students ({group.students.length})
                                          </span>
                                          {group.tutorId !== 'unassigned' && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setShowRiskList(false);
                                                navigate(`/principal/analytics?tutorId=${group.tutorId}`);
                                              }}
                                              className="text-[10.5px] font-bold text-[var(--brand)] hover:underline flex items-center gap-1 cursor-pointer"
                                            >
                                              View Analytics
                                            </button>
                                          )}
                                        </div>

                                        <div className="flex flex-col gap-2">
                                          {group.students.map((row, studentIdx) => {
                                            const { grade: stGrade, section: stSection } = parseStudentGradeAndSection(row.student);
                                            const studentCascadeDelay = Math.min(studentIdx * 50, 500);
                                            return (
                                              <div
                                                key={`principal-student-${row.student.id}`}
                                                className="risk-card-cascade rounded-lg border border-rose-200 dark:border-rose-900/40 bg-white dark:bg-[#111111] p-3 space-y-2 shadow-2xs"
                                                style={{ animationDelay: `${studentCascadeDelay}ms` }}
                                              >
                                                <div className="flex items-start justify-between gap-2">
                                                  <div className="min-w-0 flex-1">
                                                    <p className="font-bold text-xs text-slate-900 dark:text-white truncate m-0">
                                                      {row.student.full_name}
                                                    </p>
                                                    <p className="text-[10.5px] text-slate-400 font-mono m-0 mt-0.5">
                                                      LRN: {row.student.lrn || 'N/A'} {stGrade && stSection ? `• ${stGrade} - ${stSection}` : ''}
                                                    </p>
                                                  </div>
                                                  <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wider bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60">
                                                    HIGH RISK
                                                  </span>
                                                </div>

                                                {/* Metrics */}
                                                <div className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-lg bg-rose-50/50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/30">
                                                  <span className="text-slate-600 dark:text-slate-400 text-[11px] font-medium">Composite Rating:</span>
                                                  <span className="font-extrabold text-rose-600 dark:text-rose-400">{parseFloat(row.compositeScore.toFixed(1)).toString()}%</span>
                                                </div>

                                                {/* Safety Gate or Recovery Targets Remark */}
                                                <div className="flex flex-col gap-1 pt-0.5">
                                                  {row.compositeScore >= RISK_THRESHOLDS.moderateMinComposite && row.attendanceRate <= RISK_THRESHOLDS.highAttendanceGate && (
                                                    <span className="inline-flex items-center rounded bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-800 dark:text-rose-200 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 leading-snug">
                                                      Despite current composite rating, student is marked high risk due to the attendance rate being {RISK_THRESHOLDS.highAttendanceGate}% or less.
                                                    </span>
                                                  )}
                                                  {row.neededPresentAttendance > 0 && (
                                                    <span className="inline-flex items-center rounded bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-800 dark:text-rose-300 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50">
                                                      Need +{row.neededPresentAttendance} more Present records to improve risk level
                                                    </span>
                                                  )}
                                                  {row.neededPassedScores > 0 && (
                                                    <span className="inline-flex items-center rounded bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-800 dark:text-rose-300 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50">
                                                      Need +{row.neededPassedScores} more Passed records to improve risk level
                                                    </span>
                                                  )}
                                                  {row.neededPresentAttendance === 0 && row.neededPassedScores === 0 && (
                                                    <span className="inline-flex items-center rounded bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-800 dark:text-rose-300 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50">
                                                      Need +1 more Passed record to improve risk level
                                                    </span>
                                                  )}
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )
                        ) : riskAlertTab === 'inbox' ? (
                          tutorInboxNotes.length === 0 ? (
                            <p style={{ margin: 'auto', fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                              No unacknowledged notes from the Principal.
                            </p>
                          ) : (
                            <div className="flex flex-col gap-2.5">
                              {tutorInboxNotes.map((item) => renderRiskNoteNotificationCard(item, true))}
                            </div>
                          )
                        ) : riskAlertTab === 'history' ? (
                          tutorHistoryNotes.length === 0 ? (
                            <p style={{ margin: 'auto', fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                              No note history yet.
                            </p>
                          ) : (
                            <div className="flex flex-col gap-2.5">
                              {tutorHistoryNotes.map((item) => renderRiskNoteNotificationCard(item, false))}
                            </div>
                          )
                        ) : (
                          /* Tutor View */
                          (() => {
                            const visibleSections = selectedAlertClass === 'all'
                              ? tutorClassSections
                              : tutorClassSections.filter((cls) => cls.key === selectedAlertClass);

                            return (
                              <>
                                {visibleSections.map((cls) => {
                                  const sortedClassStudents = [...cls.students].sort((a, b) => {
                                    const aAck = Boolean(acknowledgedAlerts[a.student.id]);
                                    const bAck = Boolean(acknowledgedAlerts[b.student.id]);
                                    if (aAck !== bAck) {
                                      return aAck ? 1 : -1;
                                    }
                                    return 0;
                                  });

                                  return (
                                    <div key={`${selectedAlertClass}-${cls.key}`} className="flex flex-col gap-2">
                                      {/* Class label shown only in "all" view or when more than one section exists */}
                                      {(selectedAlertClass === 'all' && tutorClassSections.length > 1) && (
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.125rem' }}>
                                          <p style={{ margin: 0, fontSize: '0.72rem', fontWeight: 800, color: 'var(--risk-high-text)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                            {cls.label}
                                          </p>
                                          <span style={{ background: 'var(--risk-high-badge-bg)', color: 'var(--risk-high-text)', fontSize: '0.72rem', fontWeight: 800, borderRadius: '99px', padding: '2px 8px', border: '1px solid var(--risk-high-border)' }}>
                                            {cls.students.length}
                                          </span>
                                        </div>
                                      )}

                                      {cls.students.length === 0 ? (
                                        <div className="risk-card-cascade" style={{ background: 'var(--surface-card)', border: '1px solid var(--risk-high-border)', borderRadius: '8px', padding: '0.75rem', textAlign: 'center' }}>
                                          <p style={{ fontSize: '0.8rem', color: 'var(--risk-high-text)', margin: 0 }}>
                                            No high-risk students detected.
                                          </p>
                                        </div>
                                      ) : (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                                          {sortedClassStudents.map((row, studentIdx) => {
                                            const stIdStr = String(row.student.id);
                                            const savedStudentNote = studentAlertNotes[stIdStr] || '';
                                            const hasStudentNote = Boolean(acknowledgedAlerts[stIdStr] || savedStudentNote);
                                            const isStudentConfirmed = Boolean(studentNoteRecipientAck[stIdStr]);
                                            const isEditingStudent = editingStudentNoteId === stIdStr;
                                            const draftStudentNote =
                                              studentNoteInputByStudent[stIdStr] ?? savedStudentNote;
                                            const isSubmittingStudent =
                                              submittingAlertKey === `student_${stIdStr}`;

                                            return (
                                              <div
                                                key={`high-${selectedAlertClass}-${cls.key}-${row.student.id}`}
                                                className="risk-card-cascade rounded-xl border border-rose-200 dark:border-rose-900/40 bg-white dark:bg-[#0A0A0A] p-3.5 space-y-2.5 shadow-2xs"
                                                style={{ animationDelay: `${Math.min(studentIdx * 50, 500)}ms` }}
                                              >
                                                <div className="flex items-start justify-between gap-2">
                                                  <Link
                                                    to={`/tutor/students/${row.student.id}`}
                                                    state={{ from: 'dashboard' }}
                                                    onClick={() => setShowRiskList(false)}
                                                    className="group min-w-0 flex-1 no-underline"
                                                  >
                                                    <p className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white group-hover:text-[var(--brand)] transition-colors truncate m-0">
                                                      {row.student.full_name}
                                                    </p>
                                                    <p className="text-[11px] text-slate-400 font-mono m-0 mt-0.5">
                                                      LRN: {row.student.lrn || 'N/A'}
                                                    </p>
                                                  </Link>
                                                  <div className="shrink-0 flex items-center gap-1 flex-wrap justify-end">
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60">
                                                      HIGH RISK
                                                    </span>
                                                  </div>
                                                </div>

                                                {/* Composite score */}
                                                <div className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-lg bg-rose-50/50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/30">
                                                  <span className="text-slate-600 dark:text-slate-400 text-[11px] font-medium">Composite Rating:</span>
                                                  <span className="font-extrabold text-rose-600 dark:text-rose-400">{parseFloat(row.compositeScore.toFixed(1)).toString()}%</span>
                                                </div>

                                                {/* Recovery targets */}
                                                <div className="flex flex-col gap-1.5 pt-0.5">
                                                  {row.compositeScore >= RISK_THRESHOLDS.moderateMinComposite && row.attendanceRate <= RISK_THRESHOLDS.highAttendanceGate && (
                                                    <span className="inline-flex items-center rounded bg-rose-50 px-2.5 py-1 text-[10.5px] font-medium text-rose-800 dark:text-rose-200 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 leading-snug">
                                                      Despite current composite rating, student is marked high risk due to the attendance rate being {RISK_THRESHOLDS.highAttendanceGate}% or less.
                                                    </span>
                                                  )}
                                                  {row.neededPresentAttendance > 0 && (
                                                    <span className="inline-flex items-center rounded bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 dark:text-rose-300 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50">
                                                      Need +{row.neededPresentAttendance} more Present records to improve risk level
                                                    </span>
                                                  )}
                                                  {row.neededPassedScores > 0 && (
                                                    <span className="inline-flex items-center rounded bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 dark:text-rose-300 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50">
                                                      Need +{row.neededPassedScores} more Passed records to improve risk level
                                                    </span>
                                                  )}
                                                  {row.neededPresentAttendance === 0 && row.neededPassedScores === 0 && (
                                                    <span className="inline-flex items-center rounded bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 dark:text-rose-300 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50">
                                                      Need +1 more Passed record to improve risk level
                                                    </span>
                                                  )}
                                                </div>

                                                {/* Tutor Note & Acknowledge Section per Student */}
                                                <div className="pt-2 border-t border-slate-100 dark:border-neutral-800">
                                                  {isEditingStudent ? (
                                                    <div className="space-y-2">
                                                      <textarea
                                                        rows={2}
                                                        value={draftStudentNote}
                                                        onChange={(e) =>
                                                          setStudentNoteInputByStudent((prev) => ({
                                                            ...prev,
                                                            [stIdStr]: e.target.value,
                                                          }))
                                                        }
                                                        placeholder="Add a note"
                                                        className="w-full rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-[#121212] px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15 outline-none resize-none"
                                                      />
                                                      <div className="flex items-center justify-end gap-2">
                                                        <button
                                                          type="button"
                                                          disabled={isSubmittingStudent}
                                                          onClick={() => setEditingStudentNoteId(null)}
                                                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
                                                        >
                                                          Cancel
                                                        </button>
                                                        <button
                                                          type="button"
                                                          disabled={!draftStudentNote.trim() || isSubmittingStudent}
                                                          onClick={() => handleSaveStudentAlertNote(row)}
                                                          className="py-1.5 px-3 rounded-lg text-xs font-bold text-white bg-[var(--brand)] hover:bg-[var(--brand-dark)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-2xs"
                                                        >
                                                          {isSubmittingStudent
                                                            ? 'Saving...'
                                                            : 'Save Note'}
                                                        </button>
                                                      </div>
                                                    </div>
                                                  ) : (
                                                    <div className="space-y-2">
                                                      {hasStudentNote && (
                                                        <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] p-3 space-y-2 shadow-2xs">
                                                          <div className="flex items-start justify-between gap-2">
                                                            <span className="text-[11px] font-bold leading-snug text-slate-900 dark:text-white break-words min-w-0 flex-1">
                                                              Note to Student {formatStudentName(row.student)}
                                                            </span>
                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                              {isStudentConfirmed ? (
                                                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60 shrink-0">
                                                                  Acknowledged
                                                                </span>
                                                              ) : (
                                                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60 shrink-0">
                                                                  Sent
                                                                </span>
                                                              )}
                                                            </div>
                                                          </div>
                                                          {savedStudentNote && (
                                                            <div className="rounded-lg border border-slate-100 dark:border-neutral-800 bg-slate-50/70 dark:bg-[#121212] px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
                                                              {savedStudentNote}
                                                            </div>
                                                          )}
                                                        </div>
                                                      )}
                                                      {hasStudentNote && !isStudentConfirmed ? (
                                                        confirmCancelStudentNoteId === stIdStr ? (
                                                          <div className="rounded-lg border border-blue-200 dark:border-blue-900/50 bg-blue-50/60 dark:bg-blue-950/25 p-2.5 space-y-2">
                                                            <p className="m-0 text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                                                              Cancel and remove this pending note?
                                                            </p>
                                                            <div className="grid grid-cols-2 gap-2">
                                                              <button
                                                                type="button"
                                                                disabled={submittingAlertKey === `student_cancel_${stIdStr}`}
                                                                onClick={() => setConfirmCancelStudentNoteId(null)}
                                                                className="py-1.5 px-3 rounded-lg border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-neutral-900 transition-colors cursor-pointer disabled:opacity-50"
                                                              >
                                                                Keep Note
                                                              </button>
                                                              <button
                                                                type="button"
                                                                disabled={submittingAlertKey === `student_cancel_${stIdStr}`}
                                                                onClick={() => handleCancelStudentAlertNote(row)}
                                                                className="py-1.5 px-3 rounded-lg text-xs font-bold text-white bg-[var(--brand)] hover:bg-[var(--brand-dark)] transition-colors cursor-pointer disabled:opacity-50"
                                                              >
                                                                {submittingAlertKey === `student_cancel_${stIdStr}` ? 'Cancelling...' : 'Confirm Cancel'}
                                                              </button>
                                                            </div>
                                                          </div>
                                                        ) : (
                                                          <div className="grid grid-cols-2 gap-2">
                                                            <button
                                                              type="button"
                                                              onClick={() => setConfirmCancelStudentNoteId(stIdStr)}
                                                              className="py-1.5 px-3 rounded-lg border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer flex items-center justify-center shadow-2xs"
                                                            >
                                                              Cancel
                                                            </button>
                                                            <button
                                                              type="button"
                                                              onClick={() => {
                                                                setConfirmCancelStudentNoteId(null);
                                                                setStudentNoteInputByStudent((prev) => ({
                                                                  ...prev,
                                                                  [stIdStr]: savedStudentNote,
                                                                }));
                                                                setEditingStudentNoteId(stIdStr);
                                                              }}
                                                              className="py-1.5 px-3 rounded-lg text-xs font-bold text-white bg-[var(--brand)] hover:bg-[var(--brand-dark)] transition-colors cursor-pointer flex items-center justify-center shadow-2xs"
                                                            >
                                                              Edit Note
                                                            </button>
                                                          </div>
                                                        )
                                                      ) : (
                                                        <button
                                                          type="button"
                                                          onClick={() => {
                                                            setConfirmCancelStudentNoteId(null);
                                                            setStudentNoteInputByStudent((prev) => ({
                                                              ...prev,
                                                              [stIdStr]: '',
                                                            }));
                                                            setEditingStudentNoteId(stIdStr);
                                                          }}
                                                          className="w-full py-1.5 px-3 rounded-lg text-xs font-bold text-white bg-[var(--brand)] hover:bg-[var(--brand-dark)] transition-colors cursor-pointer flex items-center justify-center shadow-2xs"
                                                        >
                                                          {hasStudentNote ? 'Add New Note' : 'Add Note'}
                                                        </button>
                                                      )}
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </>
                            );
                          })()
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Universal Notification Bell (School Admin & Super Admin) */}
            {(user?.role === 'admin' || user?.is_superuser) && (
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowEditRequestsModal((prev) => {
                      const next = !prev;
                      if (next) {
                        markNotificationsAsSeen();
                      }
                      return next;
                    });
                    setShowRiskList(false);
                    setProfileMenuOpen(false);
                    setIsEditBellRinging(true);
                    setEditBellRingKey((prev) => prev + 1);
                  }}
                  aria-label="Notifications"
                  title={
                    displayNotifBadgeCount > 0
                      ? `${displayNotifBadgeCount} Notification(s) Pending Review`
                      : 'Notifications'
                  }
                  style={{
                    position: 'relative',
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    background: showEditRequestsModal ? 'var(--brand)' : 'var(--surface-muted)',
                    border: `1px solid ${showEditRequestsModal ? 'var(--brand)' : 'var(--slate-200)'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: showEditRequestsModal ? '#FFFFFF' : 'var(--text-secondary)',
                    transition: 'var(--transition-fast)',
                  }}
                  onMouseDown={(e) => {
                    e.currentTarget.style.transform = 'scale(0.93)';
                  }}
                  onMouseUp={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                  }}
                  onMouseEnter={(e) => {
                    if (!showEditRequestsModal) {
                      e.currentTarget.style.background = 'var(--brand-light)';
                      e.currentTarget.style.color = 'var(--brand-dark)';
                      e.currentTarget.style.borderColor = 'var(--brand-border)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                    if (!showEditRequestsModal) {
                      e.currentTarget.style.background = 'var(--surface-muted)';
                      e.currentTarget.style.color = 'var(--text-secondary)';
                      e.currentTarget.style.borderColor = 'var(--slate-200)';
                    } else {
                      e.currentTarget.style.background = 'var(--brand)';
                      e.currentTarget.style.color = '#FFFFFF';
                      e.currentTarget.style.borderColor = 'var(--brand)';
                    }
                  }}
                >
                  <span
                    key={editBellRingKey}
                    className={isEditBellRinging ? 'animate-bell-shake' : ''}
                    onAnimationEnd={() => setIsEditBellRinging(false)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transformOrigin: 'top center',
                    }}
                  >
                    <Bell size={17} />
                  </span>
                  <SynchronizedPulseBadge count={displayNotifBadgeCount} />
                </button>

                {/* Edit Request Notifications Dropdown Popup */}
                <StudentEditRequestsModal
                  isOpen={showEditRequestsModal}
                  onClose={() => setShowEditRequestsModal(false)}
                  onRequestReviewed={() => {
                    fetchEditRequests();
                    fetchTickets();
                    fetchAnnouncements();
                  }}
                />
              </div>
            )}

            {/* Universal Notification Bell (Tutor, Faculty, Principal) */}
            {(user?.role === 'tutor' || user?.role === 'principal') && (
              <div style={{ position: 'relative', zIndex: shouldRenderTutorNotif ? 80 : 1 }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowTutorNotifications((prev) => {
                      const next = !prev;
                      if (next) {
                        markNotificationsAsSeen();
                      }
                      return next;
                    });
                    setShowRiskList(false);
                    setShowStudentEditRequests(false);
                    setProfileMenuOpen(false);
                    setIsBellRinging(true);
                    setBellRingKey((prev) => prev + 1);
                  }}
                  aria-label="Notifications"
                  title={
                    displayNotifBadgeCount > 0
                      ? `${displayNotifBadgeCount} Notification(s)`
                      : 'Notifications'
                  }
                  style={{
                    position: 'relative',
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    background: showTutorNotifications ? 'var(--brand)' : 'var(--surface-muted)',
                    border: `1px solid ${showTutorNotifications ? 'var(--brand)' : 'var(--slate-200)'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: showTutorNotifications ? '#FFFFFF' : 'var(--text-secondary)',
                    transition: 'var(--transition-fast)',
                  }}
                  onMouseDown={(e) => {
                    e.currentTarget.style.transform = 'scale(0.93)';
                  }}
                  onMouseUp={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                  }}
                  onMouseEnter={(e) => {
                    if (!showTutorNotifications) {
                      e.currentTarget.style.background = 'var(--brand-light)';
                      e.currentTarget.style.color = 'var(--brand-dark)';
                      e.currentTarget.style.borderColor = 'var(--brand-border)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                    if (!showTutorNotifications) {
                      e.currentTarget.style.background = 'var(--surface-muted)';
                      e.currentTarget.style.color = 'var(--text-secondary)';
                      e.currentTarget.style.borderColor = 'var(--slate-200)';
                    } else {
                      e.currentTarget.style.background = 'var(--brand)';
                      e.currentTarget.style.color = '#FFFFFF';
                      e.currentTarget.style.borderColor = 'var(--brand)';
                    }
                  }}
                >
                  <span
                    key={bellRingKey}
                    className={isBellRinging ? 'animate-bell-shake' : ''}
                    onAnimationEnd={() => setIsBellRinging(false)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transformOrigin: 'top center',
                    }}
                  >
                    <Bell size={17} />
                  </span>
                  <SynchronizedPulseBadge count={displayNotifBadgeCount} />
                </button>

                {/* Notifications Dropdown */}
                {shouldRenderTutorNotif && (
                  <>
                    {/* Mobile Backdrop */}
                    <div
                      className={`fixed inset-0 z-[75] bg-transparent sm:hidden ${isTutorNotifClosing ? 'pointer-events-none' : ''
                        }`}
                      onClick={() => {
                        if (!isTutorNotifClosing) setShowTutorNotifications(false);
                      }}
                      aria-hidden="true"
                    />

                    {/* Notification Panel */}
                    <div
                      className={`${isTutorNotifClosing ? 'popover-pop-out' : 'popover-pop-in'
                        } fixed inset-x-2.5 top-16 sm:absolute sm:inset-auto sm:right-0 sm:top-[calc(100%+8px)] sm:w-[420px] max-w-[calc(100vw-20px)] bg-[var(--surface-card)] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-xl shadow-2xl sm:shadow-xl z-[80] overflow-hidden`}
                    >
                      <div
                        style={{
                          padding: '1rem 1.25rem 0.625rem',
                          background: 'var(--surface-card)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                          Notifications
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowTutorNotifications(false)}
                          aria-label="Close notifications"
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '8px',
                            border: 'none',
                            background: 'transparent',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            color: 'var(--text-muted)',
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--slate-100)'; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                        >
                          <X size={16} />
                        </button>
                      </div>

                      {/* Filter Tabs Bar */}
                      <div
                        className="no-scrollbar"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          padding: '0.25rem 1.25rem 0.625rem',
                          background: 'var(--surface-card)',
                          overflowX: 'auto',
                          flexWrap: 'nowrap',
                          WebkitOverflowScrolling: 'touch',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setUserNotificationFilter('all')}
                          style={{
                            padding: '3px 7px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            border: 'none',
                            cursor: 'pointer',
                            flexShrink: 0,
                            background: userNotificationFilter === 'all' ? '#0052B7' : 'var(--slate-100)',
                            color: userNotificationFilter === 'all' ? '#FFFFFF' : 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          ALL ({myEditRequests.length + myTickets.length + systemAnnouncements.length + SYSTEM_UPDATES.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setUserNotificationFilter('tickets')}
                          style={{
                            padding: '3px 7px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            border: 'none',
                            cursor: 'pointer',
                            flexShrink: 0,
                            background: userNotificationFilter === 'tickets' ? '#0052B7' : 'var(--slate-100)',
                            color: userNotificationFilter === 'tickets' ? '#FFFFFF' : 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          TICKETS ({myTickets.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setUserNotificationFilter('edits')}
                          style={{
                            padding: '3px 7px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            border: 'none',
                            cursor: 'pointer',
                            flexShrink: 0,
                            background: userNotificationFilter === 'edits' ? '#0052B7' : 'var(--slate-100)',
                            color: userNotificationFilter === 'edits' ? '#FFFFFF' : 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          EDITS ({myEditRequests.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setUserNotificationFilter('updates')}
                          style={{
                            padding: '3px 7px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            border: 'none',
                            cursor: 'pointer',
                            flexShrink: 0,
                            background: userNotificationFilter === 'updates' ? '#0052B7' : 'var(--slate-100)',
                            color: userNotificationFilter === 'updates' ? '#FFFFFF' : 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          UPDATES ({systemAnnouncements.length + SYSTEM_UPDATES.length})
                        </button>
                      </div>

                      {/* Notifications List Body - Unified Inbox */}
                      <div
                        style={{
                          height: '420px',
                          maxHeight: 'calc(100vh - 140px)',
                          overflowY: 'auto',
                          background: 'var(--surface-card)',
                          padding: '0.5rem 1.25rem 1rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.65rem',
                        }}
                      >
                        {(() => {
                          type InboxItem =
                            | ({ itemKind: 'system' } & (typeof SYSTEM_UPDATES)[number])
                            | ({ itemKind: 'announcement' } & SystemAnnouncementItem)
                            | ({ itemKind: 'edit' } & StudentEditRequest)
                            | ({ itemKind: 'ticket' } & SupportTicketItem);

                          const allInbox: InboxItem[] = [
                            ...systemAnnouncements.map((a) => ({ ...a, itemKind: 'announcement' as const })),
                            ...SYSTEM_UPDATES.map((u) => ({ ...u, itemKind: 'system' as const })),
                            ...myEditRequests.map((req) => ({ ...req, itemKind: 'edit' as const })),
                            ...myTickets.map((t) => ({ ...t, itemKind: 'ticket' as const })),
                          ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

                          const compiledInbox = allInbox.filter((item) => {
                            if (userNotificationFilter === 'all') return true;
                            if (userNotificationFilter === 'tickets') return item.itemKind === 'ticket';
                            if (userNotificationFilter === 'edits') return item.itemKind === 'edit';
                            if (userNotificationFilter === 'updates') return item.itemKind === 'announcement' || item.itemKind === 'system';
                            return true;
                          });

                          if (compiledInbox.length === 0) {
                            return (
                              <p style={{ margin: 'auto', fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                                No notifications yet.
                              </p>
                            );
                          }

                          return compiledInbox.map((item) => {
                            if (item.itemKind === 'announcement') {
                              return renderSystemAnnouncementCard(item);
                            }
                            if (item.itemKind === 'system') {
                              return <SystemUpdateNotification key={item.id} update={item} />;
                            }
                            if (item.itemKind === 'ticket') {
                              return renderTicketNotificationCard(item);
                            }

                            const req = item;
                            const isPending = req.status === 'pending';
                            const isApproved = req.status === 'approved';
                            const isRejected = req.status === 'rejected';

                            const cardBg = isPending
                              ? 'rgba(245, 158, 11, 0.05)'
                              : isApproved
                                ? 'rgba(34, 197, 94, 0.05)'
                                : 'rgba(239, 68, 68, 0.05)';

                            const cardBorder = isPending
                              ? 'rgba(245, 158, 11, 0.3)'
                              : isApproved
                                ? 'rgba(34, 197, 94, 0.3)'
                                : 'rgba(239, 68, 68, 0.3)';

                            const displayName = req.request_type === 'staff'
                              ? 'Personal Profile Update'
                              : (req.student_name ? `${req.student_name} (Student)` : 'Profile Details Update');

                            return (
                              <div
                                key={req.id}
                                style={{
                                  background: cardBg,
                                  border: `1px solid ${cardBorder}`,
                                  borderRadius: '10px',
                                  padding: '0.75rem 0.85rem',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '0.35rem',
                                }}
                              >
                                {/* Header with Title, Status Badge, and Upper Right Date/Time */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                                    <p style={{ margin: 0, fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {displayName}
                                    </p>
                                    <div style={{ flexShrink: 0 }}>
                                      {isPending && (
                                        <span style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(245, 158, 11, 0.15)', color: '#D97706', fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                                          Pending
                                        </span>
                                      )}
                                      {isApproved && (
                                        <span style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(34, 197, 94, 0.15)', color: '#16A34A', fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                                          Approved
                                        </span>
                                      )}
                                      {isRejected && (
                                        <span style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(239, 68, 68, 0.15)', color: '#DC2626', fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                                          Rejected
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <span style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                    {new Date(req.created_at).toLocaleDateString(undefined, {
                                      month: 'short',
                                      day: 'numeric',
                                      year: 'numeric',
                                    })} • {new Date(req.created_at).toLocaleTimeString(undefined, {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>

                                {/* Proposed details */}
                                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                                  <div>
                                    <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>Proposed Name: </span>
                                    <span>{req.proposed_last_name}, {req.proposed_first_name} {req.proposed_middle_name || ''}</span>
                                  </div>
                                  {req.request_type !== 'staff' && (req.proposed_aral_level || req.proposed_lrn) && (
                                    <div style={{ display: 'flex', gap: '0.75rem', marginTop: '2px' }}>
                                      {req.proposed_aral_level && (
                                        <span>
                                          <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>Level: </span>
                                          <span style={{ fontWeight: 700 }}>{formatAralLevel(req.proposed_aral_level)}</span>
                                        </span>
                                      )}
                                      {req.proposed_lrn && (
                                        <span>
                                          <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>LRN: </span>
                                          <span>{req.proposed_lrn}</span>
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>

                                {/* Review outcome notes */}
                                {isApproved && (
                                  <div style={{ marginTop: '2px', padding: '4px 6px', background: 'rgba(34, 197, 94, 0.12)', borderRadius: '4px', fontSize: '0.72rem', color: '#15803D', fontWeight: 600 }}>
                                    Profile update approved and applied by {getReviewerLabel(req)}.
                                  </div>
                                )}
                                {isRejected && (
                                  <div className="mt-0.5 px-1.5 py-1 rounded bg-rose-50 dark:bg-rose-950/40 text-[0.72rem] text-rose-700 dark:text-rose-300 font-semibold border border-rose-100 dark:border-rose-900/50">
                                    Rejected by {getReviewerLabel(req)}: {req.rejection_reason || 'No specific reason provided.'}
                                  </div>
                                )}
                                {isPending && (
                                  <div className="mt-0.5 text-[0.7rem] font-medium text-amber-700 dark:text-amber-400">
                                    Waiting for administrator approval.
                                  </div>
                                )}
                              </div>
                            );
                          });
                        })()}
                      </div>

                      {/* Clear Resolved Action Footer */}
                      {myTickets.some((t) => t.status === 'RESOLVED' || t.status === 'DISMISSED') && (
                        <div
                          style={{
                            padding: '0.5rem 1rem',
                            borderTop: '1px solid var(--slate-200)',
                            display: 'flex',
                            justifyContent: 'flex-end',
                            background: 'var(--surface-muted)',
                          }}
                        >
                          <button
                            type="button"
                            disabled={isClearingResolved}
                            onClick={handleClearResolvedTickets}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              color: '#D97706',
                              cursor: isClearingResolved ? 'default' : 'pointer',
                            }}
                          >
                            {isClearingResolved ? 'Clearing...' : 'Clear Resolved Tickets'}
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Student Notifications (Bell Icon) */}
            {user?.role === 'student' && (
              <div style={{ position: 'relative', zIndex: shouldRenderStudentNotif ? 80 : 1 }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowStudentEditRequests((prev) => {
                      const next = !prev;
                      if (next) {
                        markNotificationsAsSeen();
                      }
                      return next;
                    });
                    setShowRiskList(false);
                    setProfileMenuOpen(false);
                    setIsBellRinging(true);
                    setBellRingKey((prev) => prev + 1);
                  }}
                  aria-label="Notifications"
                  title={
                    displayNotifBadgeCount > 0
                      ? `${displayNotifBadgeCount} Notification(s) Pending Review`
                      : 'Notifications'
                  }
                  style={{
                    position: 'relative',
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    background: showStudentEditRequests ? 'var(--brand)' : 'var(--surface-muted)',
                    border: `1px solid ${showStudentEditRequests ? 'var(--brand)' : 'var(--slate-200)'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: showStudentEditRequests ? '#FFFFFF' : 'var(--text-secondary)',
                    transition: 'var(--transition-fast)',
                  }}
                  onMouseDown={(e) => {
                    e.currentTarget.style.transform = 'scale(0.93)';
                  }}
                  onMouseUp={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                  }}
                  onMouseEnter={(e) => {
                    if (!showStudentEditRequests) {
                      e.currentTarget.style.background = 'var(--brand-light)';
                      e.currentTarget.style.color = 'var(--brand-dark)';
                      e.currentTarget.style.borderColor = 'var(--brand-border)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                    if (!showStudentEditRequests) {
                      e.currentTarget.style.background = 'var(--surface-muted)';
                      e.currentTarget.style.color = 'var(--text-secondary)';
                      e.currentTarget.style.borderColor = 'var(--slate-200)';
                    } else {
                      e.currentTarget.style.background = 'var(--brand)';
                      e.currentTarget.style.color = '#FFFFFF';
                      e.currentTarget.style.borderColor = 'var(--brand)';
                    }
                  }}
                >
                  <span
                    key={bellRingKey}
                    className={isBellRinging ? 'animate-bell-shake' : ''}
                    onAnimationEnd={() => setIsBellRinging(false)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transformOrigin: 'top center',
                    }}
                  >
                    <Bell size={17} />
                  </span>
                  <SynchronizedPulseBadge count={displayNotifBadgeCount} />
                </button>

                {/* Student Notifications Dropdown */}
                {shouldRenderStudentNotif && (
                  <>
                    {/* Mobile Backdrop */}
                    <div
                      className={`fixed inset-0 z-[75] bg-transparent sm:hidden ${isStudentNotifClosing ? 'pointer-events-none' : ''
                        }`}
                      onClick={() => {
                        if (!isStudentNotifClosing) setShowStudentEditRequests(false);
                      }}
                      aria-hidden="true"
                    />

                    {/* Notification Panel */}
                    <div
                      className={`${isStudentNotifClosing ? 'popover-pop-out' : 'popover-pop-in'
                        } fixed inset-x-2.5 top-16 sm:absolute sm:inset-auto sm:right-0 sm:top-[calc(100%+8px)] sm:w-[410px] max-w-[calc(100vw-20px)] bg-[var(--surface-card)] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-xl shadow-2xl sm:shadow-xl z-[80] overflow-hidden`}
                    >
                      <div
                        style={{
                          padding: '1rem 1.25rem 0.625rem',
                          background: 'var(--surface-card)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                          Notifications
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowStudentEditRequests(false)}
                          aria-label="Close notifications"
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '8px',
                            border: 'none',
                            background: 'transparent',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            color: 'var(--text-muted)',
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--slate-100)'; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                        >
                          <X size={16} />
                        </button>
                      </div>

                      {/* Filter Tabs Bar */}
                      <div
                        className="no-scrollbar"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          padding: '0.25rem 1.25rem 0.625rem',
                          background: 'var(--surface-card)',
                          overflowX: 'auto',
                          flexWrap: 'nowrap',
                          WebkitOverflowScrolling: 'touch',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setUserNotificationFilter('all')}
                          style={{
                            padding: '3px 7px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            border: 'none',
                            cursor: 'pointer',
                            flexShrink: 0,
                            background: userNotificationFilter === 'all' ? '#0052B7' : 'var(--slate-100)',
                            color: userNotificationFilter === 'all' ? '#FFFFFF' : 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          ALL ({myEditRequests.length + myTickets.length + systemAnnouncements.length + SYSTEM_UPDATES.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setUserNotificationFilter('tickets')}
                          style={{
                            padding: '3px 7px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            border: 'none',
                            cursor: 'pointer',
                            flexShrink: 0,
                            background: userNotificationFilter === 'tickets' ? '#0052B7' : 'var(--slate-100)',
                            color: userNotificationFilter === 'tickets' ? '#FFFFFF' : 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          TICKETS ({myTickets.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setUserNotificationFilter('edits')}
                          style={{
                            padding: '3px 7px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            border: 'none',
                            cursor: 'pointer',
                            flexShrink: 0,
                            background: userNotificationFilter === 'edits' ? '#0052B7' : 'var(--slate-100)',
                            color: userNotificationFilter === 'edits' ? '#FFFFFF' : 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          EDITS ({myEditRequests.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setUserNotificationFilter('updates')}
                          style={{
                            padding: '3px 7px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            border: 'none',
                            cursor: 'pointer',
                            flexShrink: 0,
                            background: userNotificationFilter === 'updates' ? '#0052B7' : 'var(--slate-100)',
                            color: userNotificationFilter === 'updates' ? '#FFFFFF' : 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          UPDATES ({systemAnnouncements.length + SYSTEM_UPDATES.length})
                        </button>
                      </div>

                      {/* Notifications List Body - Unified Inbox */}
                      <div
                        style={{
                          height: '420px',
                          maxHeight: 'calc(100vh - 140px)',
                          overflowY: 'auto',
                          background: 'var(--surface-card)',
                          padding: '0.5rem 1.25rem 1rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.65rem',
                        }}
                      >
                        {(() => {
                          type InboxItem =
                            | ({ itemKind: 'system' } & (typeof SYSTEM_UPDATES)[number])
                            | ({ itemKind: 'announcement' } & SystemAnnouncementItem)
                            | ({ itemKind: 'edit' } & StudentEditRequest)
                            | ({ itemKind: 'ticket' } & SupportTicketItem);

                          const allInbox: InboxItem[] = [
                            ...systemAnnouncements.map((a) => ({ ...a, itemKind: 'announcement' as const })),
                            ...SYSTEM_UPDATES.map((u) => ({ ...u, itemKind: 'system' as const })),
                            ...myEditRequests.map((req) => ({ ...req, itemKind: 'edit' as const })),
                            ...myTickets.map((t) => ({ ...t, itemKind: 'ticket' as const })),
                          ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

                          const compiledInbox = allInbox.filter((item) => {
                            if (userNotificationFilter === 'all') return true;
                            if (userNotificationFilter === 'tickets') return item.itemKind === 'ticket';
                            if (userNotificationFilter === 'edits') return item.itemKind === 'edit';
                            if (userNotificationFilter === 'updates') return item.itemKind === 'announcement' || item.itemKind === 'system';
                            return true;
                          });

                          if (compiledInbox.length === 0) {
                            return (
                              <p style={{ margin: 'auto', fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                                No notifications yet.
                              </p>
                            );
                          }

                          return compiledInbox.map((item) => {
                            if (item.itemKind === 'announcement') {
                              return renderSystemAnnouncementCard(item);
                            }
                            if (item.itemKind === 'system') {
                              return <SystemUpdateNotification key={item.id} update={item} />;
                            }
                            if (item.itemKind === 'ticket') {
                              return renderTicketNotificationCard(item);
                            }

                            const req = item;
                            const isPending = req.status === 'pending';
                            const isApproved = req.status === 'approved';
                            const isRejected = req.status === 'rejected';

                            const cardBg = isPending
                              ? 'rgba(245, 158, 11, 0.05)'
                              : isApproved
                                ? 'rgba(34, 197, 94, 0.05)'
                                : 'rgba(239, 68, 68, 0.05)';

                            const cardBorder = isPending
                              ? 'rgba(245, 158, 11, 0.3)'
                              : isApproved
                                ? 'rgba(34, 197, 94, 0.3)'
                                : 'rgba(239, 68, 68, 0.3)';

                            return (
                              <div
                                key={req.id}
                                style={{
                                  background: cardBg,
                                  border: `1px solid ${cardBorder}`,
                                  borderRadius: '10px',
                                  padding: '0.75rem 0.85rem',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '0.35rem',
                                }}
                              >
                                {/* Header with Title, Status Badge, and Upper Right Date/Time */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                                    <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                      Profile Details Update
                                    </p>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                      {isPending && (
                                        <span style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(245, 158, 11, 0.15)', color: '#D97706', fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                                          Pending
                                        </span>
                                      )}
                                      {isApproved && (
                                        <span style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(34, 197, 94, 0.15)', color: '#16A34A', fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                                          Approved
                                        </span>
                                      )}
                                      {isRejected && (
                                        <span style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(239, 68, 68, 0.15)', color: '#DC2626', fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '99px', textTransform: 'uppercase' }}>
                                          Rejected
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <span style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                    {new Date(req.created_at).toLocaleDateString(undefined, {
                                      month: 'short',
                                      day: 'numeric',
                                      year: 'numeric',
                                    })} • {new Date(req.created_at).toLocaleTimeString(undefined, {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>

                                {/* Proposed details */}
                                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                                  <div>
                                    <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>Proposed Name: </span>
                                    <span>{req.proposed_last_name}, {req.proposed_first_name} {req.proposed_middle_name || ''}</span>
                                  </div>
                                  {(req.proposed_aral_level || req.proposed_lrn) && (
                                    <div style={{ display: 'flex', gap: '0.75rem', marginTop: '2px' }}>
                                      {req.proposed_aral_level && (
                                        <span>
                                          <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>Level: </span>
                                          <span style={{ fontWeight: 700 }}>{formatAralLevel(req.proposed_aral_level)}</span>
                                        </span>
                                      )}
                                      {req.proposed_lrn && (
                                        <span>
                                          <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>LRN: </span>
                                          <span>{req.proposed_lrn}</span>
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>

                                {/* Review outcome notes */}
                                {isApproved && (
                                  <div style={{ marginTop: '2px', padding: '4px 6px', background: 'rgba(34, 197, 94, 0.12)', borderRadius: '4px', fontSize: '0.72rem', color: '#15803D', fontWeight: 600 }}>
                                    Profile update approved and applied by {getReviewerLabel(req)}.
                                  </div>
                                )}
                                {isRejected && (
                                  <div className="mt-0.5 px-1.5 py-1 rounded bg-rose-50 dark:bg-rose-950/40 text-[0.72rem] text-rose-700 dark:text-rose-300 font-semibold border border-rose-100 dark:border-rose-900/50">
                                    Rejected by {getReviewerLabel(req)}: {req.rejection_reason || 'No specific reason provided.'}
                                  </div>
                                )}
                                {isPending && (
                                  <div className="mt-0.5 text-[0.7rem] font-medium text-amber-700 dark:text-amber-400">
                                    Waiting for administrator approval.
                                  </div>
                                )}
                              </div>
                            );
                          });
                        })()}
                      </div>

                      {/* Clear Resolved Action Footer */}
                      {myTickets.some((t) => t.status === 'RESOLVED' || t.status === 'DISMISSED') && (
                        <div
                          style={{
                            padding: '0.5rem 1rem',
                            borderTop: '1px solid var(--slate-200)',
                            display: 'flex',
                            justifyContent: 'flex-end',
                            background: 'var(--surface-muted)',
                          }}
                        >
                          <button
                            type="button"
                            disabled={isClearingResolved}
                            onClick={handleClearResolvedTickets}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              color: '#D97706',
                              cursor: isClearingResolved ? 'default' : 'pointer',
                            }}
                          >
                            {isClearingResolved ? 'Clearing...' : 'Clear Resolved Tickets'}
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Change Theme Toggle */}
            <ThemeToggle />
          </div>
        </header>

        {/* ── Content body ── */}
        <main className="relative z-0 flex-1 w-full min-w-0 max-w-full min-h-0 overflow-y-auto overflow-x-hidden p-3.5 sm:p-5 md:p-6 lg:p-8">
          <ErrorBoundary
            fallbackTitle="Dashboard View Error"
            fallbackMessage="An issue occurred while rendering this dashboard view. You can reload or navigate to another page using the sidebar."
          >
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>



      {/* Modern Profile Dropdown Menu (Sidebar Triggered) */}
      {/* Mobile backdrop only; hidden on desktop so it never intercepts hover cursor */}
      <div
        className={`fixed inset-0 z-[75] bg-black/10 dark:bg-black/25 lg:hidden transition-opacity duration-200 ${profileMenuOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        onClick={() => setProfileMenuOpen(false)}
        aria-hidden="true"
      />
      <div
        id="profile-dropdown-menu"
        className={`fixed z-[80] rounded-xl bg-white dark:bg-[#000000] border border-slate-200 dark:border-neutral-800 shadow-xl dark:shadow-2xl text-slate-700 dark:text-slate-200 before:content-[''] before:absolute ${isSidebarCollapsed && !isMobileDrawerOpen
          ? 'before:-left-4 before:top-0 before:bottom-0 before:w-4'
          : 'before:-bottom-4 before:left-0 before:right-0 before:h-4'
          } before:pointer-events-auto transition-all duration-200 ease-out origin-center ${profileMenuOpen
            ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto visible'
            : 'opacity-0 translate-y-2 scale-[0.96] pointer-events-none invisible'
          }`}
        style={{
          bottom: isSidebarCollapsed && !isMobileDrawerOpen ? '16px' : '72px',
          left: isMobileDrawerOpen ? '10px' : isSidebarCollapsed ? '76px' : '8px',
          width: isMobileDrawerOpen
            ? 'min(268px, calc(85vw - 20px))'
            : isSidebarCollapsed
              ? '224px'
              : '244px',
        }}
        onMouseEnter={handleProfileMouseEnter}
        onMouseLeave={handleProfileMouseLeave}
        role="menu"
        aria-hidden={!profileMenuOpen}
      >
        {/* Menu items */}
        <div className="flex flex-col overflow-hidden rounded-xl">
          <button
            type="button"
            onClick={() => {
              setProfileMenuOpen(false);
              setIsMobileDrawerOpen(false);
              navigate(getProfilePath());
            }}
            className={`group w-full flex items-center gap-3 px-4 py-2.5 text-xs sm:text-sm font-semibold transition-all duration-150 text-left cursor-pointer ${isProfileActive
              ? 'bg-[var(--brand)]/10 text-[var(--sidebar-active-text)] font-bold'
              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-neutral-900 hover:text-slate-900 dark:hover:text-white'
              }`}
            role="menuitem"
          >
            <UserIcon
              size={16}
              strokeWidth={isProfileActive ? 2.2 : 2}
              className={`transition-colors shrink-0 ${isProfileActive
                ? 'text-[var(--sidebar-active-text)]'
                : 'text-slate-400 dark:text-zinc-400 group-hover:text-slate-900 dark:group-hover:text-white'
                }`}
            />
            <span>Profile</span>
          </button>

          {!user?.is_superuser && (
            <button
              type="button"
              onClick={() => {
                setProfileMenuOpen(false);
                setIsMobileDrawerOpen(false);
                setShowReportProblemModal(true);
              }}
              className="group w-full flex items-center gap-3 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-neutral-900 hover:text-slate-900 dark:hover:text-white transition-all duration-150 text-left cursor-pointer"
              role="menuitem"
            >
              <HelpCircle
                size={16}
                strokeWidth={2}
                className="text-slate-400 dark:text-zinc-400 group-hover:text-slate-900 dark:group-hover:text-white transition-colors shrink-0"
              />
              <span>Report a Problem</span>
            </button>
          )}
        </div>

        <div className="border-t border-slate-100 dark:border-neutral-800" />

        <div className="flex flex-col">
          <button
            type="button"
            onClick={() => {
              setProfileMenuOpen(false);
              setIsMobileDrawerOpen(false);
              setShowLogoutConfirm(true);
            }}
            className="group w-full flex items-center gap-3 px-4 py-2.5 text-xs sm:text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300 transition-all duration-150 text-left cursor-pointer"
            role="menuitem"
          >
            <LogOut
              size={16}
              strokeWidth={2}
              className="text-red-600 dark:text-red-400 transition-colors shrink-0"
            />
            <span>Logout</span>
          </button>
        </div>
      </div>



      {/* Report a Problem Modal */}
      <ReportProblemModal
        isOpen={showReportProblemModal}
        onClose={() => {
          setShowReportProblemModal(false);
          fetchTickets();
        }}
      />

      {/* Logout Confirmation Modal */}
      {showLogoutConfirm &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in"
            onClick={() => setShowLogoutConfirm(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-confirm-title"
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-zinc-800 bg-[var(--surface-card)] p-6 shadow-2xl animate-fade-in-scale"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3">
                <h3
                  id="logout-confirm-title"
                  className="text-base font-semibold text-slate-900 dark:text-white leading-tight"
                  style={{ fontFamily: 'var(--font-heading)' }}
                >
                  Confirm Logout
                </h3>
                <p className="text-xs text-slate-400 dark:text-zinc-400 leading-tight mt-1">
                  End your active session
                </p>
              </div>

              <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-400 leading-relaxed">
                Are you sure you want to log out? You will need to sign in again to access your account.
              </p>

              <div className="mt-6 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowLogoutConfirm(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLogoutConfirm(false);
                    handleLogout();
                  }}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 active:bg-red-800 text-xs sm:text-sm font-medium text-white shadow-xs transition-colors cursor-pointer"
                >
                  Log out
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Note & Alert Acknowledgment Confirmation Toast */}
      {alertNoteToast &&
        createPortal(
          <aside
            aria-live="polite"
            className={`fixed top-5 right-5 z-[9999] max-w-sm w-[calc(100vw-2.5rem)] rounded-lg border bg-white dark:bg-[#111111] p-3.5 shadow-xl animate-in fade-in slide-in-from-top-3 duration-200 ${alertNoteToast.tone === 'error'
              ? 'border-rose-200 dark:border-rose-800/60'
              : 'border-emerald-200 dark:border-emerald-800/60'
              }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                className={`text-xs font-bold m-0 ${alertNoteToast.tone === 'error'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
                  }`}
              >
                {alertNoteToast.title}
              </h3>
              <button
                type="button"
                onClick={() => setAlertNoteToast(null)}
                aria-label="Close confirmation"
                className="rounded-md p-1 text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 hover:bg-gray-100 dark:hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-gray-600 dark:text-slate-300 leading-relaxed mb-0">
              {alertNoteToast.message}
            </p>
          </aside>,
          document.body
        )}

    </div>
  );
};