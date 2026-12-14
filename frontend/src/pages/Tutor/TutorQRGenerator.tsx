import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { academicService } from '../../services/academicService';
import { userService } from '../../services/userService';
import { timeService } from '../../services/timeService';
import {
  Clock,
  UserCheck,
  QrCode,
  Download,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Wifi,
  Users,
  CalendarDays,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Edit3,
  MoreHorizontal,
  Check,
  ArrowUpDown,
  ChevronUp,
  ChevronDown,
  X,
  Search,
  User as UserIcon,
  Camera,
  CameraOff,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import { trashbinService } from '../../utils/trashbinService';
import { Html5Qrcode } from 'html5-qrcode';
import { SlidingPeriodToggle } from '../../components/SlidingTabs';
import type { Attendance, User, AttendanceSession, SchoolYear } from '../../types';
import {
  generateSchoolYearWeeks,
  computeWeekOfMonth,
  type SchoolYearWeekOption,
} from '../../config/academicConfig';
import { HistoryWeekDropdown } from '../../components/HistoryWeekDropdown';
import { ExportAttendanceModal } from '../../components/ExportAttendanceModal';
import { TutorCohortFilter } from '../../components/TutorCohortFilter';
import {
  useTutorCohortFilter,
  isStudentInCohort,
  doesStudentMatchCohort,
  getCachedTutorStudents,
  setCachedTutorStudents,
} from '../../utils/tutorCohortHelpers';
import { matchesSearch } from '../../utils/searchHelpers';
import { compareNamesByLastName } from '../../utils/studentFormatters';
import { EntrySessionSeparator } from '../../components/EntrySessionSeparator';
import { AnimatedCounter } from '../../components/AnimatedCounter';
import {
  formatSessionLabel,
  formatSessionTime,
  getAttendanceDescription,
  getAttendanceSessionStartTime,
  groupAttendanceBySession,
  storeSessionLaunchTime,
} from '../../utils/sessionDescriptionHelpers';

interface StoredSessionData {
  session: AttendanceSession;
  durationMinutes: number;
  localExpiresAt: number;
  cohort?: string;
  studentIds?: string[];
}

const getStorageKey = (userId?: string | number) =>
  userId ? `aralert_tutor_qr_session_${userId}` : null;

const formatDateString = (value: string | null | undefined): string => {
  if (!value) return '—';
  const date = new Date(value.includes('T') ? value : `${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
  const month = date.toLocaleDateString('en-US', { month: 'long' });
  const day = date.getDate();
  const year = date.getFullYear();
  return `${month} ${day}, ${year} | ${weekday}`;
};

const formatShortDateString = (value: string | null | undefined): string => {
  if (!value) return '—';
  const date = new Date(value.includes('T') ? value : `${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  const month = date.toLocaleDateString('en-US', { month: 'short' });
  const day = date.getDate();
  const year = date.getFullYear();
  return `${month} ${day}, ${year}`;
};

const formatTimeString = (value: string | null | undefined): string => {
  if (!value) return '—';

  // Handle standard "HH:MM:SS" or "HH:MM" time strings
  const timeParts = value.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (timeParts) {
    let hours = parseInt(timeParts[1], 10);
    const minutes = timeParts[2];
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    return `${hours}:${minutes} ${ampm}`;
  }

  // Handle full ISO / datetime strings
  const date = new Date(value.includes('T') || value.includes(' ') ? value : `1970-01-01T${value}`);
  if (!Number.isNaN(date.getTime())) {
    let hours = date.getHours();
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    return `${hours}:${minutes} ${ampm}`;
  }

  return value;
};

const timeToMinutes = (timeStr: string | null | undefined): number | null => {
  if (!timeStr) return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
};

const SESSION_TIMES_STORAGE_KEY = 'aralert_session_launch_times';
const getStoredSessionTimes = (): Record<string, string> => {
  try {
    const raw = localStorage.getItem(SESSION_TIMES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};
const storeSessionTime = (sessionId: string, timeStr: string) => {
  try {
    const current = getStoredSessionTimes();
    current[sessionId] = timeStr;
    localStorage.setItem(SESSION_TIMES_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore localStorage errors
  }
};

import { getStudentAvatarColor as avatarColor } from '../../utils/studentFormatters';

const formatDateKey = (year: number, month: number, day: number) => {
  const m = String(month + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
};

const CustomCalendarDropdown: React.FC<{
  selectedDate: string | null;
  onSelectDate: (dateStr: string) => void;
  onClear: () => void;
  onClose: () => void;
  loggedDates: Set<string>;
  maxDate?: string;
  className?: string;
  style?: React.CSSProperties;
}> = ({ selectedDate, onSelectDate, onClear, onClose, loggedDates, maxDate, className, style }) => {
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [viewDate, setViewDate] = useState(() => {
    if (selectedDate) {
      const d = new Date(selectedDate + 'T00:00:00');
      if (!isNaN(d.getTime())) return d;
    }
    return new Date();
  });

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  const prevMonth = () => setViewDate(new Date(year, month - 1, 1));
  const nextMonth = () => setViewDate(new Date(year, month + 1, 1));

  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthName = viewDate.toLocaleString('default', { month: 'long', year: 'numeric' });

  const calendarCells = [];
  for (let i = 0; i < firstDayOfWeek; i++) {
    calendarCells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    calendarCells.push(d);
  }

  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <div
      ref={dropdownRef}
      className={`${className || 'absolute right-0 top-full mt-2'} z-[70] w-72 rounded-xl border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] p-3.5 shadow-2xl font-sans select-none text-slate-800 dark:text-slate-100 animate-in fade-in zoom-in-95 duration-150`}
      style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif", ...style }}
    >
      {/* Top Header Label */}
      <div className="flex items-center justify-between pb-2 mb-1.5 border-b border-gray-100 dark:border-[#1A1A1A]">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Select Date</p>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer"
          aria-label="Close calendar"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Month & Navigation in Poppins */}
      <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-[#1A1A1A]">
        <button
          type="button"
          onClick={prevMonth}
          className="rounded-md p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A1A1A] text-slate-700 dark:text-slate-300 transition cursor-pointer"
          aria-label="Previous Month"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="font-bold text-xs text-slate-900 dark:text-slate-100 tracking-wide">{monthName}</span>
        <button
          type="button"
          onClick={nextMonth}
          className="rounded-md p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A1A1A] text-slate-700 dark:text-slate-300 transition cursor-pointer"
          aria-label="Next Month"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Weekdays in Poppins */}
      <div className="grid grid-cols-7 gap-1 text-center font-bold text-slate-400 dark:text-slate-500 py-2 text-[10px] uppercase tracking-wider">
        <span>Su</span>
        <span>Mo</span>
        <span>Tu</span>
        <span>We</span>
        <span>Th</span>
        <span>Fr</span>
        <span>Sa</span>
      </div>

      {/* Day Numbers in Poppins */}
      <div className="grid grid-cols-7 gap-1">
        {calendarCells.map((dayNum, idx) => {
          if (dayNum === null) {
            return <div key={`empty-${idx}`} className="h-7 w-7" />;
          }

          const cellDateKey = formatDateKey(year, month, dayNum);
          const isSelected = selectedDate === cellDateKey;
          const isToday = todayStr === cellDateKey;
          const hasLogs = loggedDates.has(cellDateKey);
          const isFuture = Boolean(maxDate && cellDateKey > maxDate);

          if (isFuture) {
            return (
              <button
                key={cellDateKey}
                type="button"
                disabled
                className="relative flex flex-col items-center justify-center h-7 w-7 mx-auto rounded-md text-xs font-semibold text-slate-300 dark:text-slate-700 opacity-40 cursor-not-allowed select-none"
              >
                <span>{dayNum}</span>
              </button>
            );
          }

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
                  : hasLogs
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-[var(--brand)] dark:text-blue-300 font-bold hover:bg-blue-100 dark:hover:bg-blue-900/50'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A1A1A]'
                }`}
            >
              <span>{dayNum}</span>
              {hasLogs && !isSelected && (
                <span className="absolute bottom-0.5 h-1 w-1 rounded-full bg-[var(--brand)]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Footer shortcut buttons */}
      <div className="mt-3 flex items-center justify-between pt-2.5 border-t border-gray-100 dark:border-[#1A1A1A] text-[11px] font-semibold">
        <button
          type="button"
          onClick={() => {
            onSelectDate(todayStr);
            onClose();
          }}
          className="text-[var(--brand)] hover:underline cursor-pointer font-bold"
        >
          Today
        </button>
        <button
          type="button"
          onClick={onClose}
          className="text-[var(--brand)] hover:underline cursor-pointer font-bold"
        >
          Done
        </button>
      </div>
    </div>
  );
};

const calculatePickerPosition = (picker: 'date' | 'time', anchor: HTMLElement) => {
  const bounds = anchor.getBoundingClientRect();
  const width = picker === 'date' ? 288 : 256;
  const height = picker === 'date' ? 340 : 150;

  const spaceBelow = window.innerHeight - bounds.bottom;
  const spaceAbove = bounds.top;

  let top: number;
  if (spaceBelow >= height + 12 || spaceBelow >= spaceAbove) {
    top = Math.min(window.innerHeight - height - 12, bounds.bottom + 8);
  } else {
    top = Math.max(12, bounds.top - height - 8);
  }

  const left = Math.max(12, Math.min(window.innerWidth - width - 12, bounds.left));
  return { top, left };
};

const formatEditTime = (value: string) => {
  if (!value) return 'Set time';
  const [hours, minutes] = value.split(':').map(Number);
  const period = hours >= 12 ? 'PM' : 'AM';
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${period}`;
};

const updateEditTimePart = (currentTime: string, part: 'hour' | 'minute' | 'period', partValue: string) => {
  const [rawHours, rawMinutes] = currentTime ? currentTime.split(':').map(Number) : [0, 0];
  const currentPeriod = rawHours >= 12 ? 'PM' : 'AM';
  const currentHour = rawHours % 12 || 12;
  const hour = part === 'hour' ? Number(partValue) : currentHour;
  const minute = part === 'minute' ? Number(partValue) : rawMinutes;
  const period = part === 'period' ? partValue : currentPeriod;
  let hours24 = hour % 12;
  if (period === 'PM') hours24 += 12;
  return `${String(hours24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};

const extractAttendanceErrorMessage = (error: any): string => {
  const data = error?.response?.data;
  if (!data) return error?.message || 'Failed to update attendance.';
  if (typeof data === 'string') {
    if (data.includes('<html') || data.includes('<!doctype') || data.includes('<body') || error?.response?.status === 404) {
      return 'Unable to update attendance record. The record was not found or could not be reached.';
    }
    return data;
  }
  if (data.detail) return data.detail;
  if (data.error) return data.error;
  if (data.non_field_errors) {
    return Array.isArray(data.non_field_errors) ? data.non_field_errors.join(' ') : String(data.non_field_errors);
  }
  const firstKey = Object.keys(data)[0];
  if (firstKey && Array.isArray(data[firstKey])) {
    return `${firstKey}: ${data[firstKey].join(' ')}`;
  }
  return 'Failed to update attendance.';
};

const AttendanceTable: React.FC<{
  logs: Attendance[];
  statusBadge: (status: string, display: string) => React.ReactNode;
  avatarColor: (name: string) => string;
  formatDateString: (value: string | null) => string;
  formatTimeString: (value: string | null) => string;
  onUpdate: (id: number, data: Partial<Pick<Attendance, 'date' | 'status' | 'time_in' | 'time_out'>>) => Promise<Attendance>;
  onSuccess?: (message: string) => void;
  onError?: (message: string) => void;
}> = ({ logs, statusBadge, avatarColor, formatDateString, formatTimeString, onUpdate, onSuccess, onError }) => {
  type SortKey = 'student' | 'date' | 'time' | 'status';
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editStatus, setEditStatus] = useState<Attendance['status']>('present');
  const [editTimeIn, setEditTimeIn] = useState('');
  const [editTimeOut, setEditTimeOut] = useState('');
  const [openPicker, setOpenPicker] = useState<'date' | 'time' | null>(null);
  const [pickerPosition, setPickerPosition] = useState({ top: 0, left: 0 });
  const pickerAnchorRef = useRef<HTMLButtonElement | null>(null);
  const timePickerRef = useRef<HTMLDivElement | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [actionMenu, setActionMenu] = useState<{
    log: Attendance;
    top: number;
    right: number;
    openUpward: boolean;
  } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!actionMenu) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (actionMenuRef.current?.contains(target)) return;
      if (target?.closest('[data-att-history-action-trigger="true"]')) return;
      setActionMenu(null);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActionMenu(null);
    };
    const handleClose = () => setActionMenu(null);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleClose);
    window.addEventListener('scroll', handleClose, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('scroll', handleClose, true);
    };
  }, [actionMenu]);

  const toggleActionMenu = (log: Attendance, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (actionMenu?.log.id === log.id) {
      setActionMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const openUpward = window.innerHeight - rect.bottom < 90;
    setActionMenu({
      log,
      top: openUpward ? rect.top - 4 : rect.bottom + 4,
      right: Math.max(8, window.innerWidth - rect.right),
      openUpward,
    });
  };

  const formatNumericDate = (value?: string | null) => {
    if (!value) return '—';
    const match = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[2]}/${match[3]}/${match[1]}`;
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      const mm = String(parsed.getMonth() + 1).padStart(2, '0');
      const dd = String(parsed.getDate()).padStart(2, '0');
      const yyyy = parsed.getFullYear();
      return `${mm}/${dd}/${yyyy}`;
    }
    return String(value);
  };

  const [sortConfig, setSortConfig] = useState<{ key: SortKey | null; direction: 'asc' | 'desc' }>({
    key: null,
    direction: 'asc',
  });

  const sortedLogs = useMemo(() => {
    if (!sortConfig.key) return logs;
    const getSortValue = (log: Attendance) => {
      switch (sortConfig.key) {
        case 'student': return log.user_name || '';
        case 'date': return log.date || '';
        case 'time': return log.time_in || '';
        case 'status': return log.status_display || log.status || '';
        default: return '';
      }
    };

    return [...logs].sort((a, b) => {
      let result = 0;
      if (sortConfig.key === 'student') {
        result = compareNamesByLastName(a.user_name || '', b.user_name || '');
      } else {
        result = String(getSortValue(a)).localeCompare(String(getSortValue(b)), undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      }
      return sortConfig.direction === 'asc' ? result : -result;
    });
  }, [logs, sortConfig]);

  const toggleSort = (key: SortKey) => {
    setSortConfig((current) => ({
      key,
      direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const startEditing = (log: Attendance) => {
    setEditingId(log.id);
    setEditDate(log.date);
    setEditStatus(log.status);
    setEditTimeIn(log.time_in?.slice(0, 5) || '');
    setEditTimeOut(log.time_out?.slice(0, 5) || '');
    setOpenPicker(null);
  };

  const cancelEditing = () => setEditingId(null);

  const togglePicker = (picker: 'date' | 'time', event: React.MouseEvent<HTMLButtonElement>) => {
    if (openPicker === picker) {
      setOpenPicker(null);
      return;
    }
    pickerAnchorRef.current = event.currentTarget;
    setPickerPosition(calculatePickerPosition(picker, event.currentTarget));
    setOpenPicker(picker);
  };

  useEffect(() => {
    if (!openPicker) return;
    const updatePosition = () => {
      const anchor = pickerAnchorRef.current;
      if (!anchor) return;
      setPickerPosition(calculatePickerPosition(openPicker, anchor));
    };
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [openPicker]);

  useEffect(() => {
    if (openPicker !== 'time') return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        timePickerRef.current &&
        !timePickerRef.current.contains(e.target as Node) &&
        pickerAnchorRef.current &&
        !pickerAnchorRef.current.contains(e.target as Node)
      ) {
        setOpenPicker(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [openPicker]);

  const saveEditing = async () => {
    if (editingId === null || !editDate) return;
    setIsSaving(true);
    try {
      const formattedTimeIn = editTimeIn ? (editTimeIn.length === 5 ? `${editTimeIn}:00` : editTimeIn) : null;
      const formattedTimeOut = editTimeOut ? (editTimeOut.length === 5 ? `${editTimeOut}:00` : editTimeOut) : null;
      await onUpdate(editingId, {
        date: editDate,
        status: editStatus,
        time_in: formattedTimeIn,
        time_out: formattedTimeOut,
      });
      setEditingId(null);
      if (onSuccess) {
        onSuccess('Attendance record updated successfully.');
      }
    } catch (error: any) {
      const errorMsg = extractAttendanceErrorMessage(error);
      if (onError) {
        onError(errorMsg);
      } else {
        alert(errorMsg);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const SortableHeader: React.FC<{ label: string; sortKey: SortKey }> = ({ label, sortKey }) => {
    const isActive = sortConfig.key === sortKey;
    return (
      <button
        type="button"
        onClick={() => toggleSort(sortKey)}
        className="inline-flex items-center gap-1.5 text-left transition-colors hover:text-gray-900 dark:hover:text-white cursor-pointer"
        aria-label={`Sort by ${label}`}
      >
        {label}
        {isActive ? (
          sortConfig.direction === 'asc' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />
        ) : (
          <ArrowUpDown className="w-3.5 h-3.5 opacity-50" />
        )}
      </button>
    );
  };

  return (
    <>
      {/* ── Desktop View (>= 768px): Compact Single-Screen Table ── */}
      <div className="hidden md:block overflow-x-auto table-scroll-container mobile-scroll-table w-full">
        <table className="w-full divide-y divide-gray-100 dark:divide-[#1A1A1A] text-left text-[10px] xl:text-[10.5px] leading-tight font-normal">
          <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] shadow-xs">
            <tr className="divide-x divide-gray-100 dark:divide-[#1A1A1A] bg-gray-50 dark:bg-[#151515]">
              <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 border-b border-gray-200 dark:border-[#222222] whitespace-nowrap"><SortableHeader label="STUDENT" sortKey="student" /></th>
              <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 border-b border-gray-200 dark:border-[#222222] whitespace-nowrap"><SortableHeader label="DATE" sortKey="date" /></th>
              <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 border-b border-gray-200 dark:border-[#222222] whitespace-nowrap"><SortableHeader label="TIME" sortKey="time" /></th>
              <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 border-b border-gray-200 dark:border-[#222222] whitespace-nowrap"><SortableHeader label="STATUS" sortKey="status" /></th>
              <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] w-16 px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 border-b border-gray-200 dark:border-[#222222] whitespace-nowrap">ACTIONS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-[#1A1A1A]">
            {sortedLogs.map((log) => (
              <tr key={log.id} className="group divide-x divide-gray-100 dark:divide-[#1A1A1A] odd:bg-white even:bg-slate-50/75 dark:odd:bg-[#0A0A0A] dark:even:bg-[#141414] transition-colors hover:bg-blue-50/40 dark:hover:bg-white/[0.04]">
                <td className="px-2 py-1 font-semibold text-gray-900 dark:text-slate-100 whitespace-nowrap">
                  {log.user_name}
                </td>
                <td className="px-2 py-1 whitespace-nowrap">
                  {editingId === log.id ? (
                    <div className="relative inline-block">
                      <button type="button" onClick={(event) => togglePicker('date', event)} className="h-7 rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-gray-50 dark:bg-[#161616] px-2 text-[10.5px] font-semibold outline-none transition-all cursor-pointer hover:bg-gray-100 hover:text-gray-700" style={{ color: editDate ? '#1f2937' : '#9ca3af' }}>
                        {editDate || 'Select date'}
                      </button>
                      {openPicker === 'date' && createPortal(
                        <CustomCalendarDropdown
                          selectedDate={editDate}
                          onSelectDate={setEditDate}
                          onClear={() => setEditDate('')}
                          onClose={() => setOpenPicker(null)}
                          loggedDates={new Set(logs.map((attendance) => attendance.date))}
                          className="fixed"
                          style={{ position: 'fixed', top: pickerPosition.top, left: pickerPosition.left, marginTop: 0 }}
                        />,
                        document.body
                      )}
                    </div>
                  ) : (
                    <span
                      title={formatDateString(log.date)}
                      className="font-mono font-semibold text-gray-800 dark:text-slate-200 tabular-nums"
                    >
                      {formatNumericDate(log.date)}
                    </span>
                  )}
                </td>
                <td className="px-2 py-1 whitespace-nowrap">
                  {editingId === log.id ? (
                    <div className="relative inline-block">
                      <button type="button" onClick={(event) => togglePicker('time', event)} className="h-7 rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-gray-50 dark:bg-[#161616] px-2 text-[10.5px] font-semibold outline-none transition-all cursor-pointer hover:bg-gray-100 hover:text-gray-700" style={{ color: editTimeIn ? '#1f2937' : '#9ca3af' }}>
                        {formatEditTime(editTimeIn)}
                      </button>
                      {openPicker === 'time' && createPortal(
                        <div
                          ref={timePickerRef}
                          className="fixed z-[70] w-64 rounded-xl border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] p-3.5 shadow-2xl font-sans text-slate-800 dark:text-slate-100 animate-in fade-in zoom-in-95 duration-150"
                          style={{ top: pickerPosition.top, left: pickerPosition.left, fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}
                        >
                          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-gray-100 dark:border-[#1A1A1A]">
                            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Set time</p>
                            <button
                              type="button"
                              onClick={() => setOpenPicker(null)}
                              className="rounded-md p-1 text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer"
                              aria-label="Close time picker"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <select value={String(Number(editTimeIn ? editTimeIn.split(':')[0] : 0) % 12 || 12)} onChange={(event) => setEditTimeIn(updateEditTimePart(editTimeIn, 'hour', event.target.value))} className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-slate-50 dark:bg-[#161616] px-2 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-[var(--brand)] cursor-pointer">
                              {Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
                            </select>
                            <select value={String(Number(editTimeIn ? editTimeIn.split(':')[1] : 0)).padStart(2, '0')} onChange={(event) => setEditTimeIn(updateEditTimePart(editTimeIn, 'minute', event.target.value))} className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-slate-50 dark:bg-[#161616] px-2 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-[var(--brand)] cursor-pointer">
                              {Array.from({ length: 60 }, (_, index) => <option key={index} value={String(index).padStart(2, '0')}>{String(index).padStart(2, '0')}</option>)}
                            </select>
                            <select value={editTimeIn && Number(editTimeIn.split(':')[0]) >= 12 ? 'PM' : 'AM'} onChange={(event) => setEditTimeIn(updateEditTimePart(editTimeIn, 'period', event.target.value))} className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-slate-50 dark:bg-[#161616] px-2 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-[var(--brand)] cursor-pointer">
                              <option value="AM">AM</option>
                              <option value="PM">PM</option>
                            </select>
                          </div>
                          <div className="mt-3 flex items-center justify-end border-t border-gray-100 dark:border-[#1A1A1A] pt-2 text-[11px] font-semibold">
                            <button type="button" onClick={() => setOpenPicker(null)} className="text-[var(--brand)] transition hover:underline cursor-pointer font-bold">Done</button>
                          </div>
                        </div>,
                        document.body
                      )}
                    </div>
                  ) : (() => {
                    const formattedTime = formatTimeString(log.time_in);
                    if (!formattedTime || formattedTime === '—' || formattedTime === '-') {
                      return <span className="text-gray-300 dark:text-slate-600 font-medium">—</span>;
                    }
                    return <span className="font-mono font-semibold text-gray-700 dark:text-slate-200">{formattedTime}</span>;
                  })()}
                </td>
                <td className="px-2 py-1 whitespace-nowrap">
                  {editingId === log.id ? (
                    <select value={editStatus} onChange={(event) => setEditStatus(event.target.value as Attendance['status'])} className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#161616] px-2 py-0.5 text-[10.5px] text-gray-700 dark:text-slate-200 outline-none focus:border-[var(--brand)]">
                      <option value="present">Present</option>
                      <option value="absent">Absent</option>
                    </select>
                  ) : (
                    statusBadge(log.status, log.status_display)
                  )}
                </td>
                <td className="px-1.5 py-1 text-center whitespace-nowrap">
                  {editingId === log.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button type="button" onClick={saveEditing} disabled={isSaving} className="rounded-md p-1 text-emerald-600 hover:bg-emerald-50 disabled:opacity-50" aria-label="Save attendance changes" title="Save attendance changes">
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={cancelEditing} disabled={isSaving} className="rounded-md p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-50" aria-label="Cancel attendance changes" title="Cancel attendance changes">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-att-history-action-trigger="true"
                      onClick={(event) => toggleActionMenu(log, event)}
                      className="inline-flex items-center justify-center rounded-md p-1 text-gray-500 transition-colors hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-[#202020] hover:text-gray-900 dark:hover:text-slate-100 cursor-pointer"
                      aria-label={`Actions for ${log.user_name}`}
                      aria-haspopup="menu"
                      aria-expanded={actionMenu?.log.id === log.id}
                      title="Actions"
                    >
                      <MoreHorizontal className="w-3.5 h-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ── Mobile View (< 768px): Mobile-optimized table with sealed sticky student column ── */}
      <div className="md:hidden overflow-x-auto mobile-scroll-table rounded-lg border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111]">
        <table className="min-w-[480px] w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515]">
            <tr className="bg-gray-50 dark:bg-[#151515]">
              <th className="sticky left-0 top-0 z-30 bg-gray-50 dark:bg-[#151515] w-[35%] min-w-[130px] px-2.5 py-2 text-left text-[10px] sm:text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)]">
                <SortableHeader label="STUDENT" sortKey="student" />
              </th>
              <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-[26%] min-w-[105px] px-2 py-2 text-left text-[10px] sm:text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                <SortableHeader label="DATE" sortKey="date" />
              </th>
              <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-[18%] min-w-[75px] px-2 py-2 text-left text-[10px] sm:text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                <SortableHeader label="TIME" sortKey="time" />
              </th>
              <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-[13%] min-w-[85px] px-2 py-2 text-left text-[10px] sm:text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                <SortableHeader label="STATUS" sortKey="status" />
              </th>
              <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-[8%] min-w-[60px] px-2 py-2 text-center text-[10px] sm:text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-gray-100 dark:border-[#1A1A1A]">
                ACTIONS
              </th>
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-[#111111]">
            {sortedLogs.map((log) => (
              <tr key={`mobile-row-${log.id}`} className="group transition-colors hover:bg-gray-50/80 dark:hover:bg-[#151515]">
                <td className="sticky left-0 z-10 bg-white group-hover:bg-gray-50 dark:bg-[#111111] dark:group-hover:bg-[#151515] px-2.5 py-2 whitespace-nowrap border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)]">
                  <span className="block truncate max-w-[120px] text-xs font-bold text-gray-900 dark:text-slate-100 tracking-tight">
                    {log.user_name}
                  </span>
                </td>
                <td className="px-2 py-2 whitespace-nowrap text-xs border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                  {editingId === log.id ? (
                    <div className="relative inline-block">
                      <button type="button" onClick={(event) => togglePicker('date', event)} className="h-7.5 rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-gray-50 dark:bg-[#161616] px-2 text-xs font-semibold outline-none transition-all cursor-pointer hover:bg-gray-100 hover:text-gray-700" style={{ color: editDate ? '#1f2937' : '#9ca3af' }}>
                        {editDate || 'Select date'}
                      </button>
                      {openPicker === 'date' && createPortal(
                        <CustomCalendarDropdown
                          selectedDate={editDate}
                          onSelectDate={setEditDate}
                          onClear={() => setEditDate('')}
                          onClose={() => setOpenPicker(null)}
                          loggedDates={new Set(logs.map((attendance) => attendance.date))}
                          className="fixed"
                          style={{ position: 'fixed', top: pickerPosition.top, left: pickerPosition.left, marginTop: 0 }}
                        />,
                        document.body
                      )}
                    </div>
                  ) : (
                    <span
                      title={formatDateString(log.date)}
                      className="font-mono font-semibold text-gray-800 dark:text-slate-200 tabular-nums"
                    >
                      {formatNumericDate(log.date)}
                    </span>
                  )}
                </td>
                <td className="px-2 py-2 whitespace-nowrap text-xs font-mono border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                  {editingId === log.id ? (
                    <div className="relative inline-block">
                      <button type="button" onClick={(event) => togglePicker('time', event)} className="h-7.5 rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-gray-50 dark:bg-[#161616] px-2 text-xs font-semibold outline-none transition-all cursor-pointer hover:bg-gray-100 hover:text-gray-700" style={{ color: editTimeIn ? '#1f2937' : '#9ca3af' }}>
                        {formatEditTime(editTimeIn)}
                      </button>
                      {openPicker === 'time' && createPortal(
                        <div
                          ref={timePickerRef}
                          className="fixed z-[70] w-64 rounded-xl border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] p-3.5 shadow-2xl font-sans text-slate-800 dark:text-slate-100 animate-in fade-in zoom-in-95 duration-150"
                          style={{ top: pickerPosition.top, left: pickerPosition.left, fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}
                        >
                          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-gray-100 dark:border-[#1A1A1A]">
                            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Set time</p>
                            <button
                              type="button"
                              onClick={() => setOpenPicker(null)}
                              className="rounded-md p-1 text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer"
                              aria-label="Close time picker"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <select value={String(Number(editTimeIn ? editTimeIn.split(':')[0] : 0) % 12 || 12)} onChange={(event) => setEditTimeIn(updateEditTimePart(editTimeIn, 'hour', event.target.value))} className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-slate-50 dark:bg-[#161616] px-2 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-[var(--brand)] cursor-pointer">
                              {Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
                            </select>
                            <select value={String(Number(editTimeIn ? editTimeIn.split(':')[1] : 0)).padStart(2, '0')} onChange={(event) => setEditTimeIn(updateEditTimePart(editTimeIn, 'minute', event.target.value))} className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-slate-50 dark:bg-[#161616] px-2 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-[var(--brand)] cursor-pointer">
                              {Array.from({ length: 60 }, (_, index) => <option key={index} value={String(index).padStart(2, '0')}>{String(index).padStart(2, '0')}</option>)}
                            </select>
                            <select value={editTimeIn && Number(editTimeIn.split(':')[0]) >= 12 ? 'PM' : 'AM'} onChange={(event) => setEditTimeIn(updateEditTimePart(editTimeIn, 'period', event.target.value))} className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-slate-50 dark:bg-[#161616] px-2 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-[var(--brand)] cursor-pointer">
                              <option value="AM">AM</option>
                              <option value="PM">PM</option>
                            </select>
                          </div>
                          <div className="mt-3 flex items-center justify-end border-t border-gray-100 dark:border-[#1A1A1A] pt-2 text-[11px] font-semibold">
                            <button type="button" onClick={() => setOpenPicker(null)} className="text-[var(--brand)] transition hover:underline cursor-pointer font-bold">Done</button>
                          </div>
                        </div>,
                        document.body
                      )}
                    </div>
                  ) : (() => {
                    const formattedTime = formatTimeString(log.time_in);
                    if (!formattedTime || formattedTime === '—' || formattedTime === '-') {
                      return <span className="text-gray-300 dark:text-slate-600 font-medium">—</span>;
                    }
                    return <span className="font-semibold text-gray-700 dark:text-slate-200">{formattedTime}</span>;
                  })()}
                </td>
                <td className="px-2 py-2 whitespace-nowrap border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                  {editingId === log.id ? (
                    <select value={editStatus} onChange={(event) => setEditStatus(event.target.value as Attendance['status'])} className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#161616] px-1.5 py-1 text-xs text-gray-700 dark:text-slate-200 outline-none focus:border-[var(--brand)]">
                      <option value="present">Present</option>
                      <option value="absent">Absent</option>
                    </select>
                  ) : (
                    statusBadge(log.status, log.status_display)
                  )}
                </td>
                <td className="px-2 py-2 text-center whitespace-nowrap border-b border-gray-100 dark:border-[#1A1A1A]">
                  {editingId === log.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button type="button" onClick={saveEditing} disabled={isSaving} className="rounded-md p-1 text-emerald-600 hover:bg-emerald-50 disabled:opacity-50" aria-label="Save attendance changes" title="Save attendance changes">
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={cancelEditing} disabled={isSaving} className="rounded-md p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-50" aria-label="Cancel attendance changes" title="Cancel attendance changes">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-att-history-action-trigger="true"
                      onClick={(event) => toggleActionMenu(log, event)}
                      className="inline-flex items-center justify-center rounded-md p-1 text-gray-500 transition-colors hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-[#202020] hover:text-gray-900 dark:hover:text-slate-100 cursor-pointer"
                      aria-label={`Actions for ${log.user_name}`}
                      aria-haspopup="menu"
                      aria-expanded={actionMenu?.log.id === log.id}
                      title="Actions"
                    >
                      <MoreHorizontal className="w-3.5 h-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {actionMenu &&
        createPortal(
          <div
            ref={actionMenuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: `${actionMenu.top}px`,
              right: `${actionMenu.right}px`,
              transform: actionMenu.openUpward ? 'translateY(-100%)' : undefined,
              zIndex: 99999,
            }}
            className="w-36 rounded-lg border border-gray-200 dark:border-[#262626] bg-white dark:bg-[#111111] shadow-xl py-1 animate-in fade-in zoom-in-95 duration-100"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const targetLog = actionMenu.log;
                setActionMenu(null);
                startEditing(targetLog);
              }}
              className="flex items-center gap-2 w-full px-3 py-1.5 text-left text-xs font-semibold text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 text-gray-500 dark:text-slate-400" />
              <span>Edit</span>
            </button>
          </div>,
          document.body
        )}
    </>
  );
};

const formatDateButtonLabel = (dateStr: string) => {
  const d = new Date(`${dateStr}T00:00:00`);
  const month = d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
  const day = String(d.getDate()).padStart(2, '0');
  return `${month} ${day}`;
};

const getWeekdaysForMonday = (mondayStr: string, extraDates: string[] = []): string[] => {
  const dates: string[] = [];
  const monday = new Date(`${mondayStr}T00:00:00`);
  for (let i = 0; i < 5; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    dates.push(d.toLocaleDateString('en-CA'));
  }
  extraDates.forEach((d) => {
    if (d && !dates.includes(d)) dates.push(d);
  });
  return dates.sort();
};

const getWeekTitle = (
  mondayStr: string,
  _schoolYear?: Partial<SchoolYear> | null,
  _recordedDateKeys?: string[]
) => {
  const weekNum = computeWeekOfMonth(mondayStr);
  return `WEEK ${weekNum}`;
};

type AttendanceTableGroup = {
  key: string;
  title: string;
  weekMonday?: string;
  isMonthGroup?: boolean;
  records: Attendance[];
};

interface AttendanceHistoryGroupSectionProps {
  group: AttendanceTableGroup;
  selectedDate: string | null;
  onSelectDate: (dateStr: string) => void;
  statusBadge: (status: string, display: string) => React.ReactNode;
  avatarColor: (name: string) => string;
  formatDateString: (value: string | null) => string;
  formatTimeString: (t?: string | null) => string;
  onUpdate: (id: number, data: Partial<Pick<Attendance, 'date' | 'status' | 'time_in' | 'time_out'>>) => Promise<Attendance>;
  onSuccess?: (message: string) => void;
  onError?: (message: string) => void;
  editDayModeDate: string | null;
  onToggleEditDay: (dateStr: string) => void;
  onRequestTrash: (dateStr: string, recordIds: number[]) => void;
  onRequestRestore: (dateStr: string) => void;
  userId?: number | string;
  trashVersion: number;
  schoolYearWeeks?: SchoolYearWeekOption[];
  selectedWeekKey?: string;
  recordedWeekKeys?: Set<string>;
  onSelectWeek?: (weekKey: string) => void;
}

const AttendanceHistoryGroupSection: React.FC<AttendanceHistoryGroupSectionProps> = ({
  group,
  selectedDate,
  onSelectDate,
  statusBadge,
  avatarColor,
  formatDateString,
  formatTimeString,
  onUpdate,
  onSuccess,
  onError,
  editDayModeDate,
  onToggleEditDay,
  onRequestTrash,
  onRequestRestore,
  userId,
  trashVersion,
  schoolYearWeeks,
  selectedWeekKey,
  recordedWeekKeys,
  onSelectWeek,
}) => {
  const datesWithRecords = useMemo(() => {
    return new Set(group.records.map((r) => r.date?.slice(0, 10)));
  }, [group.records]);

  const groupDates = useMemo(() => {
    if (group.isMonthGroup) {
      return Array.from(datesWithRecords).sort();
    }
    const recordDates = Array.from(datesWithRecords);
    return getWeekdaysForMonday(group.weekMonday || group.key, recordDates);
  }, [group.isMonthGroup, group.weekMonday, group.key, datesWithRecords]);

  const isOpen = useMemo(() => {
    if (!selectedDate) return false;
    return groupDates.includes(selectedDate);
  }, [groupDates, selectedDate]);

  const effectiveIsOpen = isOpen || group.records.length === 0;

  const displayRecords = useMemo(() => {
    if (!selectedDate || !isOpen) return group.records;
    return group.records.filter((r) => r.date?.slice(0, 10) === selectedDate);
  }, [group.records, selectedDate, isOpen]);

  const attendanceSessions = useMemo(() => {
    return groupAttendanceBySession(displayRecords);
  }, [displayRecords]);

  const isCurrentDateTrashed = useMemo(() => {
    if (!selectedDate) return false;
    return trashbinService.isDateTrashed('attendance', selectedDate, userId);
  }, [selectedDate, userId, trashVersion]);

  const currentTrashedEntry = useMemo(() => {
    if (!selectedDate) return null;
    return trashbinService.getTrashedEntry('attendance', selectedDate, userId);
  }, [selectedDate, userId, trashVersion]);

  const daysRemaining = currentTrashedEntry ? trashbinService.getDaysRemaining(currentTrashedEntry) : 30;

  const renderDateButton = (dateStr: string) => {
    const hasRecord = datesWithRecords.has(dateStr);
    const isSelected = selectedDate === dateStr;
    const isTrashed = trashbinService.isDateTrashed('attendance', dateStr, userId);
    const label = formatDateButtonLabel(dateStr);
    return (
      <div
        key={dateStr}
        className={`inline-flex items-center gap-1 ${
          group.isMonthGroup ? 'shrink-0' : 'flex-1 min-w-0 sm:flex-initial'
        }`}
      >
        <button
          type="button"
          disabled={!hasRecord}
          onClick={() => onSelectDate(dateStr)}
          className={`${
            group.isMonthGroup ? 'px-1.5 sm:px-3 text-[9px] sm:text-[11px]' : 'w-full sm:w-auto px-0.5 sm:px-3 text-[8.5px] min-[375px]:text-[9.5px] sm:text-[11px] tracking-tight sm:tracking-normal'
          } h-7 sm:h-7.5 whitespace-nowrap rounded-md font-bold uppercase transition-all inline-flex items-center justify-center gap-0.5 sm:gap-1 ${
            hasRecord
              ? isTrashed
                ? isSelected
                  ? 'bg-gray-500 text-white shadow-xs font-bold border border-gray-500 cursor-pointer'
                  : 'bg-gray-100 text-gray-500 border border-dashed border-gray-300 dark:bg-[#1A1A1A] dark:text-gray-400 dark:border-gray-700 cursor-pointer font-semibold'
                : isSelected
                ? 'bg-[var(--brand)] text-white shadow-xs font-bold border border-[var(--brand)] cursor-pointer'
                : 'bg-blue-50/80 text-[var(--brand)] border border-blue-200/80 hover:bg-blue-100 hover:border-blue-300 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60 dark:hover:bg-blue-900/50 cursor-pointer font-semibold'
              : 'bg-gray-100 dark:bg-[#1A1A1A] text-gray-400 dark:text-gray-600 border border-gray-200 dark:border-[#222222] cursor-not-allowed opacity-50'
          }`}
          title={
            hasRecord
              ? isTrashed
                ? `${label} (In Trashbin - 30 days retention)`
                : isSelected
                ? `Active: ${label}`
                : `View ${label}`
              : `No records on ${label}`
          }
          aria-label={label}
        >
          {isTrashed && (
            <Trash2 className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-gray-400 shrink-0" />
          )}
          {label}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-2.5 pt-1 pb-2.5 border-b border-gray-100 dark:border-[#1A1A1A]">
        <div
          className={
            group.isMonthGroup
              ? 'flex flex-wrap items-center gap-1 sm:gap-1.5 min-w-0 w-full sm:w-auto py-0.5'
              : 'flex flex-row items-center gap-1 sm:gap-3 min-w-0 w-full sm:w-auto'
          }
        >
          <div className={`flex items-center py-0.5 shrink-0 ${group.isMonthGroup ? 'mr-1 sm:mr-1.5' : ''}`}>
            {!group.isMonthGroup && schoolYearWeeks && schoolYearWeeks.length > 0 && onSelectWeek ? (
              <HistoryWeekDropdown
                weeks={schoolYearWeeks}
                selectedWeekKey={selectedWeekKey || group.weekMonday || group.key}
                recordedWeekKeys={recordedWeekKeys || new Set()}
                label={group.title}
                onSelectWeek={onSelectWeek}
                ariaLabel="Select school year week for attendance history"
              />
            ) : (
              <span className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-gray-900 dark:text-slate-100 select-none whitespace-nowrap">
                {group.title}
              </span>
            )}
          </div>
          {group.isMonthGroup ? (
            groupDates.map(renderDateButton)
          ) : (
            <div className="flex items-center gap-0.5 sm:gap-1.5 py-0.5 flex-1 min-w-0 sm:flex-initial">
              {groupDates.map(renderDateButton)}
            </div>
          )}
        </div>
        {effectiveIsOpen && (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-normal text-gray-400 dark:text-slate-400">
              <span className="font-bold text-gray-700 dark:text-slate-200">{displayRecords.length}</span> Record{displayRecords.length !== 1 ? 's' : ''}
            </span>
          </div>
        )}
      </div>
      {effectiveIsOpen && (
        <div className="space-y-2.5">
          {/* While in trashbin: show counter banner on the top part */}
          {isCurrentDateTrashed && (
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-md border border-gray-200 dark:border-[#222222] bg-gray-50/90 dark:bg-[#161616] text-xs text-gray-600 dark:text-slate-400 animate-fade-in">
              <div className="flex items-center gap-2">
                <Trash2 className="w-3.5 h-3.5 text-gray-400 dark:text-slate-500" />
                <span>
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedDate) {
                        onRequestRestore(selectedDate);
                      }
                    }}
                    className="text-[var(--brand)] underline font-bold hover:opacity-85 cursor-pointer"
                  >
                    Restore
                  </button>
                  {' • '}
                  <span className="font-medium text-gray-600 dark:text-slate-300">
                    {daysRemaining} {daysRemaining === 1 ? 'day' : 'days'} left before permanently deleted
                  </span>
                </span>
              </div>
            </div>
          )}

          {/* The table entry: deactivated gray color if in trashbin */}
          <div className={isCurrentDateTrashed ? 'grayscale opacity-60 pointer-events-none select-none transition-all duration-200' : ''}>
            {group.records.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-center rounded-md border border-dashed border-gray-200 dark:border-[#1E1E1E] bg-gray-50/50 dark:bg-[#141414]">
                <CalendarDays className="w-7 h-7 text-gray-300 dark:text-gray-600" />
                <p className="text-xs font-semibold text-gray-500 dark:text-slate-400">
                  No attendance records for {group.title}
                </p>
                <p className="text-[11px] text-gray-400 dark:text-slate-500">
                  Select another week from the dropdown or record attendance in a session.
                </p>
              </div>
            ) : attendanceSessions.length === 0 ? (
              <AttendanceTable
                logs={[]}
                statusBadge={statusBadge}
                avatarColor={avatarColor}
                formatDateString={formatDateString}
                formatTimeString={formatTimeString}
                onUpdate={onUpdate}
                onSuccess={onSuccess}
                onError={onError}
              />
            ) : (
              attendanceSessions.map((session, idx) => (
                <div key={session.key} className={idx > 0 ? 'mt-6' : ''}>
                  <EntrySessionSeparator label={session.label} time={session.time} />
                  <AttendanceTable
                    logs={session.rows}
                    statusBadge={statusBadge}
                    avatarColor={avatarColor}
                    formatDateString={formatDateString}
                    formatTimeString={formatTimeString}
                    onUpdate={onUpdate}
                    onSuccess={onSuccess}
                    onError={onError}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ─────────────────────────── component ─────────────────────────── */
interface TutorQRGeneratorProps {
  pageMode?: 'qr' | 'manual' | 'history';
}

export const TutorQRGenerator: React.FC<TutorQRGeneratorProps> = ({ pageMode }) => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const activePageMode: 'qr' | 'manual' | 'history' =
    pageMode ??
    (location.pathname.includes('/history')
      ? 'history'
      : location.pathname.includes('/manual')
      ? 'manual'
      : 'qr');

  // Cohort top filter state (ARAL Level, Subject, Grade - Section) synced across tutor dashboard
  const {
    selectedAralLevel,
    setSelectedAralLevel,
    selectedSubject,
    setSelectedSubject,
    selectedCohort,
    setSelectedCohort,
    setSelectedCohortFilter,
  } = useTutorCohortFilter(user);

  const [students, setStudents] = useState<User[]>(() => getCachedTutorStudents(user?.id));

  // Filter students matching the currently selected cohort
  const filteredStudents = useMemo(() => {
    return students.filter((student) =>
      isStudentInCohort(student, {
        aral_level: selectedAralLevel,
        subject: selectedSubject,
        cohort: selectedCohort,
      })
    );
  }, [students, selectedAralLevel, selectedSubject, selectedCohort]);

  const filteredStudentIds = useMemo(
    () => new Set(filteredStudents.map((s) => String(s.id))),
    [filteredStudents]
  );
  const filteredStudentIdsRef = useRef<Set<string>>(filteredStudentIds);
  useEffect(() => {
    filteredStudentIdsRef.current = filteredStudentIds;
  }, [filteredStudentIds]);
  const [expiresIn, setExpiresIn] = useState<number>(5);
  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [sessionCohort, setSessionCohort] = useState<string | null>(null);
  const [sessionStudentIds, setSessionStudentIds] = useState<string[]>([]);
  const sessionCohortRef = useRef<string | null>(null);
  const sessionStudentIdsRef = useRef<string[]>([]);
  useEffect(() => {
    sessionCohortRef.current = sessionCohort;
  }, [sessionCohort]);
  useEffect(() => {
    sessionStudentIdsRef.current = sessionStudentIds;
  }, [sessionStudentIds]);

  const isSessionForCurrentClass = useMemo(() => {
    if (!session || !session.is_active) return true;
    if (!sessionCohort) return true;
    return doesStudentMatchCohort({ grade_level: sessionCohort }, selectedCohort);
  }, [session, sessionCohort, selectedCohort]);
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [scannedStudents, setScannedStudents] = useState<Attendance[]>([]);
  const [attendanceHistory, setAttendanceHistory] = useState<Attendance[]>([]);
  const [attendanceHistoryLoading, setAttendanceHistoryLoading] = useState<boolean>(true);
  const [attendanceHistoryError, setAttendanceHistoryError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => getCachedTutorStudents(user?.id).length === 0);
  const [error, setError] = useState<string | null>(null);
  const [showExportModal, setShowExportModal] = useState<boolean>(false);

  // ── Attendance history view state ─────────────────────────────────
  // viewMode: how records are displayed / grouped
  type ViewMode = 'week' | 'month';
  const [viewMode, setViewMode] = useState<ViewMode>('week');
  const [studentSearch, setStudentSearch] = useState('');
  const [sessionLaunchTimes, setSessionLaunchTimes] = useState<Record<string, string>>(() => getStoredSessionTimes());
  const [successToast, setSuccessToast] = useState<{ title: string; message: string; type?: 'success' | 'error' } | null>(null);

  // ── Manual Attendance Mode State ─────────────────────────────────
  const [manualDate, setManualDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [showManualCalendar, setShowManualCalendar] = useState<boolean>(false);
  const [manualPickerPosition, setManualPickerPosition] = useState({ top: 0, left: 0 });
  const manualPickerAnchorRef = useRef<HTMLButtonElement | null>(null);
  const [manualStatus, setManualStatus] = useState<Record<string, 'present' | 'absent'>>({});
  const [manualSearch, setManualSearch] = useState<string>('');
  const [isSavingManual, setIsSavingManual] = useState<boolean>(false);

  // Manual attendance session time & student times
  const [sessionStartTime, setSessionStartTime] = useState<string>(() => {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(Math.floor(now.getMinutes() / 5) * 5).padStart(2, '0');
    return `${h}:${m}`;
  });
  const [manualTimePickerTarget, setManualTimePickerTarget] = useState<'session' | string | null>(null);
  const [manualTimePickerPos, setManualTimePickerPos] = useState({ top: 0, left: 0 });
  const manualTimePickerAnchorRef = useRef<HTMLElement | null>(null);
  const manualTimePickerRef = useRef<HTMLDivElement | null>(null);
  const [studentTimes, setStudentTimes] = useState<Record<string, string>>({});
  const [showSaveConfirmation, setShowSaveConfirmation] = useState<boolean>(false);

  useEffect(() => {
    if (!successToast) return;
    const timer = setTimeout(() => {
      setSuccessToast(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [successToast]);

  // Confirmation alert modal state
  const [confirmAction, setConfirmAction] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmText: string;
    confirmStyle: 'brand' | 'danger';
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    confirmText: '',
    confirmStyle: 'brand',
    onConfirm: () => { },
  });

  const [editDayModeDate, setEditDayModeDate] = useState<string | null>(null);
  const [trashVersion, setTrashVersion] = useState(0);

  // On mount: permanently delete any records that have exceeded 30 days retention
  useEffect(() => {
    if (user?.id) {
      trashbinService.checkAndPurgeExpired('attendance', user.id, async (recordId) => {
        await academicService.deleteAttendance(recordId);
      }).catch((err) => console.error('Failed to purge expired attendance records:', err));
    }
  }, [user?.id]);

  const handleRequestTrash = (dateStr: string, recordIds: number[]) => {
    setConfirmAction({
      isOpen: true,
      title: 'Delete Record Entry',
      message: 'Are you sure you want to delete this record entry? This will permanently delete the attendance records for this date.',
      confirmText: 'Delete Record Entry',
      confirmStyle: 'danger',
      onConfirm: async () => {
        trashbinService.trashDate('attendance', dateStr, recordIds, user?.id);
        setTrashVersion((v) => v + 1);
        setEditDayModeDate(null);
        setConfirmAction((prev) => ({ ...prev, isOpen: false }));
        try {
          if (recordIds && recordIds.length > 0) {
            await Promise.all(recordIds.map((id) => academicService.deleteAttendance(id)));
          } else {
            await academicService.clearAttendanceHistory({ date: dateStr });
          }
          await fetchAttendanceHistory();
        } catch (err) {
          console.error('Failed to delete attendance records on server:', err);
        }
        setSuccessToast({
          title: 'Records Deleted',
          message: 'The attendance records for this date have been cleared.',
        });
      },
    });
  };

  const handleRequestRestore = (dateStr: string) => {
    setConfirmAction({
      isOpen: true,
      title: 'Restore Record Entry',
      message: 'Are you sure you want to restore this record entry? This will end the 30-day countdown and reactivate the records.',
      confirmText: 'Restore Record Entry',
      confirmStyle: 'brand',
      onConfirm: () => {
        trashbinService.restoreDate('attendance', dateStr, user?.id);
        setTrashVersion((v) => v + 1);
        setConfirmAction((prev) => ({ ...prev, isOpen: false }));
        setSuccessToast({
          title: 'Record Entry Restored',
          message: 'The record entry has been successfully restored and is active again.',
        });
      },
    });
  };

  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const pollRef = useRef<NodeJS.Timeout | null>(null);
  const tutorScannerRef = useRef<Html5Qrcode | null>(null);

  // Tutor camera scanner state for scanning student permanent QR codes
  const [isTutorScanning, setIsTutorScanning] = useState<boolean>(false);
  const [tutorScanMessage, setTutorScanMessage] = useState<{ type: 'success' | 'error' | 'warning'; message: string } | null>(null);
  const [tutorCameraError, setTutorCameraError] = useState<string | null>(null);
  const [isProcessingStudentScan, setIsProcessingStudentScan] = useState<boolean>(false);
  const [manualStudentInput, setManualStudentInput] = useState<string>('');

  // Synchronous lock ref to prevent duplicate/concurrent executions from 10 FPS camera callback
  const isProcessingScanRef = useRef<boolean>(false);
  // Track recently scanned student keys and tokens to ignore continuous camera frames (5 second cooldown)
  const recentScansMapRef = useRef<Map<string, number>>(new Map());
  // Ref keeping track of students already marked present in this session
  const sessionScannedIdsRef = useRef<Set<string>>(new Set());

  // Ref to always provide the latest scan handler to Html5Qrcode without restarting camera
  const handleStudentScanResultRef = useRef<(decodedText: string, isManual?: boolean) => Promise<void>>(async () => {});

  // Sync sessionScannedIdsRef with scannedStudents
  useEffect(() => {
    const set = new Set<string>();
    scannedStudents.forEach((s) => {
      const id = String(s.user || (s as any).user_id || (s as any).id);
      if (id) set.add(id.toLowerCase());
    });
    sessionScannedIdsRef.current = set;
  }, [scannedStudents]);

  // Auto-dismiss tutor scan message after 6 seconds
  useEffect(() => {
    if (!tutorScanMessage) return;
    const timeout = setTimeout(() => {
      setTutorScanMessage(null);
    }, 6000);
    return () => clearTimeout(timeout);
  }, [tutorScanMessage]);

  // Restart tutor camera scanner
  const restartTutorScanner = async () => {
    await stopTutorScanner();
    setIsTutorScanning(false);
    setTimeout(() => {
      setIsTutorScanning(true);
    }, 100);
  };

  // Stop tutor camera scanner
  const stopTutorScanner = async () => {
    if (tutorScannerRef.current) {
      try {
        if (tutorScannerRef.current.isScanning) {
          await tutorScannerRef.current.stop();
        }
        tutorScannerRef.current.clear();
      } catch (err) {
        console.warn('Failed to clear tutor scanner:', err);
      }
      tutorScannerRef.current = null;
    }
  };

  // Handle scanned student QR code or manual 6-digit code / LRN
  const handleStudentScanResult = async (decodedText: string, isManual = false) => {
    // 1. Immediate synchronous lock - prevents any other frame from entering while async request is active
    if (isProcessingScanRef.current) return;

    const now = Date.now();

    // 2. Prune old cooldown entries (> 30s)
    recentScansMapRef.current.forEach((timestamp, key) => {
      if (now - timestamp > 30000) {
        recentScansMapRef.current.delete(key);
      }
    });

    let payload = decodedText.trim();
    let searchToken = payload;
    if (payload.toUpperCase().startsWith('ARALERT:STUDENT:')) {
      searchToken = payload.replace(/^ARALERT:STUDENT:/i, '').trim();
    }

    const normToken = searchToken.toLowerCase().replace(/[^a-z0-9]/g, '');

    // 3. Cooldown check: if camera is scanning the same token within 5 seconds, drop silently
    if (!isManual) {
      const lastTokenScan = recentScansMapRef.current.get(normToken);
      if (lastTokenScan && now - lastTokenScan < 5000) {
        return;
      }
    }

    // 4. Identify whether this student belongs to this tutor
    let matchedStudent: User | undefined;
    if (students.length > 0) {
      matchedStudent = students.find((s) => {
        const sId = String(s.id).toLowerCase();
        const sNormId = sId.replace(/[^a-z0-9]/g, '');
        const sLrn = (s.lrn || '').trim();
        return (
          sId === searchToken.toLowerCase() ||
          sNormId === normToken ||
          (normToken.length === 6 && sNormId.startsWith(normToken)) ||
          (sLrn && (sLrn === searchToken || sLrn.endsWith(searchToken)))
        );
      });
    }

    // 5. If matched student, check student-level cooldown & session deduplication
    if (matchedStudent) {
      const studentIdStr = String(matchedStudent.id).toLowerCase();

      if (!isManual) {
        const lastStudentScan = recentScansMapRef.current.get(studentIdStr);
        if (lastStudentScan && now - lastStudentScan < 5000) {
          return;
        }

        // Check if student was already marked present in this active session
        const isAlreadyScannedInSession = sessionScannedIdsRef.current.has(studentIdStr);
        if (isAlreadyScannedInSession) {
          // If within 15 seconds, student is just lowering their QR code — ignore completely
          if (lastStudentScan && now - lastStudentScan < 15000) {
            return;
          }
          // If scanned much earlier, show notice once and update cooldown
          const studentName = matchedStudent.full_name || `${matchedStudent.first_name} ${matchedStudent.last_name}`;
          setTutorScanMessage({
            type: 'warning',
            message: `${studentName} is already marked PRESENT for this session.`,
          });
          recentScansMapRef.current.set(studentIdStr, now);
          recentScansMapRef.current.set(normToken, now);
          return;
        }
      }

      // Verify whether student belongs to the currently selected class
      const isStudentInActiveClass =
        filteredStudents.some((fs) => String(fs.id) === String(matchedStudent!.id)) ||
        doesStudentMatchCohort(matchedStudent, selectedCohort);

      if (!isStudentInActiveClass) {
        const studentSection = matchedStudent.section
          ? `${matchedStudent.grade_level || 'Grade'} - ${matchedStudent.section}`
          : (matchedStudent.grade_level || 'another section');
        const studentName = matchedStudent.full_name || `${matchedStudent.first_name} ${matchedStudent.last_name}`;

        setTutorScanMessage({
          type: 'error',
          message: `${studentName} belongs to ${studentSection}, not the selected class (${selectedCohort}).`,
        });
        recentScansMapRef.current.set(studentIdStr, now);
        recentScansMapRef.current.set(normToken, now);
        return;
      }

      // Student is valid for this active class session
      payload = `ARALERT:STUDENT:${matchedStudent.id}`;
    } else if (payload.length === 6 && students.length > 0) {
      // Manual 6-digit code did not match any student assigned to this tutor
      setTutorScanMessage({
        type: 'error',
        message: `Code does not match any student assigned to this tutor for ${selectedCohort}.`,
      });
      recentScansMapRef.current.set(normToken, now);
      return;
    }

    // 6. Acquire synchronous lock and trigger API call
    isProcessingScanRef.current = true;
    setIsProcessingStudentScan(true);
    setTutorScanMessage(null);

    try {
      const res = await academicService.scanQRCode(payload);
      const scanTime = Date.now();

      // Record in cooldown map
      recentScansMapRef.current.set(normToken, scanTime);
      if (matchedStudent) {
        const studentIdStr = String(matchedStudent.id).toLowerCase();
        recentScansMapRef.current.set(studentIdStr, scanTime);
        sessionScannedIdsRef.current.add(studentIdStr);
      }

      setTutorScanMessage({
        type: 'success',
        message: res.message || 'Student attendance recorded successfully!',
      });

      // Refresh attendance logs & session scanned list
      void fetchAttendanceHistory();
      if (session?.id) {
        try {
          const freshSession = await academicService.getActiveAttendanceSession('student');
          if (freshSession && (freshSession as any).scanned_students) {
            setScannedStudents((freshSession as any).scanned_students || []);
          }
        } catch {
          // ignore
        }
      }
    } catch (err: any) {
      console.error('Scan error:', err);
      const statusCode: number | undefined = err?.response?.status;
      const rawError: string =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        '';
      const isAlreadyMarked = /already marked/i.test(rawError);

      if (isAlreadyMarked && matchedStudent) {
        const studentIdStr = String(matchedStudent.id).toLowerCase();
        sessionScannedIdsRef.current.add(studentIdStr);
        recentScansMapRef.current.set(studentIdStr, Date.now());
        // If a success message is already shown for this student, don't overwrite with warning
        if (tutorScanMessage?.type === 'success') {
          return;
        }
      }

      let message = rawError;

      if (!message) {
        if (!err?.response) {
          message = 'Unable to reach the server. Please check your internet connection and try again.';
        } else if (statusCode === 429) {
          message = 'Too many scan attempts. Please wait a few seconds and try again.';
        } else if (statusCode === 505) {
          message = 'Your Wi-Fi or network proxy rejected this scan request. Please switch networks or use Manual Attendance Session.';
        } else if (statusCode && statusCode >= 500) {
          message = 'The server could not save this attendance scan right now. Please try again in a moment or use Manual Attendance Session.';
        } else if (statusCode === 401 || statusCode === 403) {
          message = 'Your session expired or you do not have permission to scan for this class. Please sign in again.';
        } else if (statusCode === 404) {
          message = 'QR session or student record was not found. Please start a new session and try again.';
        } else {
          message = `Failed to record attendance for ${selectedCohort}. Please verify the student QR pass and try again.`;
        }
      } else if (/Verify student QR pass/i.test(message)) {
        message = `Student does not belong to the selected class (${selectedCohort}) or this tutor.`;
      }

      setTutorScanMessage({
        type: isAlreadyMarked ? 'warning' : 'error',
        message,
      });
    } finally {
      isProcessingScanRef.current = false;
      setIsProcessingStudentScan(false);
    }
  };

  handleStudentScanResultRef.current = handleStudentScanResult;

  // Tutor Camera scanner effect
  useEffect(() => {
    if (!isTutorScanning || activePageMode !== 'qr') {
      void stopTutorScanner();
      setTutorCameraError(null);
      return;
    }

    let isMounted = true;
    const timer = setTimeout(async () => {
      setTutorCameraError(null);
      await stopTutorScanner();
      if (!isMounted) return;

      try {
        const qrContainer = document.getElementById('tutor-qr-reader');
        if (!qrContainer) return;

        const html5QrCode = new Html5Qrcode('tutor-qr-reader');
        tutorScannerRef.current = html5QrCode;

        const config = {
          fps: 10,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1.0,
        };

        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (!isMounted) {
          await stopTutorScanner();
          return;
        }

        const preferredCamera =
          cameras.find((cam) => /back|rear|environment/i.test(cam.label)) ||
          cameras.find((cam) => /integrated|built-?in|webcam|front|user|face/i.test(cam.label)) ||
          cameras[0];

        const cameraChoice = preferredCamera?.id ? preferredCamera.id : { facingMode: 'environment' };

        try {
          await html5QrCode.start(
            cameraChoice,
            config,
            (decodedText) => {
              void handleStudentScanResultRef.current(decodedText, false);
            },
            () => {}
          );
        } catch (initialErr) {
          if (!isMounted) return;
          await html5QrCode.start(
            { facingMode: 'user' },
            config,
            (decodedText) => {
              void handleStudentScanResultRef.current(decodedText, false);
            },
            () => {}
          );
        }
      } catch (err: any) {
        if (isMounted) {
          console.error('Tutor camera init error:', err);
          if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
            setTutorCameraError('Camera permission was denied. Please allow camera access in browser settings.');
          } else if (err?.name === 'NotFoundError' || err?.message?.includes('No camera')) {
            setTutorCameraError('No camera was detected on this device.');
          } else {
            setTutorCameraError(err?.message || 'Unable to access camera.');
          }
        }
      }
    }, 150);

    return () => {
      isMounted = false;
      clearTimeout(timer);
      void stopTutorScanner();
    };
  }, [isTutorScanning, activePageMode]);

  // Clean up scanner on unmount
  useEffect(() => {
    return () => {
      void stopTutorScanner();
    };
  }, []);

  // ── Data fetching ──────────────────────────────────────────────
  useEffect(() => {
    const fetchStudents = async () => {
      try {
        if (!user) return;
        let res: any;
        try {
          res = await userService.getAllUsers({ role: 'student', assigned_tutor: user.id });
        } catch {
          res = await userService.getUsers({ role: 'student' });
        }
        const studentList = Array.isArray(res) ? res : Array.isArray(res?.results) ? res.results : [];
        setStudents(studentList);
        if (studentList.length > 0 && user?.id) {
          setCachedTutorStudents(user.id, studentList);
        }
      } catch (err) {
        console.error('Failed to load students for tutor', err);
      }
    };
    fetchStudents();
  }, [user]);

  const fetchAttendanceHistory = useCallback(async () => {
    setAttendanceHistoryLoading(true);
    setAttendanceHistoryError(null);
    try {
      const logs = await academicService.getAttendanceHistory();
      setAttendanceHistory(logs);
    } catch (err: any) {
      console.error('Failed to load attendance history', err);
      setAttendanceHistoryError(err.response?.data?.error || 'Failed to load attendance history.');
    } finally {
      setAttendanceHistoryLoading(false);
    }
  }, []);

  const [currentSchoolYear, setCurrentSchoolYear] = useState<SchoolYear | null>(null);

  useEffect(() => {
    fetchAttendanceHistory();
    academicService
      .getCurrentSchoolYear()
      .then((sy) => {
        if (sy) setCurrentSchoolYear(sy);
      })
      .catch(() => {});
  }, [fetchAttendanceHistory]);

  const handleUpdateAttendance = async (id: number, data: Partial<Pick<Attendance, 'date' | 'status' | 'time_in' | 'time_out'>>) => {
    const updatedAttendance = await academicService.updateAttendance(id, data);
    setAttendanceHistory((current) => current.map((log) => {
      if (log.id === id) {
        return {
          ...log,
          ...updatedAttendance,
          session: updatedAttendance.session ?? log.session ?? null,
          aral_activity: updatedAttendance.aral_activity ?? log.aral_activity ?? null,
          aral_activity_title: updatedAttendance.aral_activity_title ?? log.aral_activity_title ?? null,
        };
      }
      return log;
    }));
    setScannedStudents((current) => current.map((log) => {
      if (log.id === id) {
        return {
          ...log,
          ...updatedAttendance,
          session: updatedAttendance.session ?? log.session ?? null,
          aral_activity: updatedAttendance.aral_activity ?? log.aral_activity ?? null,
          aral_activity_title: updatedAttendance.aral_activity_title ?? log.aral_activity_title ?? null,
        };
      }
      return log;
    }));
    window.dispatchEvent(new CustomEvent('aralert:refresh-risk-alerts'));
    return updatedAttendance;
  };

  // ── Cleanup on unmount ─────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);



  // ── Polling & Timer helpers ────────────────────────────────────
  const calcRemainingSeconds = (targetSession: AttendanceSession, localExpiresAt?: number) => {
    const currentMs = timeService.nowMs();
    if (localExpiresAt && localExpiresAt > 0) {
      const diff = Math.floor((localExpiresAt - currentMs) / 1000);
      return Math.max(0, diff);
    }
    if (targetSession.expires_at) {
      const diff = Math.floor((new Date(targetSession.expires_at).getTime() - currentMs) / 1000);
      return Math.max(0, diff);
    }
    return Math.max(0, targetSession.time_left || 0);
  };

  const startPolling = useCallback((sessionId: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    const todayStr = timeService.todayStr();
    const fetchLogs = async () => {
      try {
        const logs = await academicService.getAttendanceHistory({ date: todayStr });
        setScannedStudents(logs.filter((log) => log.session === sessionId));
      } catch (err) {
        console.error('Error polling attendance logs:', err);
      }
    };
    void fetchLogs();
    pollRef.current = setInterval(fetchLogs, 3000);
  }, []);

  const startTimer = useCallback((targetSession: AttendanceSession, localExpiresAt?: number) => {
    if (timerRef.current) clearInterval(timerRef.current);

    const initialRemaining = calcRemainingSeconds(targetSession, localExpiresAt);
    setTimeLeft(initialRemaining);

    timerRef.current = setInterval(() => {
      const remaining = calcRemainingSeconds(targetSession, localExpiresAt);
      setTimeLeft(remaining);

      if (remaining <= 0) {
        if (timerRef.current) clearInterval(timerRef.current);
        if (pollRef.current) clearInterval(pollRef.current);

        const storageKey = getStorageKey(user?.id);
        if (storageKey) {
          localStorage.removeItem(storageKey);
        }

        if (targetSession.id) {
          const targetIds =
            sessionStudentIdsRef.current.length > 0
              ? sessionStudentIdsRef.current
              : Array.from(filteredStudentIdsRef.current);
          const targetIdsSet = new Set(targetIds.map((id) => String(id).toLowerCase()));

          // Verify whether at least 1 student from this class actually scanned into this session
          const hasScannedInSession =
            sessionScannedIdsRef.current.size > 0 &&
            Array.from(sessionScannedIdsRef.current).some((sid) => targetIdsSet.has(sid.toLowerCase()));

          // If 0 students scanned, pass empty student_ids so session is treated as invalid (no absents)
          void academicService.closeAttendanceSession(targetSession.id, {
            student_ids: hasScannedInSession ? targetIds : [],
          }).catch(() => { });
        }

        setSession((curr) => (curr ? { ...curr, is_active: false, time_left: 0 } : null));
        setSessionCohort(null);
        setSessionStudentIds([]);
        sessionCohortRef.current = null;
        sessionStudentIdsRef.current = [];
        setScannedStudents([]);
        sessionScannedIdsRef.current.clear();
        recentScansMapRef.current.clear();
        void fetchAttendanceHistory();
      }
    }, 1000);
  }, [user?.id, fetchAttendanceHistory]);

  // ── Restore active QR session across page switch, browser reload, or re-login ──
  useEffect(() => {
    if (!user) return;
    const storageKey = getStorageKey(user.id);
    let isMounted = true;

    // 1. Instant optimistic restore from localStorage if exists and not expired
    if (storageKey) {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed: StoredSessionData = JSON.parse(raw);
          const remaining = calcRemainingSeconds(parsed.session, parsed.localExpiresAt);
          if (parsed.session && parsed.session.is_active && remaining > 0) {
            setSession(parsed.session);
            if (parsed.cohort) {
              setSessionCohort(parsed.cohort);
              sessionCohortRef.current = parsed.cohort;
            }
            if (parsed.studentIds) {
              setSessionStudentIds(parsed.studentIds);
              sessionStudentIdsRef.current = parsed.studentIds;
            }
            setTimeLeft(remaining);
            setIsTutorScanning(true);
            if (parsed.durationMinutes) {
              setExpiresIn(parsed.durationMinutes);
            }
            startTimer(parsed.session, parsed.localExpiresAt);
            startPolling(parsed.session.id);
          } else {
            localStorage.removeItem(storageKey);
          }
        }
      } catch {
        localStorage.removeItem(storageKey);
      }
    }

    // 2. Query backend for authoritative active session
    academicService.getActiveAttendanceSession('student')
      .then((activeSession) => {
        if (!isMounted) return;

        if (activeSession && activeSession.is_active) {
          const remaining = typeof activeSession.time_left === 'number'
            ? activeSession.time_left
            : calcRemainingSeconds(activeSession);

          if (remaining > 0) {
            const localExpiresAt = timeService.nowMs() + remaining * 1000;
            setSession(activeSession);
            setTimeLeft(remaining);
            setIsTutorScanning(true);

            const durationMinutes = expiresIn || Math.max(5, Math.ceil(remaining / 60));
            if (storageKey) {
              localStorage.setItem(
                storageKey,
                JSON.stringify({
                  session: activeSession,
                  durationMinutes,
                  localExpiresAt,
                  cohort: sessionCohortRef.current || undefined,
                  studentIds: sessionStudentIdsRef.current || undefined,
                })
              );
            }

            startTimer(activeSession, localExpiresAt);
            startPolling(activeSession.id);
          } else {
            if (storageKey) localStorage.removeItem(storageKey);
            setSession((curr) => (curr ? { ...curr, is_active: false, time_left: 0 } : null));
            if (timerRef.current) clearInterval(timerRef.current);
            if (pollRef.current) clearInterval(pollRef.current);
          }
        } else {
          if (storageKey) localStorage.removeItem(storageKey);
          setSession(null);
          if (timerRef.current) clearInterval(timerRef.current);
          if (pollRef.current) clearInterval(pollRef.current);
        }
      })
      .catch((err) => {
        console.error('Failed to sync active attendance session:', err);
      });

    return () => {
      isMounted = false;
    };
  }, [user, startTimer, startPolling]);

  // ── Actions ────────────────────────────────────────────────────
  const generateStudentQR = async () => {
    setIsLoading(true);
    setError(null);
    try {
      if (timerRef.current) clearInterval(timerRef.current);
      if (pollRef.current) clearInterval(pollRef.current);

      const payload: any = {
        session_type: 'student',
        expires_in_minutes: expiresIn,
        action: 'attendance',
      };

      const newSession = await academicService.createAttendanceSession(payload);
      setSession(newSession);
      const currentCohort = selectedCohort;
      const currentStudentIds = Array.from(filteredStudentIds);
      setSessionCohort(currentCohort);
      setSessionStudentIds(currentStudentIds);
      sessionCohortRef.current = currentCohort;
      sessionStudentIdsRef.current = currentStudentIds;
      setIsTutorScanning(true);
      const remaining = newSession.time_left || expiresIn * 60;
      setTimeLeft(remaining);
      setScannedStudents([]);

      const launchTime = formatTimeString(new Date().toTimeString().slice(0, 5));
      storeSessionTime(newSession.id, launchTime);
      storeSessionLaunchTime(newSession.id, launchTime);
      setSessionLaunchTimes((prev) => ({ ...prev, [newSession.id]: launchTime }));

      const localExpiresAt = timeService.nowMs() + remaining * 1000;
      const storageKey = getStorageKey(user?.id);
      if (storageKey) {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            session: newSession,
            durationMinutes: expiresIn,
            localExpiresAt,
            cohort: currentCohort,
            studentIds: currentStudentIds,
          })
        );
      }

      startTimer(newSession, localExpiresAt);
      startPolling(newSession.id);
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.error || 'Failed to generate QR session.');
    } finally {
      setIsLoading(false);
    }
  };

  const cancelSession = async () => {
    setIsTutorScanning(false);
    if (timerRef.current) clearInterval(timerRef.current);
    if (pollRef.current) clearInterval(pollRef.current);

    const storageKey = getStorageKey(user?.id);
    if (storageKey) {
      localStorage.removeItem(storageKey);
    }

    if (session?.id) {
      try {
        const targetIds =
          sessionStudentIdsRef.current.length > 0
            ? sessionStudentIdsRef.current
            : Array.from(filteredStudentIds);
        const targetIdsSet = new Set(targetIds.map((id) => String(id).toLowerCase()));

        // Check if ANY student from this target class actually scanned present in this session
        const hasScannedInSession =
          scannedStudents.some((s) => {
            const sid = String((s as any).user_id || s.user || '').toLowerCase();
            return targetIdsSet.has(sid);
          }) ||
          (session?.id
            ? attendanceHistory.some((log) => {
                const sid = String((log as any).user_id || log.user || '').toLowerCase();
                return (
                  log.session === session.id &&
                  log.status === 'present' &&
                  targetIdsSet.has(sid)
                );
              })
            : false);

        // If 0 students scanned, pass empty student_ids: [] so the session is invalid and NO students are marked absent
        await academicService.closeAttendanceSession(session.id, {
          student_ids: hasScannedInSession ? targetIds : [],
        });
      } catch (err) {
        console.error('Failed to close session:', err);
      }
    }
    setSession(null);
    setSessionCohort(null);
    setSessionStudentIds([]);
    sessionCohortRef.current = null;
    sessionStudentIdsRef.current = [];
    setScannedStudents([]);
    sessionScannedIdsRef.current.clear();
    recentScansMapRef.current.clear();
    void fetchAttendanceHistory();
  };



  const handleCancelSessionClick = () => {
    const targetCohort = sessionCohortRef.current || selectedCohort;
    const targetIds =
      sessionStudentIdsRef.current.length > 0
        ? new Set(sessionStudentIdsRef.current)
        : filteredStudentIds;

    const hasScannedStudents =
      scannedStudents.some((s) => targetIds.has(String((s as any).user_id || s.user))) ||
      (session?.id
        ? attendanceHistory.some(
            (log) =>
              log.session === session.id &&
              log.status === 'present' &&
              targetIds.has(String((log as any).user_id || log.user))
          )
        : false);

    const message = hasScannedStudents
      ? `Are you sure you want to close this attendance session for ${targetCohort}? At least 1 student has already recorded attendance, so students in ${targetCohort} who did not scan or input their code will be marked absent. Students will no longer be able to scan for this session.`
      : `Are you sure you want to close this attendance session for ${targetCohort}? No students from this class have recorded attendance yet, so no students will be marked absent if you want to start a fresh session. Students will no longer be able to scan for this session.`;

    setConfirmAction({
      isOpen: true,
      title: `Close Attendance Session (${targetCohort})`,
      message,
      confirmText: 'Yes, Close Session',
      confirmStyle: 'danger',
      onConfirm: () => {
        setConfirmAction((prev) => ({ ...prev, isOpen: false }));
        cancelSession();
      },
    });
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const totalDuration = Math.max(expiresIn * 60, timeLeft);
  const progressPct = session?.is_active && totalDuration > 0
    ? Math.min(100, Math.max(0, Math.round(((totalDuration - timeLeft) / totalDuration) * 100)))
    : 100;

  // ── Attendance history helpers ───────────────────────────────────

  // Sort all records newest-first for the active cohort
  const sortedHistory = useMemo(
    () =>
      [...attendanceHistory]
        .filter((log) => {
          const uid = String(log.user ?? (log as any).student ?? (log as any).user_id ?? '');
          return filteredStudentIds.has(uid);
        })
        .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0)),
    [attendanceHistory, filteredStudentIds]
  );

  // Group by week key "YYYY-MM-DD" (Local Monday)
  const getWeekKey = (dateStr: string) => {
    const d = new Date(dateStr + 'T00:00:00');
    const day = d.getDay();
    const mon = new Date(d);
    mon.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
    return mon.toLocaleDateString('en-CA');
  };

  const getMonthKey = (dateStr: string) => dateStr.slice(0, 7);

  const getMonthTitle = (monthKey: string) => {
    const d = new Date(`${monthKey}-01T00:00:00`);
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
  };

  const filteredHistory = useMemo(
    () =>
      sortedHistory.filter((log) =>
        matchesSearch(studentSearch, log.user_name, log.user_lrn)
      ),
    [sortedHistory, studentSearch]
  );

  const recordedAttendanceDateKeys = useMemo(
    () =>
      Array.from(
        new Set(
          sortedHistory
            .map((l) => l.date?.slice(0, 10))
            .filter(Boolean) as string[]
        )
      ),
    [sortedHistory]
  );

  const recordedAttendanceWeekKeys = useMemo(
    () => new Set(recordedAttendanceDateKeys.map((d) => getWeekKey(d))),
    [recordedAttendanceDateKeys]
  );

  const schoolYearWeeks = useMemo(
    () => generateSchoolYearWeeks(currentSchoolYear, recordedAttendanceDateKeys),
    [currentSchoolYear, recordedAttendanceDateKeys]
  );

  const mostRecentDateWithEntry = useMemo(() => {
    if (filteredHistory.length === 0) return null;
    return filteredHistory[0].date?.slice(0, 10) || null;
  }, [filteredHistory]);

  const [selectedWeekMonday, setSelectedWeekMonday] = useState<string>('');

  useEffect(() => {
    if (schoolYearWeeks.length === 0) return;
    setSelectedWeekMonday((prev) => {
      if (prev && schoolYearWeeks.some((w) => w.weekKey === prev)) {
        return prev;
      }
      if (mostRecentDateWithEntry) {
        const recentMon = getWeekKey(mostRecentDateWithEntry);
        if (schoolYearWeeks.some((w) => w.weekKey === recentMon)) {
          return recentMon;
        }
      }
      const todayMon = getWeekKey(new Date().toLocaleDateString('en-CA'));
      if (schoolYearWeeks.some((w) => w.weekKey === todayMon)) {
        return todayMon;
      }
      return schoolYearWeeks[schoolYearWeeks.length - 1].weekKey;
    });
  }, [schoolYearWeeks, mostRecentDateWithEntry]);

  const selectedWeekOption = useMemo(
    () =>
      schoolYearWeeks.find((w) => w.weekKey === selectedWeekMonday) ||
      schoolYearWeeks[schoolYearWeeks.length - 1] ||
      null,
    [schoolYearWeeks, selectedWeekMonday]
  );

  const activeHistoryRecords = useMemo(() => {
    if (viewMode === 'week' && selectedWeekOption) {
      return filteredHistory.filter(
        (log) => log.date && getWeekKey(log.date.slice(0, 10)) === selectedWeekOption.weekKey
      );
    }
    return filteredHistory;
  }, [filteredHistory, viewMode, selectedWeekOption]);

  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useEffect(() => {
    if (viewMode === 'week' && selectedWeekOption) {
      const firstMatchInWeek = filteredHistory.find(
        (log) => log.date && getWeekKey(log.date.slice(0, 10)) === selectedWeekOption.weekKey
      );
      setSelectedDate(
        firstMatchInWeek
          ? firstMatchInWeek.date.slice(0, 10)
          : selectedWeekOption.weekKey
      );
    } else if (mostRecentDateWithEntry) {
      setSelectedDate(mostRecentDateWithEntry);
    } else {
      setSelectedDate(null);
    }
  }, [mostRecentDateWithEntry, viewMode, studentSearch, selectedWeekOption, filteredHistory]);

  // Build grouped structure for weekly / monthly views
  const groupedHistory = useMemo((): AttendanceTableGroup[] => {
    if (viewMode === 'week' && selectedWeekOption) {
      return [{
        key: selectedWeekOption.weekKey,
        title: selectedWeekOption.label.toUpperCase(),
        weekMonday: selectedWeekOption.weekKey,
        isMonthGroup: false,
        records: activeHistoryRecords,
      }];
    }

    const grouped = new Map<string, typeof sortedHistory>();
    for (const log of activeHistoryRecords) {
      const dateKey = log.date?.slice(0, 10) || log.date;
      if (!dateKey) continue;
      const key = viewMode === 'week' ? getWeekKey(dateKey) : getMonthKey(dateKey);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(log);
    }
    // Sort groups descending
    return Array.from(grouped.entries())
      .sort(([a], [b]) => (b > a ? 1 : -1))
      .map(([key, records]) => ({
        key,
        title: viewMode === 'week' ? getWeekTitle(key, currentSchoolYear, recordedAttendanceDateKeys) : getMonthTitle(key),
        weekMonday: viewMode === 'week' ? key : undefined,
        isMonthGroup: viewMode === 'month',
        records,
      }));
  }, [activeHistoryRecords, viewMode, selectedWeekOption, currentSchoolYear, recordedAttendanceDateKeys]);


  const statusBadge = (status: string, display: string) => {
    const map: Record<string, string> = {
      present: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      absent: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
      late: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
    };
    const cls = map[status] ?? 'bg-gray-50 text-gray-600 border-gray-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700';
    return (
      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider ${cls}`}>
        {display || status}
      </span>
    );
  };

  // ── Manual Attendance Handlers & Data ────────────────────────────
  useEffect(() => {
    if (!manualDate || attendanceHistory.length === 0) return;
    const dateLogs = attendanceHistory.filter((l) => l.date === manualDate);
    if (dateLogs.length > 0) {
      const existingMap: Record<string, 'present' | 'absent'> = {};
      const existingTimeMap: Record<string, string> = {};
      for (const log of dateLogs) {
        const studentId = String(log.user);
        if (log.status === 'present' || log.status === 'absent') {
          existingMap[studentId] = log.status;
        }
        if (log.time_in) {
          existingTimeMap[studentId] = log.time_in.slice(0, 5);
        }
      }
      setManualStatus((prev) => ({
        ...prev,
        ...existingMap,
      }));
      setStudentTimes((prev) => ({
        ...prev,
        ...existingTimeMap,
      }));
    }
  }, [manualDate, attendanceHistory]);

  const toggleManualCalendar = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (showManualCalendar) {
      setShowManualCalendar(false);
      return;
    }
    manualPickerAnchorRef.current = event.currentTarget;
    setManualPickerPosition(calculatePickerPosition('date', event.currentTarget));
    setShowManualCalendar(true);
  };

  useEffect(() => {
    if (!showManualCalendar) return;
    const updatePos = () => {
      if (manualPickerAnchorRef.current) {
        setManualPickerPosition(calculatePickerPosition('date', manualPickerAnchorRef.current));
      }
    };
    window.addEventListener('scroll', updatePos, true);
    window.addEventListener('resize', updatePos);
    return () => {
      window.removeEventListener('scroll', updatePos, true);
      window.removeEventListener('resize', updatePos);
    };
  }, [showManualCalendar]);

  const toggleManualTimePicker = (target: 'session' | string, event: React.MouseEvent<HTMLElement>) => {
    if (manualTimePickerTarget === target) {
      setManualTimePickerTarget(null);
      return;
    }
    manualTimePickerAnchorRef.current = event.currentTarget;
    setManualTimePickerPos(calculatePickerPosition('time', event.currentTarget));
    setManualTimePickerTarget(target);
  };

  useEffect(() => {
    if (!manualTimePickerTarget) return;
    const updatePos = () => {
      if (manualTimePickerAnchorRef.current) {
        setManualTimePickerPos(calculatePickerPosition('time', manualTimePickerAnchorRef.current));
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      if (
        manualTimePickerRef.current &&
        !manualTimePickerRef.current.contains(e.target as Node) &&
        manualTimePickerAnchorRef.current &&
        !manualTimePickerAnchorRef.current.contains(e.target as Node)
      ) {
        setManualTimePickerTarget(null);
      }
    };
    window.addEventListener('scroll', updatePos, true);
    window.addEventListener('resize', updatePos);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('scroll', updatePos, true);
      window.removeEventListener('resize', updatePos);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [manualTimePickerTarget]);

  const [manualSortField, setManualSortField] = useState<'student' | 'lrn'>('student');
  const [manualSortDirection, setManualSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleManualSort = (field: 'student' | 'lrn') => {
    if (manualSortField === field) {
      setManualSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setManualSortField(field);
      setManualSortDirection('asc');
    }
  };

  const sortedManualStudents = useMemo(() => {
    let list = [...filteredStudents];
    if (manualSearch.trim()) {
      list = list.filter((s) => matchesSearch(manualSearch, s.full_name, s.lrn));
    }

    list.sort((a, b) => {
      let comparison = 0;
      if (manualSortField === 'student') {
        comparison = compareNamesByLastName(a.full_name, b.full_name);
      } else if (manualSortField === 'lrn') {
        const lrnA = (a.lrn || '').trim();
        const lrnB = (b.lrn || '').trim();
        comparison = lrnA.localeCompare(lrnB, undefined, { numeric: true });
      }
      return manualSortDirection === 'asc' ? comparison : -comparison;
    });

    return list;
  }, [filteredStudents, manualSearch, manualSortField, manualSortDirection]);

  // ── Session & Student Time Handlers ───────────────────────────────
  const getStudentEffectiveTime = (studentId: string | number) => {
    return studentTimes[String(studentId)] || sessionStartTime;
  };

  const handleManualTimePartChange = (part: 'hour' | 'minute' | 'period', value: string) => {
    if (manualTimePickerTarget === 'session') {
      const updated = updateEditTimePart(sessionStartTime, part, value);
      setSessionStartTime(updated);
      setStudentTimes({});
    } else if (manualTimePickerTarget) {
      const key = String(manualTimePickerTarget);
      const current = studentTimes[key] || sessionStartTime;
      const updated = updateEditTimePart(current, part, value);
      setStudentTimes((prev) => ({ ...prev, [key]: updated }));
    }
  };

  const activeManualTimeValue = manualTimePickerTarget === 'session'
    ? sessionStartTime
    : manualTimePickerTarget
      ? (studentTimes[String(manualTimePickerTarget)] || sessionStartTime)
      : sessionStartTime;

  const handlePreSaveManualAttendance = () => {
    if (filteredStudents.length === 0) {
      setSuccessToast({
        title: 'No Students',
        message: 'There are no students in the selected class cohort to record attendance for.',
        type: 'error',
      });
      return;
    }
    if (!manualDate) {
      setSuccessToast({
        title: 'Date Required',
        message: 'Please choose a valid session date.',
        type: 'error',
      });
      return;
    }

    setShowSaveConfirmation(true);
  };

  const confirmSaveManualAttendance = () => {
    setShowSaveConfirmation(false);
    handleSaveManualAttendance();
  };

  const handleSaveManualAttendance = async () => {
    if (filteredStudents.length === 0) {
      setSuccessToast({
        title: 'No Students',
        message: 'There are no students in the selected class cohort to record attendance for.',
        type: 'error',
      });
      return;
    }
    if (!manualDate) {
      setSuccessToast({
        title: 'Date Required',
        message: 'Please choose a valid session date.',
        type: 'error',
      });
      return;
    }

    setIsSavingManual(true);
    try {
      const records = filteredStudents.map((s) => {
        const studentTime = studentTimes[String(s.id)] || sessionStartTime;
        const [rawH, rawM] = studentTime.split(':').map(Number);
        const safeH = String(rawH || 0).padStart(2, '0');
        const safeM = String(rawM || 0).padStart(2, '0');
        return {
          student_id: s.id,
          status: manualStatus[s.id] ?? 'present',
          time_in: `${safeH}:${safeM}:00`,
        };
      });

      const res = await academicService.logBatchManualAttendance({
        date: manualDate,
        records,
      });

      await fetchAttendanceHistory();

      if (manualDate) {
        setSelectedWeekMonday(getWeekKey(manualDate));
      }

      setSuccessToast({
        title: 'Attendance Saved',
        message: res.message || `Successfully recorded attendance for ${formatShortDateString(manualDate)}.`,
        type: 'success',
      });
    } catch (err: any) {
      console.error('Failed to save manual attendance:', err);
      setSuccessToast({
        title: 'Save Failed',
        message: err.response?.data?.error || 'Failed to record manual attendance.',
        type: 'error',
      });
    } finally {
      setIsSavingManual(false);
    }
  };

  const handleNavigateToAttendanceHistory = () => {
    setSuccessToast(null);
    if (manualDate) {
      setSelectedWeekMonday(getWeekKey(manualDate));
    }
    navigate('/tutor/attendance/history');
  };

  /* ─────────────────────────── render ─────────────────────────── */
  return (
    <div className="space-y-6 max-w-6xl mx-auto data-loaded-content">
      {/* ── Tutor Multi-Cohort Filter (ARAL Level, Subject, Grade - Section) ── */}
      <TutorCohortFilter
        user={user}
        students={students}
        isLoading={isLoading}
        selectedAralLevel={selectedAralLevel}
        onSelectAralLevel={setSelectedAralLevel}
        selectedSubject={selectedSubject}
        onSelectSubject={setSelectedSubject}
        selectedCohort={selectedCohort}
        onSelectCohort={setSelectedCohort}
        onSelectClass={(level, subject, cohort) =>
          setSelectedCohortFilter({ aral_level: level, subject, cohort })
        }
        title={activePageMode === 'history' ? 'CURRENT CLASS FOR ATTENDANCE HISTORY' : 'CURRENT CLASS FOR ATTENDANCE'}
      />

      <div key={activePageMode} className="tab-panel-enter">
      {activePageMode === 'qr' ? (
        /* ── Main Grid ───────────────────────────────────────────── */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-6">

        {/* ── LEFT: QR Generator ─────────────────────────────────── */}
        <div className="lg:col-span-7">
          <div className="h-full rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] overflow-hidden shadow-sm">

            {/* Card Header */}
            <div className="h-12 sm:h-[60px] shrink-0 flex items-center justify-between px-3.5 sm:px-6 border-b border-gray-100 dark:border-[#1A1A1A]">
              <div>
                <h2 className="text-xs sm:text-base font-bold text-gray-900 dark:text-slate-100 uppercase tracking-tight">ATTENDANCE SCANNER SETUP</h2>
              </div>
              {session && isSessionForCurrentClass && (
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold border ${session.is_active
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-red-50 text-red-600 border-red-200'
                  }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${session.is_active ? 'bg-emerald-500 animate-pulse' : 'bg-red-400'}`} />
                  {session.is_active ? 'Active' : 'Expired'}
                </span>
              )}
            </div>

            <div className="p-3.5 sm:p-6 flex flex-col gap-3 sm:gap-5">

              {(!session || !isSessionForCurrentClass) && (
                <div className="order-2 rounded-md border border-gray-100 dark:border-[#1A1A1A] bg-gray-50/60 dark:bg-[#161616] p-3 sm:p-4 space-y-2.5 sm:space-y-4">
                  {/* Duration */}
                  <div>
                    <label className="block text-[10.5px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 mb-1.5 sm:mb-2.5">
                      Attendance Duration
                    </label>
                    <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                      {[5, 10, 15, 30].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setExpiresIn(mins)}
                          className={`py-1.5 sm:py-2 rounded-md text-[11px] sm:text-xs font-bold border transition-all cursor-pointer ${expiresIn === mins
                            ? 'bg-[var(--brand)] text-white border-[var(--brand)] shadow-xs font-extrabold'
                            : 'bg-white dark:bg-[#111111] text-gray-700 dark:text-slate-200 border-gray-200 dark:border-[#1A1A1A] hover:border-[var(--brand)] hover:text-[var(--brand)] font-semibold'
                            }`}
                        >
                          {mins} mins
                        </button>
                      ))}
                    </div>
                  </div>

                </div>
              )}

              {!session || !isSessionForCurrentClass ? (
                <button
                  onClick={generateStudentQR}
                  disabled={isLoading}
                  className="order-3 w-full flex items-center justify-center gap-2 bg-[var(--brand)] hover:bg-[var(--brand-dark)] text-white py-2.5 px-3 rounded-md text-xs sm:text-sm font-bold transition-all cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed text-center leading-snug"
                >
                  {isLoading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Starting session...
                    </>
                  ) : (
                    `Start Attendance Session for ${selectedCohort}`
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCancelSessionClick}
                  className="order-3 w-full flex items-center justify-center border border-[var(--brand)] text-[var(--brand)] hover:bg-[var(--brand-light)] py-2.5 px-3 rounded-md text-xs sm:text-sm font-bold transition-all cursor-pointer text-center leading-snug"
                >
                  Close Session
                </button>
              )}

              {error && (
                <div className="order-4 flex items-start gap-2.5 w-full bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-300 text-xs rounded-md p-3">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
                  {error}
                </div>
              )}

              {/* Session Display / Camera Scanner */}
              <div className="order-1 mx-auto w-full max-w-sm">
                {/* Live Tutor Scanner Feedback Banner */}
                {tutorScanMessage && (
                  <div
                    className={`mb-3 flex items-start justify-between gap-2.5 w-full rounded-md p-3 text-xs font-medium animate-fade-in ${
                      tutorScanMessage.type === 'success'
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50'
                        : tutorScanMessage.type === 'warning'
                          ? 'bg-orange-50 dark:bg-orange-950/40 text-orange-900 dark:text-orange-200 border border-orange-300 dark:border-orange-800/60 shadow-xs'
                          : 'bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {tutorScanMessage.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : tutorScanMessage.type === 'warning' ? (
                        <AlertCircle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <span>{tutorScanMessage.message}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTutorScanMessage(null)}
                      className={`cursor-pointer transition p-0.5 rounded ${
                        tutorScanMessage.type === 'warning'
                          ? 'text-orange-500 hover:text-orange-700 hover:bg-orange-100 dark:text-orange-400 dark:hover:bg-orange-900/40'
                          : 'text-gray-400 hover:text-gray-600 dark:hover:text-slate-300'
                      }`}
                      aria-label="Dismiss scan message"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Viewport: Active Session Scanner OR Expired OR Awaiting Session */}
                {session?.is_active && isSessionForCurrentClass ? (
                  <div className="space-y-3">
                    <div className="relative flex min-h-[220px] sm:min-h-[300px] flex-col items-center justify-center rounded-md border-2 border-dashed border-gray-200 dark:border-[#1A1A1A] bg-gray-50/70 dark:bg-[#161616] p-3 sm:p-4 overflow-hidden">
                      <span className="absolute top-3 left-3 w-5 h-5 border-t-2 border-l-2 border-[var(--brand)] rounded-tl-xs z-10" />
                      <span className="absolute top-3 right-3 w-5 h-5 border-t-2 border-r-2 border-[var(--brand)] rounded-tr-xs z-10" />
                      <span className="absolute bottom-3 left-3 w-5 h-5 border-b-2 border-l-2 border-[var(--brand)] rounded-bl-xs z-10" />
                      <span className="absolute bottom-3 right-3 w-5 h-5 border-b-2 border-r-2 border-[var(--brand)] rounded-br-xs z-10" />

                      <div className="w-full space-y-3">
                        {tutorCameraError && (
                          <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
                            <span>{tutorCameraError}</span>
                          </div>
                        )}
                        <div
                          id="tutor-qr-reader"
                          className="w-full font-mono text-xs text-white overflow-hidden rounded-md"
                        />
                      </div>
                    </div>

                    {/* Refresh Camera button placed underneath the camera scan field */}
                    <div className="flex justify-end pt-0.5">
                      <button
                        type="button"
                        onClick={restartTutorScanner}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Refresh Camera</span>
                      </button>
                    </div>

                    {/* Manual Attendance Entry */}
                    <div className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-gray-50 dark:bg-[#111111] p-3 sm:p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-xs font-bold text-gray-900 dark:text-slate-100 uppercase">MANUAL ATTENDANCE ENTRY</h3>
                          <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5">
                            Enter student 6-digit code if camera cannot scan QR pass
                          </p>
                        </div>
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (manualStudentInput.trim()) {
                            void handleStudentScanResult(manualStudentInput.trim(), true);
                            setManualStudentInput('');
                          }
                        }}
                        className="space-y-2"
                      >
                        <input
                          type="text"
                          placeholder="Enter 6-digit manual code (e.g. A3F82C)..."
                          value={manualStudentInput}
                          onChange={(e) => setManualStudentInput(e.target.value.toUpperCase())}
                          maxLength={6}
                          className="w-full px-3 py-2 border border-gray-200 dark:border-[#262626] rounded-md text-xs bg-white dark:bg-[#0A0A0A] font-mono tracking-wider text-gray-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-[var(--brand)] focus:border-[var(--brand)] transition-colors uppercase"
                        />
                        <button
                          type="submit"
                          disabled={!manualStudentInput.trim() || isProcessingStudentScan}
                          className="w-full flex items-center justify-center gap-2 bg-[var(--brand)] hover:bg-[var(--brand-dark)] text-white py-2 rounded-md text-xs font-bold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {isProcessingStudentScan ? (
                            <>
                              <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                              <span>Recording Attendance...</span>
                            </>
                          ) : (
                            'Log Student Attendance'
                          )}
                        </button>
                      </form>
                    </div>
                  </div>
                ) : session?.is_active && !isSessionForCurrentClass ? (
                  <div className="relative flex min-h-[190px] sm:min-h-[280px] flex-col items-center justify-center rounded-md border-2 border-dashed border-amber-200 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-950/20 p-3.5 sm:p-6 text-center">
                    <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-amber-100 dark:bg-amber-900/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center mb-2 sm:mb-3">
                      <AlertCircle className="w-5 h-5 sm:w-6 sm:h-6 text-amber-600 dark:text-amber-400" />
                    </div>
                    <h3 className="font-bold text-gray-900 dark:text-slate-100 text-xs sm:text-sm">
                      Attendance Session Active for {sessionCohort}
                    </h3>
                    <p className="text-[11px] sm:text-xs text-gray-600 dark:text-slate-300 mt-1 max-w-sm leading-relaxed">
                      You are currently viewing <span className="font-bold">{selectedCohort}</span>. Switch back to <span className="font-bold">{sessionCohort}</span> to scan student QR codes, or close the {sessionCohort} session to start one for {selectedCohort}.
                    </p>
                    <div className="mt-3 sm:mt-4 flex flex-wrap w-full items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (sessionCohort) setSelectedCohort(sessionCohort);
                        }}
                        className="px-2.5 py-1.5 bg-[var(--brand)] hover:bg-[var(--brand-dark)] text-white rounded-md text-[10px] font-bold whitespace-nowrap transition-all cursor-pointer shadow-xs"
                      >
                        Return to {sessionCohort}
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelSessionClick}
                        className="px-2.5 py-1.5 border border-gray-300 dark:border-gray-700 bg-white dark:bg-[#161616] text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-[#202020] rounded-md text-[10px] font-bold whitespace-nowrap transition-all cursor-pointer shadow-xs"
                      >
                        Close {sessionCohort} Session
                      </button>
                    </div>
                  </div>
                ) : session && !session.is_active ? (
                  <div className="relative flex min-h-[190px] sm:min-h-[280px] flex-col items-center justify-center rounded-md border-2 border-dashed border-gray-200 dark:border-[#1A1A1A] bg-gray-50/70 dark:bg-[#161616] p-3.5 sm:p-6 text-center">
                    <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50 flex items-center justify-center mb-2 sm:mb-3">
                      <Clock className="w-5 h-5 sm:w-6 sm:h-6 text-red-500" />
                    </div>
                    <h3 className="font-bold text-gray-900 dark:text-slate-100 text-xs sm:text-sm">Attendance Session Expired</h3>
                    <p className="text-[11px] sm:text-xs text-gray-500 dark:text-slate-400 mt-1 max-w-xs">
                      The timer for this attendance session has elapsed. Start a new session to continue scanning.
                    </p>
                    <button
                      onClick={() => {
                        const storageKey = getStorageKey(user?.id);
                        if (storageKey) localStorage.removeItem(storageKey);
                        setSession(null);
                        setIsTutorScanning(false);
                        setScannedStudents([]);
                        sessionScannedIdsRef.current.clear();
                        recentScansMapRef.current.clear();
                        void fetchAttendanceHistory();
                      }}
                      className="mt-3 sm:mt-4 px-3.5 py-1.5 bg-[var(--brand)] hover:bg-[var(--brand-dark)] text-white rounded-md text-xs font-bold transition-all cursor-pointer"
                    >
                      Reset Session
                    </button>
                  </div>
                ) : (
                  <div className="relative flex min-h-[170px] sm:min-h-[280px] flex-col items-center justify-center rounded-md border-2 border-dashed border-gray-200 dark:border-[#1A1A1A] bg-gray-50/70 dark:bg-[#161616] p-4 sm:p-6 text-center">
                    <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-full border border-dashed border-gray-300 dark:border-white/10 bg-white dark:bg-[#111111] flex items-center justify-center mb-2 sm:mb-3">
                      <Camera className="w-5 h-5 sm:w-7 sm:h-7 text-gray-300 dark:text-slate-600 stroke-[1.5]" />
                    </div>
                    <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-slate-100">
                      Ready to Scan Student Attendance
                    </h3>
                    <p className="text-[11px] sm:text-xs text-gray-500 dark:text-slate-400 max-w-xs mt-0.5 sm:mt-1">
                      Select an attendance duration and start the session to activate the camera scanner.
                    </p>
                  </div>
                )}

                {/* Countdown + session info */}
                {session?.is_active && isSessionForCurrentClass && (
                  <div className="mt-3 sm:mt-4 space-y-1.5">
                    {/* Progress bar */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400">
                        <Clock className="w-3.5 h-3.5 text-gray-700 dark:text-slate-300" />
                        Time Remaining
                      </div>
                      <span className="text-base sm:text-lg font-black font-mono tracking-tight text-gray-900 dark:text-slate-100">{formatTime(timeLeft)}</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-gray-200 dark:bg-[#222222] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--brand)] transition-all duration-1000"
                        style={{ width: `${100 - progressPct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ── RIGHT: Live Check-in Feed ──────────────────────────── */}
        <div className="lg:col-span-5">
          <div className="flex h-full min-h-[240px] sm:min-h-[380px] lg:min-h-[480px] flex-col rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] overflow-hidden shadow-sm">

            {/* Feed header */}
            <div className="h-12 sm:h-[60px] shrink-0 flex items-center justify-between px-3.5 sm:px-6 border-b border-gray-100 dark:border-[#1A1A1A]">
              <div>
                <h3 className="font-bold text-gray-900 dark:text-slate-100 text-xs sm:text-base">RECENT STUDENT QR SCANS</h3>
              </div>
              <div>
                {(() => {
                  const scanCount = isSessionForCurrentClass ? scannedStudents.length : 0;
                  return (
                    <span
                      className={`inline-flex min-w-6 items-center justify-center rounded-full px-2 py-0.5 text-xs font-black border transition-colors ${
                        scanCount > 0
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                          : 'bg-gray-100 dark:bg-[#1A1A1A] text-gray-700 dark:text-slate-300 border-gray-200 dark:border-[#262626]'
                      }`}
                      title={`${scanCount} student${scanCount !== 1 ? 's' : ''} scanned`}
                    >
                      {scanCount}
                    </span>
                  );
                })()}
              </div>
            </div>

            {/* Feed list */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-1.5 sm:space-y-2">
              {!isSessionForCurrentClass && session?.is_active ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 sm:p-6 gap-2 sm:gap-3 min-h-[160px] sm:min-h-[240px]">
                  <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-md border border-dashed border-amber-200 dark:border-amber-900/40 bg-amber-50/50 dark:bg-amber-950/20 flex items-center justify-center">
                    <UserCheck className="w-5 h-5 sm:w-7 sm:h-7 text-amber-500/70 stroke-[1.5]" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-gray-700 dark:text-slate-200">Session belongs to {sessionCohort}</p>
                    <p className="text-[11px] text-gray-400 dark:text-slate-400 mt-0.5">Switch to {sessionCohort} to view live scans.</p>
                  </div>
                </div>
              ) : (isSessionForCurrentClass ? scannedStudents : []).length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 sm:p-6 gap-2 sm:gap-3 min-h-[160px] sm:min-h-[240px]">
                  <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-md border border-dashed border-gray-200 dark:border-[#1A1A1A] flex items-center justify-center">
                    <UserCheck className="w-5 h-5 sm:w-7 sm:h-7 text-gray-300 dark:text-slate-600 stroke-[1.5]" />
                  </div>
                  <div>
                    <p className="text-[11px] sm:text-xs font-medium text-gray-400 dark:text-slate-400 text-center whitespace-normal sm:whitespace-nowrap">Scanned students will appear here in real-time</p>
                  </div>
                  {(!session || !session.is_active) && (
                    <p className="text-[10px] sm:text-[11px] text-gray-300 dark:text-slate-600 font-medium">Start an attendance session to begin</p>
                  )}
                </div>
              ) : (
                scannedStudents.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-3 p-2.5 sm:p-3 bg-gray-50/60 dark:bg-[#161616] hover:bg-gray-100/60 dark:hover:bg-[#1a1a1a] rounded-md border border-gray-100 dark:border-[#1A1A1A] transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-gray-900 dark:text-slate-100 leading-snug tracking-tight truncate">{log.user_name}</p>
                      <p className="font-mono text-[10.5px] font-medium text-gray-400 dark:text-slate-500 truncate mt-0.5">LRN: {log.user_lrn || 'N/A'}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800/60">
                        <CheckCircle2 className="w-3 h-3" />
                        {log.time_in ? formatTimeString(log.time_in) : 'Logged'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
      ) : activePageMode === 'manual' ? (
        /* ── Manual Attendance Entry (Mirrors Score Entry Layout) ── */
        <div className="flex flex-col rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] shadow-sm w-full min-w-0 max-w-full sm:h-[600px] sm:min-h-[500px] sm:overflow-hidden">
          {/* Card Header (Matches Score Entry header) */}
          <div className="flex shrink-0 items-center justify-between px-4 sm:px-5 py-3.5 border-b border-gray-100 dark:border-slate-800">
            <h3 className="font-bold text-gray-900 dark:text-slate-100 text-sm uppercase">
              RECORD MANUAL ATTENDANCE
            </h3>
          </div>

          <div className="flex-1 p-3.5 sm:p-5 flex flex-col gap-3 sm:gap-4 sm:min-h-0 sm:overflow-hidden">
            {/* Configuration Controls Bar */}
            <div className="shrink-0 flex flex-col gap-2.5 sm:gap-3 sm:grid sm:grid-cols-[minmax(0,1.8fr)_auto] sm:items-end">
              <div className="min-w-0 w-full">
                <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,260px)_240px] gap-2.5 sm:gap-3">
                  {/* Session Date Picker */}
                  <div className="w-full">
                    <label className="block text-[10.5px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 mb-1.5">
                      SESSION DATE
                    </label>
                    <div className="relative w-full">
                      <button
                        ref={manualPickerAnchorRef}
                        type="button"
                        onClick={toggleManualCalendar}
                        className="flex w-full min-h-[38px] sm:min-h-0 sm:h-9 items-center justify-between rounded-md border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-left text-xs font-semibold text-gray-900 dark:text-slate-100 transition hover:bg-gray-50 dark:hover:bg-slate-700/50 focus:border-[var(--brand)] focus:outline-none focus:ring-1 focus:ring-[var(--brand)] cursor-pointer"
                        aria-label="Select session date"
                      >
                        <span className="truncate">
                          <span className="sm:hidden">{manualDate ? formatShortDateString(manualDate) : 'Select date'}</span>
                          <span className="hidden sm:inline">{manualDate ? formatDateString(manualDate) : 'Select date'}</span>
                        </span>
                        <Calendar className="h-4 w-4 text-gray-400 shrink-0 ml-1.5" />
                      </button>
                      {showManualCalendar && createPortal(
                        <CustomCalendarDropdown
                          selectedDate={manualDate}
                          onSelectDate={(d) => {
                            setManualDate(d);
                            setShowManualCalendar(false);
                          }}
                          onClear={() => {
                            setManualDate(new Date().toISOString().slice(0, 10));
                            setShowManualCalendar(false);
                          }}
                          onClose={() => setShowManualCalendar(false)}
                          loggedDates={new Set(attendanceHistory.map((l) => l.date))}
                          maxDate={new Date().toISOString().slice(0, 10)}
                          className="fixed"
                          style={{ position: 'fixed', top: manualPickerPosition.top, left: manualPickerPosition.left, marginTop: 0 }}
                        />,
                        document.body
                      )}
                    </div>
                  </div>

                  {/* Session Starting Time */}
                  <div className="w-full">
                    <label className="block text-[10.5px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 mb-1.5">
                      SESSION STARTING TIME
                    </label>
                    <div className="relative w-full">
                      <button
                        type="button"
                        onClick={(e) => toggleManualTimePicker('session', e)}
                        className="flex w-full min-h-[38px] sm:min-h-0 sm:h-9 items-center justify-between rounded-md border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-left text-xs font-semibold text-gray-900 dark:text-slate-100 transition hover:bg-gray-50 dark:hover:bg-slate-700/50 focus:border-[var(--brand)] focus:outline-none focus:ring-1 focus:ring-[var(--brand)] cursor-pointer"
                        aria-label="Select session starting time"
                      >
                        <span className="truncate">{formatEditTime(sessionStartTime)}</span>
                        <Clock className="h-4 w-4 text-gray-400 shrink-0 ml-1.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Save Attendance Button */}
              <div className="w-full sm:w-auto flex items-end justify-end">
                <button
                  type="button"
                  onClick={handlePreSaveManualAttendance}
                  disabled={isSavingManual || filteredStudents.length === 0}
                  className={`w-full sm:w-auto min-h-[38px] sm:min-h-0 sm:h-9 inline-flex items-center justify-center gap-2 rounded-md px-4 sm:px-5 py-2 text-xs font-bold text-white transition shadow-sm ${
                    isSavingManual || filteredStudents.length === 0
                      ? 'bg-[var(--brand)] opacity-60 cursor-not-allowed'
                      : 'bg-[var(--brand)] hover:bg-[var(--brand-dark)] cursor-pointer'
                  }`}
                >
                  {isSavingManual ? (
                    <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Saving Attendance...</>
                  ) : (
                    'Save Attendance Session'
                  )}
                </button>
              </div>
            </div>

            {/* Student Roster Table Area */}
            {filteredStudents.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500">
                <p className="text-sm font-semibold">No students in this class cohort</p>
                <p className="text-xs text-slate-400 mt-1">Select a different cohort from the filter above.</p>
              </div>
            ) : (
              <div className="flex flex-col rounded-md border border-gray-200 dark:border-slate-800 sm:min-h-0 sm:flex-1 sm:overflow-hidden">
                {/* Table Header Bar with Search (matching Score Entry style) */}
                <div className="flex shrink-0 flex-col gap-3 border-b border-gray-100 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 sm:py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-sm font-bold uppercase text-gray-900 dark:text-slate-100">
                      STUDENT ATTENDANCE LIST
                    </h3>
                    <p className="mt-0.5 text-xs font-normal text-gray-500 dark:text-slate-400">
                      Enter attendance for the{' '}
                      <span className="font-bold text-gray-800 dark:text-slate-200">{filteredStudents.length}</span>{' '}
                      assigned {filteredStudents.length === 1 ? 'student' : 'students'} of{' '}
                      <span className="font-semibold text-gray-700 dark:text-slate-300">
                        {`${(selectedAralLevel || '').toUpperCase()} • ${(selectedSubject || '').toUpperCase()} • ${selectedCohort || ''}`}
                      </span>
                    </p>
                  </div>
                  <label className="relative flex w-full sm:w-auto sm:min-w-56 items-center">
                    <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-gray-400" />
                    <input
                      type="search"
                      placeholder="Search Student Name"
                      value={manualSearch}
                      onChange={(e) => setManualSearch(e.target.value)}
                      className="min-h-[44px] sm:min-h-0 sm:h-8 w-full rounded-md border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 pl-10 pr-3 text-xs font-medium text-gray-700 dark:text-slate-200 outline-none transition placeholder:text-gray-400 focus:border-[var(--brand)] focus:bg-white dark:focus:bg-slate-900 focus:ring-1 focus:ring-[var(--brand)]"
                      aria-label="Search student name"
                    />
                  </label>
                </div>

                {/* Scrollable list area */}
                <div className="mobile-scroll-table sm:min-h-0 sm:flex-1 sm:overflow-auto">
                  {/* Desktop Table View (>= 640px): Compact Single-Screen Table */}
                  <table className="hidden sm:table w-full divide-y divide-gray-100 dark:divide-[#1A1A1A] text-left text-[10px] xl:text-[10.5px] leading-tight font-normal">
                    <thead className="bg-gray-50 dark:bg-[#151515] sticky top-0 z-10 border-b border-gray-200 dark:border-[#222222] shadow-xs">
                      <tr className="divide-x divide-gray-100 dark:divide-[#1A1A1A] bg-gray-50 dark:bg-[#151515]">
                        <th
                          aria-sort={manualSortField === 'student' ? (manualSortDirection === 'asc' ? 'ascending' : 'descending') : undefined}
                          className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap"
                        >
                          <button
                            type="button"
                            onClick={() => handleManualSort('student')}
                            className="inline-flex items-center gap-0.5 text-left transition-colors hover:text-gray-900 dark:hover:text-white font-extrabold cursor-pointer"
                            aria-label={`Sort students ${manualSortField === 'student' && manualSortDirection === 'desc' ? 'ascending' : 'descending'}`}
                          >
                            STUDENT
                            {manualSortField === 'student' ? (
                              manualSortDirection === 'desc' ? (
                                <ChevronDown className="h-3 w-3 text-[var(--brand)]" />
                              ) : (
                                <ChevronUp className="h-3 w-3 text-[var(--brand)]" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3 w-3 opacity-50" />
                            )}
                          </button>
                        </th>
                        <th
                          aria-sort={manualSortField === 'lrn' ? (manualSortDirection === 'asc' ? 'ascending' : 'descending') : undefined}
                          className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap"
                        >
                          <button
                            type="button"
                            onClick={() => handleManualSort('lrn')}
                            className="inline-flex items-center gap-0.5 text-left transition-colors hover:text-gray-900 dark:hover:text-white font-extrabold cursor-pointer"
                            aria-label={`Sort by LRN ${manualSortField === 'lrn' && manualSortDirection === 'desc' ? 'ascending' : 'descending'}`}
                          >
                            LRN
                            {manualSortField === 'lrn' ? (
                              manualSortDirection === 'desc' ? (
                                <ChevronDown className="h-3 w-3 text-[var(--brand)]" />
                              ) : (
                                <ChevronUp className="h-3 w-3 text-[var(--brand)]" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3 w-3 opacity-50" />
                            )}
                          </button>
                        </th>
                        <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                          TIME
                        </th>
                        <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                          ATTENDANCE STATUS
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#1A1A1A]">
                      {sortedManualStudents.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-xs text-gray-400">
                            {manualSearch.trim() ? `No students found matching "${manualSearch}".` : 'No students found.'}
                          </td>
                        </tr>
                      ) : (
                        sortedManualStudents.map((student) => {
                          const currentStatus = manualStatus[student.id] ?? 'present';
                          const studentTime = getStudentEffectiveTime(student.id);

                          return (
                            <tr key={student.id} className="divide-x divide-gray-100 dark:divide-[#1A1A1A] odd:bg-white even:bg-slate-50/75 dark:odd:bg-[#0A0A0A] dark:even:bg-[#141414] hover:bg-blue-50/40 dark:hover:bg-white/[0.04] transition-colors">
                              <td className="px-2 py-1 whitespace-nowrap">
                                <p className="font-semibold text-gray-900 dark:text-slate-100">
                                  {student.full_name}
                                </p>
                              </td>
                              <td className="px-2 py-1 whitespace-nowrap">
                                <span className="font-mono text-gray-600 dark:text-slate-300">
                                  {student.lrn || '—'}
                                </span>
                              </td>
                              <td className="px-2 py-1 text-center whitespace-nowrap">
                                {currentStatus === 'absent' ? (
                                  <button
                                    type="button"
                                    disabled
                                    className="h-6 rounded-md border border-gray-100 dark:border-neutral-800/60 bg-gray-50/50 dark:bg-neutral-900/40 px-2 text-[10px] font-semibold text-gray-400 dark:text-slate-600 opacity-40 cursor-not-allowed select-none"
                                    aria-label="Student is absent"
                                  >
                                    —
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => toggleManualTimePicker(String(student.id), e)}
                                    className="h-6 rounded-md border border-gray-200 dark:border-neutral-800 bg-white dark:bg-[#161616] px-2 text-[10px] font-semibold text-gray-800 dark:text-slate-200 hover:border-[var(--brand)] hover:bg-gray-50 dark:hover:bg-neutral-800/60 transition shadow-2xs cursor-pointer"
                                    aria-label={`Edit time for ${student.full_name}`}
                                  >
                                    {formatEditTime(studentTime)}
                                  </button>
                                )}
                              </td>
                              <td className="px-2 py-1 text-center whitespace-nowrap">
                                <div className="inline-flex items-center gap-0.5 rounded-full border border-gray-200 dark:border-neutral-800 p-0.5 bg-gray-50 dark:bg-[#161616]">
                                  <button
                                    type="button"
                                    onClick={() => setManualStatus((prev) => ({ ...prev, [student.id]: 'present' }))}
                                    aria-label={`Mark ${student.full_name} Present`}
                                    aria-pressed={currentStatus === 'present'}
                                    title="Present"
                                    className={`inline-flex h-6 w-8 items-center justify-center rounded-full transition-all cursor-pointer ${
                                      currentStatus === 'present'
                                        ? 'bg-emerald-600 text-white shadow-xs'
                                        : 'text-emerald-600/70 dark:text-emerald-400/70 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-700'
                                    }`}
                                  >
                                    <Check className="h-3.5 w-3.5 stroke-[2.75]" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setManualStatus((prev) => ({ ...prev, [student.id]: 'absent' }))}
                                    aria-label={`Mark ${student.full_name} Absent`}
                                    aria-pressed={currentStatus === 'absent'}
                                    title="Absent"
                                    className={`inline-flex h-6 w-8 items-center justify-center rounded-full transition-all cursor-pointer ${
                                      currentStatus === 'absent'
                                        ? 'bg-rose-600 text-white shadow-xs'
                                        : 'text-rose-600/70 dark:text-rose-400/70 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700'
                                    }`}
                                  >
                                    <X className="h-3.5 w-3.5 stroke-[2.75]" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>

                  {/* Mobile Responsive Attendance Table (< 640px) with sealed sticky student column */}
                  <div className="sm:hidden overflow-x-auto mobile-scroll-table rounded-md border border-gray-200 dark:border-neutral-800 bg-white dark:bg-[#111111]">
                    <table className="min-w-[430px] w-full border-separate border-spacing-0 text-xs">
                      <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515]">
                        <tr className="bg-gray-50 dark:bg-[#151515]">
                          <th className="sticky left-0 top-0 z-30 bg-gray-50 dark:bg-[#151515] w-[36%] min-w-[125px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)]">
                            <button
                              type="button"
                              onClick={() => handleManualSort('student')}
                              className="inline-flex items-center gap-1 text-left transition-colors hover:text-gray-900 dark:hover:text-white font-extrabold cursor-pointer"
                              aria-label={`Sort students ${manualSortField === 'student' && manualSortDirection === 'desc' ? 'ascending' : 'descending'}`}
                            >
                              STUDENT
                              {manualSortField === 'student' ? (
                                manualSortDirection === 'desc' ? (
                                  <ChevronDown className="h-3 w-3 text-[var(--brand)]" />
                                ) : (
                                  <ChevronUp className="h-3 w-3 text-[var(--brand)]" />
                                )
                              ) : (
                                <ArrowUpDown className="h-3 w-3 opacity-50" />
                              )}
                            </button>
                          </th>
                          <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-[20%] min-w-[85px] px-2 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            <button
                              type="button"
                              onClick={() => handleManualSort('lrn')}
                              className="inline-flex items-center gap-1 text-left transition-colors hover:text-gray-900 dark:hover:text-white font-extrabold cursor-pointer"
                              aria-label={`Sort by LRN ${manualSortField === 'lrn' && manualSortDirection === 'desc' ? 'ascending' : 'descending'}`}
                            >
                              LRN
                              {manualSortField === 'lrn' ? (
                                manualSortDirection === 'desc' ? (
                                  <ChevronDown className="h-3 w-3 text-[var(--brand)]" />
                                ) : (
                                  <ChevronUp className="h-3 w-3 text-[var(--brand)]" />
                                )
                              ) : (
                                <ArrowUpDown className="h-3 w-3 opacity-50" />
                              )}
                            </button>
                          </th>
                          <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-[18%] min-w-[75px] px-1.5 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                            TIME
                          </th>
                          <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] w-[26%] min-w-[130px] px-1.5 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-gray-100 dark:border-[#1A1A1A]">
                            STATUS
                          </th>
                        </tr>
                      </thead>
                      <tbody className="bg-white dark:bg-[#111111]">
                        {sortedManualStudents.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="text-center py-6 text-xs text-gray-400 border-b border-gray-100 dark:border-[#1A1A1A]">
                              {manualSearch.trim() ? `No students found matching "${manualSearch}".` : 'No students found.'}
                            </td>
                          </tr>
                        ) : (
                          sortedManualStudents.map((student) => {
                            const currentStatus = manualStatus[student.id] ?? 'present';
                            const studentTime = getStudentEffectiveTime(student.id);

                            return (
                              <tr key={`mobile-manual-${student.id}`} className="group transition-colors hover:bg-gray-50/80 dark:hover:bg-[#151515]">
                                <td className="sticky left-0 z-10 bg-white group-hover:bg-gray-50 dark:bg-[#111111] dark:group-hover:bg-[#151515] px-2.5 py-2 font-bold text-gray-900 dark:text-slate-100 whitespace-nowrap border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)]">
                                  <span className="block truncate max-w-[115px] text-xs font-bold text-gray-900 dark:text-slate-100 tracking-tight" title={student.full_name}>
                                    {student.full_name}
                                  </span>
                                </td>
                                <td className="px-2 py-2 border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                  <span className="text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400">
                                    {student.lrn || '—'}
                                  </span>
                                </td>
                                <td className="px-1.5 py-2 text-center border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                  {currentStatus === 'absent' ? (
                                    <button
                                      type="button"
                                      disabled
                                      className="h-7 w-full max-w-[70px] rounded-md border border-gray-100 dark:border-neutral-800/60 bg-gray-50/50 dark:bg-neutral-900/40 text-[11px] font-semibold text-gray-400 dark:text-slate-600 opacity-40 cursor-not-allowed select-none"
                                      aria-label="Student is absent"
                                    >
                                      —
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => toggleManualTimePicker(String(student.id), e)}
                                      className="h-7 w-full max-w-[70px] inline-flex items-center justify-center rounded-md border border-gray-200 dark:border-neutral-800 bg-white dark:bg-[#161616] px-1 text-[11px] font-semibold text-gray-800 dark:text-slate-200 hover:border-[var(--brand)] hover:bg-gray-50 dark:hover:bg-neutral-800/60 transition shadow-2xs cursor-pointer"
                                      aria-label={`Edit time for ${student.full_name}`}
                                    >
                                      {formatEditTime(studentTime)}
                                    </button>
                                  )}
                                </td>
                                <td className="px-1.5 py-2 text-center border-b border-gray-100 dark:border-[#1A1A1A]">
                                  <div className="inline-flex items-center gap-0.5 rounded-full border border-gray-200 dark:border-neutral-800 p-0.5 bg-gray-50 dark:bg-[#161616]">
                                    <button
                                      type="button"
                                      onClick={() => setManualStatus((prev) => ({ ...prev, [student.id]: 'present' }))}
                                      aria-label={`Mark ${student.full_name} Present`}
                                      aria-pressed={currentStatus === 'present'}
                                      title="Present"
                                      className={`inline-flex h-7 w-9 items-center justify-center rounded-full transition-all cursor-pointer ${
                                        currentStatus === 'present'
                                          ? 'bg-emerald-600 text-white shadow-xs'
                                          : 'text-emerald-600/70 dark:text-emerald-400/70 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-700'
                                      }`}
                                    >
                                      <Check className="h-4 w-4 stroke-[2.75]" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setManualStatus((prev) => ({ ...prev, [student.id]: 'absent' }))}
                                      aria-label={`Mark ${student.full_name} Absent`}
                                      aria-pressed={currentStatus === 'absent'}
                                      title="Absent"
                                      className={`inline-flex h-7 w-9 items-center justify-center rounded-full transition-all cursor-pointer ${
                                        currentStatus === 'absent'
                                          ? 'bg-rose-600 text-white shadow-xs'
                                          : 'text-rose-600/70 dark:text-rose-400/70 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700'
                                      }`}
                                    >
                                      <X className="h-4 w-4 stroke-[2.75]" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
              </div>
            </div>
          )}
        </div>

        {/* Unified Manual Time Picker Popover (Matches Set Time Modal) */}
        {manualTimePickerTarget !== null && createPortal(
          <div
            ref={manualTimePickerRef}
            className="fixed z-[70] w-64 rounded-xl border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] p-3.5 shadow-2xl font-sans text-slate-800 dark:text-slate-100 animate-in fade-in zoom-in-95 duration-150"
            style={{
              top: manualTimePickerPos.top,
              left: manualTimePickerPos.left,
              fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif",
            }}
          >
            <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-gray-100 dark:border-[#1A1A1A]">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Set time</p>
              <button
                type="button"
                onClick={() => setManualTimePickerTarget(null)}
                className="rounded-md p-1 text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer"
                aria-label="Close time picker"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select
                value={String(Number(activeManualTimeValue.split(':')[0]) % 12 || 12)}
                onChange={(e) => handleManualTimePartChange('hour', e.target.value)}
                className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-slate-50 dark:bg-[#161616] px-2 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-[var(--brand)] cursor-pointer"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
                  <option key={h} value={h}>{String(h).padStart(2, '0')}</option>
                ))}
              </select>
              <select
                value={String(Number(activeManualTimeValue.split(':')[1]) || 0).padStart(2, '0')}
                onChange={(e) => handleManualTimePartChange('minute', e.target.value)}
                className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-slate-50 dark:bg-[#161616] px-2 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-[var(--brand)] cursor-pointer"
              >
                {Array.from({ length: 60 }, (_, i) => (
                  <option key={i} value={String(i).padStart(2, '0')}>{String(i).padStart(2, '0')}</option>
                ))}
              </select>
              <select
                value={Number(activeManualTimeValue.split(':')[0]) >= 12 ? 'PM' : 'AM'}
                onChange={(e) => handleManualTimePartChange('period', e.target.value)}
                className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-slate-50 dark:bg-[#161616] px-2 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-[var(--brand)] cursor-pointer"
              >
                <option value="AM">AM</option>
                <option value="PM">PM</option>
              </select>
            </div>
            <div className="mt-3 flex items-center justify-end border-t border-gray-100 dark:border-[#1A1A1A] pt-2 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setManualTimePickerTarget(null)}
                className="text-[var(--brand)] transition hover:underline cursor-pointer font-bold"
              >
                Done
              </button>
            </div>
          </div>,
          document.body
        )}
      </div>
    ) : (
      /* ── Attendance History ───────────────────────────────────── */
      <div className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] shadow-sm relative" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>

        {/* Section header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 sm:px-6 py-3 sm:py-4 border-b border-gray-100 dark:border-[#1A1A1A]">
          <div className="min-w-0">
            <h3 className="font-bold text-gray-900 dark:text-slate-100 text-xs sm:text-base uppercase tracking-tight">STUDENTS ATTENDANCE HISTORY</h3>
            <p className="mt-0.5 text-[11px] sm:text-xs font-normal text-gray-500 dark:text-slate-400">
              <span className="font-bold text-gray-800 dark:text-slate-200">
                <AnimatedCounter value={activeHistoryRecords.length} />
              </span> Record{activeHistoryRecords.length !== 1 ? 's' : ''}
            </p>
          </div>

          {/* ── Controls ── */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
            <label className="relative flex-1 sm:flex-initial sm:w-52 items-center">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
              <input
                type="search"
                value={studentSearch}
                onChange={(event) => setStudentSearch(event.target.value)}
                placeholder="Search student..."
                aria-label="Search attendance history by student"
                className="h-8 sm:h-8.5 w-full rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-gray-50 dark:bg-[#161616] pl-8 pr-2.5 text-[11px] sm:text-xs font-semibold text-gray-700 dark:text-slate-200 outline-none transition placeholder:text-gray-400 focus:border-[var(--brand)] focus:bg-white dark:focus:bg-[#111111]"
              />
            </label>

            {/* View mode toggle styled like TutorHome trend filter */}
            <SlidingPeriodToggle
              options={['week', 'month'] as const}
              value={viewMode}
              onChange={(mode) => { setViewMode(mode); }}
              ariaLabel="Attendance history view period"
              idPrefix="qr-view"
              className="bg-gray-100 dark:bg-[#1A1A1A]"
              buttonClassName="px-2 sm:px-3 py-1 text-[9px] sm:text-[10px]"
            />

            {/* Export Attendance Sheet button */}
            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-md bg-[var(--brand)] px-3 py-2 sm:py-1.5 text-xs font-bold text-white transition-all hover:bg-[var(--brand-hover)] cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-white" />
              <span>Export Attendance Sheet</span>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6">
          {attendanceHistoryLoading ? (
            <div className="space-y-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-10 bg-gray-100 dark:bg-[#1A1A1A] rounded-md animate-pulse flex items-center px-4 gap-3">
                  <div className="w-5 h-5 rounded-full bg-gray-200 dark:bg-[#222222] shrink-0" />
                  <div className="h-3 bg-gray-200 dark:bg-[#222222] rounded w-1/3" />
                  <div className="h-3 bg-gray-200 dark:bg-[#222222] rounded w-1/5 ml-auto" />
                </div>
              ))}
            </div>
          ) : attendanceHistoryError ? (
            <div className="flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-md p-4">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
              {attendanceHistoryError}
            </div>
          ) : (activeHistoryRecords.length === 0 && !(viewMode === 'week' && groupedHistory.length > 0)) ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center">
              <CalendarDays className="w-10 h-10 text-gray-200 dark:text-gray-700" />
              <p className="text-sm font-semibold text-gray-500 dark:text-slate-400">
                {studentSearch.trim()
                  ? 'No matching attendance records'
                  : 'No attendance records yet'}
              </p>
              <p className="text-xs text-gray-400 dark:text-slate-500">
                {studentSearch.trim()
                  ? 'Try a different student name or LRN'
                  : 'Records will appear once students start scanning'}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {groupedHistory.map((group) => (
                <AttendanceHistoryGroupSection
                  key={group.key}
                  group={group}
                  selectedDate={selectedDate}
                  onSelectDate={(d) => {
                    setSelectedDate(d);
                    setEditDayModeDate(null);
                  }}
                  editDayModeDate={editDayModeDate}
                  onToggleEditDay={(d) => setEditDayModeDate((prev) => (prev === d ? null : d))}
                  onRequestTrash={handleRequestTrash}
                  onRequestRestore={handleRequestRestore}
                  userId={user?.id}
                  trashVersion={trashVersion}
                  schoolYearWeeks={schoolYearWeeks}
                  selectedWeekKey={selectedWeekOption?.weekKey}
                  recordedWeekKeys={recordedAttendanceWeekKeys}
                  onSelectWeek={(weekKey) => {
                    setSelectedWeekMonday(weekKey);
                    setViewMode('week');
                  }}
                  statusBadge={statusBadge}
                  avatarColor={avatarColor}
                  formatDateString={formatDateString}
                  formatTimeString={formatTimeString}
                  onUpdate={handleUpdateAttendance}
                  onSuccess={(message) => setSuccessToast({ title: 'Attendance Record Updated', message, type: 'success' })}
                  onError={(message) => setSuccessToast({ title: 'Failed to Update Record', message, type: 'error' })}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      )}
      </div>

      <ExportAttendanceModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        currentUser={user}
        students={filteredStudents}
        attendanceLogs={sortedHistory}
        selectedCohort={selectedCohort}
        selectedAralLevel={selectedAralLevel}
        selectedSubject={selectedSubject}
      />

      {/* ── Confirmation Alert Modal ── */}
      {confirmAction.isOpen && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm animate-fade-in"
          style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}
          onClick={(e) => { if (e.target === e.currentTarget) setConfirmAction((prev) => ({ ...prev, isOpen: false })); }}
        >
          <div className="relative w-full max-w-sm rounded-lg bg-white dark:bg-[#111111] p-6 shadow-2xl border border-gray-200 dark:border-[#1A1A1A] space-y-4 animate-fade-in-scale">
            <div>
              <h3 className="text-base font-bold text-gray-900 dark:text-slate-100">
                {confirmAction.title}
              </h3>
              <p className="mt-0.5 text-xs font-medium text-gray-500 dark:text-slate-400 leading-relaxed">
                {confirmAction.message}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction((prev) => ({ ...prev, isOpen: false }))}
                className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#161616] px-3.5 py-1.5 text-xs font-bold text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-[#222222] transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmAction.onConfirm}
                className={`rounded-md px-3.5 py-1.5 text-xs font-bold text-white transition cursor-pointer ${confirmAction.confirmStyle === 'danger'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-[var(--brand)] hover:bg-[var(--brand-dark)]'
                  }`}
              >
                {confirmAction.confirmText}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Save Manual Attendance Confirmation Modal (Matches Score Entry) ── */}
      {showSaveConfirmation && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm animate-fade-in"
          style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowSaveConfirmation(false); }}
        >
          <div className="relative w-full max-w-sm rounded-lg border border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-3 animate-fade-in-scale">
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-slate-100 uppercase">
                Save Attendance Session
              </h3>
              <p className="mt-1 text-xs font-normal text-gray-500 dark:text-slate-400 leading-relaxed">
                Are you sure you want to save this manual attendance session?
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSaveConfirmation(false)}
                className="rounded-md border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-gray-700 dark:text-slate-300 transition hover:bg-gray-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmSaveManualAttendance}
                className="rounded-md bg-[var(--brand)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[var(--brand-dark)] cursor-pointer"
              >
                Save Attendance Session
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* ── Attendance Record Floating Notification Toast ── */}
      {successToast &&
        createPortal(
          <aside
            aria-live="polite"
            className="fixed top-20 right-4 sm:right-6 z-[9999] max-w-sm w-[calc(100vw-2.5rem)] animate-in fade-in slide-in-from-top-3 duration-200"
          >
            <div
              onClick={() => {
                if (successToast.type !== 'error') {
                  handleNavigateToAttendanceHistory();
                }
              }}
              className={`flex items-start gap-3 rounded-lg border bg-white dark:bg-[#111111] p-3.5 shadow-xl transition-all ${
                successToast.type === 'error'
                  ? 'border-rose-200 dark:border-rose-900/60'
                  : 'border-emerald-200 dark:border-emerald-800 hover:border-emerald-400 dark:hover:border-emerald-600 cursor-pointer group'
              }`}
              title={successToast.type !== 'error' ? 'Click to view in Attendance History' : undefined}
            >
              <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
                successToast.type === 'error'
                  ? 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/60 dark:text-rose-400'
                  : 'bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-400 group-hover:scale-105 transition-transform'
              }`}>
                {successToast.type === 'error' ? (
                  <AlertCircle className="h-4 w-4" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className={`text-xs font-bold text-gray-900 dark:text-slate-100 ${
                    successToast.type !== 'error'
                      ? 'group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors'
                      : ''
                  }`}>
                    {successToast.title}
                  </h3>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSuccessToast(null);
                    }}
                    className="rounded-md p-1 text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer"
                    aria-label="Close notification"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-gray-600 dark:text-slate-300 leading-relaxed">
                  {successToast.message}
                </p>
              </div>
            </div>
          </aside>,
          document.body
        )}
    </div>
  );
};

export default TutorQRGenerator;
