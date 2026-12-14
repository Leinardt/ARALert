import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { academicService } from '../../services/academicService';
import type { Attendance, SchoolYear } from '../../types';
import {
  CheckCircle2,
  AlertCircle,
  Clock,
  CalendarDays,
  ChevronUp,
  ChevronDown,
  ArrowUpDown,
  X,
  Play,
  Users,
  UserCheck,
  Check,
  QrCode,
  Download,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { ExportStudentQrModal } from '../../components/ExportStudentQrModal';
import { SlidingPeriodToggle } from '../../components/SlidingTabs';
import { HistoryWeekDropdown } from '../../components/HistoryWeekDropdown';
import {
  exportStudentQrToJpeg,
  exportStudentQrToPdf,
  exportStudentQrToDocx,
  generateStudentQrDataUrl,
  getStudentManualCode,
  PIN_HELPER_GUIDE,
} from '../../utils/studentQrExportService';
import { formatStudentName, extractLastNameAndFirstName, compareNamesByLastName } from '../../utils/studentFormatters';
import { EntrySessionSeparator } from '../../components/EntrySessionSeparator';
import {
  formatSessionLabel,
  formatSessionTime,
  getAttendanceDescription,
  getAttendanceSessionStartTime,
  groupAttendanceBySession,
} from '../../utils/sessionDescriptionHelpers';
import { AnimatedCounter } from '../../components/AnimatedCounter';
import { getAttendanceRiskTextClass } from '../../utils/analyticsHelpers';
import {
  computeWeekOfMonth,
  generateSchoolYearWeeks,
  type SchoolYearWeekOption,
} from '../../config/academicConfig';

/* ─── Helpers ─────────────────────────────────────────────────── */

const smartPct = (n: number): string => parseFloat(n.toFixed(2)).toString();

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

const formatNumericDate = (value: string | null | undefined): string => {
  if (!value) return '—';
  const isoDay = String(value).slice(0, 10);
  const parts = isoDay.split('-');
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[1]}/${parts[2]}/${parts[0]}`;
  }
  const date = new Date(value.includes('T') ? value : `${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${mm}/${dd}/${date.getFullYear()}`;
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

const getWeekKey = (dateStr: string) => {
  const d = new Date(dateStr + 'T00:00:00');
  const day = d.getDay();
  const mon = new Date(d);
  mon.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
  return mon.toLocaleDateString('en-CA');
};

const getWeekTitle = (mondayStr: string) => {
  const d = new Date(`${mondayStr}T00:00:00`);
  const weekNum = computeWeekOfMonth(d);
  return `WEEK ${weekNum}`;
};

const getMonthKey = (dateStr: string) => dateStr.slice(0, 7);

const getMonthTitle = (monthKey: string) => {
  const d = new Date(`${monthKey}-01T00:00:00`);
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
};

type AttendanceTableGroup = {
  key: string;
  title: string;
  weekMonday?: string;
  isMonthGroup?: boolean;
  records: Attendance[];
};

/* ─── AttendanceHistoryGroupSection (matches Tutor Attendance UI & Sorting) ── */

interface AttendanceHistoryGroupSectionProps {
  group: AttendanceTableGroup;
  selectedDate: string | null;
  onSelectDate: (dateStr: string) => void;
  formatDateString: (value: string | null | undefined) => string;
  formatTimeString: (value: string | null | undefined) => string;
  studentName?: string;
  schoolYearWeeks?: SchoolYearWeekOption[];
  selectedWeekKey?: string;
  recordedWeekKeys?: Set<string>;
  onSelectWeek?: (weekKey: string) => void;
}

const AttendanceHistoryGroupSection: React.FC<AttendanceHistoryGroupSectionProps> = ({
  group,
  selectedDate,
  onSelectDate,
  formatDateString,
  formatTimeString,
  studentName,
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

  type SortKey = 'student' | 'date' | 'time' | 'status';
  const [sortConfig, setSortConfig] = useState<{ key: SortKey | null; direction: 'asc' | 'desc' }>({
    key: null,
    direction: 'asc',
  });

  const toggleSort = (key: SortKey) => {
    setSortConfig((current) => ({
      key,
      direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const sortedRecords = useMemo(() => {
    if (!sortConfig.key) return displayRecords;
    const getSortValue = (log: Attendance) => {
      switch (sortConfig.key) {
        case 'student': return log.user_name || studentName || '';
        case 'date': return log.date || '';
        case 'time': return log.time_in || '';
        case 'status': return log.status_display || log.status || '';
        default: return '';
      }
    };
    return [...displayRecords].sort((a, b) => {
      let result = 0;
      if (sortConfig.key === 'student') {
        result = compareNamesByLastName(a.user_name || studentName || '', b.user_name || studentName || '');
      } else {
        result = String(getSortValue(a)).localeCompare(String(getSortValue(b)), undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      }
      return sortConfig.direction === 'asc' ? result : -result;
    });
  }, [displayRecords, sortConfig, studentName]);

  const attendanceSessions = useMemo(() => {
    return groupAttendanceBySession(sortedRecords);
  }, [sortedRecords]);

  const SortableHeader: React.FC<{ label: string; sortKey: SortKey }> = ({ label, sortKey }) => {
    const isActive = sortConfig.key === sortKey;
    return (
      <button
        type="button"
        onClick={() => toggleSort(sortKey)}
        className="inline-flex items-center gap-0.5 sm:gap-1.5 text-left transition-colors hover:text-gray-700 dark:hover:text-slate-200 cursor-pointer"
        aria-label={`Sort by ${label}`}
      >
        {label}
        {isActive ? (
          sortConfig.direction === 'asc' ? <ChevronUp className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 shrink-0" /> : <ChevronDown className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 shrink-0" />
        ) : (
          <ArrowUpDown className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 opacity-50 shrink-0" />
        )}
      </button>
    );
  };

  const renderDateButton = (dateStr: string) => {
    const hasRecord = datesWithRecords.has(dateStr);
    const isSelected = selectedDate === dateStr;
    const label = formatDateButtonLabel(dateStr);
    return (
      <button
        key={dateStr}
        type="button"
        disabled={!hasRecord}
        onClick={() => onSelectDate(dateStr)}
        className={`${
          group.isMonthGroup
            ? 'shrink-0 px-1.5 sm:px-3 text-[9px] sm:text-[11px]'
            : 'flex-1 min-w-0 sm:flex-initial justify-center px-0.5 sm:px-3 text-[8.5px] min-[375px]:text-[9.5px] sm:text-[11px] tracking-tight sm:tracking-normal'
        } h-7 sm:h-7.5 whitespace-nowrap rounded-md font-bold uppercase transition-all inline-flex items-center justify-center gap-0.5 sm:gap-1.5 ${
          hasRecord
            ? isSelected
              ? 'bg-[var(--brand)] text-white shadow-xs font-bold border border-[var(--brand)] cursor-pointer'
              : 'bg-blue-50/80 text-[var(--brand)] border border-blue-200/80 hover:bg-blue-100 hover:border-blue-300 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60 dark:hover:bg-blue-900/50 cursor-pointer font-semibold'
            : 'bg-gray-100 dark:bg-[#1A1A1A] text-gray-400 dark:text-gray-600 border border-gray-200 dark:border-[#222222] cursor-not-allowed opacity-50'
        }`}
        title={
          hasRecord
            ? isSelected
              ? `Active: ${label}`
              : `View ${label}`
            : `No records on ${label}`
        }
        aria-label={label}
      >
        {label}
      </button>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3 pt-1 pb-2.5 border-b border-gray-100 dark:border-[#1A1A1A]">
        <div
          className={
            group.isMonthGroup
              ? 'flex flex-wrap items-center gap-1 sm:gap-1.5 w-full sm:w-auto min-w-0 py-0.5'
              : 'flex flex-row items-center gap-1 sm:gap-3 w-full sm:w-auto min-w-0'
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
            <div className="flex items-center gap-0.5 sm:gap-1.5 flex-1 min-w-0 sm:flex-initial py-0.5">
              {groupDates.map(renderDateButton)}
            </div>
          )}
        </div>
        {effectiveIsOpen && (
          <span className="text-[11px] font-semibold text-gray-400 shrink-0">
            {displayRecords.length} Record{displayRecords.length !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      {effectiveIsOpen && (
        group.records.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1 py-10 text-center rounded-md border border-dashed border-gray-200 dark:border-[#1E1E1E] bg-gray-50/50 dark:bg-[#141414]">
            <CalendarDays className="w-7 h-7 text-gray-300 dark:text-gray-600" />
            <p className="text-xs font-bold text-gray-700 dark:text-slate-200">
              Wara sin record san attendance sa {group.title}.
            </p>
            <p className="text-[11px] text-gray-400 dark:text-slate-500">
              No attendance records for {group.title}. Select another week to view recorded attendance.
            </p>
          </div>
        ) : (
        <div className="space-y-6">
          {attendanceSessions.map((session, sIdx) => (
            <div key={session.key} className={sIdx > 0 ? 'mt-6' : ''}>
              <EntrySessionSeparator label={session.label} time={session.time} />
              <div className="overflow-x-auto table-scroll-container mobile-scroll-table w-full">
                <table className="w-full divide-y divide-gray-100 dark:divide-[#1A1A1A] text-left text-[10px] xl:text-[10.5px] leading-tight font-normal">
                  <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] shadow-xs">
                    <tr className="divide-x divide-gray-100 dark:divide-[#1A1A1A] bg-gray-50 dark:bg-[#151515]">
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        <SortableHeader label="STUDENT" sortKey="student" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        <SortableHeader label="DATE" sortKey="date" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        <SortableHeader label="TIME" sortKey="time" />
                      </th>
                      <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">
                        <SortableHeader label="STATUS" sortKey="status" />
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-[#1A1A1A]">
                    {session.rows.map((log) => {
                      const isPresent = log.status === 'present';
                      const formattedDate = formatDateString(log.date);
                      const numericDate = formatNumericDate(log.date);
                      const formattedTime = log.time_in ? formatTimeString(log.time_in) : '—';
                      return (
                        <tr
                          key={log.id}
                          className="group divide-x divide-gray-100 dark:divide-[#1A1A1A] odd:bg-white even:bg-slate-50/75 dark:odd:bg-[#0A0A0A] dark:even:bg-[#141414] transition-colors hover:bg-blue-50/40 dark:hover:bg-white/[0.04]"
                        >
                          <td className="px-2 py-1.5 font-semibold text-gray-900 dark:text-slate-100 whitespace-nowrap">
                            {log.user_name || studentName}
                          </td>
                          <td className="px-2 py-1.5 whitespace-nowrap">
                            <span
                              title={formattedDate}
                              className="font-mono font-semibold text-gray-800 dark:text-slate-200 tabular-nums"
                            >
                              {numericDate}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 whitespace-nowrap">
                            {formattedTime === '—' ? (
                              <span className="text-gray-300 dark:text-slate-600 font-medium">—</span>
                            ) : (
                              <span className="font-mono font-semibold text-gray-700 dark:text-slate-200 tabular-nums">
                                {formattedTime}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-left whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide whitespace-nowrap ${
                                isPresent
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'bg-rose-50 text-rose-700 border-rose-200 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300'
                              }`}
                            >
                              {log.status_display || (isPresent ? 'Present' : 'Absent')}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
        )
      )}
    </div>
  );
};

