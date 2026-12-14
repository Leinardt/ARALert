import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { authService } from '../../services/authService';
import { academicService } from '../../services/academicService';
import {
  computeStudentRiskRows,
  getAttendanceRiskTextClass,
  getRiskFactorText,
  getScoreRiskTextClass,
  type StudentRiskRow,
} from '../../utils/analyticsHelpers';
import { isNotTakenGrade, getCompositeFormulaDescription, getRiskRangeDescriptions, getRiskThresholds } from '../../config/academicConfig';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Info,
  Users,
} from 'lucide-react';
import type { Attendance, Grade, User } from '../../types';
import { getRecentSchoolWeekdays, formatChartPeriodRange } from '../../utils/studentFormatters';
import { SlidingPeriodToggle } from '../../components/SlidingTabs';

/* ─── Types & Helpers ─────────────────────────────────────────── */

type TrendFilter = 'day' | 'week' | 'month';

interface RiskTrendPoint {
  dateKey: string;
  label: string;
  high: number;
  moderate: number;
  medium?: number;
  low: number;
}

interface PerformanceRow {
  student: User;
  aral_level: string;
  attendanceRate: number;
  scoreAvg: number;
  compositeScore: number;
  riskTier: string;
  totalDays: number;
  scoreCount: number;
  neededPresentAttendance: number;
  neededPassedScores: number;
}

/** Always format table percentages with 2 fixed decimal places so decimals align vertically */
const smartPct = (n: number): string => (Number.isFinite(n) ? n.toFixed(2) : '0.00');

const getTierCls = (tier: string) => {
  switch (tier) {
    case 'Low':
      return 'badge-risk-low';
    case 'Moderate':
    case 'Medium':
      return 'badge-risk-moderate';
    default:
      return 'badge-risk-high';
  }
};


const getAttendanceRateCls = (rate: number) => `${getAttendanceRiskTextClass(rate)} font-semibold`;

const getScoreAvgCls = (score: number) => `${getScoreRiskTextClass(score)} font-semibold`;

const getCompositeScoreCls = (tier: string) => {
  if (tier === 'High') return 'text-risk-high text-rose-600 dark:text-rose-400 font-semibold';
  if (tier === 'Moderate' || tier === 'Medium') return 'text-risk-moderate text-amber-600 dark:text-amber-400 font-semibold';
  return 'text-risk-low text-emerald-600 dark:text-emerald-400 font-semibold';
};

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

const getStudentRiskFactorBikol = (row: PerformanceRow): string => {
  const thresholds = getRiskThresholds();
  const tier = row.riskTier.toLowerCase();
  const hasLowAttendance = row.totalDays > 0 && row.attendanceRate <= thresholds.highAttendanceGate;
  const hasLowScore = row.scoreCount > 0 && row.scoreAvg < 75;

  if (tier === 'high') {
    if (hasLowAttendance && hasLowScore) {
      return `Hamubo an imo attendance (${thresholds.highAttendanceGate}% o mas hamubo) kag hamubo man an imo average na score.`;
    }
    if (hasLowAttendance) {
      return `Hamubo an imo attendance (${thresholds.highAttendanceGate}% o mas hamubo), kaya nasa High Risk bisan maayo an imo score.`;
    }
    if (hasLowScore) {
      return 'Hamubo an imo average na score bisan regular an imo pag-attend.';
    }
    return 'Hamubo an imo average na attendance kag score.';
  }

  if (tier === 'moderate' || tier === 'medium') {
    const modAttendance = row.totalDays > 0 && row.attendanceRate < thresholds.lowMinComposite;
    const modScore = row.scoreCount > 0 && row.scoreAvg < thresholds.lowMinComposite;
    if (modAttendance && modScore) {
      return 'Medyo hamubo sa target an imo attendance kag score — kinahanglan bantayan.';
    }
    if (modAttendance) {
      return 'Medyo hamubo sa target an imo attendance — kinahanglan bantayan.';
    }
    if (modScore) {
      return 'Medyo hamubo sa target an imo average na score — kinahanglan bantayan.';
    }
    return 'Tama-tama an imo standing — padayon sa pagbantay.';
  }

  return 'Maayo an imo attendance kag mga score sa klase.';
};

