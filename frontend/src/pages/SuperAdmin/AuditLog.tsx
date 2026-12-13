import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Search, AlertTriangle, Download, Calendar, ChevronLeft, ChevronRight, ChevronDown, X } from 'lucide-react';
import api from '../../api/axios';
import { TablePagination } from '../../components/TablePagination';
import { AnimatedCounter } from '../../components/AnimatedCounter';
import { useAuth } from '../../hooks/useAuth';
import { ExportAuditLogModal } from '../../components/ExportAuditLogModal';

// ── Types ──────────────────────────────────────────────────────────────────────
interface AuditEntry {
  id: string;
  timestamp: string;
  action: string;
  target?: string;
  name: string;
  role: string;
  email: string;
  lrn: string;
  username: string;
  ip_address?: string;
  user_agent?: string;
  details?: Record<string, any>;
}

const getTargetDisplay = (log: AuditEntry): string => {
  let target = log.target || '';
  if (!target || target === '—') {
    const d = log.details;
    if (d) {
      const targetName = d.target_name || d.student_name || d.user_name || d.name;
      if (targetName) {
        target = String(targetName);
      } else if (d.target_username) {
        target = String(d.target_username);
      } else if (d.target_lrn || d.lrn) {
        target = `STUDENT ${d.target_lrn || d.lrn}`;
      }
    }
  }
  if (!target || target === '—') return '—';

  // Remove [role] if present to save space (e.g. "JUAN DELA CRUZ [STUDENT]" -> "JUAN DELA CRUZ")
  target = target.replace(/\s*\[.*?\]$/, '').trim();

  // If target is an email address, display clean name portion rather than dropping to '—'
  if (target.includes('@')) {
    target = target.split('@')[0].replace(/[._]/g, ' ').trim().toUpperCase();
  }

  if (target.startsWith('student-')) return '—';

  return target || '—';
};

interface AuditResponse {
  count: number;
  page: number;
  page_size: number;
  total_pages: number;
  results: AuditEntry[];
}

// ── Date Helpers ───────────────────────────────────────────────────────────────
const formatDateKey = (year: number, month: number, day: number) =>
  `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

const formatNumericDateKey = (dateKey?: string | null): string => {
  if (!dateKey) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateKey.trim());
  if (match) return `${match[2]}/${match[3]}/${match[1]}`;
  const d = new Date(dateKey);
  if (isNaN(d.getTime())) return dateKey;
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${d.getFullYear()}`;
};

const formatCompactAuditTimestamp = (rawTs?: string | null): string => {
  if (!rawTs) return '—';
  const trimmed = rawTs.trim();
  const backendMatch = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}:\d{2})(?::\d{2})?\s*([AP]M)(?:\s+\w+)?$/i.exec(trimmed);
  if (backendMatch) {
    return `${backendMatch[2]}/${backendMatch[3]}/${backendMatch[1]} ${backendMatch[4]} ${backendMatch[5].toUpperCase()}`;
  }
  const d = new Date(trimmed);
  if (isNaN(d.getTime())) return trimmed;
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const yyyy = d.getFullYear();
  const timeStr = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `${mm}/${dd}/${yyyy} ${timeStr}`;
};