/* ─── Main StudentQRAttendance Component ──────────────────────── */

export const StudentQRAttendance: React.FC = () => {
  const { user } = useAuth();
  const [attendanceLogs, setAttendanceLogs] = useState<Attendance[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [logsError, setLogsError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [currentSchoolYearObj, setCurrentSchoolYearObj] = useState<SchoolYear | null>(null);

  const [currentDateTime, setCurrentDateTime] = useState(new Date());

  const [studentQrUrl, setStudentQrUrl] = useState<string | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);

  // Load permanent QR code data url
  useEffect(() => {
    let isMounted = true;
    if (user?.id) {
      generateStudentQrDataUrl(user.id, 280)
        .then((url) => {
          if (isMounted) setStudentQrUrl(url);
        })
        .catch((err) => console.error('Failed to generate student QR:', err));
    }
    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  // Live ticking clock
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentDateTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Sort state
  type SortKey = 'student' | 'date' | 'time' | 'status';
  const [sortConfig, setSortConfig] = useState<{ key: SortKey; direction: 'asc' | 'desc' }>({
    key: 'date',
    direction: 'desc',
  });

  // Recent scans feed (most recent scan always at the top)
  const recentScans = useMemo(
    () =>
      [...attendanceLogs]
        .sort((a, b) => {
          const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
          if (dateCmp !== 0) return dateCmp;
          const timeB = String(b.time_out || b.time_in || '');
          const timeA = String(a.time_out || a.time_in || '');
          const timeCmp = timeB.localeCompare(timeA);
          if (timeCmp !== 0) return timeCmp;
          return Number(b.id || 0) - Number(a.id || 0);
        })
        .slice(0, 10),
    [attendanceLogs]
  );

  // ── Stat Containers Metrics ──────────────────────────────────
  const { totalPresent, totalAbsent, attendanceRate, hasAttendanceData } = useMemo(() => {
    const presentCount = attendanceLogs.filter((l) => l.status === 'present').length;
    const absentCount = attendanceLogs.filter((l) => l.status === 'absent').length;
    const total = attendanceLogs.length;
    const hasData = total > 0;
    const rate = hasData ? Number(((presentCount / total) * 100).toFixed(2)) : 100;
    return {
      totalPresent: presentCount,
      totalAbsent: absentCount,
      attendanceRate: rate,
      hasAttendanceData: hasData,
    };
  }, [attendanceLogs]);



  // Attendance history helpers
  const sortedHistory = useMemo(() => {
    return [...attendanceLogs].sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
  }, [attendanceLogs]);

  const loggedDates = useMemo(() => {
    const set = new Set<string>();
    attendanceLogs.forEach((l) => {
      if (l.date) set.add(l.date.slice(0, 10));
    });
    return set;
  }, [attendanceLogs]);

  const recordedDateKeys = useMemo(() => Array.from(loggedDates), [loggedDates]);
  const recordedWeekKeys = useMemo(
    () => new Set(recordedDateKeys.map((d) => getWeekKey(d))),
    [recordedDateKeys]
  );

  const schoolYearWeeks = useMemo(
    () => generateSchoolYearWeeks(currentSchoolYearObj, recordedDateKeys),
    [currentSchoolYearObj, recordedDateKeys]
  );

  const [selectedWeekMonday, setSelectedWeekMonday] = useState<string>('');

  const mostRecentDateWithEntry = useMemo(() => {
    if (sortedHistory.length === 0) return null;
    return sortedHistory[0].date?.slice(0, 10) || null;
  }, [sortedHistory]);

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
    () => schoolYearWeeks.find((w) => w.weekKey === selectedWeekMonday) || schoolYearWeeks[schoolYearWeeks.length - 1] || null,
    [schoolYearWeeks, selectedWeekMonday]
  );

  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useEffect(() => {
    if (viewMode === 'week' && selectedWeekOption) {
      const firstMatchInWeek = sortedHistory.find(
        (l) => getWeekKey(l.date?.slice(0, 10) || '') === selectedWeekOption.weekKey
      );
      setSelectedDate(firstMatchInWeek ? firstMatchInWeek.date.slice(0, 10) : selectedWeekOption.weekKey);
    } else if (mostRecentDateWithEntry) {
      setSelectedDate(mostRecentDateWithEntry);
    } else {
      setSelectedDate(null);
    }
  }, [mostRecentDateWithEntry, viewMode, selectedWeekOption, sortedHistory]);

  const displayedHistory = useMemo(() => {
    if (viewMode === 'week' && selectedWeekOption) {
      return sortedHistory.filter(
        (log) => getWeekKey(log.date?.slice(0, 10) || '') === selectedWeekOption.weekKey
      );
    }
    return sortedHistory;
  }, [viewMode, selectedWeekOption, sortedHistory]);

  const groupedHistory = useMemo((): AttendanceTableGroup[] => {
    if (viewMode === 'week' && selectedWeekOption) {
      return [{
        key: selectedWeekOption.weekKey,
        title: selectedWeekOption.label.toUpperCase(),
        weekMonday: selectedWeekOption.weekKey,
        isMonthGroup: false,
        records: displayedHistory,
      }];
    }
    const grouped = new Map<string, Attendance[]>();
    for (const log of sortedHistory) {
      const dateKey = log.date?.slice(0, 10) || log.date;
      if (!dateKey) continue;
      const key = viewMode === 'week' ? getWeekKey(dateKey) : getMonthKey(dateKey);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(log);
    }
    return Array.from(grouped.entries())
      .sort(([a], [b]) => (b > a ? 1 : -1))
      .map(([key, records]) => ({
        key,
        title: viewMode === 'week' ? getWeekTitle(key) : getMonthTitle(key),
        weekMonday: viewMode === 'week' ? key : undefined,
        isMonthGroup: viewMode === 'month',
        records,
      }));
  }, [sortedHistory, displayedHistory, viewMode, selectedWeekOption]);

  const currentRecordsCount = displayedHistory.length;

  // Fetch student's attendance records
  const fetchAttendanceLogs = useCallback(async () => {
    if (!user) return;
    setLogsLoading(true);
    setLogsError(null);
    try {
      const [logs, currentSy] = await Promise.all([
        academicService.getAttendanceHistory({ user_id: user.id }),
        academicService.getCurrentSchoolYear().catch(() => null),
      ]);
      // Strict student isolation
      const myLogs = logs.filter((l) => String(l.user) === String(user.id));
      setAttendanceLogs(myLogs);
      if (currentSy) setCurrentSchoolYearObj(currentSy);
    } catch (err: any) {
      console.error(err);
      setLogsError('Failed to load attendance history.');
    } finally {
      setLogsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchAttendanceLogs();
  }, [fetchAttendanceLogs]);



  const studentFirstName = (() => {
    if (user?.first_name?.trim()) return user.first_name.trim();
    const candidate = user?.full_name || (user as any)?.name;
    if (candidate) {
      const { firstName } = extractLastNameAndFirstName(candidate);
      if (firstName?.trim()) return firstName.trim();
    }
    return 'STUDENT';
  })();
  const studentFormattedName = formatStudentName(user) || (user?.full_name ? user.full_name.toUpperCase() : studentFirstName.toUpperCase());

  return (
    <div
      className="space-y-4 max-w-6xl mx-auto data-loaded-content"
      style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}
    >
      {/* ── Main Grid ───────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* ── LEFT: Student Permanent QR Code Card ── */}
        <div className="lg:col-span-7 flex flex-col">
          <div className="h-full flex-1 rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] shadow-sm overflow-hidden flex flex-col justify-between">
            {/* Card Header */}
            <div className="min-h-[52px] py-2 shrink-0 flex items-center justify-between px-5 border-b border-gray-100 dark:border-[#1A1A1A]">
              <div className="min-w-0">
                <h2 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-slate-100 uppercase leading-tight">
                  QR CODE SA ATTENDANCE NI {studentFirstName.toUpperCase()}
                </h2>
                <p className="text-[10px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5">
                  {studentFirstName}'s Attendance QR Code
                </p>
              </div>
            </div>

            {/* Card Body */}
            <div className="p-5 flex flex-col items-center gap-5 flex-1 justify-between">
              {/* Permanent Student QR Badge View */}
              <div className="w-full flex flex-col items-center gap-5 my-auto">
                <div className="w-full max-w-sm flex flex-col items-center justify-center p-6 bg-gradient-to-b from-slate-50 to-slate-100/70 dark:from-[#111111] dark:to-[#161616] rounded-xl border border-dashed border-gray-300 dark:border-white/10 relative">
                  <span className="absolute top-3 left-3 w-4 h-4 border-t-2 border-l-2 border-[var(--brand)] rounded-tl-sm" />
                  <span className="absolute top-3 right-3 w-4 h-4 border-t-2 border-r-2 border-[var(--brand)] rounded-tr-sm" />
                  <span className="absolute bottom-3 left-3 w-4 h-4 border-b-2 border-l-2 border-[var(--brand)] rounded-bl-sm" />
                  <span className="absolute bottom-3 right-3 w-4 h-4 border-b-2 border-r-2 border-[var(--brand)] rounded-br-sm" />

                  {/* 1. QR CODE */}
                  <div className="p-3 bg-white rounded-lg shadow-sm border border-gray-200 dark:border-gray-300">
                    {studentQrUrl ? (
                      <img
                        src={studentQrUrl}
                        alt={`${studentFormattedName}'s QR Code`}
                        className="w-48 h-48 sm:w-56 sm:h-56 rounded object-contain"
                      />
                    ) : (
                      <div className="w-48 h-48 flex items-center justify-center text-xs text-gray-400">
                        Generating permanent QR code...
                      </div>
                    )}
                  </div>

                  {/* 2. LASTNAME, FIRSTNAME M.I. */}
                  <div className="mt-3 text-center">
                    <h3 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white uppercase tracking-wide">
                      {studentFormattedName}
                    </h3>
                  </div>

                  {/* [small gap] */}
                  {/* 3. UNIQUE STUDENT PIN (6-DIGIT CODE) highlighted in Red + Bold Minasbate primary & smaller English below */}
                  <div className="mt-2.5 flex flex-col items-center">
                    <span className="text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wider text-gray-800 dark:text-slate-200 leading-tight text-center">
                      IMO SADIRI NA PIN
                    </span>
                    <span className="text-[9.5px] font-medium text-gray-500 dark:text-slate-400 leading-tight">
                      Unique Student PIN (6-Digit Code)
                    </span>
                    <span className="mt-1 text-base sm:text-lg font-extrabold font-mono tracking-widest text-rose-600 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/40 px-4 py-1 rounded-md border-2 border-rose-500/80 dark:border-rose-500/60 shadow-xs select-all">
                      {user?.id ? getStudentManualCode(String(user.id)) : '------'}
                    </span>
                    <p className="text-[10.5px] font-bold text-gray-800 dark:text-slate-200 text-center mt-2 max-w-[300px] leading-snug">
                      {PIN_HELPER_GUIDE.mb}
                    </p>
                    <p className="text-[9.5px] text-gray-500 dark:text-slate-400 text-center mt-0.5 max-w-[300px] leading-snug">
                      {PIN_HELPER_GUIDE.en}
                    </p>
                  </div>
                </div>

                {/* Export QR Code Action Button */}
                <div className="flex flex-row items-center justify-center gap-2 w-full max-w-full flex-nowrap overflow-x-auto py-1">
                  <button
                    type="button"
                    disabled={!user}
                    onClick={() => setShowExportModal(true)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[var(--brand)] px-3.5 sm:px-4 py-2 text-xs font-bold text-white hover:bg-[var(--brand-dark)] transition shadow-xs disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    title="Export Student Attendance QR Code"
                  >
                    <Download className="w-3.5 h-3.5 text-white shrink-0" />
                    <span className="flex flex-col items-start leading-tight text-left">
                      <span className="text-[11px] font-bold">I-export an QR Code</span>
                      <span className="text-[9px] font-medium text-white/85">Export QR Code</span>
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ── RIGHT: Student Attendance Feed ── */}
        <div className="lg:col-span-5 flex flex-col">
          <div className="flex flex-1 h-full min-h-[340px] sm:min-h-[400px] flex-col rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] shadow-sm overflow-hidden">
            {/* Feed Header */}
            <div className="min-h-[52px] py-2 shrink-0 flex items-center justify-between px-4 sm:px-5 border-b border-gray-100 dark:border-[#1A1A1A]">
              <div className="min-w-0">
                <h3 className="font-bold text-gray-900 dark:text-slate-100 text-xs sm:text-sm uppercase leading-tight">
                  MGA BAG-O NA ATTENDANCE NI {studentFirstName.toUpperCase()}
                </h3>
                <p className="text-[10px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5">
                  {studentFirstName}'s Recent Scans
                </p>
              </div>
              <div>
                <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-gray-100 dark:bg-[#1A1A1A] px-1.5 py-0.5 text-[10px] font-extrabold text-gray-700 dark:text-slate-300">
                  {recentScans.length}
                </span>
              </div>
            </div>

            {/* Feed List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-3.5 space-y-2">
              {logsLoading ? (
                <div className="space-y-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="h-12 bg-gray-50 dark:bg-[#111111] rounded-md animate-pulse flex items-center px-3.5 gap-3"
                    >
                      <div className="h-3 bg-gray-200 dark:bg-gray-800 rounded w-1/3" />
                      <div className="h-4 w-20 rounded-full bg-gray-200 dark:bg-gray-800 ml-auto" />
                    </div>
                  ))}
                </div>
              ) : recentScans.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 sm:p-5 gap-2">
                  <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-md border border-dashed border-gray-200 dark:border-[#1A1A1A] flex items-center justify-center">
                    <UserCheck className="w-5 h-5 sm:w-6 sm:h-6 text-gray-300 dark:text-slate-600 stroke-[1.5]" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-gray-700 dark:text-slate-200 text-center">
                      Makikita didi an imo mga attendance check-in.
                    </p>
                    <p className="text-[10.5px] font-medium text-gray-400 dark:text-slate-400 text-center mt-0.5">
                      Your QR check-in records will appear here
                    </p>
                  </div>
                  <p className="text-[10.5px] text-gray-400 dark:text-slate-500 font-medium">
                    Ipakita an imo QR pass sa imo tutor kada klase (Show your QR pass to your tutor).
                  </p>
                </div>
              ) : (
                recentScans.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3 p-2.5 bg-gray-50 dark:bg-[#111111] hover:bg-gray-100/60 dark:hover:bg-[#161616] rounded-md border border-gray-100 dark:border-[#1A1A1A] transition-colors"
                  >
                    <div className="min-w-0 sm:flex-1">
                      <p className="text-xs font-bold text-gray-800 dark:text-slate-100 leading-tight break-words sm:truncate">
                        {user?.full_name || studentFirstName}
                      </p>
                    </div>
                    <div className="sm:text-right shrink-0">
                      <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-100 dark:border-emerald-800/40 max-w-full">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {log.date ? `${formatDateString(log.date)} | ` : ''}{log.time_in ? formatTimeString(log.time_in) : 'Logged'}
                        </span>
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Attendance Stat Containers ─── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* TOTAL PRESENT */}
        <div className="rounded-md border border-emerald-500/30 dark:border-emerald-500/40 bg-white p-4 min-h-[108px] flex items-center gap-3.5 dark:bg-[#111111] shadow-sm">
          <Check className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={3} />
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 leading-tight">TANAN NA MGA PRESENT</p>
            <p className="text-[9.5px] font-medium text-gray-500 dark:text-slate-400 leading-tight">Total Present</p>
            <p className="text-2xl sm:text-3xl font-black text-emerald-900 dark:text-emerald-100 mt-1 tracking-tight">
              <AnimatedCounter value={totalPresent} />
            </p>
            <p className="mt-1 text-[11px] font-bold text-gray-700 dark:text-slate-200 leading-snug">Mga adlaw na naka-attend si {studentFirstName}</p>
            <p className="text-[10px] font-normal text-gray-500 dark:text-slate-400 leading-snug">{studentFirstName}'s total present records</p>
          </div>
        </div>

        {/* TOTAL ABSENCES */}
        <div className="rounded-md border border-rose-500/30 dark:border-rose-500/40 bg-white p-4 min-h-[108px] flex items-center gap-3.5 dark:bg-[#111111] shadow-sm">
          <X className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={3} />
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400 leading-tight">TANAN NA MGA ABSENT</p>
            <p className="text-[9.5px] font-medium text-gray-500 dark:text-slate-400 leading-tight">Total Absences</p>
            <p className="text-2xl sm:text-3xl font-black text-rose-900 dark:text-rose-100 mt-1 tracking-tight">
              <AnimatedCounter value={totalAbsent} />
            </p>
            <p className="mt-1 text-[11px] font-bold text-gray-700 dark:text-slate-200 leading-snug">Mga adlaw na wara maka-attend si {studentFirstName}</p>
            <p className="text-[10px] font-normal text-gray-500 dark:text-slate-400 leading-snug">{studentFirstName}'s total absent records</p>
          </div>
        </div>

        {/* AVERAGE ATTENDANCE RATE */}
        <div className="rounded-md border border-gray-200 bg-white p-4 min-h-[108px] flex flex-col justify-center dark:border-[#1A1A1A] dark:bg-[#111111] shadow-sm">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-gray-900 dark:text-slate-100 leading-tight">AVERAGE NA ATTENDANCE</p>
            <p className="text-[9.5px] font-medium text-gray-500 dark:text-slate-400 leading-tight">Average Attendance Rate</p>
            <p
              className={`text-2xl sm:text-3xl font-black mt-1 tracking-tight ${
                !hasAttendanceData
                  ? 'text-gray-900 dark:text-slate-100'
                  : getAttendanceRiskTextClass(attendanceRate)
              }`}
            >
              {hasAttendanceData ? <AnimatedCounter value={attendanceRate} decimals={attendanceRate % 1 !== 0 ? 1 : 0} suffix="%" /> : '—'}
            </p>
            <p className="mt-1 text-[11px] font-bold text-gray-700 dark:text-slate-200 leading-snug">Average na porsyento san attendance ni {studentFirstName}</p>
            <p className="text-[10px] font-normal text-gray-500 dark:text-slate-400 leading-snug">{studentFirstName}'s average attendance rate</p>
          </div>
        </div>
      </div>

      {/* ── Attendance History ──── */}
      <div className="mt-2.5 sm:mt-4 rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] shadow-sm relative">
        {/* Section Header with Period Toggle */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 sm:py-3.5 border-b border-gray-100 dark:border-[#1A1A1A] min-w-0">
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-gray-900 dark:text-slate-100 text-[10.5px] sm:text-sm tracking-tight uppercase whitespace-nowrap truncate leading-tight">
              LISTAHAN SAN TANAN NA ATTENDANCE NI {studentFirstName.toUpperCase()}
            </h3>
            <p className="text-[9.5px] sm:text-[10.5px] font-medium text-gray-500 dark:text-slate-400 truncate leading-tight mt-0.5">
              {studentFirstName}'s Attendance History · <AnimatedCounter value={currentRecordsCount} /> Record{currentRecordsCount !== 1 ? 's' : ''}
            </p>
          </div>

          {/* Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-nowrap">
            {/* View Mode Toggle */}
            <SlidingPeriodToggle
              options={['week', 'month'] as const}
              value={viewMode}
              onChange={(mode) => {
                setViewMode(mode);
              }}
              ariaLabel="Attendance history view period"
              idPrefix="student-att-view"
              buttonClassName="px-2 sm:px-3 py-1 text-[9px] sm:text-[10px]"
              optionLabels={{
                week: { primary: 'Semana', secondary: 'Week' },
                month: { primary: 'Bulan', secondary: 'Month' },
              }}
            />
          </div>
        </div>

        {/* Content Area */}
        <div className="p-3 sm:p-5">
          {logsLoading ? (
            <div className="space-y-3 animate-pulse">
              <div className="flex items-center gap-3 mb-2">
                <div className="h-3 w-48 rounded bg-gray-200 dark:bg-gray-800" />
                <div className="flex-1 h-px bg-gray-100 dark:bg-[#1A1A1A]" />
                <div className="h-3 w-16 rounded bg-gray-200 dark:bg-gray-800" />
              </div>
              <div className="h-12 rounded-md bg-gray-100 dark:bg-gray-800/60" />
              <div className="flex items-center gap-3 mb-2 mt-4">
                <div className="h-3 w-48 rounded bg-gray-200 dark:bg-gray-800" />
                <div className="flex-1 h-px bg-gray-100 dark:bg-[#1A1A1A]" />
                <div className="h-3 w-16 rounded bg-gray-200 dark:bg-gray-800" />
              </div>
              <div className="h-12 rounded-md bg-gray-100 dark:bg-gray-800/60" />
            </div>
          ) : logsError ? (
            <div className="py-12 flex flex-col items-center justify-center text-rose-500 text-xs font-semibold gap-2">
              <AlertCircle className="w-5 h-5" />
              <span>{logsError}</span>
            </div>
          ) : (displayedHistory.length === 0 && !(viewMode === 'week' && groupedHistory.length > 0)) ? (
            <div className="flex flex-col items-center gap-1.5 py-12 text-center">
              <CalendarDays className="w-10 h-10 text-gray-200 dark:text-gray-700" />
              <p className="text-sm font-bold text-gray-700 dark:text-slate-200">
                Wara pa sin record san attendance.
              </p>
              <p className="text-xs text-gray-400 dark:text-slate-500">
                No attendance records yet — records will appear once attendance is logged for you.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {groupedHistory.map((group) => (
                <AttendanceHistoryGroupSection
                  key={group.key}
                  group={group}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  formatDateString={formatDateString}
                  formatTimeString={formatTimeString}
                  studentName={user?.full_name || studentFirstName}
                  schoolYearWeeks={schoolYearWeeks}
                  selectedWeekKey={selectedWeekOption?.weekKey}
                  recordedWeekKeys={recordedWeekKeys}
                  onSelectWeek={(weekKey) => {
                    setSelectedWeekMonday(weekKey);
                    setViewMode('week');
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Export Student QR Code Modal */}
      <ExportStudentQrModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        student={
          user
            ? {
                id: String(user.id),
                name: studentFormattedName,
                first_name: user.first_name,
                last_name: user.last_name,
                middle_name: user.middle_name,
                lrn: user.lrn,
                gradeLevel: user.grade_level,
                section: user.section,
                assignedTutorName: user.assigned_tutor_name,
              }
            : null
        }
      />
    </div>
  );
};

export default StudentQRAttendance;