const RiskCalculationInfo: React.FC = () => (
  <span className="group relative inline-flex items-center gap-2 rounded-full transition hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/5">
    <button
      type="button"
      aria-label="Show how risk is calculated"
      className="cursor-pointer text-left outline-none leading-tight"
    >
      <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 dark:text-slate-200">
        PAANO GINCOMPUTE AN RISK LEVEL
      </span>
      <span className="block text-[9.5px] font-medium text-gray-500 dark:text-slate-400">
        How Risk Level Is Calculated
      </span>
    </button>
    <button
      type="button"
      aria-label="Show how risk is calculated"
      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-gray-500 dark:text-slate-400 opacity-70 transition hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/30"
    >
      <Info className="h-3.5 w-3.5" />
    </button>
    <span className="pointer-events-none absolute left-0 top-full mt-2 sm:left-full sm:top-1/2 sm:mt-0 sm:ml-2 z-20 hidden w-72 sm:w-80 max-w-[calc(100vw-2rem)] sm:-translate-y-1/2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-2.5 sm:px-3 sm:py-2 text-left leading-relaxed text-slate-800 dark:text-white shadow-lg group-hover:block group-focus-within:block">
      <span className="block text-[11px] font-bold">
        60% kay hali sa imo scores sa mga activities kag 40% naman kay hali sa imo attendance.
      </span>
      <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400 mt-1">
        {getCompositeFormulaDescription()}
      </span>
    </span>
  </span>
);

/* ─── Risk Trend Builders & Stacked Bar Chart Component ───────────── */