// ── Custom Calendar Dropdown ──────────────────────────────────────────────────
const CustomCalendarDropdown: React.FC<{
  selectedDate: string | null;
  onSelectDate: (dateStr: string) => void;
  onClear: () => void;
  onClose: () => void;
  className?: string;
}> = ({ selectedDate, onSelectDate, onClear, onClose, className }) => {
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [viewDate, setViewDate] = useState(() => {
    if (selectedDate) {
      const d = new Date(selectedDate + 'T00:00:00');
      if (!isNaN(d.getTime())) return d;
    }
    return new Date();
  });

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [onClose]);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const prevMonth = () => setViewDate(new Date(year, month - 1, 1));
  const nextMonth = () => setViewDate(new Date(year, month + 1, 1));

  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthName = viewDate.toLocaleString('default', { month: 'long', year: 'numeric' });

  const calendarCells: (number | null)[] = [];
  for (let i = 0; i < firstDayOfWeek; i++) calendarCells.push(null);
  for (let d = 1; d <= daysInMonth; d++) calendarCells.push(d);

  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <div
      ref={dropdownRef}
      className={`${className || 'absolute left-0 sm:right-0 sm:left-auto top-full mt-2'} z-[60] w-[calc(100vw-48px)] max-w-[280px] sm:w-72 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 sm:p-3.5 shadow-2xl select-none text-slate-800 dark:text-slate-100`}
      style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}
    >
      <div className="flex items-center justify-between pb-2.5 border-b border-gray-100 dark:border-zinc-800">
        <button
          type="button"
          onClick={prevMonth}
          className="rounded-md p-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-slate-400 transition cursor-pointer"
          aria-label="Previous Month"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="font-bold text-xs text-slate-900 dark:text-slate-100 tracking-wide">{monthName}</span>
        <button
          type="button"
          onClick={nextMonth}
          className="rounded-md p-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-slate-400 transition cursor-pointer"
          aria-label="Next Month"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center font-bold text-slate-400 py-2 text-[10px] uppercase tracking-wider">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {calendarCells.map((dayNum, idx) => {
          if (dayNum === null) return <div key={`empty-${idx}`} className="h-7 w-7" />;
          const cellDateKey = formatDateKey(year, month, dayNum);
          const isSelected = selectedDate === cellDateKey;
          const isToday = todayStr === cellDateKey;
          return (
            <button
              key={cellDateKey}
              type="button"
              onClick={() => {
                onSelectDate(cellDateKey);
                onClose();
              }}
              className={`relative flex flex-col items-center justify-center h-7 w-7 mx-auto rounded-md text-xs font-semibold transition-all cursor-pointer ${isSelected
                ? 'bg-[var(--brand)] text-white font-bold shadow-xs'
                : isToday
                  ? 'border border-[var(--brand)] text-[var(--brand)] font-bold hover:bg-[var(--brand-light)]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
            >
              <span>{dayNum}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-between pt-2 border-t border-gray-100 dark:border-zinc-800 text-[11px] font-semibold">
        <button
          type="button"
          onClick={() => {
            onSelectDate(todayStr);
            onClose();
          }}
          className="text-[var(--brand)] hover:underline cursor-pointer"
        >
          Today
        </button>
        {selectedDate && (
          <button
            type="button"
            onClick={() => {
              onClear();
              onClose();
            }}
            className="text-slate-400 hover:text-rose-500 transition cursor-pointer"
          >
            Clear Date
          </button>
        )}
      </div>
    </div>
  );
};

// ── Event Categories & Custom Filter Dropdown ───────────────────────────────
interface EventFilterOption {
  value: string;
  label: string;
}

interface EventCategoryGroup {
  category: string;
  options: EventFilterOption[];
}

const EVENT_CATEGORIES: EventCategoryGroup[] = [
  {
    category: 'Authentication, Session & Privacy',
    options: [
      { value: 'LOGIN_SUCCESS', label: 'All Logins (Success)' },
      { value: 'GOOGLE_LOGIN_SUCCESS', label: 'Staff Google Login' },
      { value: 'STUDENT_LOGIN_SUCCESS', label: 'Student LRN Login' },
      { value: 'LOGOUT_SUCCESS', label: 'User Logout' },
      { value: 'LOGIN_FAILED', label: 'Login Failed / Unauthorized' },
      { value: 'LOGIN_RATE_LIMITED', label: 'Login Rate Limited' },
      { value: 'PRIVACY_CONSENT_ACCEPTED', label: 'RA 10173 Privacy Consent Accepted' },
    ],
  },
  {
    category: 'Session Attendance',
    options: [
      { value: 'ATTENDANCE_SESSION_CREATED', label: 'Attendance QR Session Opened' },
      { value: 'ATTENDANCE_SESSION_CLOSED', label: 'Attendance QR Session Closed' },
      { value: 'ATTENDANCE_QR_SCANNED', label: 'Attendance Scanned (QR / PIN)' },
      { value: 'ATTENDANCE_STUDENT_SCANNED_BY_TUTOR', label: 'Tutor Scanned Student QR / PIN' },
      { value: 'ATTENDANCE_MANUAL_SESSION_LOGGED', label: 'Manual Attendance Session Logged' },
      { value: 'ATTENDANCE_MANUAL_LOGGED', label: 'Single Manual Attendance Logged' },
      { value: 'ATTENDANCE_RECORD_UPDATED', label: 'Attendance Record Updated' },
      { value: 'ATTENDANCE_RECORD_DELETED', label: 'Attendance Record Deleted' },
    ],
  },
  {
    category: 'Intervention Scores & Milestones',
    options: [
      { value: 'GRADE_RECORDED', label: 'Intervention / Milestone Score Recorded' },
      { value: 'GRADE_UPDATED', label: 'Intervention / Milestone Score Updated' },
      { value: 'GRADE_DELETED', label: 'Intervention / Milestone Score Deleted' },
      { value: 'ARAL_LEVEL_PROGRESSION_UPDATED', label: 'ARAL Level Progression Evaluated' },
    ],
  },
  {
    category: 'Risk Alerts & Advisory Notes',
    options: [
      { value: 'ACADEMIC_RISK_NOTE_RECORDED', label: 'High-Risk Advisory Note Sent' },
      { value: 'PRINCIPAL_NOTE_ACKNOWLEDGED', label: 'Tutor Acknowledged Principal Note' },
      { value: 'STUDENT_INTERVENTION_ACKNOWLEDGED', label: 'Student Acknowledged Tutor Note' },
      { value: 'ACADEMIC_RISK_NOTE_DELETED', label: 'High-Risk Advisory Note Deleted' },
      { value: 'WEEKLY_TUTOR_RISK_DIGEST_SENT', label: 'Weekly High-Risk Email Sent (Tutor)' },
      { value: 'WEEKLY_PRINCIPAL_RISK_DIGEST_SENT', label: 'Weekly High-Risk Email Sent (Principal)' },
      { value: 'WEEKLY_RISK_DIGEST_BATCH_COMPLETED', label: 'Weekly High-Risk Email Batch Completed' },
    ],
  },
  {
    category: 'Accounts, Assignments & Profile Requests',
    options: [
      { value: 'USER_CREATED', label: 'User Enrolled / Created' },
      { value: 'USER_UPDATED', label: 'User / Student Details Updated' },
      { value: 'USER_ARCHIVED_BY_SUPERADMIN', label: 'Account Archived by SuperAdmin' },
      { value: 'USER_ARCHIVED_BY_ADMIN', label: 'Account Archived by Admin' },
      { value: 'USER_RESTORED_BY_SUPERADMIN', label: 'Account Restored by SuperAdmin' },
      { value: 'USER_RESTORED_BY_ADMIN', label: 'Account Restored by Admin' },
      { value: 'USER_ACTIVATED_BY_SUPERADMIN', label: 'Account Activated by SuperAdmin' },
      { value: 'USER_ACTIVATED_BY_ADMIN', label: 'Account Activated by Admin' },
      { value: 'USER_DEACTIVATED_BY_SUPERADMIN', label: 'Account Deactivated by SuperAdmin' },
      { value: 'USER_DEACTIVATED_BY_ADMIN', label: 'Account Deactivated by Admin' },
      { value: 'TUTOR_ASSIGNED', label: 'Tutor Assigned to Student' },
      { value: 'BULK_TUTOR_ASSIGNED', label: 'Bulk Students Assigned to Tutor' },
      { value: 'ALLOWED_EMAIL_ADDED', label: 'Authorized Staff Email Added' },
      { value: 'ALLOWED_EMAIL_REMOVED', label: 'Authorized Staff Email Removed' },
      { value: 'PROFILE_EDIT_REQUEST_SUBMITTED', label: 'Profile Edit Request Submitted' },
      { value: 'PROFILE_EDIT_REQUEST_APPROVED', label: 'Profile Edit Request Approved' },
      { value: 'PROFILE_EDIT_REQUEST_REJECTED', label: 'Profile Edit Request Rejected' },
      { value: 'PROFILE_EDIT_REQUEST_CANCELLED', label: 'Profile Edit Request Cancelled' },
    ],
  },
  {
    category: 'Evaluations & Term Transitions',
    options: [
      { value: 'MOSY_FINALIZED', label: 'MOSY Evaluation Finalized' },
      { value: 'SEMESTER_TRANSITION_SET', label: 'Active Semester Updated' },
      { value: 'SCHOOL_YEAR_TRANSITION', label: 'School Year Transition Executed' },
      { value: 'SUMMER_REMEDIATION_STARTED', label: 'ARAL Summer Remediation Started' },
      { value: 'SUMMER_EVALUATION_RECORDED', label: 'ARAL Summer Evaluation Recorded' },
    ],
  },
  {
    category: 'Support Tickets & Announcements',
    options: [
      { value: 'PROBLEM_TICKET_SUBMITTED', label: 'Support Ticket Submitted' },
      { value: 'PROBLEM_TICKET_CLAIMED', label: 'Support Ticket Claimed' },
      { value: 'PROBLEM_TICKET_REOPENED', label: 'Support Ticket Reopened' },
      { value: 'PROBLEM_TICKET_RESOLVED', label: 'Support Ticket Resolved' },
      { value: 'PROBLEM_TICKET_DISMISSED', label: 'Support Ticket Dismissed' },
      { value: 'SYSTEM_ANNOUNCEMENT_CREATED', label: 'System Announcement Published' },
      { value: 'SYSTEM_ANNOUNCEMENT_DEACTIVATED', label: 'System Announcement Deactivated' },
    ],
  },
  {
    category: 'System & Program Configuration',
    options: [
      { value: 'PROGRAM_CONFIGURATION_UPDATED', label: 'ARAL Program Settings Updated' },
      { value: 'SCHOOL_YEAR_MANAGED', label: 'School Year Managed' },
      { value: 'ASSESSMENT_WINDOW_TOGGLED', label: 'Assessment Window Toggled' },
    ],
  },
];

const EXTRA_EVENT_LABELS: Record<string, string> = {
  GOOGLE_LOGIN_INVALID_TOKEN: 'Google Login Invalid Token',
  GOOGLE_LOGIN_UNREGISTERED_EMAIL: 'Unregistered Staff Email Blocked',
  GOOGLE_LOGIN_RATE_LIMITED: 'Staff Login Rate Limited',
  STUDENT_LOGIN_FAILED: 'Student LRN Login Failed',
  STUDENT_LOGIN_RATE_LIMITED: 'Student Login Rate Limited',
  LOGOUT_FAILED: 'Logout Failed (Invalid Token)',
  PROFILE_UPDATED: 'Own Profile Updated',
  ATTENDANCE_RECORDS_DELETED: 'Session Attendance Records Deleted',
  STUDENT_EDIT_REQUEST_SUBMITTED: 'Profile Edit Request Submitted',
  STUDENT_EDIT_REQUEST_APPROVED: 'Profile Edit Request Approved',
  STUDENT_EDIT_REQUEST_REJECTED: 'Profile Edit Request Rejected',
};

const getEventLabel = (val: string): string => {
  if (!val) return 'ALL EVENTS';
  if (EXTRA_EVENT_LABELS[val]) return EXTRA_EVENT_LABELS[val];
  for (const group of EVENT_CATEGORIES) {
    const found = group.options.find((o) => o.value === val);
    if (found) return found.label;
  }
  return val.replace(/_/g, ' ');
};

const EventFilterDropdown: React.FC<{
  value: string;
  onChange: (val: string) => void;
}> = ({ value, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [menuAlign, setMenuAlign] = useState<'left' | 'right'>('left');

  const handleToggle = () => {
    if (!isOpen && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const screenW = window.innerWidth || document.documentElement.clientWidth;
      if (rect.left + 280 > screenW - 16) {
        setMenuAlign('right');
      } else {
        setMenuAlign('left');
      }
    }
    setIsOpen((prev) => !prev);
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isOpen]);

  const currentLabel = getEventLabel(value);

  return (
    <div ref={containerRef} className={`relative w-full ${isOpen ? 'z-50' : 'z-20'}`}>
      <button
        type="button"
        aria-label="Filter by Event"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={handleToggle}
        className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer shadow-2xs ${value
          ? 'border-[var(--brand)] bg-[var(--brand-light)] text-[var(--brand)] dark:bg-[var(--brand)]/15 dark:text-blue-300 dark:border-[var(--brand)]/50 font-bold'
          : 'border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] text-gray-700 dark:text-slate-200 hover:border-gray-300 dark:hover:border-[#262626]'
          }`}
      >
        <span className="truncate">{currentLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-zinc-500 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''
            }`}
        />
      </button>

      {isOpen && (
        <div
          className={`absolute ${
            menuAlign === 'right' ? 'right-0' : 'left-0'
          } top-full z-50 mt-1 w-full sm:w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-xl overflow-hidden`}
        >
          <div
            className="max-h-72 overflow-y-auto dropdown-scroll p-1.5"
            role="listbox"
            aria-label="Filter by Event"
          >
            {/* ALL EVENTS option */}
            <button
              type="button"
              role="option"
              aria-selected={value === ''}
              onClick={() => {
                onChange('');
                setIsOpen(false);
              }}
              className={`block w-full truncate rounded-lg px-3 py-1.5 text-left text-xs font-bold transition cursor-pointer ${
                value === ''
                  ? 'bg-[var(--brand)] text-white'
                  : 'text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-[#1A1A1A]'
              }`}
            >
              ALL EVENTS
            </button>

            {/* Grouped Categories */}
            {EVENT_CATEGORIES.map((group) => (
              <div key={group.category} className="mt-2 pt-1 border-t border-gray-100 dark:border-[#1A1A1A]">
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 select-none">
                  {group.category}
                </div>
                <div className="space-y-0.5">
                  {group.options.map((opt) => {
                    const isSel = opt.value === value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={isSel}
                        onClick={() => {
                          onChange(opt.value);
                          setIsOpen(false);
                        }}
                        className={`block w-full truncate rounded-lg px-3 py-1.5 text-left text-xs font-semibold transition cursor-pointer ${
                          isSel
                            ? 'bg-[var(--brand)] text-white'
                            : 'text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-[#1A1A1A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ── Main Page ──────────────────────────────────────────────────────────────────
const AUDIT_LOG_PAGE_SIZE = 25;

export const AuditLog: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<number>(1);
  const [eventFilter, setEventFilter] = useState<string>('');
  const [dateFilter, setDateFilter] = useState<string | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState<boolean>(false);
  const [showCalendarPopover, setShowCalendarPopover] = useState<boolean>(false);
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const filterContainerRef = useRef<HTMLDivElement>(null);

  const activeFilterCount = (eventFilter ? 1 : 0) + (dateFilter ? 1 : 0);

  useEffect(() => {
    if (!isFilterOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (filterContainerRef.current && !filterContainerRef.current.contains(e.target as Node)) {
        setIsFilterOpen(false);
        setShowCalendarPopover(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFilterOpen(false);
        setShowCalendarPopover(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isFilterOpen]);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(AUDIT_LOG_PAGE_SIZE),
      });
      if (eventFilter) params.set('action', eventFilter);
      if (dateFilter) params.set('date', dateFilter);
      if (searchFilter) params.set('search', searchFilter);
      const res = await api.get<AuditResponse>(`/users/audit-logs/?${params}`);
      setData(res.data);
    } catch {
      setError('Failed to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, [page, eventFilter, dateFilter, searchFilter]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchFilter(searchInput.trim());
    setPage(1);
  };

  const handleClear = () => {
    setEventFilter('');
    setDateFilter(null);
    setSearchInput('');
    setSearchFilter('');
    setShowCalendarPopover(false);
    setPage(1);
  };

  return (
    <div className="w-full space-y-2.5" style={{ fontFamily: 'var(--font-body)' }}>
      {/* ── Main Audit Log Card (Single-Row Toolbar + Compact Single-Screen Table) ── */}
      <div className="rounded-lg border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] shadow-xs overflow-hidden">
        {/* ── Single-Row Top Toolbar ── */}
        <div className="px-3 py-2 border-b border-gray-100 dark:border-[#1A1A1A] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 bg-white dark:bg-[#111111]">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-gray-800 dark:text-slate-100 truncate">
              Security Audit Logs
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-[#1A1A1A] text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-[#262626] whitespace-nowrap">
              <AnimatedCounter value={data?.count ?? 0} /> {(data?.count ?? 0) === 1 ? 'event' : 'events'}
            </span>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center sm:justify-start lg:justify-end gap-2 w-full lg:w-auto min-w-0">
            {/* Consolidated Filter Button & Popover */}
            <div ref={filterContainerRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsFilterOpen((prev) => !prev);
                  setShowCalendarPopover(false);
                }}
                aria-expanded={isFilterOpen}
                aria-haspopup="true"
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                  activeFilterCount > 0 || isFilterOpen
                    ? 'border-[var(--brand)] bg-[var(--brand)]/10 text-[var(--brand)] dark:border-blue-500/60 dark:bg-blue-950/40 dark:text-blue-300'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:border-gray-300 hover:bg-gray-100 dark:border-[#222222] dark:bg-[#161616] dark:text-slate-200 dark:hover:border-[#2E2E2E] dark:hover:bg-[#1C1C1C]'
                }`}
              >
                <span>Filter</span>
                {activeFilterCount > 0 && (
                  <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[10px] font-extrabold text-white">
                    {activeFilterCount}
                  </span>
                )}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${isFilterOpen ? 'rotate-180' : ''}`} />
              </button>

              {isFilterOpen && (
                <div className="absolute left-0 sm:left-auto sm:right-0 top-full z-50 mt-1.5 w-72 sm:w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-gray-200 dark:border-[#222222] bg-white dark:bg-[#111111] shadow-xl p-3.5 space-y-3 animate-in fade-in zoom-in-95 duration-100">
                  <div className="flex items-center justify-between border-b border-gray-100 dark:border-[#1E1E1E] pb-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-gray-700 dark:text-slate-200">
                      Filter Audit Logs
                    </span>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setEventFilter('');
                          setDateFilter(null);
                          setShowCalendarPopover(false);
                          setPage(1);
                        }}
                        className="text-[11px] font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                      >
                        Clear all
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                        Event Type
                      </label>
                      <EventFilterDropdown
                        value={eventFilter}
                        onChange={(val) => {
                          setEventFilter(val);
                          setPage(1);
                        }}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                        Specific Date
                      </label>
                      <div className="relative">
                        <button
                          type="button"
                          id="audit-log-calendar-btn"
                          onClick={() => setShowCalendarPopover((prev) => !prev)}
                          className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer shadow-2xs ${
                            dateFilter
                              ? 'bg-[var(--brand)] text-white border-[var(--brand)] font-bold'
                              : 'border-gray-200 dark:border-[#262626] bg-gray-50 dark:bg-[#161616] text-gray-700 dark:text-slate-200 hover:border-gray-300 dark:hover:border-[#333333]'
                          }`}
                          title="Filter audit logs by specific date"
                        >
                          <div className="flex items-center gap-2 truncate">
                            <Calendar className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">
                              {dateFilter ? formatNumericDateKey(dateFilter) : 'All Dates'}
                            </span>
                          </div>
                          {dateFilter && (
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation();
                                setDateFilter(null);
                                setPage(1);
                              }}
                              className="p-0.5 rounded-full hover:bg-white/20 transition cursor-pointer shrink-0"
                              title="Clear date"
                            >
                              <X className="w-3 h-3" />
                            </span>
                          )}
                        </button>

                        {showCalendarPopover && (
                          <CustomCalendarDropdown
                            selectedDate={dateFilter}
                            onSelectDate={(d) => {
                              setDateFilter(d);
                              setPage(1);
                              setShowCalendarPopover(false);
                            }}
                            onClear={() => {
                              setDateFilter(null);
                              setPage(1);
                              setShowCalendarPopover(false);
                            }}
                            onClose={() => setShowCalendarPopover(false)}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end pt-2 border-t border-gray-100 dark:border-[#1E1E1E]">
                    <button
                      type="button"
                      onClick={() => {
                        setIsFilterOpen(false);
                        setShowCalendarPopover(false);
                      }}
                      className="px-3 py-1 rounded-md bg-[var(--brand)] hover:bg-[var(--brand-dark)] text-white text-[11px] font-bold cursor-pointer transition"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Compact Search Input */}
            <form onSubmit={handleSearch} className="relative flex flex-1 sm:flex-none sm:w-56 md:w-64 items-center min-w-[160px]">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-gray-400" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchInput(val);
                  if (!val.trim() && searchFilter) {
                    setSearchFilter('');
                    setPage(1);
                  }
                }}
                placeholder="Search name, email, or LRN..."
                className="h-8 w-full rounded-md border border-gray-200 dark:border-[#222222] bg-gray-50 dark:bg-[#161616] pl-8 pr-2.5 text-xs font-medium text-gray-800 dark:text-slate-100 placeholder:text-gray-400 focus:border-[var(--brand)] focus:bg-white dark:focus:bg-[#111111] focus:outline-none transition"
              />
            </form>

            {/* Clear Button (when any filter/search active) */}
            {(eventFilter || dateFilter || searchFilter) && (
              <button
                type="button"
                onClick={handleClear}
                className="h-8 px-2.5 rounded-md text-[11px] font-bold text-slate-600 dark:text-zinc-300 bg-gray-100 hover:bg-gray-200 dark:bg-[#161616] dark:hover:bg-[#222222] border border-gray-200 dark:border-[#262626] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Clear
              </button>
            )}

            {/* Export Audit Log */}
            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              title="Export Audit Logs"
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-[var(--brand)] hover:bg-[var(--brand-dark)] px-3 text-[11px] font-bold text-white transition cursor-pointer shrink-0 whitespace-nowrap shadow-xs"
            >
              <Download className="w-3.5 h-3.5 text-white" />
              <span>Export<span className="hidden sm:inline"> Audit Log</span></span>
            </button>
          </div>
        </div>

        {/* Active Filters Strip (if any) */}
        {(eventFilter || dateFilter || searchFilter) && (
          <div className="px-3 py-1.5 border-b border-gray-100 dark:border-[#1A1A1A] flex flex-wrap items-center gap-1.5 bg-gray-50/50 dark:bg-[#111111]">
            <span className="text-[10px] font-semibold text-slate-400">Active Filters:</span>
            {eventFilter && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700 flex items-center gap-1">
                Event: {getEventLabel(eventFilter)}
                <button
                  type="button"
                  onClick={() => {
                    setEventFilter('');
                    setPage(1);
                  }}
                  className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  title="Remove event filter"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}
            {dateFilter && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-1">
                <Calendar className="w-2.5 h-2.5" />
                Date: {formatNumericDateKey(dateFilter)}
                <button
                  type="button"
                  onClick={() => {
                    setDateFilter(null);
                    setPage(1);
                  }}
                  className="hover:text-emerald-900 dark:hover:text-white cursor-pointer"
                  title="Remove date filter"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}
            {searchFilter && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700 flex items-center gap-1">
                Query: {searchFilter}
                <button
                  type="button"
                  onClick={() => {
                    setSearchFilter('');
                    setSearchInput('');
                    setPage(1);
                  }}
                  className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  title="Remove query filter"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}
          </div>
        )}

        {loading ? (
          <div className="p-3 space-y-1.5">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="h-6 bg-slate-100 dark:bg-zinc-900 rounded animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <div className="p-10 text-center">
            <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 flex items-center justify-center mx-auto mb-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-600" />
            </div>
            <p className="text-xs font-bold text-rose-800 dark:text-rose-200">{error}</p>
            <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-1">Make sure you are signed in as SuperAdmin or Admin.</p>
          </div>
        ) : !data || data.results.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 dark:text-zinc-400 bg-white dark:bg-[#0A0A0A]">
            No audit events match your filters.
          </div>
        ) : (
          <>
            {/* ── Mobile View (< 768px): Sticky Event & Timestamp with Horizontal Scrolling Details ── */}
            <div className="md:hidden overflow-x-auto table-scroll-container mobile-scroll-table w-full">
              <table className="w-full text-left text-xs divide-y divide-gray-100 dark:divide-[#1A1A1A]">
                <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] font-extrabold text-[10px] uppercase tracking-wider text-gray-600 dark:text-slate-300 shadow-xs">
                  <tr>
                    <th className="sticky left-0 top-0 z-30 bg-gray-50 dark:bg-[#151515] w-[140px] min-w-[140px] max-w-[140px] px-2.5 py-2 text-left whitespace-nowrap shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)] border-b border-r border-gray-200 dark:border-[#222222]">
                      EVENT & TIME
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] border-b border-r border-gray-100 dark:border-[#1A1A1A] px-2.5 py-2 text-left whitespace-nowrap min-w-[120px]">
                      TARGET
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] border-b border-r border-gray-100 dark:border-[#1A1A1A] px-2.5 py-2 text-left whitespace-nowrap min-w-[120px]">
                      ACTOR
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] border-b border-r border-gray-100 dark:border-[#1A1A1A] px-2 py-2 text-center whitespace-nowrap min-w-[75px]">
                      ROLE
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] border-b border-r border-gray-100 dark:border-[#1A1A1A] px-2.5 py-2 text-left whitespace-nowrap min-w-[140px]">
                      EMAIL
                    </th>
                    <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] border-b border-gray-100 dark:border-[#1A1A1A] px-2 py-2 text-center whitespace-nowrap min-w-[105px]">
                      LRN
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white dark:bg-[#0A0A0A]">
                  {data.results.map((log, index) => {
                    const isEvenRow = index % 2 === 1;
                    return (
                      <tr
                        key={log.id}
                        className={`group transition-colors hover:bg-blue-50/40 dark:hover:bg-white/[0.04] ${
                          isEvenRow ? 'bg-slate-50/80 dark:bg-[#141414]' : 'bg-white dark:bg-[#0A0A0A]'
                        }`}
                      >
                        {/* Pinned Sticky Column: Event Name + Timestamp underneath */}
                        <td
                          className={`sticky left-0 z-10 w-[140px] min-w-[140px] max-w-[140px] px-2.5 py-1.5 shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)] border-b border-r border-gray-200 dark:border-[#222222] transition-colors ${
                            isEvenRow ? 'bg-slate-50 dark:bg-[#141414]' : 'bg-white dark:bg-[#0A0A0A]'
                          } group-hover:bg-blue-50/70 dark:group-hover:bg-[#1a1a1a]`}
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="font-bold text-[10.5px] text-gray-900 dark:text-slate-100 truncate leading-snug" title={`${getEventLabel(log.action)} (${log.action})`}>
                              {getEventLabel(log.action)}
                            </span>
                            <span
                              className="text-[9.5px] font-mono text-gray-400 dark:text-slate-500 truncate mt-0.5"
                              title={log.timestamp}
                            >
                              {formatCompactAuditTimestamp(log.timestamp)}
                            </span>
                          </div>
                        </td>

                        {/* TARGET */}
                        <td className="px-2.5 py-1.5 text-[11px] whitespace-nowrap max-w-[140px] truncate border-b border-r border-gray-100 dark:border-[#1A1A1A]" title={log.details?.change_summary || (getTargetDisplay(log) !== '—' ? getTargetDisplay(log) : undefined)}>
                          {(() => {
                            const target = getTargetDisplay(log);
                            if (target === '—') return <span className="text-gray-400 dark:text-slate-500">—</span>;
                            return (
                              <span className="font-semibold text-gray-900 dark:text-slate-100">
                                {target}
                              </span>
                            );
                          })()}
                        </td>

                        {/* ACTOR NAME */}
                        <td className="px-2.5 py-1.5 font-semibold text-gray-900 dark:text-slate-100 whitespace-nowrap text-[11px] border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                          {log.name || 'System'}
                        </td>

                        {/* ROLE */}
                        <td className="px-2 py-1.5 text-center whitespace-nowrap text-[10.5px] font-medium text-gray-700 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                          {log.role || '—'}
                        </td>

                        {/* EMAIL */}
                        <td className="px-2.5 py-1.5 text-[11px] text-gray-600 dark:text-slate-300 whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                          {log.role?.toLowerCase() === 'student' || log.email?.includes('@aralert.local') || log.email?.startsWith('student-')
                            ? '—'
                            : (log.email || '—')}
                        </td>

                        {/* LRN */}
                        <td className="px-2 py-1.5 text-center text-[11px] font-mono text-gray-700 dark:text-slate-300 whitespace-nowrap border-b border-gray-100 dark:border-[#1A1A1A]">
                          {log.lrn || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* ── Desktop View (>= 768px): Compact Single-Screen Table (Matches User Management) ── */}
            <div className="hidden md:block overflow-x-auto table-scroll-container mobile-scroll-table w-full">
              <table className="w-full divide-y divide-gray-100 dark:divide-[#1A1A1A] text-left text-[10px] xl:text-[10.5px] leading-tight font-normal">
                <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] shadow-xs">
                  <tr className="divide-x divide-gray-100 dark:divide-[#1A1A1A] bg-gray-50 dark:bg-[#151515]">
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] w-7 px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                      #
                    </th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                      TIMESTAMP
                    </th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                      EVENT
                    </th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                      TARGET
                    </th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                      NAME
                    </th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                      ROLE
                    </th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                      EMAIL
                    </th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                      LRN
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-[#1A1A1A] bg-white dark:bg-[#0A0A0A]">
                  {data.results.map((log, index) => {
                    const displayEmail =
                      log.role?.toLowerCase() === 'student' ||
                      log.email?.includes('@aralert.local') ||
                      log.email?.startsWith('student-')
                        ? '—'
                        : log.email || '—';
                    const target = getTargetDisplay(log);

                    return (
                      <tr
                        key={log.id}
                        className="group divide-x divide-gray-100 dark:divide-[#1A1A1A] transition-colors odd:bg-white even:bg-slate-50/75 dark:odd:bg-[#0A0A0A] dark:even:bg-[#141414] hover:bg-blue-50/40 dark:hover:bg-white/[0.04]"
                      >
                        {/* Row Number */}
                        <td className="px-1.5 py-1 text-center font-normal text-gray-400 dark:text-slate-500 whitespace-nowrap">
                          {(page - 1) * AUDIT_LOG_PAGE_SIZE + index + 1}
                        </td>

                        {/* TIMESTAMP */}
                        <td
                          className="px-2 py-1 font-mono text-gray-600 dark:text-slate-300 whitespace-nowrap"
                          title={log.timestamp}
                        >
                          {formatCompactAuditTimestamp(log.timestamp)}
                        </td>

                        {/* EVENT */}
                        <td
                          className="px-2 py-1 font-semibold text-gray-900 dark:text-slate-100 whitespace-nowrap max-w-[190px] xl:max-w-[230px] truncate"
                          title={`${getEventLabel(log.action)} (${log.action})`}
                        >
                          {getEventLabel(log.action)}
                        </td>

                        {/* TARGET */}
                        <td
                          className="px-2 py-1 whitespace-nowrap max-w-[150px] xl:max-w-[180px] truncate"
                          title={log.details?.change_summary || (target !== '—' ? target : undefined)}
                        >
                          {target === '—' ? (
                            <span className="text-gray-400 dark:text-slate-500">—</span>
                          ) : (
                            <span className="font-semibold text-gray-900 dark:text-slate-100">
                              {target}
                            </span>
                          )}
                        </td>

                        {/* NAME */}
                        <td
                          className="px-2 py-1 font-semibold text-gray-900 dark:text-slate-100 whitespace-nowrap max-w-[150px] xl:max-w-[180px] truncate"
                          title={log.name || 'System'}
                        >
                          {log.name || 'System'}
                        </td>

                        {/* ROLE */}
                        <td className="px-1.5 py-1 text-center whitespace-nowrap font-medium text-gray-700 dark:text-slate-300">
                          {log.role || '—'}
                        </td>

                        {/* EMAIL */}
                        <td
                          className="px-2 py-1 text-gray-600 dark:text-slate-300 whitespace-nowrap max-w-[165px] xl:max-w-[205px] truncate"
                          title={displayEmail !== '—' ? displayEmail : undefined}
                        >
                          {displayEmail}
                        </td>

                        {/* LRN */}
                        <td className="px-2 py-1 text-center font-mono text-gray-700 dark:text-slate-300 whitespace-nowrap">
                          {log.lrn || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* ── Compact Pagination Footer ── */}
        {data && data.count > 0 && (
          <TablePagination
            currentPage={page}
            totalItems={data.count}
            totalPages={data.total_pages}
            pageSize={AUDIT_LOG_PAGE_SIZE}
            onPageChange={setPage}
            itemLabel="events"
            className="!py-1.5"
          />
        )}
      </div>

      {showExportModal && (
        <ExportAuditLogModal
          isOpen={showExportModal}
          onClose={() => setShowExportModal(false)}
          currentUser={user}
          initialDateFrom={dateFilter}
          initialDateTo={dateFilter}
          initialAction={eventFilter}
          initialSearch={searchFilter || searchInput}
        />
      )}
    </div>
  );
};

export default AuditLog;
