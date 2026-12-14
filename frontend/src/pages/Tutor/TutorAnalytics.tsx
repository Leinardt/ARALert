import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { userService } from '../../services/userService';
import { academicService } from '../../services/academicService';
import {
  buildDirectionalSegments,
  computeStudentRiskRows,
  getAttendanceRiskColorHex,
  getAttendanceRiskTextClass,
  getRiskFactorText,
  getScoreRiskColorHex,
  getScoreRiskTextClass,
  type StudentRiskRow,
} from '../../utils/analyticsHelpers';
import { getCompositeFormulaDescription, getRiskRangeDescriptions } from '../../config/academicConfig';
import {
  Search,
  ArrowUpDown,
  Check,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Users,
  Info,
  X,
  Download,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import type { Attendance, Grade, User } from '../../types';
import { getRecentSchoolWeekdays, compareNamesByLastName, formatChartPeriodRange } from '../../utils/studentFormatters';
import {
  type EntryDescriptionType,
  type MilestoneType,
  getScoreDescription,
  getAttendanceDescription,
  getCurrentSemesterMilestone,
  getActiveSystemMilestone,
  getActiveSystemSemester,
  setActiveSystemSemester,
} from '../../utils/sessionDescriptionHelpers';
import { matchesSearch } from '../../utils/searchHelpers';
import { AnimatedCounter } from '../../components/AnimatedCounter';
import { TutorCohortFilter } from '../../components/TutorCohortFilter';
import { ExportAnalyticsReportModal } from '../../components/ExportAnalyticsReportModal';
import { SlidingPeriodToggle } from '../../components/SlidingTabs';
import {
  useTutorCohortFilter,
  isStudentInCohort,
  getTutorClassViewLabel,
  buildTutorClassSections,
  getCachedTutorStudents,
  setCachedTutorStudents,
} from '../../utils/tutorCohortHelpers';

interface ExtendedRiskRow extends StudentRiskRow {
  absentCount: number;
}

export interface TrendPoint {
  dateKey: string;
  label: string;
  value: number;
}

export type TrendFilter = 'day' | 'week' | 'month';
type AnalyticsTab = 'overall' | 'attendance' | 'score';
type RiskScope = 'all' | string;
type OverallSortField = keyof ExtendedRiskRow | 'student' | 'aralLevel';
type AttendanceDetailSortField = 'student' | 'aralLevel' | 'present' | 'absent' | 'attendanceAverage';
type ScoreDetailSortField = 'student' | 'aralLevel' | 'description' | 'passed' | 'failed' | 'scoreAverage';

const aralLevelRank: Record<string, number> = {
  basic: 1,
  plus: 2,
  summer: 3,
  'aral summer': 3,
  intervention: 1,
  enrichment: 2,
  advanced: 3,
};

export interface RiskTrendPoint {
  dateKey: string;
  label: string;
  high: number;
  moderate: number;
  medium?: number;
  low: number;
}

const toLocalDateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const getLogUserId = (log: Attendance | any): string => {
  if (!log) return '';
  if (typeof log.user === 'object' && log.user !== null) {
    return String(log.user.id ?? log.user.pk ?? log.user.user_id ?? '');
  }
  if (typeof log.student === 'object' && log.student !== null) {
    return String(log.student.id ?? log.student.pk ?? log.student.user_id ?? '');
  }
  return String(log.user ?? log.student ?? log.user_id ?? log.student_id ?? '');
};

const getGradeStudentId = (grade: Grade | any): string => {
  if (!grade) return '';
  if (typeof grade.student === 'object' && grade.student !== null) {
    return String(grade.student.id ?? grade.student.pk ?? grade.student.user_id ?? '');
  }
  return String(grade.student ?? grade.student_id ?? grade.user ?? grade.user_id ?? '');
};

const getRecordDate = (rec: any): Date | null => {
  if (!rec) return null;
  const rawDate = rec.date || rec.date_logged || rec.created_at || rec.time_in || '';
  if (!rawDate) return null;
  const dateStr = typeof rawDate === 'string' ? rawDate.slice(0, 10) : '';
  if (!dateStr || dateStr.length < 10) return null;
  const d = new Date(`${dateStr}T00:00:00`);
  return isNaN(d.getTime()) ? null : d;
};

const isAttendedStatus = (status?: string | null): boolean => {
  if (!status) return false;
  const s = String(status).trim().toLowerCase();
  return s === 'present' || s === 'p' || s === 'late';
};

const isAbsentStatus = (status?: string | null): boolean => {
  if (!status) return false;
  const s = String(status).trim().toLowerCase();
  return s === 'absent' || s === 'a';
};

const buildStudentIdSet = (students: User[]): Set<string> => {
  const ids = new Set<string>();
  students.forEach((s) => {
    if (s.id) ids.add(String(s.id));
    if (s.lrn) ids.add(String(s.lrn));
    if ((s as any).user_id) ids.add(String((s as any).user_id));
    if ((s as any).student_id) ids.add(String((s as any).student_id));
  });
  return ids;
};

const isNotTakenGrade = (grade: Grade | any): boolean => {
  return String(grade?.remarks || '').trim().toLowerCase() === 'not taken';
};

const buildTrendPeriods = (
  filter: TrendFilter,
  anchorDate: Date,
  recordedDates: Date[] = [],
  pageOffset: number = 0
): { start: Date; end: Date; label: string; dateKey: string }[] => {
  const startOfAnchor = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate(), 0, 0, 0, 0);
  const formatDate = (date: Date) => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  if (filter === 'day') {
    const count = 10 * (pageOffset + 1);
    const allSchoolDays = getRecentSchoolWeekdays(count, startOfAnchor);
    const schoolDays = allSchoolDays.slice(0, 10);
    const basePeriods = schoolDays.map((d) => {
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
      const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0);
      return { start, end, label: formatDate(start), dateKey: toLocalDateKey(start) };
    });
    if (recordedDates.length === 0) return basePeriods;

    const minStart = basePeriods.length > 0 ? basePeriods[0].start : startOfAnchor;
    const maxEnd = basePeriods.length > 0 ? basePeriods[basePeriods.length - 1].end : new Date(startOfAnchor.getFullYear(), startOfAnchor.getMonth(), startOfAnchor.getDate() + 1, 0, 0, 0, 0);
    const existingKeys = new Set(basePeriods.map((p) => p.dateKey));
    const extraPeriods: { start: Date; end: Date; label: string; dateKey: string }[] = [];

    recordedDates.forEach((rd) => {
      if (rd >= minStart && rd < maxEnd) {
        const start = new Date(rd.getFullYear(), rd.getMonth(), rd.getDate(), 0, 0, 0, 0);
        const dateKey = toLocalDateKey(start);
        if (!existingKeys.has(dateKey)) {
          existingKeys.add(dateKey);
          const end = new Date(rd.getFullYear(), rd.getMonth(), rd.getDate() + 1, 0, 0, 0, 0);
          extraPeriods.push({ start, end, label: formatDate(start), dateKey });
        }
      }
    });

    if (extraPeriods.length > 0) {
      return [...basePeriods, ...extraPeriods].sort((a, b) => a.start.getTime() - b.start.getTime()).slice(-10);
    }
    return basePeriods;
  }

  const periodCount = 6;
  return Array.from({ length: periodCount }, (_, index) => {
    const totalOffset = (periodCount - 1 - index) + pageOffset * periodCount;
    let start: Date;
    let end: Date;
    let label: string;
    if (filter === 'month') {
      start = new Date(startOfAnchor.getFullYear(), startOfAnchor.getMonth() - totalOffset, 1, 0, 0, 0, 0);
      end = new Date(startOfAnchor.getFullYear(), startOfAnchor.getMonth() - totalOffset + 1, 1, 0, 0, 0, 0);
      label = start.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
    } else {
      const dayOfWeek = startOfAnchor.getDay();
      const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const currentWeekMon = new Date(startOfAnchor.getFullYear(), startOfAnchor.getMonth(), startOfAnchor.getDate() + diffToMon, 0, 0, 0, 0);
      start = new Date(currentWeekMon.getFullYear(), currentWeekMon.getMonth(), currentWeekMon.getDate() - totalOffset * 7, 0, 0, 0, 0);
      const fri = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 4, 0, 0, 0, 0);
      end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7, 0, 0, 0, 0);
      label = `${formatDate(start)} – ${formatDate(fri)}`;
    }
    return { start, end, label, dateKey: toLocalDateKey(start) };
  });
};

export const buildTrendPoints = (
  students: User[],
  grades: Grade[],
  attendanceLogs: Attendance[],
  metric: 'attendance' | 'score',
  filter: TrendFilter,
  pageOffset: number = 0
): TrendPoint[] => {
  const studentIds = buildStudentIdSet(students);
  if (studentIds.size === 0) return [];

  const relevantAttendance = metric === 'attendance'
    ? attendanceLogs.filter((log) => studentIds.has(getLogUserId(log)) && getRecordDate(log) !== null)
    : [];
  const relevantGrades = metric === 'score'
    ? grades.filter((grade) => (
        studentIds.has(getGradeStudentId(grade)) &&
        grade.component_type !== 'attendance' &&
        !isNotTakenGrade(grade) &&
        Number(grade.total_score) > 0 &&
        getRecordDate(grade) !== null
      ))
    : [];

  if (metric === 'attendance' && relevantAttendance.length === 0 && pageOffset === 0) return [];
  if (metric === 'score' && relevantGrades.length === 0 && pageOffset === 0) return [];

  const recordedDates = (metric === 'attendance' ? relevantAttendance : relevantGrades)
    .map((rec) => getRecordDate(rec))
    .filter((d): d is Date => d !== null)
    .sort((a, b) => a.getTime() - b.getTime());

  const now = new Date();
  let periods = buildTrendPeriods(filter, now, recordedDates, pageOffset);

  const evaluatePeriods = (periodList: { start: Date; end: Date; label: string; dateKey: string }[]) =>
    periodList.map((period) => {
      if (metric === 'attendance') {
        const records = relevantAttendance.filter((log) => {
          const d = getRecordDate(log);
          return d ? d >= period.start && d < period.end : false;
        });
        if (records.length === 0) return { period, point: null };
        const attended = records.filter((log) => isAttendedStatus(log.status)).length;
        const point: TrendPoint = {
          dateKey: period.dateKey,
          label: period.label,
          value: Math.round((attended / records.length) * 100),
        };
        return { period, point };
      }

      const scoreRecords = relevantGrades.filter((grade) => {
        const d = getRecordDate(grade);
        return d ? d >= period.start && d < period.end : false;
      });
      if (scoreRecords.length === 0) return { period, point: null };
      const average = scoreRecords.reduce((total, grade) => {
        const totalScore = Number(grade.total_score) > 0 ? Number(grade.total_score) : 100;
        return total + (Number(grade.score) / totalScore) * 100;
      }, 0) / scoreRecords.length;
      const point: TrendPoint = {
        dateKey: period.dateKey,
        label: period.label,
        value: Math.round(Math.min(Math.max(average, 0), 100)),
      };
      return { period, point };
    });

  let points = evaluatePeriods(periods);

  if (pageOffset === 0 && points.every(({ point }) => point === null) && recordedDates.length > 0) {
    const latestRecordedDate = recordedDates[recordedDates.length - 1];
    periods = buildTrendPeriods(filter, latestRecordedDate, recordedDates, 0);
    points = evaluatePeriods(periods);
  }

  if (points.every(({ point }) => point === null)) {
    return periods.map((p) => ({
      dateKey: p.dateKey,
      label: p.label,
      value: 0,
    }));
  }

  const firstRecordedPoint = points.find(({ point }) => point !== null)?.point;
  let lastValue = firstRecordedPoint ? firstRecordedPoint.value : (metric === 'attendance' ? 100 : 75);
  return points.map(({ period, point }) => {
    if (point) {
      lastValue = point.value;
      return point;
    }
    return { dateKey: period.dateKey, label: period.label, value: lastValue };
  });
};

export const buildRiskTrendPoints = (
  students: User[],
  grades: Grade[],
  attendanceLogs: Attendance[],
  filter: TrendFilter,
  pageOffset: number = 0
): RiskTrendPoint[] => {
  const studentIds = buildStudentIdSet(students);
  if (studentIds.size === 0) return [];

  const relevantGrades = grades.filter((grade) => (
    studentIds.has(getGradeStudentId(grade)) &&
    grade.component_type !== 'attendance' &&
    !isNotTakenGrade(grade) &&
    getRecordDate(grade) !== null
  ));
  const relevantAttendance = attendanceLogs.filter((log) => (
    studentIds.has(getLogUserId(log)) &&
    getRecordDate(log) !== null
  ));

  if (relevantGrades.length === 0 && relevantAttendance.length === 0) return [];

  const recordedDates = [
    ...relevantGrades.map((g) => getRecordDate(g)),
    ...relevantAttendance.map((a) => getRecordDate(a)),
  ]
    .filter((d): d is Date => d !== null)
    .sort((a, b) => a.getTime() - b.getTime());

  const now = new Date();
  const periods = buildTrendPeriods(filter, now, recordedDates, pageOffset);

  const points = periods.map((period) => {
    const periodGrades = relevantGrades.filter((grade) => {
      const d = getRecordDate(grade);
      return d ? d < period.end : false;
    });
    const periodAttendance = relevantAttendance.filter((log) => {
      const d = getRecordDate(log);
      return d ? d < period.end : false;
    });
    if (periodGrades.length === 0 && periodAttendance.length === 0) return { period, point: null };
    const snapshot = computeStudentRiskRows(students, periodGrades, periodAttendance);
    return {
      period,
      point: {
        dateKey: period.dateKey,
        label: period.label,
        high: snapshot.filter((row) => row.riskTier === 'High').length,
        moderate: snapshot.filter((row) => row.riskTier === 'Moderate' || row.riskTier === 'Medium').length,
        medium: snapshot.filter((row) => row.riskTier === 'Moderate' || row.riskTier === 'Medium').length,
        low: snapshot.filter((row) => row.riskTier === 'Low').length,
      },
    };
  });

  if (points.every(({ point }) => point === null)) {
    return periods.map((p) => ({
      dateKey: p.dateKey,
      label: p.label,
      high: 0,
      moderate: 0,
      medium: 0,
      low: 0,
    }));
  }

  const firstRecordedPoint = points.find(({ point }) => point !== null)?.point;
  if (!firstRecordedPoint) {
    return periods.map((p) => ({
      dateKey: p.dateKey,
      label: p.label,
      high: 0,
      moderate: 0,
      medium: 0,
      low: 0,
    }));
  }
  let lastPoint: RiskTrendPoint | null = null;
  return points.map(({ period, point }) => {
    if (point) {
      lastPoint = point;
      return point;
    }
    if (lastPoint) {
      return {
        dateKey: period.dateKey,
        label: period.label,
        high: lastPoint.high,
        moderate: lastPoint.moderate ?? lastPoint.medium ?? 0,
        medium: lastPoint.medium ?? lastPoint.moderate ?? 0,
        low: lastPoint.low,
      };
    }
    return {
      dateKey: period.dateKey,
      label: period.label,
      high: 0,
      moderate: 0,
      medium: 0,
      low: 0,
    };
  });
};

const formatShortDateRange = (label?: string | null): string => {
  if (!label || typeof label !== 'string') return '';
  const match = label.match(/^([A-Za-z]+)\s+(\d+)\s*[–—\-]\s*([A-Za-z]+)\s+(\d+)$/);
  if (match) {
    const [, m1, d1, m2, d2] = match;
    if (m1.toLowerCase() === m2.toLowerCase()) {
      return `${m1} ${d1}–${d2}`;
    }
    return `${m1} ${d1}–${m2} ${d2}`;
  }
  return label;
};