const buildRiskTrendPoints = (
  students: User[],
  grades: Grade[],
  attendanceLogs: Attendance[],
  filter: TrendFilter,
  pageOffset: number = 0
): RiskTrendPoint[] => {
  const studentIds = new Set(students.map((student) => String(student.id)));
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayMs = 24 * 60 * 60 * 1000;
  const formatDate = (date: Date) => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  let periods: { start: Date; end: Date; label: string; dateKey: string }[];
  if (filter === 'day') {
    const count = 10 * (pageOffset + 1);
    const allSchoolDays = getRecentSchoolWeekdays(count, now);
    const schoolDays = allSchoolDays.slice(0, 10);
    periods = schoolDays.map((d) => {
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
      const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0);
      return { start, end, label: formatDate(start), dateKey: start.toISOString().slice(0, 10) };
    });
  } else {
    const periodCount = 6;
    periods = Array.from({ length: periodCount }, (_, index) => {
      const totalOffset = (periodCount - 1 - index) + pageOffset * periodCount;
      let start: Date;
      let end: Date;
      let label: string;
      if (filter === 'month') {
        start = new Date(now.getFullYear(), now.getMonth() - totalOffset, 1);
        end = new Date(now.getFullYear(), now.getMonth() - totalOffset + 1, 1);
        label = start.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
      } else {
        const dayOfWeek = now.getDay();
        const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        const currentWeekMon = new Date(startOfToday.getTime() + diffToMon * dayMs);
        start = new Date(currentWeekMon.getTime() - totalOffset * 7 * dayMs);
        const fri = new Date(start.getTime() + 4 * dayMs);
        end = new Date(start.getTime() + 5 * dayMs);
        label = `${formatDate(start)} – ${formatDate(fri)}`;
      }
      return { start, end, label, dateKey: start.toISOString().slice(0, 10) };
    });
  }

  const points = periods.map((period) => {
    const periodGrades = grades.filter((grade) => (
      studentIds.has(String(grade.student))
      && !isNotTakenGrade(grade)
      && (grade.date_logged || grade.created_at)
      && new Date(`${(grade.date_logged || grade.created_at || '').slice(0, 10)}T00:00:00`) < period.end
    ));
    const periodAttendance = attendanceLogs.filter((log) => (
      studentIds.has(String(log.user))
      && log.date
      && new Date(`${log.date.slice(0, 10)}T00:00:00`) < period.end
    ));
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

  if (pageOffset > 0 && points.every(({ point }) => point === null)) {
    return periods.map((period) => ({
      dateKey: period.dateKey,
      label: period.label,
      high: 0,
      moderate: 0,
      medium: 0,
      low: 0,
    }));
  }

  const firstRecordedPoint = points.find(({ point }) => point !== null)?.point;
  if (!firstRecordedPoint) {
    const snapshot = computeStudentRiskRows(students, [], []);
    const defaultPoint = {
      high: snapshot.filter((row) => row.riskTier === 'High').length,
      moderate: snapshot.filter((row) => row.riskTier === 'Moderate' || row.riskTier === 'Medium').length,
      medium: snapshot.filter((row) => row.riskTier === 'Moderate' || row.riskTier === 'Medium').length,
      low: snapshot.filter((row) => row.riskTier === 'Low').length,
    };
    return periods.map((period) => ({
      dateKey: period.dateKey,
      label: period.label,
      ...defaultPoint,
    }));
  }
  let lastPoint = firstRecordedPoint;
  return points.map(({ period, point }) => {
    if (point) {
      lastPoint = point;
      return point;
    }
    return { dateKey: period.dateKey, label: period.label, high: lastPoint.high, moderate: lastPoint.moderate ?? lastPoint.medium ?? 0, medium: lastPoint.medium ?? lastPoint.moderate ?? 0, low: lastPoint.low };
  });
};

const formatShortDateRange = (label: string): string => {
  const match = label.match(/^([A-Za-z]+)\s+(\d+)\s*[–—\-]\s*([A-Za-z]+)\s+(\d+)$/);
  if (match) {
    const [, m1, d1, m2, d2] = match;
    if (m1.toLowerCase() === m2.toLowerCase()) {
      return `${m1} ${d1}–${d2}`;
    }
    return `${m1} ${d1} – ${m2} ${d2}`;
  }
  return label;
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
  const paddingTop = 15;
  const paddingBottom = 32;
  const chartWidth = Math.max(10, width - paddingLeft - paddingRight);
  const chartHeight = height - paddingTop - paddingBottom;
  const maxValue = isSingleStudent ? 1 : Math.max(5, Math.ceil(total / 5) * 5);
  const axisSteps = isSingleStudent
    ? [0, 1]
    : Array.from({ length: maxValue / 5 + 1 }, (_, index) => index * 5);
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

  const desktopAnimationKey = `student_desktop_bars_${data.length}_${isSingleStudent}_${studentName || 'all'}_${data.map((d) => `${d.high}-${d.moderate ?? d.medium ?? 0}-${d.low}`).join('_')}`;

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
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 font-semibold text-[8px]"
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
                  className="fill-slate-500 font-semibold text-[8px]"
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
}> = ({ data, isSingleStudent, studentName, trendFilter }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState({ width: 320, height: 196 });

  useEffect(() => {
    if (!containerRef.current) return;
    const updateSize = () => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width > 0) {
        setDimensions({
          width: Math.round(rect.width),
          height: 196,
        });
      }
    };
    updateSize();

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width } = entry.contentRect;
        if (width > 0) {
          setDimensions({
            width: Math.round(width),
            height: 196,
          });
        }
      }
    });

    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  const { width, height } = dimensions;
  const paddingLeft = isSingleStudent ? 24 : 34;
  const paddingRight = 16;
  const paddingTop = 14;
  const paddingBottom = trendFilter === 'month' ? 24 : 34;

  const chartWidth = Math.max(10, width - paddingLeft - paddingRight);
  const chartHeight = Math.max(10, height - paddingTop - paddingBottom);

  const axisSteps = isSingleStudent ? [0, 1] : [0, 25, 50, 75, 100];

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

  const mobileAnimationKey = `student_mobile_bars_${data.length}_${isSingleStudent}_${studentName || 'all'}_${data.map((d) => `${d.high}-${d.moderate ?? d.medium ?? 0}-${d.low}`).join('_')}`;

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
          const y = paddingTop + chartHeight - (isSingleStudent ? value * chartHeight : (value / 100) * chartHeight);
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

            const highCount = point.high || 0;
            const medCount = point.moderate ?? point.medium ?? 0;
            const lowCount = point.low || 0;
            const pointTotal = isSingleStudent ? 1 : (highCount + medCount + lowCount || 1);

            const lowPct = (lowCount / pointTotal) * 100;
            const medPct = (medCount / pointTotal) * 100;
            const highPct = (highCount / pointTotal) * 100;

            const lowH = (lowPct / 100) * chartHeight;
            const medH = (medPct / 100) * chartHeight;
            const highH = (highPct / 100) * chartHeight;

            const segments = [
              { key: 'low', color: '#22C55E', height: lowH, count: lowCount, pct: lowPct },
              { key: 'moderate', color: '#F59E0B', height: medH, count: medCount, pct: medPct },
              { key: 'high', color: '#EF4444', height: highH, count: highCount, pct: highPct },
            ];

            let currentY = paddingTop + chartHeight;
            const isHovered = hoveredIdx === index;

            return (
              <g
                key={point.dateKey}
                onMouseEnter={() => setHoveredIdx(index)}
                onMouseLeave={() => setHoveredIdx(null)}
                onTouchStart={() => setHoveredIdx(hoveredIdx === index ? null : index)}
                onClick={() => setHoveredIdx(hoveredIdx === index ? null : index)}
                className="cursor-pointer"
              >
                {/* Stacked Bar segments: green, orange, red */}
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
                {isHovered && (
                  <rect
                    x={x - barWidth / 2 - 2}
                    y={paddingTop + chartHeight - (lowH + medH + highH) - 2}
                    width={barWidth + 4}
                    height={lowH + medH + highH + 4}
                    fill="none"
                    strokeWidth="1.5"
                    rx={4}
                    className="pointer-events-none stroke-black dark:stroke-white opacity-80"
                  />
                )}

                {/* Complete X-Axis Date Labels Under Every Bar */}
                {(() => {
                  const labelAnchor = index === 0 ? 'start' : index === data.length - 1 ? 'end' : 'middle';
                  const labelX = index === 0 ? paddingLeft : index === data.length - 1 ? width - paddingRight : x;
                  return line2 ? (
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
                  );
                })()}

                {/* Hit region */}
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

      {/* Floating Mobile Tooltip */}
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

const RiskTrendChart: React.FC<{
  data: RiskTrendPoint[];
  total: number;
  isSingleStudent: boolean;
  studentName?: string;
  trendFilter: TrendFilter;
}> = ({ data, total, isSingleStudent, studentName, trendFilter }) => {
  if (data.length === 0) {
    return (
      <div className="flex h-52 flex-col items-center justify-center gap-0.5 text-center">
        <span className="text-xs font-bold text-gray-600 dark:text-slate-300">Wara pa sin datos san Risk Trend.</span>
        <span className="text-[11px] text-gray-400 dark:text-slate-500">No risk trend data</span>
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

/* ─── Main StudentAnalytics Component ─────────────────────────── */

export const StudentAnalytics: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const performanceDetailsRef = useRef<HTMLDivElement>(null);
  const hasScrolledToHashRef = useRef(false);
  const [trendFilter, setTrendFilter] = useState<TrendFilter>('week');
  const [trendPage, setTrendPage] = useState<number>(0);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<Attendance[]>([]);
  const [liveCustomRemark, setLiveCustomRemark] = useState<string>(user?.custom_risk_remark || '');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (location.hash !== '#student-performance-details') {
      hasScrolledToHashRef.current = false;
      return;
    }
    if (!isLoading && !hasScrolledToHashRef.current && performanceDetailsRef.current) {
      hasScrolledToHashRef.current = true;
      requestAnimationFrame(() => {
        performanceDetailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [location.hash, isLoading]);

  // Fetch Student Records
  const fetchStudentData = async () => {
    if (!user) return;
    setIsLoading(true);
    setError(null);
    try {
      const [gradesData, attData, freshProfile] = await Promise.all([
        academicService.getGrades({ student_id: String(user.id) }),
        academicService.getAttendanceHistory({ user_id: user.id }),
        authService.getProfile().catch(() => null),
      ]);

      const myGrades = Array.isArray(gradesData)
        ? gradesData.filter((g) => String(g.student) === String(user.id))
        : [];
      const myAtt = Array.isArray(attData)
        ? attData.filter((a) => String(a.user) === String(user.id))
        : [];

      setGrades(myGrades);
      setAttendanceLogs(myAtt);
      setLiveCustomRemark(freshProfile?.custom_risk_remark ?? user.custom_risk_remark ?? '');
    } catch (err: any) {
      console.error('Failed to load student analytics:', err);
      setError(err?.response?.data?.detail || 'Failed to load student analytics data.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchStudentData();
  }, [user]);

  // Compute student risk row using the 60% Academic Score / 40% Attendance formula with <= 75% attendance gate override
  const riskRow: StudentRiskRow | null = useMemo(() => {
    if (!user) return null;
    const rows = computeStudentRiskRows([user], grades, attendanceLogs);
    return rows[0] || null;
  }, [user, grades, attendanceLogs]);

  const studentRiskTier = riskRow?.riskTier || 'Low';

  // ── Risk Trend Points Generation (Specific to this student) ─────────

  const riskTrend = useMemo(() => {
    if (!user) return [];
    return buildRiskTrendPoints([user], grades, attendanceLogs, trendFilter, trendPage);
  }, [user, grades, attendanceLogs, trendFilter, trendPage]);

  // ── Performance Details Table Rows ──────────────────────────────────

  const performanceRows: PerformanceRow[] = useMemo(() => {
    if (!user || !riskRow) return [];
    return [
      {
        student: user,
        aral_level: user.aral_level || 'basic',
        attendanceRate: riskRow.attendanceRate,
        scoreAvg: riskRow.scoreAvg,
        compositeScore: riskRow.compositeScore,
        riskTier: riskRow.riskTier,
        totalDays: riskRow.totalDays,
        scoreCount: riskRow.scoreCount,
        neededPresentAttendance: riskRow.neededPresentAttendance,
        neededPassedScores: riskRow.neededPassedScores,
      },
    ];
  }, [user, riskRow]);

  const studentFirstName = user?.first_name || user?.full_name?.trim().split(' ')[0] || 'Student';

  // ── Loading Skeleton ────────────────────────────────────────────────

  if (isLoading) {
    return (
      <div
        className="space-y-4 skeleton-container"
        style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}
      >
        {/* 3 Summary KPI Cards Skeleton */}
        <div className="grid gap-3 sm:grid-cols-3 skeleton-row-1">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] shadow-sm p-4 min-h-[100px] flex items-center gap-3.5 animate-pulse"
            >
              <div className="w-10 h-10 rounded-md bg-gray-200 dark:bg-gray-800 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="h-2.5 w-24 rounded bg-gray-200 dark:bg-gray-800 mb-2" />
                <div className="h-6 w-16 rounded bg-gray-200 dark:bg-gray-800" />
                <div className="h-2 w-36 rounded bg-gray-100 dark:bg-gray-800/60 mt-2" />
              </div>
            </div>
          ))}
        </div>

        {/* Chart Card Skeleton */}
        <div className="w-full rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] shadow-sm p-5 animate-pulse skeleton-row-2">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3.5 border-b border-gray-100 dark:border-[#1A1A1A]">
            <div className="space-y-1.5">
              <div className="h-4 w-52 rounded bg-gray-200 dark:bg-gray-800" />
              <div className="h-3 w-40 rounded bg-gray-100 dark:bg-gray-800" />
            </div>
            <div className="flex items-center gap-3">
              <div className="h-7 w-28 rounded-md bg-gray-100 dark:bg-gray-800" />
            </div>
          </div>
          <div className="mt-4">
            <div className="h-52 w-full rounded-md bg-gray-50/60 dark:bg-[#111111] border border-gray-100 dark:border-[#1A1A1A]" />
          </div>
        </div>

        {/* Bottom Table Skeleton */}
        <div className="bg-white dark:bg-[#111111] border border-gray-200 dark:border-[#1A1A1A] rounded-md shadow-sm p-5 space-y-4 animate-pulse">
          <div className="h-4 w-44 rounded bg-gray-200 dark:bg-gray-800" />
          <div className="space-y-2 pt-2">
            {[1, 2, 3].map((k) => (
              <div key={k} className="h-10 rounded-md bg-gray-100 dark:bg-gray-800/70" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ── Error View ──────────────────────────────────────────────────────

  if (error) {
    return (
      <div className="flex items-start gap-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 rounded-md p-4">
        <AlertCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-bold">Failed to load analytics</p>
          <p className="text-xs mt-0.5 text-rose-700 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={fetchStudentData}
            className="mt-3 px-4 py-1.5 bg-rose-600 text-white rounded-md text-xs font-bold hover:bg-rose-700 transition cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="space-y-4 data-loaded-content"
      style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}
    >
      {/* ── 3 Risk Level Summary Cards (Active is colored, others inactive gray) ── */}
      <div className="grid gap-3 sm:grid-cols-3">
        {/* 1. HIGH RISK CARD */}
        <div
          className={`relative rounded-md border p-4 min-h-[100px] flex flex-col justify-center transition-all duration-200 shadow-sm ${
            studentRiskTier === 'High'
              ? 'border-rose-500 dark:border-rose-500 bg-white dark:bg-[#111111] hover:border-rose-600 dark:hover:border-rose-400'
              : 'border-gray-200 bg-gray-50/70 dark:border-[#1A1A1A] dark:bg-[#111111] opacity-60'
          }`}
        >
          <div className="absolute right-3 top-3">
            <RiskRangeInfo range={getRiskRangeDescriptions().high} />
          </div>
          <div className="min-w-0">
            {studentRiskTier === 'High' && (
              <div className="leading-tight mb-0.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-900 dark:text-white truncate">
                  AN YANA NA RISK LEVEL NI {studentFirstName.toUpperCase()}
                </p>
                <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 truncate">
                  {studentFirstName}'s Current Risk Level
                </p>
              </div>
            )}
            <p
              className={`text-xl font-extrabold mt-0.5 ${
                studentRiskTier === 'High'
                  ? 'text-risk-high'
                  : 'text-gray-400 dark:text-slate-500'
              }`}
            >
              HIGH RISK
            </p>
            <p className="mt-1 text-[11px] font-bold text-gray-800 dark:text-slate-200 leading-snug">
              Kinahanglan dayon san bulig kag gabay san tutor.
            </p>
            <p className="text-[10px] font-normal text-gray-500 dark:text-slate-400 leading-snug">
              Needs immediate help and guidance from your tutor.
            </p>
          </div>
        </div>

        {/* 2. MODERATE RISK CARD */}
        <div
          className={`relative rounded-md border p-4 min-h-[100px] flex flex-col justify-center transition-all duration-200 shadow-sm ${
            (studentRiskTier === 'Moderate' || studentRiskTier === 'Medium')
              ? 'border-amber-500 dark:border-amber-500 bg-white dark:bg-[#111111] hover:border-amber-600 dark:hover:border-amber-400'
              : 'border-gray-200 bg-gray-50/70 dark:border-[#1A1A1A] dark:bg-[#111111] opacity-60'
          }`}
        >
          <div className="absolute right-3 top-3">
            <RiskRangeInfo range={getRiskRangeDescriptions().moderate} />
          </div>
          <div className="min-w-0">
            {(studentRiskTier === 'Moderate' || studentRiskTier === 'Medium') && (
              <div className="leading-tight mb-0.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-900 dark:text-white truncate">
                  AN YANA NA RISK LEVEL NI {studentFirstName.toUpperCase()}
                </p>
                <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 truncate">
                  {studentFirstName}'s Current Risk Level
                </p>
              </div>
            )}
            <p
              className={`text-xl font-extrabold mt-0.5 ${
                (studentRiskTier === 'Moderate' || studentRiskTier === 'Medium')
                  ? 'text-risk-moderate'
                  : 'text-gray-400 dark:text-slate-500'
              }`}
            >
              MODERATE RISK
            </p>
            <p className="mt-1 text-[11px] font-bold text-gray-800 dark:text-slate-200 leading-snug">
              Kinahanglan bantayan an imo attendance kag mga scores.
            </p>
            <p className="text-[10px] font-normal text-gray-500 dark:text-slate-400 leading-snug">
              Keep an eye on your attendance and activity scores.
            </p>
          </div>
        </div>

        {/* 3. LOW RISK CARD */}
        <div
          className={`relative rounded-md border p-4 min-h-[100px] flex flex-col justify-center transition-all duration-200 shadow-sm ${
            studentRiskTier === 'Low'
              ? 'border-emerald-500 dark:border-emerald-500 bg-white dark:bg-[#111111] hover:border-emerald-600 dark:hover:border-emerald-400'
              : 'border-gray-200 bg-gray-50/70 dark:border-[#1A1A1A] dark:bg-[#111111] opacity-60'
          }`}
        >
          <div className="absolute right-3 top-3">
            <RiskRangeInfo range={getRiskRangeDescriptions().low} />
          </div>
          <div className="min-w-0">
            {studentRiskTier === 'Low' && (
              <div className="leading-tight mb-0.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-900 dark:text-white truncate">
                  AN YANA NA RISK LEVEL NI {studentFirstName.toUpperCase()}
                </p>
                <p className="text-[9px] font-medium text-gray-500 dark:text-slate-400 truncate">
                  {studentFirstName}'s Current Risk Level
                </p>
              </div>
            )}
            <p
              className={`text-xl font-extrabold mt-0.5 ${
                studentRiskTier === 'Low'
                  ? 'text-risk-low'
                  : 'text-gray-400 dark:text-slate-500'
              }`}
            >
              LOW RISK
            </p>
            <p className="mt-1 text-[11px] font-bold text-gray-800 dark:text-slate-200 leading-snug">
              Maayo an imo performance sa klase. Padayon lang!
            </p>
            <p className="text-[10px] font-normal text-gray-500 dark:text-slate-400 leading-snug">
              Doing well in ARAL classes. Keep it up!
            </p>
          </div>
        </div>
      </div>

      {/* ── Risk Level Trend Chart ── */}
      <section
        className="rounded-md border border-gray-200 bg-white px-3 py-3.5 sm:p-5 dark:border-[#1A1A1A] dark:bg-[#111111] shadow-sm"
        aria-labelledby="risk-overview-heading"
      >
        <div className="flex flex-col gap-2 sm:gap-1.5 border-b border-gray-100 pb-2.5 sm:pb-3.5 dark:border-[#1A1A1A] min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 min-w-0">
            <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-w-0 sm:flex-1">
              <div className="min-w-0">
                <h3
                  id="risk-overview-heading"
                  className="text-[11px] sm:text-sm font-bold uppercase tracking-tight text-gray-900 dark:text-slate-100 truncate leading-tight"
                  title="TSART SAN PAGBAG-O SAN RISK LEVEL — Risk Level Trend Chart"
                >
                  TSART SAN PAGBAG-O SAN RISK LEVEL
                </h3>
                <p className="text-[9.5px] sm:text-[10px] font-medium text-gray-500 dark:text-slate-400 truncate leading-tight">
                  Risk Level Trend Chart
                </p>
              </div>
              {/* Mobile Legend Row (< 640px) inline with Chart Name */}
              <div className="flex sm:hidden items-center gap-1.5 shrink-0 whitespace-nowrap text-[9px] font-semibold text-gray-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: '#EF4444' }} />
                  High
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: '#F59E0B' }} />
                  Moderate
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: '#22C55E' }} />
                  Low
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-3 w-full sm:w-auto shrink-0 flex-nowrap">
              <div className="hidden sm:flex items-center gap-3 text-xs font-semibold text-gray-600 dark:text-slate-300 shrink-0 whitespace-nowrap">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: '#EF4444' }} />
                  High Risk
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: '#F59E0B' }} />
                  Moderate Risk
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: '#22C55E' }} />
                  Low Risk
                </span>
              </div>
              <SlidingPeriodToggle
                options={['day', 'week', 'month'] as const}
                value={trendFilter}
                onChange={(filter) => {
                  setTrendFilter(filter);
                  setTrendPage(0);
                }}
                ariaLabel="Filter risk chart by time period"
                buttonClassName="px-1.5 sm:px-2.5 py-1 text-[9px] sm:text-[10px]"
                optionLabels={{
                  day: { primary: 'Adlaw', secondary: 'Day' },
                  week: { primary: 'Semana', secondary: 'Week' },
                  month: { primary: 'Bulan', secondary: 'Month' },
                }}
              />
              {/* Period navigation arrows */}
              <div className="flex items-center gap-0.5 rounded-md bg-gray-100 p-0.5 dark:bg-[#111111] shrink-0" role="group" aria-label="Scroll between previous and present records">
                <button
                  type="button"
                  onClick={() => setTrendPage((p) => p + 1)}
                  disabled={trendPage >= 10}
                  aria-label="Previous records"
                  title={trendPage >= 10 ? 'Earliest historical records reached' : 'Scroll to previous records'}
                  className="flex items-center justify-center h-[24px] w-[22px] sm:h-[26px] sm:w-[26px] rounded-sm text-gray-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#1E1E1E] hover:text-gray-900 dark:hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 dark:disabled:hover:bg-transparent dark:disabled:hover:text-slate-600 disabled:cursor-not-allowed transition-all cursor-pointer shadow-none hover:shadow-xs"
                >
                  <ChevronLeft size={14} className="stroke-[2.5]" />
                </button>
                <span className="inline-flex items-center justify-center min-w-[78px] sm:w-[114px] px-1 text-[9px] sm:text-[10px] font-bold text-center tabular-nums text-gray-600 dark:text-slate-300 whitespace-nowrap select-none">
                  {formatChartPeriodRange(trendFilter, trendPage)}
                </span>
                <button
                  type="button"
                  onClick={() => setTrendPage((p) => Math.max(0, p - 1))}
                  disabled={trendPage === 0}
                  aria-label="Next records"
                  title={trendPage === 0 ? 'Viewing present records' : 'Scroll towards present records'}
                  className="flex items-center justify-center h-[24px] w-[22px] sm:h-[26px] sm:w-[26px] rounded-sm text-gray-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#1E1E1E] hover:text-gray-900 dark:hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 dark:disabled:hover:bg-transparent dark:disabled:hover:text-slate-600 disabled:cursor-not-allowed transition-all cursor-pointer shadow-none hover:shadow-xs"
                >
                  <ChevronRight size={14} className="stroke-[2.5]" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-3 sm:mt-4">
          <div className="relative rounded-md border border-gray-100 bg-gray-50/60 px-2 py-2.5 sm:p-2.5 dark:border-[#1A1A1A] dark:bg-[#111111]">
            <RiskTrendChart
              data={riskTrend}
              total={1}
              isSingleStudent={true}
              studentName={user?.full_name || studentFirstName}
              trendFilter={trendFilter}
            />
          </div>
        </div>
      </section>

      {/* ── Student Performance Details Table ── */}
      <div id="student-performance-details" ref={performanceDetailsRef} className="space-y-2 scroll-mt-4">
        <div className="flex items-center gap-2 px-1 text-xs text-gray-500" style={{ fontFamily: 'var(--font-body)' }}>
          <RiskCalculationInfo />
        </div>
        <div className="bg-white rounded-md border border-gray-200 overflow-hidden dark:border-[#1A1A1A] dark:bg-[#111111] shadow-sm">
          <div className="px-5 py-3 border-b border-gray-100 dark:border-[#1A1A1A]">
            <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-slate-100 uppercase leading-tight">
              DETALYE SAN PERFORMANCE NI {studentFirstName.toUpperCase()}
            </h3>
            <p className="text-[10px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5">
              {studentFirstName}'s Performance Details
            </p>
          </div>

          {performanceRows.length === 0 ? (
            <div className="py-12 text-center space-y-1">
              <Users className="w-8 h-8 mx-auto text-gray-200 dark:text-gray-700" />
              <p className="text-xs font-bold text-gray-600 dark:text-slate-300">Wara pa sin naka-record.</p>
              <p className="text-[11px] text-gray-400 dark:text-slate-500">No records found</p>
            </div>
          ) : (
            <div className="overflow-x-auto table-scroll-container mobile-scroll-table w-full">
              <table className="w-full divide-y divide-gray-100 dark:divide-[#1A1A1A] text-left text-[10px] xl:text-[10.5px] leading-tight font-normal" style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}>
                <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] shadow-xs">
                  <tr className="divide-x divide-gray-100 dark:divide-[#1A1A1A] bg-gray-50 dark:bg-[#151515]">
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">STUDENT</th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-right text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">AVG. ATT.</th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-right text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">AVG. SCORE</th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-right text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">COMPOSITE</th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-center text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">RISK LEVEL</th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">RISK FACTOR</th>
                    <th className="sticky top-0 z-10 bg-gray-50 dark:bg-[#151515] border-b border-gray-200 dark:border-[#222222] px-2 py-1.5 text-left text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-wide text-gray-600 dark:text-slate-300 whitespace-nowrap">RISK LEVEL REMARKS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-[#1A1A1A]">
                  {performanceRows.map((row) => (
                    <tr key={row.student.id} className="divide-x divide-gray-100 dark:divide-[#1A1A1A] odd:bg-white even:bg-slate-50/75 dark:odd:bg-[#0A0A0A] dark:even:bg-[#141414] transition-colors hover:bg-blue-50/40 dark:hover:bg-white/[0.04]">
                      <td className="px-2 py-1.5 align-middle whitespace-nowrap">
                        <div>
                          <div className="font-semibold text-gray-900 dark:text-slate-100">{row.student.full_name}</div>
                          <div className="text-[9.5px] text-gray-400 dark:text-slate-500 font-mono">LRN: {row.student.lrn || 'N/A'}</div>
                        </div>
                      </td>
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
                      <td className="px-2 py-1.5 align-middle text-center whitespace-nowrap">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wide border ${getTierCls(row.riskTier)}`}>
                          {row.riskTier}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 align-middle">
                        <div
                          className={`rounded px-2 py-1 leading-snug border ${
                            row.riskTier === 'High'
                              ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-200'
                              : row.riskTier === 'Moderate' || row.riskTier === 'Medium'
                                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-200'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-900/40 dark:text-emerald-200'
                          }`}
                        >
                          <p className="text-[10px] font-bold">{getStudentRiskFactorBikol(row)}</p>
                          <p className="text-[9px] font-normal opacity-80 mt-0.5">{getRiskFactorText(row)}</p>
                        </div>
                      </td>
                      <td className="px-2 py-1.5 align-middle">
                        <div className="space-y-1">
                          {row.riskTier === 'High' ? (
                            <div className="flex flex-col gap-1">
                              {row.neededPresentAttendance > 0 && (
                                <div className="rounded bg-rose-50 px-2 py-1 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 leading-snug">
                                  <p className="text-[10px] font-bold">Kinahanglan pa san +{row.neededPresentAttendance} na Present sa klase para tumaas an risk level.</p>
                                  <p className="text-[9px] font-normal opacity-80">Need +{row.neededPresentAttendance} more Present records to improve risk level.</p>
                                </div>
                              )}
                              {row.neededPassedScores > 0 && (
                                <div className="rounded bg-rose-50 px-2 py-1 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 leading-snug">
                                  <p className="text-[10px] font-bold">Kinahanglan pa san +{row.neededPassedScores} na pasado na activity para tumaas an risk level.</p>
                                  <p className="text-[9px] font-normal opacity-80">Need +{row.neededPassedScores} more Passed records to improve risk level.</p>
                                </div>
                              )}
                              {row.neededPresentAttendance === 0 && row.neededPassedScores === 0 && (
                                <div className="rounded bg-rose-50 px-2 py-1 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 leading-snug">
                                  <p className="text-[10px] font-bold">Kinahanglan pa san +1 na pasado na activity para tumaas an risk level.</p>
                                  <p className="text-[9px] font-normal opacity-80">Need +1 more Passed record to improve risk level.</p>
                                </div>
                              )}
                            </div>
                          ) : (row.riskTier === 'Moderate' || row.riskTier === 'Medium') ? (
                            <div className="flex flex-col gap-1">
                              {row.neededPresentAttendance > 0 && (
                                <div className="rounded bg-amber-50 px-2 py-1 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 leading-snug">
                                  <p className="text-[10px] font-bold">Kinahanglan pa san +{row.neededPresentAttendance} na Present sa klase para tumaas an risk level.</p>
                                  <p className="text-[9px] font-normal opacity-80">Need +{row.neededPresentAttendance} more Present records to improve risk level.</p>
                                </div>
                              )}
                              {row.neededPassedScores > 0 && (
                                <div className="rounded bg-amber-50 px-2 py-1 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 leading-snug">
                                  <p className="text-[10px] font-bold">Kinahanglan pa san +{row.neededPassedScores} na pasado na activity para tumaas an risk level.</p>
                                  <p className="text-[9px] font-normal opacity-80">Need +{row.neededPassedScores} more Passed records to improve risk level.</p>
                                </div>
                              )}
                              {row.neededPresentAttendance === 0 && row.neededPassedScores === 0 && (
                                <div className="rounded bg-amber-50 px-2 py-1 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 leading-snug">
                                  <p className="text-[10px] font-bold">Tama-tama an imo standing — padayon sa pagbantay.</p>
                                  <p className="text-[9px] font-normal opacity-80">Moderate Standing (On Track)</p>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="rounded bg-emerald-50 px-2 py-1 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-900/40 dark:text-emerald-300 leading-snug">
                              <p className="text-[10px] font-bold">Maayo an imo standing — padayon lang!</p>
                              <p className="text-[9px] font-normal opacity-80">On Track (Safe Standing)</p>
                            </div>
                          )}
                          {liveCustomRemark.trim() && (
                            <div className="rounded bg-blue-50/90 dark:bg-blue-950/35 px-2 py-0.5 text-[9.5px] xl:text-[10px] text-blue-900 dark:text-blue-200 border border-blue-200 dark:border-blue-900/50 leading-snug">
                              <span className="font-bold uppercase tracking-wide text-[9px] whitespace-nowrap mr-1">Tutor Remark:</span>
                              <span>{liveCustomRemark.trim()}</span>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default StudentAnalytics;