export const TrendChart: React.FC<{
  data: TrendPoint[];
  color?: string;
  emptyLabel: string;
  valueLabel?: string;
  trendFilter?: TrendFilter;
}> = ({ data, color = 'var(--brand)', emptyLabel, valueLabel = 'Class Average', trendFilter = 'week' }) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 260 });

  useEffect(() => {
    setHoveredIdx(null);
  }, [data, trendFilter]);

  useEffect(() => {
    if (!containerRef.current) return;
    const updateSize = () => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width > 0) {
        const minH = rect.width < 520 ? 196 : 220;
        setDimensions({
          width: Math.round(rect.width),
          height: Math.max(minH, Math.round(rect.height)),
        });
      }
    };

    updateSize();

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0) {
          const minH = width < 520 ? 196 : 220;
          setDimensions({
            width: Math.round(width),
            height: Math.max(minH, Math.round(height)),
          });
        }
      }
    });

    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [data.length]);

  const { width, height } = dimensions;
  const isMobile = width < 520;
  const paddingLeft = isMobile ? 36 : 50;
  const paddingRight = isMobile ? 16 : 44;
  const paddingTop = isMobile ? 16 : 20;
  const paddingBottom = isMobile ? (trendFilter === 'month' ? 24 : 34) : 24;

  const chartW = Math.max(10, width - paddingLeft - paddingRight);
  const chartH = Math.max(10, height - paddingTop - paddingBottom);

  const points = data.map((d, idx) => {
    const val = typeof d.value === 'number' && !isNaN(d.value) ? d.value : 0;
    const x = paddingLeft + (idx * chartW) / (data.length - 1 || 1);
    const y = paddingTop + chartH - (val / 100) * chartH;
    return { x, y, ...d, value: val };
  });

  let pathD = '';
  if (points.length > 0) {
    pathD = `M ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i++) {
      const p0 = points[i - 1];
      const p1 = points[i];
      const cp1x = p0.x + (p1.x - p0.x) / 3;
      const cp1y = p0.y;
      const cp2x = p1.x - (p1.x - p0.x) / 3;
      const cp2y = p1.y;
      pathD += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p1.x} ${p1.y}`;
    }
  }

  const areaD = points.length > 0
    ? `${pathD} L ${points[points.length - 1].x} ${paddingTop + chartH} L ${points[0].x} ${paddingTop + chartH} Z`
    : '';

  const getMobileLabelLines = (label: string): [string, string?] => {
    if (trendFilter === 'week') {
      const parts = label.split(/\s*[–—\-]\s*/);
      if (parts.length === 2) {
        return [parts[0].trim(), `–${parts[1].trim()}`];
      }
      return [label];
    }
    if (trendFilter === 'day') {
      const parts = label.trim().split(/\s+/);
      if (parts.length >= 2) {
        return [parts[0], parts.slice(1).join(' ')];
      }
      return [label];
    }
    if (trendFilter === 'month') {
      const monthWord = label.split(' ')[0] || label;
      return [width < 380 && monthWord.length > 4 ? monthWord.slice(0, 3) : monthWord];
    }
    return [label];
  };

  if (data.length === 0) {
    return (
      <div ref={containerRef} className="flex h-full w-full items-center justify-center px-4 text-center text-xs font-medium text-gray-400 dark:text-slate-500">
        {emptyLabel}
      </div>
    );
  }

  const colorId = color.replace(/[^a-zA-Z0-9]/g, '') || 'brand';
  const gradientId = `trendChartFill_${colorId}`;
  const filterId = `trendChartGlow_${colorId}`;
  const chartAnimationKey = `${colorId}_${data.length}_${trendFilter}_${points.map((p) => p.value).join('-')}`;

  return (
    <div ref={containerRef} className="relative flex-1 w-full h-full min-h-[196px] sm:min-h-[220px] select-none min-w-0 overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full min-h-[196px] sm:min-h-[220px] block"
        role="img"
        aria-label="Trend chart"
      >
        <defs>
          <style>{`
            @keyframes sweepLineClip {
              0% {
                transform: scaleX(0);
              }
              100% {
                transform: scaleX(1);
              }
            }
            @keyframes revealArea {
              0% {
                opacity: 0;
              }
              30% {
                opacity: 0;
              }
              100% {
                opacity: 1;
              }
            }
            @keyframes popMarker {
              0% {
                opacity: 0;
                transform: scale(0);
              }
              70% {
                opacity: 0.95;
                transform: scale(1.3);
              }
              100% {
                opacity: 1;
                transform: scale(1);
              }
            }
            .chart-line-sweep {
              animation: sweepLineClip 1.45s cubic-bezier(0.22, 1, 0.36, 1) both;
            }
            .chart-area-reveal {
              opacity: 0;
              animation: revealArea 1.7s ease-out both;
            }
            .chart-marker-pop {
              transform-box: fill-box;
              transform-origin: center;
              opacity: 0;
              animation: popMarker 0.35s cubic-bezier(0.34, 1.56, 0.64, 1) both;
            }
            @media (prefers-reduced-motion: reduce) {
              .chart-line-sweep,
              .chart-area-reveal,
              .chart-marker-pop {
                animation: none !important;
                opacity: 1 !important;
                transform: none !important;
              }
            }
          `}</style>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
          <filter id={filterId} x="-20%" y="-30%" width="140%" height="160%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {[0, 25, 50, 75, 100].map((val) => {
          const y = paddingTop + chartH - (val / 100) * chartH;
          return (
            <g key={val}>
              <line x1={paddingLeft} y1={y} x2={width - paddingRight} y2={y} stroke="var(--slate-200)" strokeWidth="0.5" strokeDasharray="3 3" opacity="0.6" />
              <text x={paddingLeft - 8} y={y + 3} className="fill-slate-400 font-semibold text-[9px] sm:text-[10px]" textAnchor="end">{val}%</text>
            </g>
          );
        })}

        {/* X-axis date labels */}
        {points.map((p, idx) => {
          const rawFormatted = formatShortDateRange(p.label);
          if (isMobile) {
            const [line1, line2] = getMobileLabelLines(rawFormatted);
            let mobileAnchor: 'start' | 'middle' | 'end' = 'middle';
            let mobileX = p.x;
            if (points.length > 1) {
              if (idx === 0) {
                mobileAnchor = 'start';
                mobileX = Math.max(paddingLeft, p.x);
              } else if (idx === points.length - 1) {
                mobileAnchor = 'end';
                mobileX = Math.min(width - paddingRight, p.x);
              }
            }
            if (line2) {
              return (
                <text
                  key={`label-${idx}`}
                  x={mobileX}
                  y={paddingTop + chartH + 13}
                  className="fill-slate-500 dark:fill-slate-400 font-semibold text-[8.5px] select-none"
                  textAnchor={mobileAnchor}
                >
                  <tspan x={mobileX} dy="0">{line1}</tspan>
                  <tspan x={mobileX} dy="10">{line2}</tspan>
                </text>
              );
            }
            return (
              <text
                key={`label-${idx}`}
                x={mobileX}
                y={height - 6}
                className="fill-slate-500 dark:fill-slate-400 font-semibold text-[9px] select-none"
                textAnchor={mobileAnchor}
                style={{ whiteSpace: 'nowrap' }}
              >
                {line1}
              </text>
            );
          }

          let textAnchor: 'start' | 'middle' | 'end' = 'middle';
          let labelX = p.x;
          if (idx === 0) {
            textAnchor = 'start';
            labelX = Math.max(paddingLeft, p.x - 3);
          } else if (idx === points.length - 1) {
            textAnchor = 'end';
            labelX = Math.min(width - paddingRight, p.x + 3);
          }

          return (
            <text
              key={`label-${idx}`}
              x={labelX}
              y={height - 5}
              className="fill-slate-500 dark:fill-slate-400 font-semibold text-[10px] select-none"
              textAnchor={textAnchor}
              style={{ whiteSpace: 'nowrap' }}
            >
              {p.label}
            </text>
          );
        })}

        {/* Animated Directional Trend Line & Subtle Area */}
        <g key={chartAnimationKey}>
          {(() => {
            const isAttendanceMetric = valueLabel.toLowerCase().includes('attendance');
            const getPointColor = (val: number) =>
              isAttendanceMetric ? getAttendanceRiskColorHex(val) : getScoreRiskColorHex(val);
            const segments = buildDirectionalSegments(
              points.map((p) => ({ x: p.x, y: p.y, value: p.value })),
              paddingTop + chartH
            );
            const clipId = `tutor-trend-clip-${colorId}-${isAttendanceMetric ? 'att' : 'scr'}`;
            return (
              <>
                <clipPath id={clipId}>
                  <rect
                    x={paddingLeft - 12}
                    y={paddingTop - 20}
                    width={chartW + 24}
                    height={chartH + 40}
                    className="chart-line-sweep"
                    style={{ transformOrigin: `${paddingLeft - 12}px 0px` }}
                  />
                </clipPath>
                <g clipPath={`url(#${clipId})`}>
                  {segments.map((seg, segIdx) => (
                    <g key={`trend-seg-${segIdx}`}>
                      <path d={seg.areaD} fill={seg.color} fillOpacity="0.09" className="chart-area-reveal" />
                      <path
                        d={seg.d}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.22"
                        filter={`url(#${filterId})`}
                      />
                      <path
                        d={seg.d}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="2.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  ))}
                </g>

                {/* Data point markers */}
                {points.map((p, idx) => {
                  const markerDelay = points.length > 1
                    ? ((idx / (points.length - 1)) * 1.1).toFixed(2)
                    : '0';
                  const dotColor = getPointColor(p.value);
                  return (
                    <circle
                      key={`data-dot-${idx}`}
                      cx={p.x}
                      cy={p.y}
                      r="3.75"
                      fill={dotColor}
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                      className="chart-marker-pop"
                      style={{ animationDelay: `${markerDelay}s` }}
                    />
                  );
                })}
              </>
            );
          })()}
        </g>

        {/* Hover vertical guide line & dots */}
        {hoveredIdx !== null && points[hoveredIdx] && (() => {
          const isAttendanceMetric = valueLabel.toLowerCase().includes('attendance');
          const hoverColor = isAttendanceMetric
            ? getAttendanceRiskColorHex(points[hoveredIdx].value)
            : getScoreRiskColorHex(points[hoveredIdx].value);
          return (
            <g>
              <line x1={points[hoveredIdx].x} y1={paddingTop} x2={points[hoveredIdx].x} y2={paddingTop + chartH} stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="3 3" opacity="0.75" />
              <circle cx={points[hoveredIdx].x} cy={points[hoveredIdx].y} r="8" fill={hoverColor} opacity="0.22" />
              <circle cx={points[hoveredIdx].x} cy={points[hoveredIdx].y} r="4.5" fill={hoverColor} stroke="#FFFFFF" strokeWidth="1.5" />
            </g>
          );
        })()}

        {/* Hover hit test regions */}
        {points.map((p, idx) => {
          const barW = chartW / (data.length - 1 || 1);
          const xStart = idx === 0 ? paddingLeft : p.x - barW / 2;
          const xEnd = idx === data.length - 1 ? width - paddingRight : p.x + barW / 2;
          return (
            <rect
              key={idx}
              x={xStart}
              y={paddingTop}
              width={xEnd - xStart}
              height={chartH + paddingBottom}
              fill="transparent"
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onTouchStart={() => setHoveredIdx(idx)}
              onClick={() => setHoveredIdx(hoveredIdx === idx ? null : idx)}
            />
          );
        })}
      </svg>

      {/* Floating Tooltip (Guaranteed zero-overflow, matching TutorHome) */}
      {hoveredIdx !== null && points[hoveredIdx] && (() => {
        const p = points[hoveredIdx];
        const isRightHalf = p.x > width * 0.5;
        const maxTooltipWidth = Math.min(230, Math.max(160, width - 24));

        let tooltipStyle: React.CSSProperties;

        if (isMobile) {
          const leftPos = Math.max(10, Math.min(width - maxTooltipWidth - 10, p.x - maxTooltipWidth / 2));
          tooltipStyle = {
            left: `${leftPos}px`,
            top: '8px',
            maxWidth: `${maxTooltipWidth}px`,
          };
        } else if (isRightHalf) {
          tooltipStyle = {
            right: `${Math.max(10, width - p.x + 12)}px`,
            top: '50%',
            transform: 'translateY(-50%)',
            maxWidth: `${maxTooltipWidth}px`,
          };
        } else {
          tooltipStyle = {
            left: `${Math.max(10, p.x + 12)}px`,
            top: '50%',
            transform: 'translateY(-50%)',
            maxWidth: `${maxTooltipWidth}px`,
          };
        }

        return (
          <div
            className="pointer-events-none absolute z-20 w-max rounded-xl border border-slate-200 dark:border-zinc-700/60 bg-white/95 dark:bg-zinc-900/95 p-3 text-left text-[11px] leading-normal text-slate-800 dark:text-white shadow-xl shadow-slate-900/10 dark:shadow-black/60 overflow-hidden backdrop-blur-md"
            style={tooltipStyle}
          >
            <div className="text-[10px] font-extrabold uppercase text-slate-500 dark:text-zinc-400 break-words">{p.label}</div>
            <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
              <span
                className="text-sm font-extrabold"
                style={{
                  color: valueLabel.toLowerCase().includes('attendance')
                    ? getAttendanceRiskColorHex(p.value)
                    : getScoreRiskColorHex(p.value),
                }}
              >
                {p.value}%
              </span>
              <span className="text-[10px] font-medium text-slate-500 dark:text-zinc-400 truncate max-w-[180px]" title={valueLabel}>{valueLabel}</span>
            </div>
          </div>
        );
      })()}
    </div>
  );
};





const DesktopRiskTrendChart: React.FC<{
  data: RiskTrendPoint[];
  total: number;
  isSingleStudent: boolean;
  studentName?: string;
}> = ({ data, total, isSingleStudent, studentName }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(800);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoveredIdx(null);
  }, [data]);

  useEffect(() => {
    if (!containerRef.current) return;
    const updateSize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        if (rect.width > 0) setContainerWidth(Math.round(rect.width));
      }
    };
    updateSize();

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(Math.round(entry.contentRect.width));
        }
      }
    });

    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [data.length]);

  const width = Math.max(300, containerWidth);
  const height = 216;
  const paddingLeft = 48;
  const paddingRight = 48;
  const paddingTop = 16;
  const paddingBottom = 32;
  const chartWidth = Math.max(10, width - paddingLeft - paddingRight);
  const chartHeight = Math.max(10, height - paddingTop - paddingBottom);
  const { maxValue, axisSteps } = useMemo(() => {
    if (isSingleStudent) {
      return { maxValue: 1, axisSteps: [0, 1] };
    }
    const safeTotal = Math.max(1, total);
    // Target ~4 to 6 intervals so Y-axis tick numbers are never cramped
    let step = 5;
    if (safeTotal <= 10) {
      step = 2;
    } else if (safeTotal <= 35) {
      step = 5;
    } else if (safeTotal <= 70) {
      step = 10;
    } else if (safeTotal <= 120) {
      step = safeTotal % 15 === 0 ? 15 : 20;
    } else if (safeTotal <= 250) {
      step = safeTotal % 25 === 0 ? 25 : 50;
    } else if (safeTotal <= 500) {
      step = 50;
    } else {
      const rawStep = safeTotal / 5;
      const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
      const residual = rawStep / magnitude;
      if (residual <= 1.5) step = magnitude;
      else if (residual <= 3) step = 2 * magnitude;
      else if (residual <= 7) step = 5 * magnitude;
      else step = 10 * magnitude;
    }

    const calculatedMax = Math.max(step, Math.ceil(safeTotal / step) * step);
    const steps: number[] = [];
    for (let val = 0; val <= calculatedMax; val += step) {
      steps.push(val);
    }
    return { maxValue: calculatedMax, axisSteps: steps };
  }, [total, isSingleStudent]);
  const series = [
    { key: 'high' as const, color: '#EF4444', label: 'High Risk' },
    { key: 'moderate' as const, color: '#F59E0B', label: 'Moderate Risk' },
    { key: 'low' as const, color: '#22C55E', label: 'Low Risk' },
  ];
  const barWidth = Math.max(14, Math.min(34, (chartWidth / (data.length || 1)) * 0.35));
  const getBarX = (index: number) => {
    if (data.length <= 1) {
      return paddingLeft + chartWidth / 2;
    }
    return paddingLeft + barWidth / 2 + (index * (chartWidth - barWidth)) / (data.length - 1);
  };

  const desktopAnimationKey = `desktop_bars_${data.length}_${isSingleStudent}_${studentName || 'all'}_${data.map((d) => `${d.high}-${d.moderate ?? d.medium ?? 0}-${d.low}`).join('_')}`;

  return (
    <div ref={containerRef} className="relative w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[216px] w-full overflow-visible select-none"
        role="img"
        aria-label="Risk level trend chart"
      >
        <defs>
          <style>{`
            @keyframes growBar {
              0% {
                transform: scaleY(0);
                opacity: 0;
              }
              100% {
                transform: scaleY(1);
                opacity: 1;
              }
            }
            .chart-bar-grow {
              transform-box: view-box;
              transform: scaleY(0);
              opacity: 0;
              animation: growBar 0.65s cubic-bezier(0.16, 1, 0.3, 1) both;
            }
            @media (prefers-reduced-motion: reduce) {
              .chart-bar-grow {
                animation: none !important;
                transform: none !important;
                opacity: 1 !important;
              }
            }
          `}</style>
        </defs>
        {axisSteps.map((value) => {
          const y = paddingTop + chartHeight - (value / maxValue) * chartHeight;
          return (
            <g key={value}>
              <line
                x1={paddingLeft}
                y1={y}
                x2={width - paddingRight}
                y2={y}
                stroke="var(--slate-200)"
                strokeWidth="0.5"
                strokeDasharray="3 3"
                opacity="0.6"
              />
              <text
                x={paddingLeft - 12}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-400 font-semibold text-[10px]"
              >
                {value}
              </text>
            </g>
          );
        })}
        <g key={desktopAnimationKey}>
          {data.map((point, index) => {
            const x = getBarX(index);
            let currentBottom = paddingTop + chartHeight;
            const bars = [...series].reverse().map((item) => {
              const barHeight = (point[item.key] / maxValue) * chartHeight;
              if (barHeight <= 0) return null;
              currentBottom -= barHeight;
              return (
                <rect
                  key={item.key}
                  x={x - barWidth / 2}
                  y={currentBottom}
                  width={barWidth}
                  height={barHeight}
                  fill={item.color}
                  fillOpacity="0.82"
                  stroke="white"
                  strokeWidth="1.25"
                  strokeOpacity="0.8"
                />
              );
            });
            return (
              <g
                key={point.dateKey}
                onMouseEnter={() => setHoveredIdx(index)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <text
                  x={x}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-slate-500 font-semibold text-[10px]"
                >
                  {point.label}
                </text>
                <g
                  className="chart-bar-grow"
                  style={{
                    transformOrigin: `${x}px ${paddingTop + chartHeight}px`,
                    animationDelay: `${(index * 0.06).toFixed(2)}s`,
                  }}
                >
                  {bars}
                </g>
                <rect
                  x={x - barWidth / 2}
                  y={paddingTop}
                  width={barWidth}
                  height={chartHeight}
                  fill="transparent"
                  className="cursor-pointer"
                />
              </g>
            );
          })}
        </g>
        {hoveredIdx !== null && data[hoveredIdx] && (
          <rect
            x={getBarX(hoveredIdx) - barWidth / 2}
            y={paddingTop}
            width={barWidth}
            height={chartHeight}
            fill="none"
            strokeWidth="1.5"
            rx={2}
            className="pointer-events-none stroke-black dark:stroke-white opacity-80"
          />
        )}
      </svg>
      {hoveredIdx !== null && data[hoveredIdx] && (() => {
        const barX = getBarX(hoveredIdx);
        const isRightHalf = barX > width * 0.5;
        const maxTooltipWidth = Math.min(240, Math.max(150, width - 24));

        let tooltipStyle: React.CSSProperties;
        if (isRightHalf) {
          tooltipStyle = {
            right: `${Math.max(10, width - (barX - barWidth / 2) + 14)}px`,
            top: '50%',
            transform: 'translateY(-50%)',
            maxWidth: `${maxTooltipWidth}px`,
          };
        } else {
          tooltipStyle = {
            left: `${Math.max(10, barX + barWidth / 2 + 14)}px`,
            top: '50%',
            transform: 'translateY(-50%)',
            maxWidth: `${maxTooltipWidth}px`,
          };
        }

        return (
          <div
            className="pointer-events-none absolute z-10 w-max rounded-xl border border-slate-200 dark:border-zinc-700/50 bg-white/95 dark:bg-zinc-900/95 p-3 text-left text-[11px] leading-normal text-slate-800 dark:text-white shadow-xl shadow-slate-900/10 dark:shadow-black/60 overflow-hidden backdrop-blur-md"
            style={tooltipStyle}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase text-slate-500 dark:text-zinc-400 break-words">{data[hoveredIdx].label}</span>
              {isSingleStudent && studentName && (
                <span className="text-[9.5px] font-semibold text-slate-500 dark:text-zinc-400 truncate max-w-[140px]" title={studentName}>
                  {studentName}
                </span>
              )}
            </div>
            {series.map((item) => (
              <div key={item.key} className="mt-1 flex items-center justify-between gap-4">
                <span style={{ color: item.color }}>{item.label}</span>
                <span className="font-bold text-slate-800 dark:text-white">{data[hoveredIdx][item.key]}</span>
              </div>
            ))}
          </div>
        );
      })()}
    </div>
  );
};

const MobileRiskTrendChart: React.FC<{
  data: RiskTrendPoint[];
  total: number;
  isSingleStudent: boolean;
  studentName?: string;
  trendFilter: TrendFilter;
}> = ({ data, total, isSingleStudent, studentName, trendFilter }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(320);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const updateSize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        if (rect.width > 0) setContainerWidth(Math.round(rect.width));
      }
    };
    updateSize();

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(Math.round(entry.contentRect.width));
        }
      }
    });

    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  const width = containerWidth;
  const height = 196;
  const paddingLeft = isSingleStudent ? 24 : 32;
  const paddingRight = 16;
  const paddingTop = 14;
  const paddingBottom = trendFilter === 'month' ? 24 : 34;

  const chartWidth = Math.max(10, width - paddingLeft - paddingRight);
  const chartHeight = Math.max(10, height - paddingTop - paddingBottom);

  const { maxValue, axisSteps } = useMemo(() => {
    if (isSingleStudent) {
      return { maxValue: 1, axisSteps: [0, 1] };
    }
    const safeTotal = Math.max(1, total);
    let step = 5;
    if (safeTotal <= 10) {
      step = 2;
    } else if (safeTotal <= 35) {
      step = 5;
    } else if (safeTotal <= 70) {
      step = 10;
    } else if (safeTotal <= 120) {
      step = 20;
    } else if (safeTotal <= 250) {
      step = 50;
    } else {
      step = 100;
    }

    const calculatedMax = Math.max(step, Math.ceil(safeTotal / step) * step);
    const steps: number[] = [];
    for (let val = 0; val <= calculatedMax; val += step) {
      steps.push(val);
    }
    return { maxValue: calculatedMax, axisSteps: steps };
  }, [total, isSingleStudent]);

  const series = [
    { key: 'high' as const, color: '#EF4444', label: 'High Risk' },
    { key: 'moderate' as const, color: '#F59E0B', label: 'Moderate Risk' },
    { key: 'low' as const, color: '#22C55E', label: 'Low Risk' },
  ];

  const barWidth = Math.max(10, Math.min(18, (chartWidth / (data.length || 1)) * 0.42));
  const getBarX = (index: number) =>
    paddingLeft + barWidth / 2 + (index * (chartWidth - barWidth)) / (data.length - 1 || 1);

  const getLabelLines = (label: string): [string, string?] => {
    if (trendFilter === 'week') {
      const parts = label.split(/\s*[–—\-]\s*/);
      if (parts.length === 2) {
        return [parts[0].trim(), `–${parts[1].trim()}`];
      }
      return [label];
    }
    if (trendFilter === 'day') {
      const parts = label.trim().split(/\s+/);
      if (parts.length >= 2) {
        return [parts[0], parts.slice(1).join(' ')];
      }
      return [label];
    }
    if (trendFilter === 'month') {
      const monthWord = label.split(' ')[0] || label;
      return [width < 380 && monthWord.length > 4 ? monthWord.slice(0, 3) : monthWord];
    }
    return [label];
  };

  const mobileAnimationKey = `mobile_bars_${data.length}_${isSingleStudent}_${studentName || 'all'}_${data.map((d) => `${d.high}-${d.moderate ?? d.medium ?? 0}-${d.low}`).join('_')}`;

  return (
    <div ref={containerRef} className="relative select-none w-full max-w-full min-w-0 h-[196px] overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full block"
        role="img"
        aria-label="Risk level trend chart"
      >
        <defs>
          <style>{`
            @keyframes growBar {
              0% {
                transform: scaleY(0);
                opacity: 0;
              }
              100% {
                transform: scaleY(1);
                opacity: 1;
              }
            }
            .chart-bar-grow {
              transform-box: view-box;
              transform: scaleY(0);
              opacity: 0;
              animation: growBar 0.65s cubic-bezier(0.16, 1, 0.3, 1) both;
            }
            @media (prefers-reduced-motion: reduce) {
              .chart-bar-grow {
                animation: none !important;
                transform: none !important;
                opacity: 1 !important;
              }
            }
          `}</style>
        </defs>
        {/* Horizontal Grid lines and Y-axis labels */}
        {axisSteps.map((value) => {
          const y = paddingTop + chartHeight - (value / maxValue) * chartHeight;
          return (
            <g key={value}>
              <line
                x1={paddingLeft}
                y1={y}
                x2={width - paddingRight}
                y2={y}
                stroke="var(--slate-200, #E2E8F0)"
                strokeWidth="0.75"
                strokeDasharray="3 3"
                className="opacity-70 dark:opacity-20"
              />
              <text
                x={paddingLeft - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-400 font-semibold text-[9px]"
              >
                {value}
              </text>
            </g>
          );
        })}

        {/* Bars and X-axis Labels */}
        <g key={mobileAnimationKey}>
          {data.map((point, index) => {
          const x = getBarX(index);
          const [line1, line2] = getLabelLines(point.label);
          let labelAnchor: 'start' | 'middle' | 'end' = 'middle';
          let labelX = x;
          if (data.length > 1) {
            if (index === 0) {
              labelAnchor = 'start';
              labelX = Math.max(paddingLeft, x - barWidth / 2);
            } else if (index === data.length - 1) {
              labelAnchor = 'end';
              labelX = Math.min(width - paddingRight, x + barWidth / 2);
            }
          }

          const highCount = point.high || 0;
          const medCount = point.moderate ?? point.medium ?? 0;
          const lowCount = point.low || 0;
          const pointTotal = isSingleStudent ? 1 : (highCount + medCount + lowCount);

          const lowH = (lowCount / maxValue) * chartHeight;
          const medH = (medCount / maxValue) * chartHeight;
          const highH = (highCount / maxValue) * chartHeight;
          const totalBarH = lowH + medH + highH;

          const segments = [
            { key: 'low', color: '#22C55E', height: lowH, count: lowCount },
            { key: 'moderate', color: '#F59E0B', height: medH, count: medCount },
            { key: 'high', color: '#EF4444', height: highH, count: highCount },
          ];

          let currentY = paddingTop + chartHeight;
          const isHovered = hoveredIdx === index;

          return (
            <g
              key={point.dateKey}
              onMouseEnter={() => setHoveredIdx(index)}
              onMouseLeave={() => setHoveredIdx(null)}
              onTouchStart={(e) => {
                e.preventDefault();
                setHoveredIdx(hoveredIdx === index ? null : index);
              }}
              onClick={() => setHoveredIdx(hoveredIdx === index ? null : index)}
              className="cursor-pointer"
            >
              {/* Stacked Bar segments - Animated as a single unified column */}
              <g
                className="chart-bar-grow"
                style={{
                  transformOrigin: `${x}px ${paddingTop + chartHeight}px`,
                  animationDelay: `${(index * 0.06).toFixed(2)}s`,
                }}
              >
                {segments.map((seg) => {
                  if (seg.height <= 0) return null;
                  currentY -= seg.height;
                  return (
                    <rect
                      key={seg.key}
                      x={x - barWidth / 2}
                      y={currentY}
                      width={barWidth}
                      height={seg.height}
                      fill={seg.color}
                      fillOpacity={isHovered ? 1 : 0.88}
                      stroke="#FFFFFF"
                      strokeWidth="1.2"
                      rx={seg.key === 'high' || ((seg.key === 'moderate' || seg.key === 'medium') && highH === 0) || (seg.key === 'low' && highH === 0 && medH === 0) ? 3 : 0}
                    />
                  );
                })}
              </g>

              {/* Neutral hover outline ring */}
              {isHovered && totalBarH > 0 && (
                <rect
                  x={x - barWidth / 2 - 2}
                  y={paddingTop + chartHeight - totalBarH - 2}
                  width={barWidth + 4}
                  height={totalBarH + 4}
                  fill="none"
                  strokeWidth="1.5"
                  rx={4}
                  className="pointer-events-none stroke-black dark:stroke-white opacity-80"
                />
              )}

              {/* Complete X-Axis Date Labels Under Every Bar */}
              {line2 ? (
                <text
                  x={labelX}
                  y={paddingTop + chartHeight + 13}
                  textAnchor={labelAnchor}
                  className="fill-slate-500 dark:fill-slate-400 select-none font-semibold text-[8.5px]"
                >
                  <tspan x={labelX} dy="0">{line1}</tspan>
                  <tspan x={labelX} dy="10">{line2}</tspan>
                </text>
              ) : (
                <text
                  x={labelX}
                  y={height - 6}
                  textAnchor={labelAnchor}
                  className="fill-slate-500 dark:fill-slate-400 select-none font-semibold text-[9px]"
                  style={{ whiteSpace: 'nowrap' }}
                >
                  {line1}
                </text>
              )}

              {/* Touch hit region */}
              <rect
                x={x - Math.max(barWidth, chartWidth / (data.length || 1)) / 2}
                y={paddingTop}
                width={Math.max(barWidth, chartWidth / (data.length || 1))}
                height={chartHeight + paddingBottom}
                fill="transparent"
              />
            </g>
          );
        })}
        </g>
      </svg>

      {/* Floating Mobile Tooltip matching StudentAnalytics */}
      {hoveredIdx !== null && data[hoveredIdx] && (() => {
        const p = data[hoveredIdx];
        const barX = getBarX(hoveredIdx);
        const maxTooltipWidth = Math.min(210, Math.max(150, width - 20));
        const leftPos = Math.max(8, Math.min(width - maxTooltipWidth - 8, barX - maxTooltipWidth / 2));

        const highCount = p.high || 0;
        const medCount = p.moderate ?? p.medium ?? 0;
        const lowCount = p.low || 0;
        const pointTotal = isSingleStudent ? 1 : (highCount + medCount + lowCount);

        return (
          <div
            className="pointer-events-none absolute z-20 w-max rounded-xl border border-slate-200 dark:border-zinc-700/60 bg-white/95 dark:bg-zinc-900/95 p-2.5 text-left text-[11px] leading-normal text-slate-800 dark:text-white shadow-xl dark:shadow-2xl shadow-slate-900/10 dark:shadow-black/60 backdrop-blur-sm"
            style={{
              left: `${leftPos}px`,
              top: '8px',
              maxWidth: `${maxTooltipWidth}px`,
            }}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-700/80 pb-1 mb-1.5">
              <span className="text-[10px] font-bold uppercase text-slate-700 dark:text-zinc-200">{p.label}</span>
              {isSingleStudent && studentName && (
                <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400 truncate max-w-[100px]" title={studentName}>
                  {studentName}
                </span>
              )}
            </div>

            <div className="space-y-1">
              {series.map((item) => {
                const count = p[item.key] || 0;
                const pct = pointTotal > 0 ? Math.round((count / pointTotal) * 100) : 0;
                return (
                  <div key={item.key} className="flex items-center justify-between gap-4 text-[11px] font-medium">
                    <span className="flex items-center gap-1.5" style={{ color: item.color }}>
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                      {item.label}
                    </span>
                    <span className="font-bold text-slate-800 dark:text-white">
                      {isSingleStudent ? (count > 0 ? 'Active' : 'No') : `${count} (${pct}%)`}
                    </span>
                  </div>
                );
              })}
            </div>

            {!isSingleStudent && (
              <div className="mt-1.5 pt-1 border-t border-slate-100 dark:border-zinc-700/80 flex items-center justify-between text-[10px] text-slate-500 dark:text-zinc-400 font-semibold">
                <span>Total evaluated</span>
                <span className="text-slate-800 dark:text-white">{pointTotal} students</span>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
};

export const RiskTrendChart: React.FC<{
  data: RiskTrendPoint[];
  total: number;
  isSingleStudent: boolean;
  studentName?: string;
  emptyLabel?: string;
  trendFilter?: TrendFilter;
}> = ({ data, total, isSingleStudent, studentName, emptyLabel = 'No recorded performance data', trendFilter = 'week' }) => {
  if (data.length === 0) {
    return (
      <div className="flex h-52 items-center justify-center text-xs font-medium text-gray-400 dark:text-slate-500">
        {emptyLabel}
      </div>
    );
  }

  return (
    <>
      {/* ── DESKTOP VIEW (Preserves original desktop layout exactly) ── */}
      <div className="hidden sm:block">
        <DesktopRiskTrendChart
          data={data}
          total={total}
          isSingleStudent={isSingleStudent}
          studentName={studentName}
        />
      </div>

      {/* ── MOBILE VIEW (Phone-specific responsive layout, readable labels, no clipping) ── */}
      <div className="block sm:hidden">
        <MobileRiskTrendChart
          data={data}
          total={total}
          isSingleStudent={isSingleStudent}
          studentName={studentName}
          trendFilter={trendFilter}
        />
      </div>
    </>
  );
};

const getTierCls = (tier: string) => {
  switch (tier) {
    case 'Low': return 'badge-risk-low';
    case 'Moderate':
    case 'Medium': return 'badge-risk-moderate';
    default: return 'badge-risk-high';
  }
};

export const getCompositeScoreCls = (tier: string) => {
  if (tier === 'High') return 'text-risk-high font-mono font-bold';
  if (tier === 'Moderate' || tier === 'Medium') return 'text-risk-moderate font-mono font-bold';
  return 'text-risk-low font-mono font-bold';
};

export const getAttendanceRateCls = (rate: number) => `${getAttendanceRiskTextClass(rate)} font-mono font-bold`;

export const getScoreAvgCls = (score: number) => `${getScoreRiskTextClass(score)} font-mono font-bold`;

const riskTierOrder: Record<string, number> = { High: 0, Moderate: 1, Medium: 1, Low: 2 };

/** Always format table percentages with 2 fixed decimal places so decimals align vertically */
const smartPct = (n: number): string => (Number.isFinite(n) ? n.toFixed(2) : '0.00');

const RiskRangeInfo: React.FC<{ range: string }> = ({ range }) => (
  <span className="group relative inline-flex">
    <button
      type="button"
      aria-label={`Show ${range} risk range`}
      className="cursor-pointer inline-flex h-5 w-5 items-center justify-center rounded-full text-gray-400 opacity-80 transition hover:bg-black/5 hover:text-gray-600 hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/30"
    >
      <Info className="h-3.5 w-3.5" />
    </button>
    <span className="pointer-events-none absolute right-full top-1/2 z-20 mr-2 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-white shadow-lg group-hover:block group-focus-within:block">
      {range}
    </span>
  </span>
);

const RiskCalculationInfo: React.FC = () => (
  <span className="group relative inline-flex items-center gap-2 rounded-full transition hover:bg-gray-100 hover:text-gray-700">
    <button
      type="button"
      aria-label="Show how risk is calculated"
      className="cursor-pointer text-[11px] font-bold uppercase tracking-wider text-gray-500 outline-none"
    >
      HOW RISK LEVEL IS CALCULATED
    </button>
    <button
      type="button"
      aria-label="Show how risk is calculated"
      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-gray-500 opacity-70 transition hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/30"
    >
      <Info className="h-3.5 w-3.5" />
    </button>
    <span className="pointer-events-none absolute left-0 top-full mt-2 sm:left-full sm:top-1/2 sm:mt-0 sm:ml-2 z-20 hidden w-72 sm:w-80 max-w-[calc(100vw-2rem)] sm:-translate-y-1/2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-2.5 sm:px-3 sm:py-2 text-left text-xs font-semibold leading-relaxed text-slate-800 dark:text-white shadow-lg group-hover:block group-focus-within:block">
      {getCompositeFormulaDescription()}
    </span>
  </span>
);

const getStudentDisplayName = (student?: User | null): string => {
  if (!student) return 'Student';
  const composed = `${student.first_name || ''} ${student.last_name || ''}`.trim();
  return student.full_name || composed || student.username || 'Student';
};

const StudentRiskFilter: React.FC<{ rows: ExtendedRiskRow[]; value: RiskScope; onChange: (value: RiskScope) => void }> = ({ rows, value, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuAlign, setMenuAlign] = useState<'left' | 'right'>('left');
  const filterRef = useRef<HTMLDivElement>(null);
  const selectedRow = rows.find((row) => String(row.student.id) === value);
  const selectedLabel = value === 'all' ? 'ALL STUDENTS' : (selectedRow ? getStudentDisplayName(selectedRow.student) : 'ALL STUDENTS');

  const sortedRows = useMemo(() => {
    return [...rows].sort((a, b) => {
      const nameA = getStudentDisplayName(a.student).toLowerCase();
      const nameB = getStudentDisplayName(b.student).toLowerCase();
      return nameA.localeCompare(nameB);
    });
  }, [rows]);

  const handleToggle = () => {
    if (!isOpen && filterRef.current) {
      const rect = filterRef.current.getBoundingClientRect();
      const screenW = window.innerWidth || document.documentElement.clientWidth;
      if (rect.left + 210 > screenW - 16) {
        setMenuAlign('right');
      } else {
        setMenuAlign('left');
      }
    }
    setIsOpen((open) => !open);
  };

  useEffect(() => {
    const closeMenu = (event: MouseEvent | TouchEvent) => {
      if (filterRef.current && !filterRef.current.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', closeMenu);
    document.addEventListener('touchstart', closeMenu);
    return () => {
      document.removeEventListener('mousedown', closeMenu);
      document.removeEventListener('touchstart', closeMenu);
    };
  }, []);

  return (
    <div ref={filterRef} className={`relative ${isOpen ? 'z-20' : 'z-0'}`}>
      <button
        type="button"
        aria-label="Filter chart by student"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={handleToggle}
        className="flex h-8 sm:h-9 min-w-[130px] max-w-[180px] sm:min-w-40 items-center justify-between gap-1.5 sm:gap-3 rounded-xl border border-gray-200 bg-gray-50 px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold tracking-normal text-gray-700 transition hover:border-gray-300 hover:bg-white focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20 cursor-pointer shrink-0"
        style={{ fontFamily: 'var(--font-body)' }}
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {isOpen && (
        <div className={`absolute ${menuAlign === 'right' ? 'right-0' : 'left-0'} top-full z-50 mt-2 min-w-[200px] max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white shadow-xl overflow-hidden`}>
          <div className="max-h-60 overflow-y-auto dropdown-scroll p-1.5" role="listbox" aria-label="Students">
            <button type="button" role="option" aria-selected={value === 'all'} onClick={() => { onChange('all'); setIsOpen(false); }} className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold transition hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer ${value === 'all' ? 'bg-emerald-50 text-emerald-700' : 'text-gray-700'}`} style={{ fontFamily: 'var(--font-body)' }}>
              ALL STUDENTS
            </button>
            {sortedRows.map((row) => {
              const studentValue = String(row.student.id);
              const isSelected = value === studentValue;
              const displayName = getStudentDisplayName(row.student);
              return (
                <button key={studentValue} type="button" role="option" aria-selected={isSelected} onClick={() => { onChange(studentValue); setIsOpen(false); }} className={`block w-full truncate rounded-lg px-3 py-2 text-left text-xs font-semibold transition hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer ${isSelected ? 'bg-emerald-50 text-emerald-700' : 'text-gray-700'}`} style={{ fontFamily: 'var(--font-body)' }}>
                  {displayName}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

const getAralBadge = (level?: string | null) => {
  const full = level ? level.toUpperCase() : 'BASIC';
  const short = full.includes('SUMMER')
    ? 'SMR'
    : full.includes('PLUS')
      ? 'PLS'
      : full.includes('BASIC')
        ? 'BSC'
        : full;
  return (
    <span
      title={full}
      className="text-[10px] xl:text-[10.5px] font-bold text-gray-800 dark:text-slate-200 uppercase tracking-wide whitespace-nowrap"
    >
      {short}
    </span>
  );
};

export const TutorAnalytics: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const performanceDetailsRef = useRef<HTMLDivElement>(null);
  const hasScrolledToHashRef = useRef(false);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeAnalyticsTab, setActiveAnalyticsTab] = useState<AnalyticsTab>(() => {
    const requestedTab = new URLSearchParams(window.location.search).get('tab');
    return requestedTab === 'overall' || requestedTab === 'attendance' || requestedTab === 'score' ? requestedTab : 'overall';
  });

  useEffect(() => {
    const requestedTab = new URLSearchParams(location.search).get('tab');
    const nextTab: AnalyticsTab =
      requestedTab === 'attendance' || requestedTab === 'score' ? requestedTab : 'overall';
    setActiveAnalyticsTab(nextTab);
  }, [location.search]);

  useEffect(() => {
    if (location.hash !== '#student-performance-details') {
      hasScrolledToHashRef.current = false;
      return;
    }
    if (activeAnalyticsTab !== 'overall') {
      setActiveAnalyticsTab('overall');
      return;
    }
    if (!isLoading && !hasScrolledToHashRef.current && performanceDetailsRef.current) {
      hasScrolledToHashRef.current = true;
      requestAnimationFrame(() => {
        performanceDetailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [location.hash, isLoading, activeAnalyticsTab]);
  const [attendanceFilter, setAttendanceFilter] = useState<TrendFilter>('week');
  const [scoreFilter, setScoreFilter] = useState<TrendFilter>('week');
  const [riskScope, setRiskScope] = useState<RiskScope>('all');
  const [attendanceScope, setAttendanceScope] = useState<RiskScope>('all');
  const [scoreScope, setScoreScope] = useState<RiskScope>('all');
  const [riskTrendFilter, setRiskTrendFilter] = useState<TrendFilter>('week');
  const [riskTrendPage, setRiskTrendPage] = useState<number>(0);
  const [attendanceTrendPage, setAttendanceTrendPage] = useState<number>(0);
  const [scoreTrendPage, setScoreTrendPage] = useState<number>(0);
  const [attendanceSearch, setAttendanceSearch] = useState('');
  const [scoreSearch, setScoreSearch] = useState('');
  const [scoreDescFilter, setScoreDescFilter] = useState<'all' | 'Intervention Activity' | 'milestone'>('all');
  const [sortField, setSortField] = useState<OverallSortField | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [attendanceSortField, setAttendanceSortField] = useState<AttendanceDetailSortField | null>(null);
  const [attendanceSortAsc, setAttendanceSortAsc] = useState(true);
  const [scoreSortField, setScoreSortField] = useState<ScoreDetailSortField | null>(null);
  const [scoreSortAsc, setScoreSortAsc] = useState(true);

  const [activeSystemSem, setActiveSystemSem] = useState(() => getActiveSystemSemester());

  useEffect(() => {
    academicService.getCurrentSchoolYear().then((sy) => {
      if (sy && sy.current_semester) {
        setActiveSystemSemester(sy.current_semester as any);
        setActiveSystemSem(sy.current_semester as any);
      }
    }).catch(() => {});

    const handleSemChange = (e: any) => {
      const newSem = e?.detail?.semester || getActiveSystemSemester();
      setActiveSystemSem(newSem);
    };

    window.addEventListener('system_semester_changed', handleSemChange);
    return () => window.removeEventListener('system_semester_changed', handleSemChange);
  }, []);

  const assignedMilestone = useMemo<MilestoneType>(() => {
    return getActiveSystemMilestone();
  }, [activeSystemSem]);



  const [allStudents, setAllStudents] = useState<User[]>(() => getCachedTutorStudents(user?.id));
  const [rawGrades, setRawGrades] = useState<Grade[]>([]);
  const [rawAttendanceLogs, setRawAttendanceLogs] = useState<Attendance[]>([]);
  const [showExportAnalyticsModal, setShowExportAnalyticsModal] = useState(false);

  // Inline custom risk level remark editor state (displayed alongside automated remarks)
  const [editingRemarkStudentId, setEditingRemarkStudentId] = useState<string | null>(null);
  const [remarkDraft, setRemarkDraft] = useState<string>('');
  const [isSavingRemark, setIsSavingRemark] = useState<boolean>(false);
  const [remarkError, setRemarkError] = useState<string | null>(null);

  const startEditingRemark = (student: User) => {
    setEditingRemarkStudentId(String(student.id));
    setRemarkDraft(student.custom_risk_remark || '');
    setRemarkError(null);
  };

  const cancelEditingRemark = () => {
    setEditingRemarkStudentId(null);
    setRemarkDraft('');
    setRemarkError(null);
  };

  const handleSaveCustomRemark = async (studentId: string, overrideValue?: string) => {
    const valueToSave = (overrideValue !== undefined ? overrideValue : remarkDraft).trim();
    setIsSavingRemark(true);
    setRemarkError(null);
    try {
      const res = await userService.updateCustomRiskRemark(studentId, valueToSave, user?.id ? String(user.id) : undefined);
      setAllStudents((prev) => {
        const next = prev.map((s) =>
          String(s.id) === String(studentId)
            ? { ...s, custom_risk_remark: res.custom_risk_remark }
            : s
        );
        if (user?.id) {
          setCachedTutorStudents(String(user.id), next);
        }
        return next;
      });
      setEditingRemarkStudentId(null);
      setRemarkDraft('');
    } catch (err: any) {
      const apiMsg =
        err?.response?.data?.custom_risk_remark?.[0] ||
        err?.response?.data?.detail ||
        'Failed to save custom remark. Please try again.';
      setRemarkError(apiMsg);
    } finally {
      setIsSavingRemark(false);
    }
  };

  const renderCustomRemarkBlock = (student: User, compact = false) => {
    const studentId = String(student.id);
    const isEditing = editingRemarkStudentId === studentId;
    const savedRemark = (student.custom_risk_remark || '').trim();

    if (isEditing) {
      return (
        <div className="mt-1.5 space-y-1.5 rounded border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/25 p-2 min-w-[210px]">
          <textarea
            value={remarkDraft}
            onChange={(e) => setRemarkDraft(e.target.value)}
            maxLength={300}
            rows={2}
            disabled={isSavingRemark}
            placeholder="Write a custom tutor remark (shown alongside automated remarks)..."
            className="w-full rounded border border-gray-300 dark:border-zinc-700 bg-white dark:bg-[#111111] px-2 py-1 text-[11px] text-gray-800 dark:text-slate-100 placeholder:text-gray-400 focus:border-[var(--brand)] focus:outline-none focus:ring-1 focus:ring-[var(--brand)] resize-none"
          />
          {remarkError && (
            <p className="text-[10px] font-medium text-rose-600 dark:text-rose-400">{remarkError}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-[10px] text-gray-400 dark:text-slate-500 tabular-nums">
              {remarkDraft.trim().length}/300
            </span>
            <div className="flex items-center gap-1.5">
              {savedRemark && (
                <button
                  type="button"
                  disabled={isSavingRemark}
                  onClick={() => handleSaveCustomRemark(studentId, '')}
                  className="rounded border border-rose-200 dark:border-rose-900/50 bg-white dark:bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                disabled={isSavingRemark}
                onClick={cancelEditingRemark}
                className="rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingRemark}
                onClick={() => handleSaveCustomRemark(studentId)}
                className="rounded bg-[var(--brand)] px-2.5 py-0.5 text-[10px] font-semibold text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {isSavingRemark ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (savedRemark) {
      return (
        <div className={`mt-1.5 rounded bg-blue-50/90 dark:bg-blue-950/35 px-2.5 py-1.5 border border-blue-200 dark:border-blue-900/50 text-blue-900 dark:text-blue-200 leading-snug ${compact ? 'text-[10px]' : 'text-[10.5px]'}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold uppercase tracking-wide text-[9.5px] whitespace-nowrap">Tutor Remark:</span>
            <button
              type="button"
              onClick={() => startEditingRemark(student)}
              className="shrink-0 whitespace-nowrap text-[10px] font-semibold text-blue-700 dark:text-blue-300 hover:underline cursor-pointer"
            >
              Edit
            </button>
          </div>
          <div className="mt-0.5 break-words">{savedRemark}</div>
        </div>
      );
    }

    return (
      <div className="mt-1">
        <button
          type="button"
          onClick={() => startEditingRemark(student)}
          className="text-[10px] font-semibold text-gray-500 dark:text-slate-400 hover:text-[var(--brand)] dark:hover:text-blue-400 hover:underline cursor-pointer"
        >
          + Add Custom Remark
        </button>
      </div>
    );
  };

  const {
    selectedAralLevel,
    setSelectedAralLevel,
    selectedSubject,
    setSelectedSubject,
    selectedCohort,
    setSelectedCohort,
    setSelectedCohortFilter,
  } = useTutorCohortFilter(user, { allowAll: true, defaultToAll: true });

  const classSections = useMemo(() => {
    return buildTutorClassSections(user, allStudents);
  }, [user, allStudents]);

  const matchedClass = useMemo(() => {
    const isAllAral = !selectedAralLevel || selectedAralLevel.toLowerCase() === 'all';
    const isAllSubject = !selectedSubject || selectedSubject.toLowerCase() === 'all';
    const isAllCohort =
      !selectedCohort ||
      selectedCohort.toLowerCase() === 'all' ||
      selectedCohort.toUpperCase() === 'ALL - ALL';

    if (isAllAral && isAllSubject && isAllCohort) {
      return null;
    }

    const directMatch = classSections.find((c) => {
      const matchAral = isAllAral || c.aralLevel.toLowerCase() === selectedAralLevel.toLowerCase();
      const matchSubj = isAllSubject || c.subject.toLowerCase() === selectedSubject.toLowerCase();
      const matchCohort = isAllCohort || c.cohort.toUpperCase() === selectedCohort.toUpperCase();
      return matchAral && matchSubj && matchCohort;
    });
    if (directMatch) return directMatch;

    if (!isAllCohort) {
      return classSections.find((c) => c.cohort.toUpperCase() === selectedCohort.toUpperCase()) || null;
    }

    return null;
  }, [classSections, selectedAralLevel, selectedSubject, selectedCohort]);

  const filteredStudents = useMemo(() => {
    const isAllAral = !selectedAralLevel || selectedAralLevel.toLowerCase() === 'all';
    const isAllSubject = !selectedSubject || selectedSubject.toLowerCase() === 'all';
    const isAllCohort =
      !selectedCohort ||
      selectedCohort.toLowerCase() === 'all' ||
      selectedCohort.toUpperCase() === 'ALL - ALL';

    if (isAllAral && isAllSubject && isAllCohort) {
      return allStudents;
    }

    if (matchedClass && allStudents.length > 0) {
      return matchedClass.students;
    }

    return allStudents.filter((s) =>
      isStudentInCohort(s, {
        aral_level: selectedAralLevel,
        subject: selectedSubject,
        cohort: selectedCohort,
      })
    );
  }, [allStudents, matchedClass, selectedAralLevel, selectedSubject, selectedCohort]);

  const studentIds = useMemo(() => {
    return buildStudentIdSet(filteredStudents);
  }, [filteredStudents]);

  const attendanceLogs = useMemo(() => {
    return rawAttendanceLogs.filter((a: Attendance) => {
      const uid = String(getLogUserId(a));
      return studentIds.has(uid);
    });
  }, [rawAttendanceLogs, studentIds]);

  const grades = useMemo(() => {
    return rawGrades.filter((g: Grade) => {
      const sid = getGradeStudentId(g);
      return studentIds.has(sid);
    });
  }, [rawGrades, studentIds]);

  const rows = useMemo<ExtendedRiskRow[]>(() => {
    const scoredGrades = grades.filter((g) => g.component_type !== 'attendance' && !isNotTakenGrade(g));
    const baseRows = computeStudentRiskRows(filteredStudents, scoredGrades, attendanceLogs);
    return baseRows.map((row) => {
      const rowStudentIds = buildStudentIdSet([row.student]);
      const studentAtt = attendanceLogs.filter((a: Attendance) => rowStudentIds.has(getLogUserId(a)));
      return { ...row, absentCount: studentAtt.filter((a: Attendance) => isAbsentStatus(a.status)).length };
    });
  }, [filteredStudents, grades, attendanceLogs]);

  const riskCounts = useMemo(() => {
    return rows.reduce(
      (acc, row) => {
        if (row.riskTier === 'High') acc.high += 1;
        else if (row.riskTier === 'Moderate' || row.riskTier === 'Medium') acc.moderate += 1;
        else acc.low += 1;
        return acc;
      },
      { high: 0, moderate: 0, low: 0 }
    );
  }, [rows]);

  const fetchAnalytics = async () => {
    if (!user) return;
    setIsLoading(true);
    setError(null);
    try {
      const [studentsResponse, gradesData, attendanceLogsData] = await Promise.all([
        userService.getAllUsers({ role: 'student', assigned_tutor: user.id }),
        academicService.getGrades(),
        academicService.getAttendanceHistory({ role: 'student' }),
      ]);
      const students = Array.isArray(studentsResponse) ? studentsResponse : [];
      const safeAttendance = Array.isArray(attendanceLogsData) ? attendanceLogsData : [];
      const safeGrades = Array.isArray(gradesData) ? gradesData : [];

      setAllStudents(students);
      setRawGrades(safeGrades);
      setRawAttendanceLogs(safeAttendance);
    } catch (err: any) {
      console.error(err);
      setError(err?.response?.data?.detail || 'Failed to load analytics data.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setRiskScope('all');
    setAttendanceScope('all');
    setScoreScope('all');
  }, [selectedAralLevel, selectedSubject, selectedCohort]);

  useEffect(() => {
    if (riskScope !== 'all' && !filteredStudents.some((s) => String(s.id) === riskScope)) {
      setRiskScope('all');
    }
    if (attendanceScope !== 'all' && !filteredStudents.some((s) => String(s.id) === attendanceScope)) {
      setAttendanceScope('all');
    }
    if (scoreScope !== 'all' && !filteredStudents.some((s) => String(s.id) === scoreScope)) {
      setScoreScope('all');
    }
  }, [filteredStudents, riskScope, attendanceScope, scoreScope]);

  useEffect(() => { fetchAnalytics(); }, [user]);

  const handleSort = (field: OverallSortField) => {
    if (sortField === field) setSortAsc(!sortAsc);
    else { setSortField(field); setSortAsc(true); }
  };

  const hasMultipleOverallAralLevels = useMemo(() => {
    const distinct = new Set(rows.map((r) => (r.student.aral_level || '').trim().toLowerCase()).filter(Boolean));
    return distinct.size > 1;
  }, [rows]);

  const filteredAndSortedRows = useMemo(() => {
    return rows
      .filter((r) => {
        return matchesSearch(search, r.student.full_name, r.student.first_name, r.student.last_name, r.student.lrn);
      })
      .sort((a, b) => {
        if (sortField === null || sortField === 'riskTier') {
          const riskComparison = riskTierOrder[a.riskTier] - riskTierOrder[b.riskTier];
          return sortField === null || sortAsc ? riskComparison : -riskComparison;
        }
        if (sortField === 'student') {
          const cmp = compareNamesByLastName(a.student, b.student);
          return sortAsc ? cmp : -cmp;
        }
        if (sortField === 'aralLevel') {
          const valA = (a.student.aral_level || '').toLowerCase();
          const valB = (b.student.aral_level || '').toLowerCase();
          const rankA = aralLevelRank[valA] ?? 0;
          const rankB = aralLevelRank[valB] ?? 0;
          if (rankA !== rankB) return sortAsc ? rankA - rankB : rankB - rankA;
          return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }
        let valA: any = a[sortField as keyof ExtendedRiskRow];
        let valB: any = b[sortField as keyof ExtendedRiskRow];
        if (typeof valA === 'string') return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
        return sortAsc ? Number(valA) - Number(valB) : Number(valB) - Number(valA);
      });
  }, [rows, search, sortField, sortAsc]);

  const attendanceScopedRows = useMemo(() => (
    attendanceScope === 'all' ? rows : rows.filter((row) => String(row.student.id) === attendanceScope)
  ), [rows, attendanceScope]);
  const scoreScopedRows = useMemo(() => (
    scoreScope === 'all' ? rows : rows.filter((row) => String(row.student.id) === scoreScope)
  ), [rows, scoreScope]);
  const attendanceTrend = useMemo(() => buildTrendPoints(
    attendanceScopedRows.map((row) => row.student),
    grades,
    attendanceLogs,
    'attendance',
    attendanceFilter,
    attendanceTrendPage
  ), [attendanceScopedRows, grades, attendanceLogs, attendanceFilter, attendanceTrendPage]);
  const scoreTrend = useMemo(() => buildTrendPoints(
    scoreScopedRows.map((row) => row.student),
    grades,
    attendanceLogs,
    'score',
    scoreFilter,
    scoreTrendPage
  ), [scoreScopedRows, grades, attendanceLogs, scoreFilter, scoreTrendPage]);
  const riskScopedRows = useMemo(() => (
    riskScope === 'all' ? rows : rows.filter((row) => String(row.student.id) === riskScope)
  ), [rows, riskScope]);
  const highRiskRows = useMemo(() => rows.filter((row) => row.riskTier === 'High'), [rows]);
  const selectedRiskStudent = useMemo(() => (
    riskScope === 'all' ? null : rows.find((row) => String(row.student.id) === riskScope)?.student || null
  ), [rows, riskScope]);
  const selectedAttendanceStudent = useMemo(() => (
    attendanceScope === 'all' ? null : rows.find((row) => String(row.student.id) === attendanceScope)?.student || null
  ), [rows, attendanceScope]);
  const selectedScoreStudent = useMemo(() => (
    scoreScope === 'all' ? null : rows.find((row) => String(row.student.id) === scoreScope)?.student || null
  ), [rows, scoreScope]);

  const classViewLabel = useMemo(() => {
    if (matchedClass) {
      return matchedClass.label;
    }
    return getTutorClassViewLabel({
      user,
      selectedAralLevel,
      selectedSubject,
      selectedCohort,
    });
  }, [matchedClass, user, selectedAralLevel, selectedSubject, selectedCohort]);

  const riskLevelTrendTitle = useMemo(() => {
    if (!classViewLabel) {
      return 'RISK LEVEL TREND CHART';
    }
    return `${classViewLabel}'S RISK LEVEL TREND CHART`;
  }, [classViewLabel]);

  const attendanceTrendTitle = useMemo(() => {
    if (!classViewLabel) {
      return 'STUDENTS ATTENDANCE RATE TREND CHART';
    }
    return `${classViewLabel}'S ATTENDANCE RATE TREND CHART`;
  }, [classViewLabel]);

  const scoreTrendTitle = useMemo(() => {
    if (!classViewLabel) {
      return 'STUDENTS AVERAGE SCORE RATE TREND CHART';
    }
    return `${classViewLabel}'S AVERAGE SCORE RATE TREND CHART`;
  }, [classViewLabel]);
  const riskTrend = useMemo(() => buildRiskTrendPoints(
    riskScopedRows.map((row) => row.student),
    grades,
    attendanceLogs,
    riskTrendFilter,
    riskTrendPage
  ), [riskScopedRows, grades, attendanceLogs, riskTrendFilter, riskTrendPage]);
  const attendanceSummary = useMemo(() => {
    const todayStr = toLocalDateKey(new Date());
    const todayLogs = attendanceLogs.filter((log) => {
      const d = getRecordDate(log);
      return d ? toLocalDateKey(d) === todayStr : false;
    });
    return {
      present: todayLogs.filter((log) => isAttendedStatus(log.status)).length,
      absent: todayLogs.filter((log) => isAbsentStatus(log.status)).length,
    };
  }, [attendanceLogs]);

  const avgAttendance = useMemo(() => {
    if (rows.length === 0) return 0;
    return Math.round((rows.reduce((acc, r) => acc + r.attendanceRate, 0) / rows.length) * 100) / 100;
  }, [rows]);

  const scoreSummary = useMemo(() => {
    const todayStr = toLocalDateKey(new Date());
    const scoreRecords = grades.filter((grade) => {
      if (grade.component_type === 'attendance' || isNotTakenGrade(grade)) return false;
      const d = getRecordDate(grade);
      return d ? toLocalDateKey(d) === todayStr : false;
    });
    return {
      passed: scoreRecords.filter((grade) => Number(grade.total_score) > 0 && (Number(grade.score) / Number(grade.total_score)) >= 0.7).length,
      failed: scoreRecords.filter((grade) => Number(grade.total_score) > 0 && (Number(grade.score) / Number(grade.total_score)) < 0.7).length,
    };
  }, [grades]);

  const avgScore = useMemo(() => {
    if (rows.length === 0) return 0;
    return Math.round((rows.reduce((acc, r) => acc + r.scoreAvg, 0) / rows.length) * 100) / 100;
  }, [rows]);
  const attendanceDetails = useMemo(() => {
    const list: (ExtendedRiskRow & {
      present: number;
      absent: number;
      attendanceAverage: number;
    })[] = [];

    rows.forEach((row) => {
      const rowStudentIds = buildStudentIdSet([row.student]);
      const studentLogs = attendanceLogs.filter((log) => rowStudentIds.has(getLogUserId(log)));
      const present = studentLogs.filter((log) => isAttendedStatus(log.status)).length;
      const absent = studentLogs.filter((log) => isAbsentStatus(log.status)).length;
      list.push({
        ...row,
        present,
        absent,
        attendanceAverage: studentLogs.length ? (present / studentLogs.length) * 100 : 0,
      });
    });

    return list
      .filter((row) => matchesSearch(attendanceSearch, row.student.full_name, row.student.first_name, row.student.last_name, row.student.lrn))
      .sort((firstRow, secondRow) => {
        if (attendanceSortField === null) return 0;
        if (attendanceSortField === 'aralLevel') {
          const rankA = aralLevelRank[(firstRow.student.aral_level || '').toLowerCase()] ?? 0;
          const rankB = aralLevelRank[(secondRow.student.aral_level || '').toLowerCase()] ?? 0;
          if (rankA !== rankB) return attendanceSortAsc ? rankA - rankB : rankB - rankA;
          return attendanceSortAsc ? (firstRow.student.aral_level || '').localeCompare(secondRow.student.aral_level || '') : (secondRow.student.aral_level || '').localeCompare(firstRow.student.aral_level || '');
        }
        if (attendanceSortField === 'student') {
          const cmp = compareNamesByLastName(firstRow.student, secondRow.student);
          return attendanceSortAsc ? cmp : -cmp;
        }
        const firstValue = (firstRow as unknown as Record<string, string | number>)[attendanceSortField];
        const secondValue = (secondRow as unknown as Record<string, string | number>)[attendanceSortField];
        if (typeof firstValue === 'string' && typeof secondValue === 'string') {
          return attendanceSortAsc ? firstValue.localeCompare(secondValue) : secondValue.localeCompare(firstValue);
        }
        return attendanceSortAsc ? Number(firstValue) - Number(secondValue) : Number(secondValue) - Number(firstValue);
      });
  }, [rows, attendanceLogs, attendanceSearch, attendanceSortField, attendanceSortAsc]);

  const hasMultipleAttendanceAralLevels = useMemo(() => {
    const distinct = new Set(attendanceDetails.map((r) => (r.student.aral_level || '').trim().toLowerCase()).filter(Boolean));
    return distinct.size > 1;
  }, [attendanceDetails]);

  const scoreDetails = useMemo(() => {
    const list: (ExtendedRiskRow & {
      description: EntryDescriptionType;
      passed: number;
      failed: number;
      scoreAverage: number;
    })[] = [];

    rows.forEach((row) => {
      const rowStudentIds = buildStudentIdSet([row.student]);
      const allStudentGrades = grades.filter(
        (grade) => rowStudentIds.has(getGradeStudentId(grade)) && grade.component_type !== 'attendance' && !isNotTakenGrade(grade)
      );

      const typesToGenerate: EntryDescriptionType[] = scoreDescFilter === 'all'
        ? ['Intervention Activity', assignedMilestone]
        : scoreDescFilter === 'milestone'
        ? [assignedMilestone]
        : ['Intervention Activity'];

      typesToGenerate.forEach((desc) => {
        const studentGrades = allStudentGrades.filter((grade) => {
          const gradeDesc = getScoreDescription(grade);
          if (desc === 'Intervention Activity') return gradeDesc === 'Intervention Activity';
          return gradeDesc !== 'Intervention Activity';
        });
        if (scoreDescFilter === 'all' && desc !== 'Intervention Activity' && studentGrades.length === 0) {
          return;
        }
        const percentages = studentGrades
          .filter((grade) => Number(grade.total_score) > 0)
          .map((grade) => (Number(grade.score) / Number(grade.total_score)) * 100);

        list.push({
          ...row,
          description: desc,
          passed: percentages.filter((percentage) => percentage >= 70).length,
          failed: percentages.filter((percentage) => percentage < 70).length,
          scoreAverage: percentages.length ? percentages.reduce((sum, percentage) => sum + percentage, 0) / percentages.length : 0,
        });
      });
    });

    return list
      .filter((row) => matchesSearch(scoreSearch, row.student.full_name, row.student.first_name, row.student.last_name, row.student.lrn, row.description))
      .sort((firstRow, secondRow) => {
        if (scoreSortField === null) return 0;
        if (scoreSortField === 'aralLevel') {
          const rankA = aralLevelRank[(firstRow.student.aral_level || '').toLowerCase()] ?? 0;
          const rankB = aralLevelRank[(secondRow.student.aral_level || '').toLowerCase()] ?? 0;
          if (rankA !== rankB) return scoreSortAsc ? rankA - rankB : rankB - rankA;
          return scoreSortAsc ? (firstRow.student.aral_level || '').localeCompare(secondRow.student.aral_level || '') : (secondRow.student.aral_level || '').localeCompare(firstRow.student.aral_level || '');
        }
        if (scoreSortField === 'student') {
          const cmp = compareNamesByLastName(firstRow.student, secondRow.student);
          return scoreSortAsc ? cmp : -cmp;
        }
        const firstValue =
          scoreSortField === 'description'
            ? firstRow.description
            : (firstRow as unknown as Record<string, string | number>)[scoreSortField];
        const secondValue =
          scoreSortField === 'description'
            ? secondRow.description
            : (secondRow as unknown as Record<string, string | number>)[scoreSortField];
        if (typeof firstValue === 'string' && typeof secondValue === 'string') {
          return scoreSortAsc ? firstValue.localeCompare(secondValue) : secondValue.localeCompare(firstValue);
        }
        return scoreSortAsc ? Number(firstValue) - Number(secondValue) : Number(secondValue) - Number(firstValue);
      });
  }, [rows, grades, scoreSearch, scoreDescFilter, scoreSortField, scoreSortAsc]);

  const hasMultipleScoreAralLevels = useMemo(() => {
    const distinct = new Set(scoreDetails.map((r) => (r.student.aral_level || '').trim().toLowerCase()).filter(Boolean));
    return distinct.size > 1;
  }, [scoreDetails]);

  const handleDetailSort = <Field extends string>(field: Field, currentField: Field | null, setField: React.Dispatch<React.SetStateAction<Field | null>>, setAscending: React.Dispatch<React.SetStateAction<boolean>>, ascending: boolean) => {
    if (currentField === field) setAscending(!ascending);
    else { setField(field); setAscending(true); }
  };
  const SortHeader: React.FC<{ field: string; children: React.ReactNode; align?: 'left' | 'center' | 'right'; className?: string; activeField?: string | null; ascending?: boolean; onSort?: (field: string) => void }> = ({ field, children, align = 'left', className = '', activeField = sortField, ascending = sortAsc, onSort = (value) => handleSort(value as OverallSortField) }) => (
    <th
      onClick={() => onSort(field)}
      className={`sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 cursor-pointer hover:text-gray-900 dark:hover:text-white transition-colors select-none whitespace-nowrap ${align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'} ${className}`.trim()}
    >
      <span className={`inline-flex items-center gap-0.5 ${align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : ''}`}>
        {children}
        {activeField === field ? (
          ascending ? <ChevronUp className="w-3 h-3 text-gray-700 dark:text-slate-200 shrink-0" /> : <ChevronDown className="w-3 h-3 text-gray-700 dark:text-slate-200 shrink-0" />
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-40 text-gray-500 shrink-0" />
        )}
      </span>
    </th>
  );

  if (isLoading) {
    return (
      <div className="space-y-4 skeleton-container" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
        {/* ── 3 Summary KPI Cards Skeleton ── */}
        <div className="grid gap-3 sm:grid-cols-3 skeleton-row-1">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] p-4 min-h-[100px] flex items-center gap-3.5 animate-pulse shadow-sm"
            >
              <div className="w-10 h-10 rounded-md bg-gray-200 dark:bg-gray-800 border border-gray-100 dark:border-gray-800 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="h-2.5 w-20 rounded bg-gray-200 dark:bg-gray-800 mb-2" />
                <div className="h-7 w-14 rounded bg-gray-200 dark:bg-gray-800" />
                <div className="h-2 w-44 rounded bg-gray-100 dark:bg-gray-800/60 mt-2" />
              </div>
            </div>
          ))}
        </div>

        {/* ── Chart Card Skeleton ── */}
        <div className="w-full rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] p-5 animate-pulse skeleton-row-2 shadow-sm">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3.5 border-b border-gray-100 dark:border-[#1A1A1A]">
            <div className="space-y-1.5">
              <div className="h-4 w-52 rounded bg-gray-200 dark:bg-gray-800" />
              <div className="h-3 w-40 rounded bg-gray-100 dark:bg-gray-800" />
            </div>
            <div className="flex items-center gap-3">
              <div className="h-4 w-44 rounded bg-gray-100 dark:bg-gray-800 hidden sm:block" />
              <div className="h-7 w-24 rounded-md bg-gray-100 dark:bg-gray-800" />
              <div className="h-7 w-28 rounded-md bg-gray-100 dark:bg-gray-800" />
            </div>
          </div>
          <div className="mt-4">
            <div className="h-[228px] w-full rounded-md bg-gray-50/60 dark:bg-[#111111] border border-gray-100 dark:border-[#1A1A1A]" />
          </div>
        </div>

        {/* ── Table Card Skeleton ── */}
        <div className="space-y-2 skeleton-row-3">
          <div className="w-full overflow-hidden rounded-md border border-gray-200 bg-white dark:border-[#1A1A1A] dark:bg-[#0A0A0A] animate-pulse shadow-sm">
            {/* Table toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-3.5 border-b border-gray-100 dark:border-[#1A1A1A]">
              <div className="space-y-1">
                <div className="h-4 w-52 rounded bg-gray-200 dark:bg-gray-800" />
                <div className="h-3 w-28 rounded bg-gray-100 dark:bg-gray-800" />
              </div>
              <div className="h-8 w-64 rounded-md bg-gray-100 dark:bg-gray-800" />
            </div>

            {/* Table header bar */}
            <div className="bg-gray-50 dark:bg-[#111111] border-b border-gray-100 dark:border-[#1A1A1A] px-4 py-2.5 flex items-center justify-between">
              <div className="h-2.5 w-24 rounded bg-gray-200 dark:bg-gray-800" />
              <div className="h-2.5 w-20 rounded bg-gray-200 dark:bg-gray-800" />
              <div className="h-2.5 w-28 rounded bg-gray-200 dark:bg-gray-800" />
              <div className="h-2.5 w-24 rounded bg-gray-200 dark:bg-gray-800" />
              <div className="h-2.5 w-20 rounded bg-gray-200 dark:bg-gray-800" />
            </div>

            {/* Table rows */}
            <div className="divide-y divide-gray-100 dark:divide-[#1A1A1A]">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center gap-4 px-4 py-3">
                  <div className="w-8 h-8 rounded-md bg-gray-200 dark:bg-gray-800 shrink-0" />
                  <div className="space-y-1">
                    <div className="h-3 w-36 rounded bg-gray-200 dark:bg-gray-800" />
                    <div className="h-2 w-24 rounded bg-gray-100 dark:bg-gray-800" />
                  </div>
                  <div className="h-4 w-16 rounded-full bg-gray-100 dark:bg-gray-800 ml-8" />
                  <div className="h-3 w-16 rounded bg-gray-100 dark:bg-gray-800 ml-auto" />
                  <div className="h-3 w-16 rounded bg-gray-100 dark:bg-gray-800 ml-auto" />
                  <div className="h-3 w-16 rounded bg-gray-100 dark:bg-gray-800 ml-auto" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-start gap-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 rounded-md p-4">
        <AlertCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-bold">Failed to load analytics</p>
          <p className="text-xs mt-0.5 text-rose-700 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={fetchAnalytics}
            className="mt-3 px-4 py-1.5 bg-rose-600 text-white rounded-md text-xs font-bold hover:bg-rose-700 transition cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 data-loaded-content" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
      {/* ── Tutor Multi-Cohort Filter (ARAL Level, Subject, Grade - Section) ── */}
      <TutorCohortFilter
        user={user}
        students={allStudents}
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
        allowAll={true}
        title="CURRENT CLASS FOR VIEW"
      />

      <div key={activeAnalyticsTab} className="tab-panel-enter space-y-4 sm:space-y-6">
          {/* ── Overall Tab Content ── */}
          {activeAnalyticsTab === 'overall' && (
            <>
              {/* ── Risk Summary Cards ─────────────────────────────────────── */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="relative rounded-md border border-rose-500 dark:border-rose-500 bg-white dark:bg-[#0A0A0A] hover:border-rose-600 dark:hover:border-rose-400 transition-colors p-4 min-h-[100px] flex flex-col justify-center shadow-sm">
                  <div className="absolute right-3 top-3">
                    <RiskRangeInfo range={getRiskRangeDescriptions().high} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-risk-high">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider">High Risk</p>
                    </div>
                    <p className="text-2xl sm:text-3xl font-black text-risk-high tracking-tight mt-0.5"><AnimatedCounter value={riskCounts.high} /></p>
                    <p className="mt-0.5 text-[11px] font-medium text-gray-500 dark:text-slate-400">Students needing immediate intervention</p>
                  </div>
                </div>

                <div className="relative rounded-md border border-amber-500 dark:border-amber-500 bg-white dark:bg-[#0A0A0A] hover:border-amber-600 dark:hover:border-amber-400 transition-colors p-4 min-h-[100px] flex flex-col justify-center shadow-sm">
                  <div className="absolute right-3 top-3">
                    <RiskRangeInfo range={getRiskRangeDescriptions().moderate} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-risk-moderate">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider">Moderate Risk</p>
                    </div>
                    <p className="text-2xl sm:text-3xl font-black text-risk-moderate tracking-tight mt-0.5"><AnimatedCounter value={riskCounts.moderate} /></p>
                    <p className="mt-0.5 text-[11px] font-medium text-gray-500 dark:text-slate-400">Students requiring monitoring</p>
                  </div>
                </div>

                <div className="relative rounded-md border border-emerald-500 dark:border-emerald-500 bg-white dark:bg-[#0A0A0A] hover:border-emerald-600 dark:hover:border-emerald-400 transition-colors p-4 min-h-[100px] flex flex-col justify-center shadow-sm">
                  <div className="absolute right-3 top-3">
                    <RiskRangeInfo range={getRiskRangeDescriptions().low} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-risk-low">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider">Low Risk</p>
                    </div>
                    <p className="text-2xl sm:text-3xl font-black text-risk-low tracking-tight mt-0.5"><AnimatedCounter value={riskCounts.low} /></p>
                    <p className="mt-0.5 text-[11px] font-medium text-gray-500 dark:text-slate-400">Students performing well</p>
                  </div>
                </div>
              </div>

              {/* ── Risk Level Trend Chart ── */}
              <section className="rounded-md border border-gray-200 bg-white p-3.5 sm:p-5 dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-sm" aria-labelledby="risk-overview-heading">
                <div className="flex flex-col gap-2 sm:gap-3 border-b border-gray-100 pb-3 sm:pb-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-[#1A1A1A]">
                  <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-w-0 sm:flex-1">
                    <h3 id="risk-overview-heading" className="text-[11px] sm:text-sm font-bold uppercase text-gray-900 dark:text-slate-100 truncate">{riskLevelTrendTitle}</h3>
                    <div className="flex sm:hidden items-center gap-1.5 shrink-0 whitespace-nowrap text-[9px] font-semibold text-gray-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1"><span className="inline-block h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: '#EF4444' }} />High</span>
                      <span className="inline-flex items-center gap-1"><span className="inline-block h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: '#F59E0B' }} />Mod</span>
                      <span className="inline-flex items-center gap-1"><span className="inline-block h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: '#22C55E' }} />Low</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-3 w-full sm:w-auto shrink-0">
                    <div className="hidden sm:flex flex-wrap items-center gap-3 text-xs font-semibold text-gray-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: '#EF4444' }} />High Risk</span>
                      <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: '#F59E0B' }} />Moderate Risk</span>
                      <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: '#22C55E' }} />Low Risk</span>
                    </div>
                    <div className="order-2 sm:order-1 flex items-center justify-end sm:justify-start gap-2 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      <StudentRiskFilter
                        rows={rows}
                        value={riskScope}
                        onChange={(val) => {
                          setRiskScope(val);
                          setRiskTrendPage(0);
                        }}
                      />
                    </div>
                    <div className="order-1 sm:order-2 flex items-center justify-between sm:justify-end gap-1.5 sm:gap-3 w-full sm:w-auto flex-nowrap">
                      <SlidingPeriodToggle
                        options={['day', 'week', 'month'] as const}
                        value={riskTrendFilter}
                        onChange={(filter) => {
                          setRiskTrendFilter(filter);
                          setRiskTrendPage(0);
                        }}
                        ariaLabel="Filter risk chart by time period"
                        buttonClassName="px-1.5 sm:px-3 py-1 sm:py-1.5 text-[9px] sm:text-[10px]"
                      />
                      {/* Period navigation arrows to scroll between previous and present records */}
                      <div className="flex items-center gap-0.5 rounded-md bg-gray-100 p-0.5 dark:bg-[#111111] shrink-0" role="group" aria-label="Scroll between previous and present risk records">
                        <button
                          type="button"
                          onClick={() => setRiskTrendPage((p) => p + 1)}
                          disabled={riskTrendPage >= 10}
                          aria-label="Previous records"
                          title={riskTrendPage >= 10 ? 'Earliest historical records reached' : 'Scroll to previous records'}
                          className="flex items-center justify-center h-[24px] w-[22px] sm:h-[26px] sm:w-[26px] rounded-sm text-gray-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#1E1E1E] hover:text-gray-900 dark:hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 dark:disabled:hover:bg-transparent dark:disabled:hover:text-slate-600 disabled:cursor-not-allowed transition-all cursor-pointer shadow-none hover:shadow-xs"
                        >
                          <ChevronLeft size={13} className="stroke-[2.5] sm:w-[14px] sm:h-[14px]" />
                        </button>
                        <span className="inline-flex items-center justify-center min-w-[78px] sm:w-[114px] px-0.5 sm:px-1 text-[9px] sm:text-[10px] font-bold text-center tabular-nums text-gray-600 dark:text-slate-300 whitespace-nowrap select-none">
                          {formatChartPeriodRange(riskTrendFilter, riskTrendPage)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setRiskTrendPage((p) => Math.max(0, p - 1))}
                          disabled={riskTrendPage === 0}
                          aria-label="Next records"
                          title={riskTrendPage === 0 ? 'Viewing present records' : 'Scroll towards present records'}
                          className="flex items-center justify-center h-[24px] w-[22px] sm:h-[26px] sm:w-[26px] rounded-sm text-gray-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#1E1E1E] hover:text-gray-900 dark:hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 dark:disabled:hover:bg-transparent dark:disabled:hover:text-slate-600 disabled:cursor-not-allowed transition-all cursor-pointer shadow-none hover:shadow-xs"
                        >
                          <ChevronRight size={13} className="stroke-[2.5] sm:w-[14px] sm:h-[14px]" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="mt-4">
                  <div className="relative rounded-md border border-gray-100 bg-gray-50/60 p-2 sm:p-2.5 dark:border-[#1A1A1A] dark:bg-[#111111]">
                    <RiskTrendChart
                      data={riskTrend}
                      total={riskScopedRows.length}
                      isSingleStudent={riskScope !== 'all'}
                      studentName={selectedRiskStudent?.full_name}
                      trendFilter={riskTrendFilter}
                      emptyLabel={
                        riskTrendPage > 0
                          ? 'No recorded performance data in this historical period'
                          : riskTrendFilter === 'day'
                          ? 'No recorded performance data today'
                          : riskTrendFilter === 'week'
                          ? 'No recorded performance data this week'
                          : 'No recorded performance data this month'
                      }
                    />
                  </div>
                </div>
              </section>

              {/* ── Student Performance Details Table ── */}
              <div id="student-performance-details" ref={performanceDetailsRef} className="space-y-2 scroll-mt-4">
                <div className="flex items-center gap-2 px-1 text-xs text-gray-500" style={{ fontFamily: 'var(--font-body)' }}>
                  <RiskCalculationInfo />
                </div>
                <div className="bg-white rounded-md border border-gray-200 overflow-hidden dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-gray-100 dark:border-[#1A1A1A]">
                    <div>
                      <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-slate-100 uppercase tracking-tight">STUDENT PERFORMANCE DETAILS</h3>
                      <p className="mt-0.5 text-[10px] sm:text-xs text-gray-500 dark:text-slate-400"><span className="font-bold text-gray-800 dark:text-slate-200">{filteredAndSortedRows.length}</span> Students</p>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto shrink-0">
                      <div className="relative w-full sm:w-56">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                        <input
                          type="search"
                          placeholder="Search student..."
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          className="h-8 w-full rounded-md border border-gray-200 bg-gray-50 pl-8 pr-2.5 text-xs font-semibold text-gray-800 outline-none transition placeholder:text-gray-400 placeholder:font-normal focus:border-[var(--brand)] focus:bg-white focus:ring-1 focus:ring-[var(--brand)] dark:border-[#222222] dark:bg-[#141414] dark:text-slate-200"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowExportAnalyticsModal(true)}
                        className="h-8 inline-flex items-center justify-center gap-1.5 rounded-md bg-[var(--brand)] px-3 text-xs font-bold text-white hover:bg-[var(--brand-dark)] transition shadow-xs whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-white" />
                        <span>Export Analytics Report</span>
                      </button>
                    </div>
                  </div>

                  {/* Compact ARAL Level Legend Strip */}
                  <div className="px-3.5 sm:px-5 py-1.5 bg-slate-50/80 dark:bg-[#141414] border-b border-gray-100 dark:border-[#1A1A1A] flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-[10px] text-gray-500 dark:text-slate-400">
                    <span>
                      <strong className="font-semibold text-gray-700 dark:text-slate-300">Level:</strong> BSC (Basic), PLS (Plus), SMR (Summer)
                    </span>
                  </div>

                  {filteredAndSortedRows.length === 0 ? (
                    <div className="py-12 text-center space-y-2">
                      <Users className="w-8 h-8 mx-auto text-gray-200 dark:text-gray-700" />
                      <p className="text-xs font-semibold text-gray-500 dark:text-slate-400">No students found</p>
                      <p className="text-[11px] text-gray-400 dark:text-slate-500">Try adjusting your search criteria.</p>
                    </div>
                  ) : (
                    <>
                      {/* Mobile View (< 768px): Mobile-optimized table with sealed sticky student column */}
                      <div className="md:hidden overflow-x-auto mobile-scroll-table rounded-b-md bg-white dark:bg-[#111111]">
                        <table className="min-w-[680px] w-full border-separate border-spacing-0 text-xs" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
                          <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515]">
                            <tr className="bg-gray-50 dark:bg-[#151515]">
                              <th
                                onClick={() => handleSort('student')}
                                className="sticky left-0 top-0 z-30 bg-gray-50 dark:bg-[#151515] w-[26%] min-w-[130px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)] cursor-pointer select-none"
                              >
                                <span className="inline-flex items-center gap-1">
                                  STUDENT
                                  {sortField === 'student' ? (
                                    sortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                                  ) : (
                                    <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                                  )}
                                </span>
                              </th>
                              {hasMultipleOverallAralLevels ? (
                                <th
                                  onClick={() => handleSort('aralLevel')}
                                  className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[80px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                                >
                                  <span className="inline-flex items-center gap-1 justify-center">
                                    ARAL LEVEL
                                    {sortField === 'aralLevel' ? (
                                      sortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                                    ) : (
                                      <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                                    )}
                                  </span>
                                </th>
                              ) : (
                                <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[80px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] select-none">
                                  ARAL LEVEL
                                </th>
                              )}
                              <th
                                onClick={() => handleSort('riskTier')}
                                className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[85px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                              >
                                <span className="inline-flex items-center gap-1 justify-center">
                                  RISK LEVEL
                                  {sortField === 'riskTier' ? (
                                    sortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                                  ) : (
                                    <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                                  )}
                                </span>
                              </th>
                              <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[165px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] select-none">
                                RISK FACTOR
                              </th>
                              <th
                                onClick={() => handleSort('compositeScore')}
                                className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[85px] px-2 py-2 text-right text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                              >
                                <span className="inline-flex items-center gap-1 justify-end">
                                  COMPOSITE
                                  {sortField === 'compositeScore' ? (
                                    sortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                                  ) : (
                                    <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                                  )}
                                </span>
                              </th>
                              <th
                                onClick={() => handleSort('attendanceRate')}
                                className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[85px] px-2 py-2 text-right text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                              >
                                <span className="inline-flex items-center gap-1 justify-end">
                                  ATTENDANCE
                                  {sortField === 'attendanceRate' ? (
                                    sortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                                  ) : (
                                    <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                                  )}
                                </span>
                              </th>
                              <th
                                onClick={() => handleSort('scoreAvg')}
                                className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[85px] px-2 py-2 text-right text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                              >
                                <span className="inline-flex items-center gap-1 justify-end">
                                  SCORE AVG
                                  {sortField === 'scoreAvg' ? (
                                    sortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                                  ) : (
                                    <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                                  )}
                                </span>
                              </th>
                              <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[190px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-gray-100 dark:border-[#1A1A1A]">
                                REMARKS
                              </th>
                            </tr>
                          </thead>
                          <tbody className="bg-white dark:bg-[#111111]">
                            {filteredAndSortedRows.map((row) => (
                              <tr key={`mobile-perf-${row.student.id}`} className="group transition-colors hover:bg-gray-50/80 dark:hover:bg-[#151515]">
                                <td className="sticky left-0 z-10 bg-white group-hover:bg-gray-50 dark:bg-[#111111] dark:group-hover:bg-[#151515] px-2.5 py-2 font-bold text-gray-900 dark:text-slate-100 whitespace-nowrap border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)]">
                                  <span className="block truncate max-w-[125px] text-xs font-bold text-gray-900 dark:text-slate-100 tracking-tight" title={row.student.full_name}>
                                    {row.student.full_name}
                                  </span>
                                </td>
                                <td className="px-2 py-2 text-center border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                  {getAralBadge(row.student.aral_level)}
                                </td>
                                <td className="px-2 py-2 text-center border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                  <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-extrabold uppercase tracking-wider border ${getTierCls(row.riskTier)}`}>
                                    {row.riskTier}
                                  </span>
                                </td>
                                <td className="px-2.5 py-2 text-left border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                  <span
                                    className={`inline-flex items-center rounded px-2 py-1 text-[10px] font-medium leading-snug border ${
                                      row.riskTier === 'High'
                                        ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-200'
                                        : row.riskTier === 'Moderate' || row.riskTier === 'Medium'
                                          ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-200'
                                          : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-900/40 dark:text-emerald-200'
                                    }`}
                                  >
                                    {getRiskFactorText(row)}
                                  </span>
                                </td>
                                <td className="px-2 py-2 text-right tabular-nums border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                  <span className={`text-xs tabular-nums ${getCompositeScoreCls(row.riskTier)}`}>
                                    {smartPct(row.compositeScore)}%
                                  </span>
                                </td>
                                <td className="px-2 py-2 text-right tabular-nums border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                  <span className={`text-xs tabular-nums ${getAttendanceRateCls(row.attendanceRate)}`}>
                                    {smartPct(row.attendanceRate)}%
                                  </span>
                                </td>
                                <td className="px-2 py-2 text-right tabular-nums border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                  <span className={`text-xs tabular-nums ${getScoreAvgCls(row.scoreAvg)}`}>
                                    {smartPct(row.scoreAvg)}%
                                  </span>
                                </td>
                                <td className="px-2.5 py-2 text-left border-b border-gray-100 dark:border-[#1A1A1A]">
                                  {row.riskTier === 'High' ? (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {row.neededPresentAttendance > 0 && (
                                        <span className="inline-flex items-center rounded bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 uppercase tracking-tight">
                                          Need +{row.neededPresentAttendance} more Present records to improve risk level
                                        </span>
                                      )}
                                      {row.neededPassedScores > 0 && (
                                        <span className="inline-flex items-center rounded bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 uppercase tracking-tight">
                                          Need +{row.neededPassedScores} more Passed records to improve risk level
                                        </span>
                                      )}
                                      {row.neededPresentAttendance === 0 && row.neededPassedScores === 0 && (
                                        <span className="inline-flex items-center rounded bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 uppercase tracking-tight">
                                          Need +1 more Passed record to improve risk level
                                        </span>
                                      )}
                                    </div>
                                  ) : (row.riskTier === 'Moderate' || row.riskTier === 'Medium') ? (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {row.neededPresentAttendance > 0 && (
                                        <span className="inline-flex items-center rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 uppercase tracking-tight">
                                          Need +{row.neededPresentAttendance} more Present records to improve risk level
                                        </span>
                                      )}
                                      {row.neededPassedScores > 0 && (
                                        <span className="inline-flex items-center rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 uppercase tracking-tight">
                                          Need +{row.neededPassedScores} more Passed records to improve risk level
                                        </span>
                                      )}
                                      {row.neededPresentAttendance === 0 && row.neededPassedScores === 0 && (
                                        <span className="inline-flex items-center rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 uppercase tracking-tight">
                                          Moderate Standing (On Track)
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="inline-flex items-center rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-900/40 dark:text-emerald-300 uppercase tracking-tight">
                                      On Track (Safe Standing)
                                    </span>
                                  )}
                                  {renderCustomRemarkBlock(row.student, true)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Desktop View (>= 768px): Compact Single-Screen Table */}
                      <div className="hidden md:block overflow-x-auto table-scroll-container mobile-scroll-table w-full">
                        <table className="w-full divide-y divide-gray-100 dark:divide-[#1A1A1A] text-left text-[10px] xl:text-[10.5px] leading-tight font-normal" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
                        <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] shadow-xs">
                          <tr className="divide-x divide-gray-100 dark:divide-[#1A1A1A] bg-gray-50 dark:bg-[#151515]">
                            <SortHeader field="student">Student</SortHeader>
                            {hasMultipleOverallAralLevels ? (
                              <SortHeader field="aralLevel" align="center" className="px-1.5">Level</SortHeader>
                            ) : (
                              <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 select-none whitespace-nowrap">Level</th>
                            )}
                            <SortHeader field="attendanceRate" align="right">Avg. Att.</SortHeader>
                            <SortHeader field="scoreAvg" align="right">Avg. Score</SortHeader>
                            <SortHeader field="compositeScore" align="right">Composite</SortHeader>
                            <SortHeader field="riskTier" align="center">Risk Level</SortHeader>
                            <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">Risk Factor</th>
                            <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">Risk Level Remarks</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 dark:divide-[#1A1A1A]">
                          {filteredAndSortedRows.map((row) => (
                            <tr key={row.student.id} className="divide-x divide-gray-100 dark:divide-[#1A1A1A] odd:bg-white even:bg-slate-50/75 dark:odd:bg-[#0A0A0A] dark:even:bg-[#141414] transition-colors hover:bg-blue-50/40 dark:hover:bg-white/[0.04]">
                              <td className="px-2 py-1.5 align-middle">
                                <div className="font-semibold text-gray-900 dark:text-slate-100 whitespace-nowrap" title={row.student.full_name}>
                                  {row.student.full_name}
                                </div>
                              </td>
                              <td className="px-1.5 py-1.5 align-middle text-center whitespace-nowrap">{getAralBadge(row.student.aral_level)}</td>
                              <td className="px-2 py-1.5 align-middle text-right tabular-nums whitespace-nowrap">
                                <span className={`tabular-nums ${getAttendanceRateCls(row.attendanceRate)}`}>
                                  {smartPct(row.attendanceRate)}%
                                </span>
                              </td>
                              <td className="px-2 py-1.5 align-middle text-right tabular-nums whitespace-nowrap">
                                <span className={`tabular-nums ${getScoreAvgCls(row.scoreAvg)}`}>
                                  {smartPct(row.scoreAvg)}%
                                </span>
                              </td>
                              <td className="px-2 py-1.5 align-middle text-right tabular-nums whitespace-nowrap">
                                <span className={`tabular-nums ${getCompositeScoreCls(row.riskTier)}`}>
                                  {smartPct(row.compositeScore)}%
                                </span>
                              </td>
                              <td className="px-1.5 py-1.5 align-middle text-center whitespace-nowrap">
                                <span className={`inline-flex rounded-full px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wide border ${getTierCls(row.riskTier)}`}>
                                  {row.riskTier}
                                </span>
                              </td>
                              <td className="px-2 py-1.5 align-middle">
                                <span
                                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[9.5px] xl:text-[10px] font-medium leading-snug border ${
                                    row.riskTier === 'High'
                                      ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-200'
                                      : row.riskTier === 'Moderate' || row.riskTier === 'Medium'
                                        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-200'
                                        : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-900/40 dark:text-emerald-200'
                                  }`}
                                >
                                  {getRiskFactorText(row)}
                                </span>
                              </td>
                              <td className="px-2 py-1.5 align-middle">
                                {row.riskTier === 'High' ? (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {row.neededPresentAttendance > 0 && (
                                      <span className="inline-flex items-center rounded bg-rose-50 px-1.5 py-0.5 text-[9.5px] font-bold text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 uppercase tracking-tight">
                                        Need +{row.neededPresentAttendance} more Present records to improve risk level
                                      </span>
                                    )}
                                    {row.neededPassedScores > 0 && (
                                      <span className="inline-flex items-center rounded bg-rose-50 px-1.5 py-0.5 text-[9.5px] font-bold text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 uppercase tracking-tight">
                                        Need +{row.neededPassedScores} more Passed records to improve risk level
                                      </span>
                                    )}
                                    {row.neededPresentAttendance === 0 && row.neededPassedScores === 0 && (
                                      <span className="inline-flex items-center rounded bg-rose-50 px-1.5 py-0.5 text-[9.5px] font-bold text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 uppercase tracking-tight">
                                        Need +1 more Passed record to improve risk level
                                      </span>
                                    )}
                                  </div>
                                ) : (row.riskTier === 'Moderate' || row.riskTier === 'Medium') ? (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {row.neededPresentAttendance > 0 && (
                                      <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 uppercase tracking-tight">
                                        Need +{row.neededPresentAttendance} more Present records to improve risk level
                                      </span>
                                    )}
                                    {row.neededPassedScores > 0 && (
                                      <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 uppercase tracking-tight">
                                        Need +{row.neededPassedScores} more Passed records to improve risk level
                                      </span>
                                    )}
                                    {row.neededPresentAttendance === 0 && row.neededPassedScores === 0 && (
                                      <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 uppercase tracking-tight">
                                        Moderate Standing (On Track)
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center rounded bg-emerald-50 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-700 border border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-900/40 dark:text-emerald-300 uppercase tracking-tight">
                                    On Track (Safe Standing)
                                  </span>
                                )}
                                {renderCustomRemarkBlock(row.student, false)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    </>
                  )}
                </div>
              </div>
            </>
          )}

          {/* ── Attendance Tab Content ── */}
          {activeAnalyticsTab === 'attendance' && (
            <>
              {/* 3 Attendance Summary Cards */}
              <div className="grid w-full gap-3 sm:grid-cols-3">
                <div className="rounded-md border border-emerald-500 dark:border-emerald-500 bg-white p-4 min-h-[100px] flex items-center gap-3.5 dark:bg-[#0A0A0A] shadow-sm">
                  <Check className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={3} />
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Present Today</p>
                    <p className="text-2xl sm:text-3xl font-black text-emerald-900 dark:text-emerald-100 tracking-tight mt-0.5"><AnimatedCounter value={attendanceSummary.present} /></p>
                    <p className="mt-0.5 text-[11px] font-medium text-gray-500 dark:text-slate-400">Students marked present today</p>
                  </div>
                </div>
                <div className="rounded-md border border-rose-500 dark:border-rose-500 bg-white p-4 min-h-[100px] flex items-center gap-3.5 dark:bg-[#0A0A0A] shadow-sm">
                  <X className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={3} />
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">Absent Today</p>
                    <p className="text-2xl sm:text-3xl font-black text-rose-900 dark:text-rose-100 tracking-tight mt-0.5"><AnimatedCounter value={attendanceSummary.absent} /></p>
                    <p className="mt-0.5 text-[11px] font-medium text-gray-500 dark:text-slate-400">Students marked absent today</p>
                  </div>
                </div>
                <div className="rounded-md border border-gray-200 bg-white p-4 min-h-[100px] flex flex-col justify-center dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-sm">
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-gray-900 dark:text-slate-100">Average Attendance Rate</p>
                    <p className={`text-2xl sm:text-3xl font-black tracking-tight mt-0.5 ${attendanceLogs.length === 0 ? 'text-gray-400 dark:text-slate-500' : getAttendanceRiskTextClass(avgAttendance)}`}>
                      {attendanceLogs.length === 0 ? '—' : <AnimatedCounter value={avgAttendance} decimals={avgAttendance % 1 !== 0 ? 1 : 0} suffix="%" />}
                    </p>
                    <p className="mt-0.5 text-[11px] font-medium text-gray-500 dark:text-slate-400">Class average attendance rate</p>
                  </div>
                </div>
              </div>

              {/* Attendance Trend Chart */}
              <div className="w-full rounded-md border border-gray-200 bg-white p-3.5 sm:p-5 dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-sm">
                <div className="flex flex-col gap-2 sm:gap-3 border-b border-gray-100 pb-3 sm:pb-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-[#1A1A1A]">
                  <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-w-0 sm:flex-1">
                    <h3 className="text-[11px] sm:text-sm font-bold uppercase text-gray-900 dark:text-slate-100 truncate">{attendanceTrendTitle}</h3>
                    <div className="flex sm:hidden items-center gap-1.5 shrink-0 whitespace-nowrap text-[9px] font-semibold text-gray-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1"><span className="inline-block h-1.5 w-3.5 rounded-full bg-gradient-to-r from-[#22C55E] via-[#F59E0B] to-[#EF4444] shrink-0" />Attendance Rate</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-3 w-full sm:w-auto shrink-0">
                    <div className="hidden sm:flex items-center gap-3 text-xs font-semibold text-gray-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1.5"><span className="inline-block h-1.5 w-4 rounded-full bg-gradient-to-r from-[#22C55E] via-[#F59E0B] to-[#EF4444]" />Attendance Rate</span>
                    </div>
                    <div className="order-2 sm:order-1 flex items-center justify-end sm:justify-start gap-2 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      <StudentRiskFilter
                        rows={rows}
                        value={attendanceScope}
                        onChange={(val) => {
                          setAttendanceScope(val);
                          setAttendanceTrendPage(0);
                        }}
                      />
                    </div>
                    <div className="order-1 sm:order-2 flex items-center justify-between sm:justify-end gap-1.5 sm:gap-3 w-full sm:w-auto flex-nowrap">
                      <SlidingPeriodToggle
                        options={['day', 'week', 'month'] as const}
                        value={attendanceFilter}
                        onChange={(filter) => {
                          setAttendanceFilter(filter);
                          setAttendanceTrendPage(0);
                        }}
                        ariaLabel="Attendance trend period"
                        buttonClassName="px-1.5 sm:px-3 py-1 sm:py-1.5 text-[9px] sm:text-[10px]"
                      />
                      {/* Period navigation arrows */}
                      <div className="flex items-center gap-0.5 rounded-md bg-gray-100 p-0.5 dark:bg-[#111111] shrink-0" role="group" aria-label="Scroll between previous and present attendance records">
                        <button
                          type="button"
                          onClick={() => setAttendanceTrendPage((p) => p + 1)}
                          disabled={attendanceTrendPage >= 10}
                          aria-label="Previous records"
                          title={attendanceTrendPage >= 10 ? 'Earliest historical records reached' : 'Scroll to previous records'}
                          className="flex items-center justify-center h-[24px] w-[22px] sm:h-[26px] sm:w-[26px] rounded-sm text-gray-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#1E1E1E] hover:text-gray-900 dark:hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 dark:disabled:hover:bg-transparent dark:disabled:hover:text-slate-600 disabled:cursor-not-allowed transition-all cursor-pointer shadow-none hover:shadow-xs"
                        >
                          <ChevronLeft size={13} className="stroke-[2.5] sm:w-[14px] sm:h-[14px]" />
                        </button>
                        <span className="inline-flex items-center justify-center min-w-[78px] sm:w-[114px] px-0.5 sm:px-1 text-[9px] sm:text-[10px] font-bold text-center tabular-nums text-gray-600 dark:text-slate-300 whitespace-nowrap select-none">
                          {formatChartPeriodRange(attendanceFilter, attendanceTrendPage)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAttendanceTrendPage((p) => Math.max(0, p - 1))}
                          disabled={attendanceTrendPage === 0}
                          aria-label="Next records"
                          title={attendanceTrendPage === 0 ? 'Viewing present records' : 'Scroll towards present records'}
                          className="flex items-center justify-center h-[24px] w-[22px] sm:h-[26px] sm:w-[26px] rounded-sm text-gray-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#1E1E1E] hover:text-gray-900 dark:hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 dark:disabled:hover:bg-transparent dark:disabled:hover:text-slate-600 disabled:cursor-not-allowed transition-all cursor-pointer shadow-none hover:shadow-xs"
                        >
                          <ChevronRight size={13} className="stroke-[2.5] sm:w-[14px] sm:h-[14px]" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="relative mt-4 h-64 sm:h-72 w-full rounded-md border border-gray-100 bg-gray-50/60 p-2.5 dark:border-[#1A1A1A] dark:bg-[#111111]">
                  <TrendChart
                    data={attendanceTrend}
                    color="#0052B7"
                    emptyLabel={attendanceFilter === 'day' ? 'No recorded attendance today' : attendanceFilter === 'week' ? 'No recorded attendance this week' : 'No recorded attendance this month'}
                    valueLabel={selectedAttendanceStudent ? selectedAttendanceStudent.full_name : 'Class Average Attendance Rate'}
                    trendFilter={attendanceFilter}
                  />
                </div>
              </div>

              {/* Student Attendance Details Table */}
              <div className="w-full overflow-hidden rounded-md border border-gray-200 bg-white dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-sm">
                <div className="overflow-hidden">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-gray-100 dark:border-[#1A1A1A]">
                    <div className="min-w-0">
                      <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-slate-100 uppercase tracking-tight">STUDENT ATTENDANCE DETAILS</h3>
                      <p className="mt-0.5 text-[10px] sm:text-xs text-gray-500 dark:text-slate-400"><span className="font-bold text-gray-800 dark:text-slate-200">{attendanceDetails.length}</span> Students</p>
                    </div>
                    <div className="relative w-full sm:w-56 shrink-0">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                      <input type="search" aria-label="Search attendance students" placeholder="Search student..." value={attendanceSearch} onChange={(event) => setAttendanceSearch(event.target.value)} className="h-8 w-full rounded-md border border-gray-200 bg-gray-50 pl-8 pr-2.5 text-xs font-semibold text-gray-800 outline-none transition placeholder:text-gray-400 placeholder:font-normal focus:border-[var(--brand)] focus:bg-white focus:ring-1 focus:ring-[var(--brand)] dark:border-[#222222] dark:bg-[#141414] dark:text-slate-200" />
                    </div>
                  </div>

                  {/* Compact ARAL Level Legend Strip */}
                  <div className="px-3.5 sm:px-5 py-1.5 bg-slate-50/80 dark:bg-[#141414] border-b border-gray-100 dark:border-[#1A1A1A] flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-[10px] text-gray-500 dark:text-slate-400">
                    <span>
                      <strong className="font-semibold text-gray-700 dark:text-slate-300">Level:</strong> BSC (Basic), PLS (Plus), SMR (Summer)
                    </span>
                  </div>

                  {/* Mobile View (< 768px): Mobile-optimized table with sealed sticky student column */}
                  <div className="md:hidden overflow-x-auto mobile-scroll-table rounded-b-md bg-white dark:bg-[#111111]">
                    <table className="min-w-[460px] w-full border-separate border-spacing-0 text-xs" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
                      <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515]">
                        <tr className="bg-gray-50 dark:bg-[#151515]">
                          <th
                            onClick={() => handleDetailSort('student' as AttendanceDetailSortField, attendanceSortField, setAttendanceSortField, setAttendanceSortAsc, attendanceSortAsc)}
                            className="sticky left-0 top-0 z-30 bg-gray-50 dark:bg-[#151515] w-[30%] min-w-[130px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)] cursor-pointer select-none"
                          >
                            <span className="inline-flex items-center gap-1">
                              STUDENT
                              {attendanceSortField === 'student' ? (
                                attendanceSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                              ) : (
                                <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                              )}
                            </span>
                          </th>
                          {hasMultipleAttendanceAralLevels ? (
                            <th
                              onClick={() => handleDetailSort('aralLevel' as AttendanceDetailSortField, attendanceSortField, setAttendanceSortField, setAttendanceSortAsc, attendanceSortAsc)}
                              className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[80px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                            >
                              <span className="inline-flex items-center gap-1 justify-center">
                                ARAL LEVEL
                                {attendanceSortField === 'aralLevel' ? (
                                  attendanceSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                                ) : (
                                  <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                                )}
                              </span>
                            </th>
                          ) : (
                            <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[80px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] select-none">
                              ARAL LEVEL
                            </th>
                          )}
                          <th
                            onClick={() => handleDetailSort('present' as AttendanceDetailSortField, attendanceSortField, setAttendanceSortField, setAttendanceSortAsc, attendanceSortAsc)}
                            className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[65px] px-2 py-2 text-right text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                          >
                            <span className="inline-flex items-center gap-1 justify-end">
                              PRESENT
                              {attendanceSortField === 'present' ? (
                                attendanceSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                              ) : (
                                <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                              )}
                            </span>
                          </th>
                          <th
                            onClick={() => handleDetailSort('absent' as AttendanceDetailSortField, attendanceSortField, setAttendanceSortField, setAttendanceSortAsc, attendanceSortAsc)}
                            className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[65px] px-2 py-2 text-right text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                          >
                            <span className="inline-flex items-center gap-1 justify-end">
                              ABSENT
                              {attendanceSortField === 'absent' ? (
                                attendanceSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                              ) : (
                                <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                              )}
                            </span>
                          </th>
                          <th
                            onClick={() => handleDetailSort('attendanceAverage' as AttendanceDetailSortField, attendanceSortField, setAttendanceSortField, setAttendanceSortAsc, attendanceSortAsc)}
                            className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[90px] px-2 py-2 text-right text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                          >
                            <span className="inline-flex items-center gap-1 justify-end">
                              AVG RATE
                              {attendanceSortField === 'attendanceAverage' ? (
                                attendanceSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                              ) : (
                                <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                              )}
                            </span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="bg-white dark:bg-[#111111]">
                        {attendanceDetails.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-xs text-gray-400 dark:text-slate-500">
                              No students found
                            </td>
                          </tr>
                        ) : (
                          attendanceDetails.map((row, idx) => (
                            <tr key={`mobile-att-${row.student.id}-${idx}`} className="group transition-colors hover:bg-gray-50/80 dark:hover:bg-[#151515]">
                              <td className="sticky left-0 z-10 bg-white group-hover:bg-gray-50 dark:bg-[#111111] dark:group-hover:bg-[#151515] px-2.5 py-2 font-bold text-gray-900 dark:text-slate-100 whitespace-nowrap border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)]">
                                <span className="block truncate max-w-[125px] text-xs font-bold text-gray-900 dark:text-slate-100 tracking-tight" title={row.student.full_name}>
                                  {row.student.full_name}
                                </span>
                              </td>
                              <td className="px-2 py-2 text-center border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                {getAralBadge(row.student.aral_level)}
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums font-mono font-bold text-emerald-600 dark:text-emerald-400 text-xs border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                {row.present}
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums font-mono font-bold text-rose-600 dark:text-rose-400 text-xs border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                {row.absent}
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums border-b border-gray-100 dark:border-[#1A1A1A]">
                                <span className={`text-xs tabular-nums ${getAttendanceRateCls(row.attendanceAverage)}`}>
                                  {smartPct(row.attendanceAverage)}%
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Desktop View (>= 768px): Compact Single-Screen Table */}
                  <div className="hidden md:block overflow-x-auto table-scroll-container mobile-scroll-table w-full">
                    <table className="w-full divide-y divide-gray-100 dark:divide-[#1A1A1A] text-left text-[10px] xl:text-[10.5px] leading-tight font-normal" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
                      <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] shadow-xs">
                        <tr className="divide-x divide-gray-100 dark:divide-[#1A1A1A] bg-gray-50 dark:bg-[#151515]">
                          <SortHeader field="student" activeField={attendanceSortField} ascending={attendanceSortAsc} onSort={(field) => handleDetailSort(field as AttendanceDetailSortField, attendanceSortField, setAttendanceSortField, setAttendanceSortAsc, attendanceSortAsc)}>Student</SortHeader>
                          {hasMultipleAttendanceAralLevels ? (
                            <SortHeader field="aralLevel" align="center" className="px-1.5" activeField={attendanceSortField} ascending={attendanceSortAsc} onSort={(field) => handleDetailSort(field as AttendanceDetailSortField, attendanceSortField, setAttendanceSortField, setAttendanceSortAsc, attendanceSortAsc)}>Level</SortHeader>
                          ) : (
                            <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 select-none text-center whitespace-nowrap">Level</th>
                          )}
                          <SortHeader field="present" align="right" activeField={attendanceSortField} ascending={attendanceSortAsc} onSort={(field) => handleDetailSort(field as AttendanceDetailSortField, attendanceSortField, setAttendanceSortField, setAttendanceSortAsc, attendanceSortAsc)}>Total Present</SortHeader>
                          <SortHeader field="absent" align="right" activeField={attendanceSortField} ascending={attendanceSortAsc} onSort={(field) => handleDetailSort(field as AttendanceDetailSortField, attendanceSortField, setAttendanceSortField, setAttendanceSortAsc, attendanceSortAsc)}>Total Absences</SortHeader>
                          <SortHeader field="attendanceAverage" align="right" activeField={attendanceSortField} ascending={attendanceSortAsc} onSort={(field) => handleDetailSort(field as AttendanceDetailSortField, attendanceSortField, setAttendanceSortField, setAttendanceSortAsc, attendanceSortAsc)}>Avg. Attendance Rate</SortHeader>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-[#1A1A1A]">{attendanceDetails.length === 0 ? <tr><td colSpan={5} className="px-4 py-10 text-center text-xs text-gray-400">No students found</td></tr> : attendanceDetails.map((row, idx) => <tr key={`${row.student.id}-${idx}`} className="divide-x divide-gray-100 dark:divide-[#1A1A1A] odd:bg-white even:bg-slate-50/75 dark:odd:bg-[#0A0A0A] dark:even:bg-[#141414] transition-colors hover:bg-blue-50/40 dark:hover:bg-white/[0.04]"><td className="px-2 py-1.5 font-semibold text-gray-900 dark:text-slate-100 whitespace-nowrap">{row.student.full_name}</td><td className="px-1.5 py-1.5 text-center whitespace-nowrap">{getAralBadge(row.student.aral_level)}</td><td className="px-2 py-1.5 text-right tabular-nums font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">{row.present}</td><td className="px-2 py-1.5 text-right tabular-nums font-mono font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">{row.absent}</td><td className="px-2 py-1.5 text-right tabular-nums font-normal whitespace-nowrap"><span className={`tabular-nums ${getAttendanceRateCls(row.attendanceAverage)}`}>{smartPct(row.attendanceAverage)}%</span></td></tr>)}</tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ── Score Tab Content ── */}
          {activeAnalyticsTab === 'score' && (
            <>
              {/* 3 Score Summary Cards */}
              <div className="grid w-full gap-3 sm:grid-cols-3">
                <div className="rounded-md border border-emerald-500 dark:border-emerald-500 bg-white p-4 min-h-[100px] flex items-center gap-3.5 dark:bg-[#0A0A0A] shadow-sm">
                  <Check className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={3} />
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Passed Today</p>
                    <p className="text-2xl sm:text-3xl font-black text-emerald-900 dark:text-emerald-100 tracking-tight mt-0.5"><AnimatedCounter value={scoreSummary.passed} /></p>
                    <p className="mt-0.5 text-[11px] font-medium text-gray-500 dark:text-slate-400">Assessments scored 70% or greater today</p>
                  </div>
                </div>
                <div className="rounded-md border border-rose-500 dark:border-rose-500 bg-white p-4 min-h-[100px] flex items-center gap-3.5 dark:bg-[#0A0A0A] shadow-sm">
                  <X className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0" strokeWidth={3} />
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">Failed Today</p>
                    <p className="text-2xl sm:text-3xl font-black text-rose-900 dark:text-rose-100 tracking-tight mt-0.5"><AnimatedCounter value={scoreSummary.failed} /></p>
                    <p className="mt-0.5 text-[11px] font-medium text-gray-500 dark:text-slate-400">Assessments scored less than 70% today</p>
                  </div>
                </div>
                <div className="rounded-md border border-gray-200 bg-white p-4 min-h-[100px] flex flex-col justify-center dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-sm">
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-gray-900 dark:text-slate-100">Average Score Rate</p>
                    <p className={`text-2xl sm:text-3xl font-black tracking-tight mt-0.5 ${grades.filter((g) => g.component_type !== 'attendance' && g.remarks !== 'Not Taken').length === 0 ? 'text-gray-400 dark:text-slate-500' : getScoreRiskTextClass(avgScore)}`}>
                      {grades.filter((g) => g.component_type !== 'attendance' && g.remarks !== 'Not Taken').length === 0 ? '—' : <AnimatedCounter value={avgScore} decimals={avgScore % 1 !== 0 ? 1 : 0} suffix="%" />}
                    </p>
                    <p className="mt-0.5 text-[11px] font-medium text-gray-500 dark:text-slate-400">Class average score rate</p>
                  </div>
                </div>
              </div>

              {/* Score Trend Chart */}
              <div className="w-full rounded-md border border-gray-200 bg-white p-3.5 sm:p-5 dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-sm">
                <div className="flex flex-col gap-2 sm:gap-3 border-b border-gray-100 pb-3 sm:pb-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-[#1A1A1A]">
                  <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-w-0 sm:flex-1">
                    <h3 className="text-[11px] sm:text-sm font-bold uppercase text-gray-900 dark:text-slate-100 truncate">{scoreTrendTitle}</h3>
                    <div className="flex sm:hidden items-center gap-1.5 shrink-0 whitespace-nowrap text-[9px] font-semibold text-gray-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1"><span className="inline-block h-1.5 w-3.5 rounded-full bg-gradient-to-r from-[#22C55E] via-[#F59E0B] to-[#EF4444] shrink-0" />Average Score Rate</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-3 w-full sm:w-auto shrink-0">
                    <div className="hidden sm:flex items-center gap-3 text-xs font-semibold text-gray-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1.5"><span className="inline-block h-1.5 w-4 rounded-full bg-gradient-to-r from-[#22C55E] via-[#F59E0B] to-[#EF4444]" />Average Score Rate</span>
                    </div>
                    <div className="order-2 sm:order-1 flex items-center justify-end sm:justify-start gap-2 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      <StudentRiskFilter
                        rows={rows}
                        value={scoreScope}
                        onChange={(val) => {
                          setScoreScope(val);
                          setScoreTrendPage(0);
                        }}
                      />
                    </div>
                    <div className="order-1 sm:order-2 flex items-center justify-between sm:justify-end gap-1.5 sm:gap-3 w-full sm:w-auto flex-nowrap">
                      <SlidingPeriodToggle
                        options={['day', 'week', 'month'] as const}
                        value={scoreFilter}
                        onChange={(filter) => {
                          setScoreFilter(filter);
                          setScoreTrendPage(0);
                        }}
                        ariaLabel="Score trend period"
                        buttonClassName="px-1.5 sm:px-3 py-1 sm:py-1.5 text-[9px] sm:text-[10px]"
                      />
                      {/* Period navigation arrows */}
                      <div className="flex items-center gap-0.5 rounded-md bg-gray-100 p-0.5 dark:bg-[#111111] shrink-0" role="group" aria-label="Scroll between previous and present score records">
                        <button
                          type="button"
                          onClick={() => setScoreTrendPage((p) => p + 1)}
                          disabled={scoreTrendPage >= 10}
                          aria-label="Previous records"
                          title={scoreTrendPage >= 10 ? 'Earliest historical records reached' : 'Scroll to previous records'}
                          className="flex items-center justify-center h-[24px] w-[22px] sm:h-[26px] sm:w-[26px] rounded-sm text-gray-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#1E1E1E] hover:text-gray-900 dark:hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 dark:disabled:hover:bg-transparent dark:disabled:hover:text-slate-600 disabled:cursor-not-allowed transition-all cursor-pointer shadow-none hover:shadow-xs"
                        >
                          <ChevronLeft size={13} className="stroke-[2.5] sm:w-[14px] sm:h-[14px]" />
                        </button>
                        <span className="inline-flex items-center justify-center min-w-[78px] sm:w-[114px] px-0.5 sm:px-1 text-[9px] sm:text-[10px] font-bold text-center tabular-nums text-gray-600 dark:text-slate-300 whitespace-nowrap select-none">
                          {formatChartPeriodRange(scoreFilter, scoreTrendPage)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setScoreTrendPage((p) => Math.max(0, p - 1))}
                          disabled={scoreTrendPage === 0}
                          aria-label="Next records"
                          title={scoreTrendPage === 0 ? 'Viewing present records' : 'Scroll towards present records'}
                          className="flex items-center justify-center h-[24px] w-[22px] sm:h-[26px] sm:w-[26px] rounded-sm text-gray-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#1E1E1E] hover:text-gray-900 dark:hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 dark:disabled:hover:bg-transparent dark:disabled:hover:text-slate-600 disabled:cursor-not-allowed transition-all cursor-pointer shadow-none hover:shadow-xs"
                        >
                          <ChevronRight size={13} className="stroke-[2.5] sm:w-[14px] sm:h-[14px]" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="relative mt-4 h-64 sm:h-72 w-full rounded-md border border-gray-100 bg-gray-50/60 p-2.5 dark:border-[#1A1A1A] dark:bg-[#111111]">
                  <TrendChart
                    data={scoreTrend}
                    color="#0052B7"
                    emptyLabel={scoreFilter === 'day' ? 'No recorded score today' : scoreFilter === 'week' ? 'No recorded score this week' : 'No recorded score this month'}
                    valueLabel={selectedScoreStudent ? selectedScoreStudent.full_name : 'Class Average Score Rate'}
                    trendFilter={scoreFilter}
                  />
                </div>
              </div>

              {/* Student Score Details Table */}
              <div className="w-full overflow-hidden rounded-md border border-gray-200 bg-white dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-sm">
                <div className="overflow-hidden">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-gray-100 dark:border-[#1A1A1A]">
                    <div className="flex items-center justify-between">
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-slate-100 uppercase tracking-tight">STUDENT SCORE DETAILS</h3>
                        <p className="mt-0.5 text-[10px] sm:text-xs text-gray-500 dark:text-slate-400"><span className="font-bold text-gray-800 dark:text-slate-200">{scoreDetails.length}</span> Students</p>
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 w-full md:w-auto">
                      {/* Description Filter */}
                      <div className="flex bg-gray-100 dark:bg-[#111111] rounded-md p-0.5 gap-0.5 self-start sm:self-auto shrink-0 whitespace-nowrap overflow-x-auto no-scrollbar max-w-full">
                        {([
                          ['all', 'All'],
                          ['Intervention Activity', 'Intervention'],
                          ['milestone', assignedMilestone],
                        ] as const).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setScoreDescFilter(val)}
                            className={`rounded-sm px-2 sm:px-2.5 py-1 text-[9px] sm:text-[10px] uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                              scoreDescFilter === val
                                ? 'bg-[var(--brand)] text-white font-black shadow-sm'
                                : 'text-gray-500 dark:text-slate-400 font-bold hover:text-gray-900 dark:hover:text-slate-100'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <div className="relative w-full sm:w-48 shrink-0">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                        <input type="search" aria-label="Search score students" placeholder="Search student..." value={scoreSearch} onChange={(event) => setScoreSearch(event.target.value)} className="h-8 w-full rounded-md border border-gray-200 bg-gray-50 pl-8 pr-2.5 text-xs font-semibold text-gray-800 outline-none transition placeholder:text-gray-400 placeholder:font-normal focus:border-[var(--brand)] focus:bg-white focus:ring-1 focus:ring-[var(--brand)] dark:border-[#262626] dark:bg-[#111111] dark:text-slate-200" />
                      </div>
                    </div>
                  </div>

                  {/* Compact ARAL Level Legend Strip */}
                  <div className="px-3.5 sm:px-5 py-1.5 bg-slate-50/80 dark:bg-[#141414] border-b border-gray-100 dark:border-[#1A1A1A] flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-[10px] text-gray-500 dark:text-slate-400">
                    <span>
                      <strong className="font-semibold text-gray-700 dark:text-slate-300">Level:</strong> BSC (Basic), PLS (Plus), SMR (Summer)
                    </span>
                  </div>

                  {/* Mobile View (< 768px): Mobile-optimized table with sealed sticky student column */}
                  <div className="md:hidden overflow-x-auto mobile-scroll-table rounded-b-md bg-white dark:bg-[#111111]">
                    <table className="min-w-[560px] w-full border-separate border-spacing-0 text-xs" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
                      <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515]">
                        <tr className="bg-gray-50 dark:bg-[#151515]">
                          <th
                            onClick={() => handleDetailSort('student' as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}
                            className="sticky left-0 top-0 z-30 bg-gray-50 dark:bg-[#151515] w-[30%] min-w-[130px] px-2.5 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)] cursor-pointer select-none"
                          >
                            <span className="inline-flex items-center gap-1">
                              STUDENT
                              {scoreSortField === 'student' ? (
                                scoreSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                              ) : (
                                <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                              )}
                            </span>
                          </th>
                          {hasMultipleScoreAralLevels ? (
                            <th
                              onClick={() => handleDetailSort('aralLevel' as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}
                              className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[80px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                            >
                              <span className="inline-flex items-center gap-1 justify-center">
                                ARAL LEVEL
                                {scoreSortField === 'aralLevel' ? (
                                  scoreSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                                ) : (
                                  <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                                )}
                              </span>
                            </th>
                          ) : (
                            <th className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[80px] px-2 py-2 text-center text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] select-none">
                              ARAL LEVEL
                            </th>
                          )}
                          <th
                            onClick={() => handleDetailSort('description' as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}
                            className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[110px] px-2 py-2 text-left text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                          >
                            <span className="inline-flex items-center gap-1">
                              DESCRIPTION
                              {scoreSortField === 'description' ? (
                                scoreSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                              ) : (
                                <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                              )}
                            </span>
                          </th>
                          <th
                            onClick={() => handleDetailSort('passed' as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}
                            className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[65px] px-2 py-2 text-right text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                          >
                            <span className="inline-flex items-center gap-1 justify-end">
                              PASSED
                              {scoreSortField === 'passed' ? (
                                scoreSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                              ) : (
                                <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                              )}
                            </span>
                          </th>
                          <th
                            onClick={() => handleDetailSort('failed' as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}
                            className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[65px] px-2 py-2 text-right text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-r border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                          >
                            <span className="inline-flex items-center gap-1 justify-end">
                              FAILED
                              {scoreSortField === 'failed' ? (
                                scoreSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                              ) : (
                                <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                              )}
                            </span>
                          </th>
                          <th
                            onClick={() => handleDetailSort('scoreAverage' as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}
                            className="sticky top-0 z-20 bg-gray-50 dark:bg-[#151515] min-w-[90px] px-2 py-2 text-right text-[10.5px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 border-b border-gray-100 dark:border-[#1A1A1A] cursor-pointer select-none"
                          >
                            <span className="inline-flex items-center gap-1 justify-end">
                              SCORE AVG
                              {scoreSortField === 'scoreAverage' ? (
                                scoreSortAsc ? <ChevronUp className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-700 dark:text-slate-200" />
                              ) : (
                                <ArrowUpDown className="w-3.5 h-3.5 opacity-40 text-gray-500" />
                              )}
                            </span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="bg-white dark:bg-[#111111]">
                        {scoreDetails.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-8 text-center text-xs text-gray-400 dark:text-slate-500">
                              No students found
                            </td>
                          </tr>
                        ) : (
                          scoreDetails.map((row, idx) => (
                            <tr key={`mobile-score-${row.student.id}-${row.description}-${idx}`} className="group transition-colors hover:bg-gray-50/80 dark:hover:bg-[#151515]">
                              <td className="sticky left-0 z-10 bg-white group-hover:bg-gray-50 dark:bg-[#111111] dark:group-hover:bg-[#151515] px-2.5 py-2 font-bold text-gray-900 dark:text-slate-100 whitespace-nowrap border-b border-r border-gray-200 dark:border-[#222222] shadow-[3px_0_5px_-1px_rgba(0,0,0,0.06)] dark:shadow-[3px_0_5px_-1px_rgba(0,0,0,0.5)]">
                                <span className="block truncate max-w-[125px] text-xs font-bold text-gray-900 dark:text-slate-100 tracking-tight" title={row.student.full_name}>
                                  {row.student.full_name}
                                </span>
                              </td>
                              <td className="px-2 py-2 text-center border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                {getAralBadge(row.student.aral_level)}
                              </td>
                              <td className="px-2 py-2 text-left border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                <span className="text-xs font-semibold text-gray-700 dark:text-slate-300 block truncate max-w-[110px]" title={row.description}>
                                  {row.description}
                                </span>
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums font-mono font-bold text-emerald-600 dark:text-emerald-400 text-xs border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                {row.passed}
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums font-mono font-bold text-rose-600 dark:text-rose-400 text-xs border-b border-r border-gray-100 dark:border-[#1A1A1A]">
                                {row.failed}
                              </td>
                              <td className="px-2 py-2 text-right tabular-nums border-b border-gray-100 dark:border-[#1A1A1A]">
                                <span className={`text-xs tabular-nums ${getScoreAvgCls(row.scoreAverage)}`}>
                                  {smartPct(row.scoreAverage)}%
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Desktop View (>= 768px): Compact Single-Screen Table */}
                  <div className="hidden md:block overflow-x-auto table-scroll-container mobile-scroll-table w-full">
                    <table className="w-full divide-y divide-gray-100 dark:divide-[#1A1A1A] text-left text-[10px] xl:text-[10.5px] leading-tight font-normal" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
                      <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] shadow-xs">
                        <tr className="divide-x divide-gray-100 dark:divide-[#1A1A1A] bg-gray-50 dark:bg-[#151515]">
                          <SortHeader field="student" activeField={scoreSortField} ascending={scoreSortAsc} onSort={(field) => handleDetailSort(field as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}>Student</SortHeader>
                          {hasMultipleScoreAralLevels ? (
                            <SortHeader field="aralLevel" align="center" className="px-1.5" activeField={scoreSortField} ascending={scoreSortAsc} onSort={(field) => handleDetailSort(field as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}>Level</SortHeader>
                          ) : (
                            <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-1.5 py-1.5 text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 select-none text-center whitespace-nowrap">Level</th>
                          )}
                          <SortHeader field="description" activeField={scoreSortField} ascending={scoreSortAsc} onSort={(field) => handleDetailSort(field as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}>Description</SortHeader>
                          <SortHeader field="passed" align="right" activeField={scoreSortField} ascending={scoreSortAsc} onSort={(field) => handleDetailSort(field as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}>Total Passed</SortHeader>
                          <SortHeader field="failed" align="right" activeField={scoreSortField} ascending={scoreSortAsc} onSort={(field) => handleDetailSort(field as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}>Total Failed</SortHeader>
                          <SortHeader field="scoreAverage" align="right" activeField={scoreSortField} ascending={scoreSortAsc} onSort={(field) => handleDetailSort(field as ScoreDetailSortField, scoreSortField, setScoreSortField, setScoreSortAsc, scoreSortAsc)}>Avg. Score Rate</SortHeader>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-[#1A1A1A]">{scoreDetails.length === 0 ? <tr><td colSpan={6} className="px-4 py-10 text-center text-xs text-gray-400">No students found</td></tr> : scoreDetails.map((row, idx) => <tr key={`${row.student.id}-${row.description}-${idx}`} className="divide-x divide-gray-100 dark:divide-[#1A1A1A] odd:bg-white even:bg-slate-50/75 dark:odd:bg-[#0A0A0A] dark:even:bg-[#141414] transition-colors hover:bg-blue-50/40 dark:hover:bg-white/[0.04]"><td className="px-2 py-1.5 font-semibold text-gray-900 dark:text-slate-100 whitespace-nowrap">{row.student.full_name}</td><td className="px-1.5 py-1.5 text-center whitespace-nowrap">{getAralBadge(row.student.aral_level)}</td><td className="px-2 py-1.5 text-left"><span className="font-semibold text-gray-700 dark:text-slate-300">{row.description}</span></td><td className="px-2 py-1.5 text-right tabular-nums font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">{row.passed}</td><td className="px-2 py-1.5 text-right tabular-nums font-mono font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">{row.failed}</td><td className="px-2 py-1.5 text-right tabular-nums font-normal whitespace-nowrap"><span className={`tabular-nums ${getScoreAvgCls(row.scoreAverage)}`}>{smartPct(row.scoreAverage)}%</span></td></tr>)}</tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
      </div>

      <ExportAnalyticsReportModal
        isOpen={showExportAnalyticsModal}
        onClose={() => setShowExportAnalyticsModal(false)}
        currentUser={user}
        allStudents={allStudents}
        classSections={classSections}
        grades={rawGrades}
        attendanceLogs={rawAttendanceLogs}
        initialClassKey={matchedClass?.key || null}
        initialStudentId={riskScope !== 'all' ? riskScope : null}
      />
    </div>
  );
};

export default TutorAnalytics;
