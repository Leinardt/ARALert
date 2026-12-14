import React, { useEffect, useState, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { userService } from '../../services/userService';
import { academicService } from '../../services/academicService';
import type { Attendance, Grade, User, UserStats } from '../../types';
import {
  BarChart2,
  AlertCircle,
  RefreshCw,
  Search,
  Lock,
  Unlock,
  CheckCircle2,
  Clock,
  ChevronLeft,
  ChevronRight,
  Filter,
  ChevronDown,
  Users,
} from 'lucide-react';
import {
  buildCompositeTrendPoints,
  buildDirectionalSegments,
  computeStudentRiskRows,
  getAttendanceRiskTextClass,
  getScoreRiskColorHex,
  getScoreRiskTextClass,
  type CompositeTrendPoint,
} from '../../utils/analyticsHelpers';
import { RISK_THRESHOLDS } from '../../config/academicConfig';
import { compareNamesByLastName, formatChartPeriodRange } from '../../utils/studentFormatters';
import { matchesSearch } from '../../utils/searchHelpers';
import { AnimatedCounter } from '../../components/AnimatedCounter';
import { SlidingPeriodToggle } from '../../components/SlidingTabs';
import {
  getActiveSystemMilestone,
  getActiveSystemSemester,
  setActiveSystemSemester,
  isAssessmentWindowOpen,
  setAssessmentWindowOpen,
  SemesterType,
} from '../../utils/sessionDescriptionHelpers';
import {
  getChartAvailableClasses,
  isStudentMatchingChartFilters,
} from '../../utils/tutorCohortHelpers';

// ─── Chart Types & Interactive Chart Component ─────────────────────────────────

type AdminChartPoint = CompositeTrendPoint;

interface AdminTutorSeries {
  id: string;
  name: string;
  shortName: string;
  color: string;
  data: AdminChartPoint[];
}

const TUTOR_BLUE_PALETTE = [
  '#2563EB', // Royal Blue
  '#9333EA', // Vivid Purple
  '#EC4899', // Magenta Pink
  '#06B6D4', // Bright Cyan
  '#64748B', // Cool Slate
  '#A16207', // Bronze Brown
  '#D946EF', // Fuchsia
  '#0284C7', // Deep Sky
] as const;

const formatTutorShortLabel = (tutor: Pick<User, 'first_name' | 'last_name' | 'full_name'>): string => {
  const fullName = (tutor.full_name || `${tutor.first_name || ''} ${tutor.last_name || ''}`).trim();
  const rawFirst = (tutor.first_name || '').trim() || fullName.split(/\s+/)[0] || '';
  const formattedFirst = rawFirst
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  return !formattedFirst || formattedFirst.toLowerCase() === 'tutor'
    ? 'TUTOR'
    : `TUTOR ${formattedFirst}`;
};

const buildSmoothLinePath = (
  pts: Array<{ x: number; y: number }>
): string => {
  if (pts.length === 0) return '';
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const cp1x = p0.x + (p1.x - p0.x) / 3;
    const cp1y = p0.y;
    const cp2x = p1.x - (p1.x - p0.x) / 3;
    const cp2y = p1.y;
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p1.x} ${p1.y}`;
  }
  return d;
};

const formatShortDateRange = (label: string): string => {
  const match = label.match(/^([A-Za-z]+)\s+(\d+)\s*[–—\-]\s*([A-Za-z]+)\s+(\d+)$/);
  if (match) {
    const [, m1, d1, m2, d2] = match;
    const shortM1 = m1.slice(0, 3);
    const shortM2 = m2.slice(0, 3);
    if (shortM1.toLowerCase() === shortM2.toLowerCase()) {
      return `${shortM1} ${d1}–${d2}`;
    }
    return `${shortM1} ${d1}–${shortM2} ${d2}`;
  }
  return label;
};

type TrendFilter = 'day' | 'week' | 'month';

const InteractiveAdminPerformanceChart: React.FC<{
  data: AdminChartPoint[];
  trendFilter: TrendFilter;
  tutorSeries?: AdminTutorSeries[];
  highlightedTutorId?: string | null;
}> = ({ data, trendFilter, tutorSeries, highlightedTutorId = null }) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 260 });
  const isMultiTutorMode = Boolean(tutorSeries && tutorSeries.length > 0);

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
  }, []);

  const { width, height } = dimensions;
  const isMobile = width < 520;
  const paddingLeft = isMobile ? 36 : 50;
  const paddingRight = isMobile ? 16 : 44;
  const paddingTop = isMobile ? 16 : 20;
  const paddingBottom = isMobile ? (trendFilter === 'month' ? 24 : 34) : 24;

  const chartW = Math.max(10, width - paddingLeft - paddingRight);
  const chartH = Math.max(10, height - paddingTop - paddingBottom);

  const points = data.map((d, idx) => {
    const x = paddingLeft + (idx * chartW) / (data.length - 1 || 1);
    const y = d.value !== null ? paddingTop + chartH - (d.value / 100) * chartH : null;
    return { x, y, ...d };
  });

  const validPoints = points.filter(
    (p): p is typeof p & { value: number; y: number } => p.value !== null && p.y !== null
  );

  const pathD = buildSmoothLinePath(validPoints);

  const areaD = validPoints.length > 1
    ? `${pathD} L ${validPoints[validPoints.length - 1].x} ${paddingTop + chartH} L ${validPoints[0].x} ${paddingTop + chartH} Z`
    : '';

  const plottedTutorSeries = useMemo(() => {
    if (!tutorSeries || tutorSeries.length === 0) return [];
    const slotCount = Math.max(1, data.length - 1);
    return tutorSeries.map((series) => {
      const mapped = series.data.map((d, idx) => {
        const x = paddingLeft + (idx * chartW) / slotCount;
        const y = d.value !== null ? paddingTop + chartH - (d.value / 100) * chartH : null;
        return { x, y, ...d };
      });
      const valid = mapped.filter(
        (p): p is typeof p & { value: number; y: number } => p.value !== null && p.y !== null
      );
      return {
        ...series,
        points: mapped,
        validPoints: valid,
        pathD: buildSmoothLinePath(valid),
      };
    });
  }, [tutorSeries, data.length, paddingLeft, chartW, paddingTop, chartH]);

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

  const chartAnimationKey = isMultiTutorMode
    ? `adminHome_multi_${trendFilter}_${points.length}_${plottedTutorSeries.map((s) => `${s.id}:${s.points.map((p) => p.value).join(',')}`).join('|')}`
    : `adminHome_${trendFilter}_${points.length}_${points.map((p) => p.value).join('-')}`;

  return (
    <div ref={containerRef} className="relative flex-1 w-full h-full min-h-[196px] sm:min-h-[220px] select-none min-w-0 overflow-hidden">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full min-h-[196px] sm:min-h-[220px] block" role="img" aria-label="Performance Trend Chart">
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
              animation: revealArea 1.8s ease-out both;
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
          <linearGradient id="adminChartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0.01" />
          </linearGradient>
          <filter id="adminChartGlow" x="-20%" y="-30%" width="140%" height="160%">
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
              <text x={paddingLeft - 6} y={y + 3} className="fill-slate-400 font-semibold text-[8.5px] xs:text-[9.5px] sm:text-[10px]" textAnchor="end">
                {val}%
              </text>
            </g>
          );
        })}

        {/* Milestone guide lines */}
        {points.map((p, idx) => {
          if (p.assessmentLabels.length === 0) return null;
          return (
            <g key={`milestone-${idx}`}>
              <title>{p.assessmentLabels.join(', ')}</title>
              <line
                x1={p.x}
                y1={paddingTop}
                x2={p.x}
                y2={paddingTop + chartH}
                stroke="#38BDF8"
                strokeWidth="1"
                strokeDasharray="3 3"
                opacity="0.35"
              />
            </g>
          );
        })}

        {/* X-axis date labels (complete dates for every point matching Student/Tutor Home) */}
        {points.map((p, idx) => {
          let textAnchor: 'start' | 'middle' | 'end' = 'middle';
          let labelX = p.x;
          if (idx === 0) {
            textAnchor = 'start';
            labelX = isMobile ? paddingLeft : Math.max(paddingLeft, p.x - 3);
          } else if (idx === points.length - 1) {
            textAnchor = 'end';
            labelX = isMobile ? width - paddingRight : Math.min(width - paddingRight, p.x + 3);
          }

          if (isMobile) {
            const [line1, line2] = getMobileLabelLines(p.label);
            if (line2) {
              return (
                <text
                  key={`label-${idx}`}
                  x={labelX}
                  y={paddingTop + chartH + 13}
                  className="fill-slate-500 dark:fill-slate-400 font-semibold text-[8.5px] sm:text-[9px] select-none"
                  textAnchor={textAnchor}
                >
                  <tspan x={labelX} dy="0">{line1}</tspan>
                  <tspan x={labelX} dy="10">{line2}</tspan>
                </text>
              );
            }
            return (
              <text
                key={`label-${idx}`}
                x={labelX}
                y={height - 6}
                className="fill-slate-500 dark:fill-slate-400 font-semibold text-[9px] select-none"
                textAnchor={textAnchor}
                style={{ whiteSpace: 'nowrap' }}
              >
                {line1}
              </text>
            );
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

        {/* Animated Trend Lines (Directional Green/Orange/Red segments; distinct tutor dot colors when consolidated) */}
        <g key={chartAnimationKey}>
          {isMultiTutorMode ? (
            plottedTutorSeries.map((series, sIdx) => {
              const isDimmed =
                highlightedTutorId !== null && highlightedTutorId !== series.id;
              const isFocused = highlightedTutorId === series.id;
              const segments = buildDirectionalSegments(
                series.validPoints.map((p) => ({ x: p.x, y: p.y, value: p.value })),
                paddingTop + chartH
              );
              return (
                <g
                  key={series.id}
                  style={{
                    opacity: isDimmed ? 0.18 : 1,
                    transition: 'opacity 180ms ease',
                  }}
                >
                  <clipPath id={`admin-series-clip-${sIdx}`}>
                    <rect
                      x={paddingLeft - 12}
                      y={paddingTop - 20}
                      width={chartW + 24}
                      height={chartH + 40}
                      className="chart-line-sweep"
                      style={{
                        transformOrigin: `${paddingLeft - 12}px 0px`,
                        animationDelay: `${(sIdx * 0.12).toFixed(2)}s`,
                      }}
                    />
                  </clipPath>
                  <g clipPath={`url(#admin-series-clip-${sIdx})`}>
                    {segments.map((seg, segIdx) => (
                      <path
                        key={`${series.id}-seg-${segIdx}`}
                        d={seg.d}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={isFocused ? 3.25 : 2.35}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ))}
                  </g>
                  {series.validPoints.map((p, idx) => (
                    <circle
                      key={`${series.id}-dot-${idx}`}
                      cx={p.x}
                      cy={p.y}
                      r={isFocused ? 5 : 4.2}
                      fill={series.color}
                      stroke="white"
                      strokeWidth="1.5"
                      className="chart-marker-pop"
                      style={{ animationDelay: `${Math.min(1.2, 0.35 + sIdx * 0.06 + idx * 0.06)}s` }}
                    />
                  ))}
                </g>
              );
            })
          ) : (() => {
            const segments = buildDirectionalSegments(
              validPoints.map((p) => ({ x: p.x, y: p.y, value: p.value })),
              paddingTop + chartH
            );
            return (
              <>
                <clipPath id="admin-single-line-clip">
                  <rect
                    x={paddingLeft - 12}
                    y={paddingTop - 20}
                    width={chartW + 24}
                    height={chartH + 40}
                    className="chart-line-sweep"
                    style={{ transformOrigin: `${paddingLeft - 12}px 0px` }}
                  />
                </clipPath>
                <g clipPath="url(#admin-single-line-clip)">
                  {segments.map((seg, segIdx) => (
                    <g key={`single-seg-${segIdx}`}>
                      <path d={seg.areaD} fill={seg.color} fillOpacity="0.09" className="chart-area-reveal" />
                      <path
                        d={seg.d}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.22"
                        filter="url(#adminChartGlow)"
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

                {/* Animated data point markers */}
                {validPoints.map((p, idx) => {
                  const dotColor = getScoreRiskColorHex(p.value);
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
                      style={{ animationDelay: `${Math.min(1.2, 0.4 + idx * 0.08)}s` }}
                    />
                  );
                })}
              </>
            );
          })()}
        </g>

        {/* Milestone assessment dots (Single-tutor mode) */}
        {!isMultiTutorMode &&
          validPoints.map((p, idx) =>
            p.assessmentLabels.length > 0 ? (
              <g key={`milestone-dot-${idx}`}>
                <circle cx={p.x} cy={p.y} r="8.5" fill="#38BDF8" opacity="0.45" filter="url(#adminChartGlow)" />
                <circle cx={p.x} cy={p.y} r="4.5" fill="#0284C7" stroke="#BAE6FD" strokeWidth="2" />
              </g>
            ) : null
          )}

        {/* Vertical line and dots on hover */}
        {hoveredIdx !== null && points[hoveredIdx] && (
          <g>
            <line
              x1={points[hoveredIdx].x}
              y1={paddingTop}
              x2={points[hoveredIdx].x}
              y2={paddingTop + chartH}
              stroke="#94A3B8"
              strokeWidth="1.5"
              strokeDasharray="3 3"
              opacity="0.75"
            />
            {isMultiTutorMode ? (
              plottedTutorSeries.map((series) => {
                const pt = series.points[hoveredIdx];
                if (!pt || pt.y === null) return null;
                const isDimmed =
                  highlightedTutorId !== null && highlightedTutorId !== series.id;
                return (
                  <g key={`hover-${series.id}`} style={{ opacity: isDimmed ? 0.25 : 1 }}>
                    <circle cx={pt.x} cy={pt.y} r="7.5" fill={series.color} opacity="0.2" />
                    <circle cx={pt.x} cy={pt.y} r="4.5" fill={series.color} stroke="white" strokeWidth="1.5" />
                  </g>
                );
              })
            ) : (
              points[hoveredIdx].y !== null && points[hoveredIdx].value !== null && (() => {
                const hoverColor = getScoreRiskColorHex(points[hoveredIdx].value as number);
                return (
                  <>
                    <circle cx={points[hoveredIdx].x} cy={points[hoveredIdx].y} r="8" fill={hoverColor} opacity="0.22" />
                    <circle cx={points[hoveredIdx].x} cy={points[hoveredIdx].y} r="4.5" fill={hoverColor} stroke="#FFFFFF" strokeWidth="1.5" />
                  </>
                );
              })()
            )}
          </g>
        )}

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
              height={chartH}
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

      {/* Floating Tooltip */}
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
            className="pointer-events-none absolute z-20 w-max rounded-xl border border-slate-200 dark:border-neutral-800 bg-white/95 dark:bg-[#000000]/95 p-3 text-left text-[11px] font-medium leading-normal text-slate-800 dark:text-white shadow-xl dark:shadow-2xl shadow-slate-900/10 dark:shadow-black/60 backdrop-blur-md transition-all duration-150 overflow-hidden"
            style={tooltipStyle}
          >
            <div className="font-extrabold text-[11px] text-[#0052B7] dark:text-[#60A5FA] break-words">
              {p.fullDateLabel || p.label}
            </div>
            {isMultiTutorMode ? (
              <div className="mt-1.5 space-y-1">
                {plottedTutorSeries
                  .map((s) => ({
                    id: s.id,
                    shortName: s.shortName,
                    color: s.color,
                    val: s.points[hoveredIdx]?.value ?? null,
                  }))
                  .sort((a, b) => (b.val ?? -1) - (a.val ?? -1))
                  .map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between gap-3 text-[10.5px]">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: entry.color }}
                        />
                        <span className="truncate font-semibold text-slate-700 dark:text-slate-200 max-w-[155px]">
                          {entry.shortName}
                        </span>
                      </span>
                      <span
                        className="font-extrabold tabular-nums shrink-0"
                        style={{
                          color:
                            entry.val === null
                              ? '#94A3B8'
                              : entry.val >= RISK_THRESHOLDS.lowMinComposite
                              ? '#22C55E'
                              : entry.val >= RISK_THRESHOLDS.moderateMinComposite
                              ? '#F59E0B'
                              : '#EF4444',
                        }}
                      >
                        {entry.val !== null ? `${entry.val}%` : '—'}
                      </span>
                    </div>
                  ))}
                {p.value !== null && (
                  <div className="mt-1 pt-1 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3 text-[10px]">
                    <span className="font-bold text-slate-500 dark:text-zinc-400">Overall Average</span>
                    <span className="font-extrabold tabular-nums text-slate-800 dark:text-slate-100">
                      {p.value}%
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-baseline gap-1 mt-1">
                  {p.value !== null ? (
                    <>
                      <span
                        className="text-sm font-extrabold"
                        style={{
                          color: p.value >= RISK_THRESHOLDS.lowMinComposite ? '#22C55E' : p.value >= RISK_THRESHOLDS.moderateMinComposite ? '#F59E0B' : '#EF4444',
                        }}
                      >
                        {p.value}%
                      </span>
                      <span className="text-[9px] text-slate-500 dark:text-zinc-400">Average Composite Rating</span>
                    </>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400 dark:text-zinc-500">
                      No records logged yet
                    </span>
                  )}
                </div>
                {p.assessmentLabels.length > 0 && (
                  <div className="mt-1.5 bg-sky-50 dark:bg-[#0284C7]/20 border border-sky-200 dark:border-[#0284C7]/40 text-sky-700 dark:text-[#38BDF8] px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1.5 shadow-sm dark:shadow-[0_0_8px_rgba(2,132,199,0.25)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-600 dark:bg-[#38BDF8] shadow-none dark:shadow-[0_0_6px_rgba(56,189,248,0.8)] inline-block" />
                    <span className="uppercase tracking-wider">{p.assessmentLabels.join(', ')}</span>
                  </div>
                )}
                <div className="text-[9px] text-slate-500 dark:text-zinc-400 mt-1 border-t border-slate-100 dark:border-zinc-800 pt-1 space-y-0.5">
                  <div>
                    {p.actualCount > 0
                      ? `${p.actualCount} ${p.actualCount === 1 ? 'assessment' : 'assessments'} logged`
                      : 'No assessments logged'}
                  </div>
                  <div>
                    {(p.attendanceCount ?? 0) > 0
                      ? `${p.attendanceCount} attendance record${p.attendanceCount === 1 ? '' : 's'}`
                      : 'No attendance records'}
                  </div>
                </div>
              </>
            )}
          </div>
        );
      })()}
    </div>
  );
};

// ─── Main AdminHome Component ──────────────────────────────────────────────────

export const AdminHome: React.FC = () => {
  const { user } = useAuth();
  const isSuperUser = Boolean(user?.is_superuser);
  const evaluationPath = isSuperUser ? '/superadmin/evaluations' : '/admin/evaluations';
  const studentPath = isSuperUser ? '/superadmin/students' : '/admin/students';

  const [stats, setStats] = useState<UserStats | null>(null);
  const [tutors, setTutors] = useState<User[]>([]);
  const [students, setStudents] = useState<User[]>([]);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [adminsList, setAdminsList] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [trendFilter, setTrendFilter] = useState<TrendFilter>('week');
  const [trendPage, setTrendPage] = useState<number>(0);
  const [selectedTutorId, setSelectedTutorId] = useState<string>('all');
  const [highlightedTutorId, setHighlightedTutorId] = useState<string | null>(null);
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [isTutorMenuOpen, setIsTutorMenuOpen] = useState(false);
  const [isClassMenuOpen, setIsClassMenuOpen] = useState(false);
  const tutorDropdownRef = useRef<HTMLDivElement>(null);
  const classDropdownRef = useRef<HTMLDivElement>(null);
  const [activeSystemSem, setActiveSystemSem] = useState<SemesterType>(() => getActiveSystemSemester());
  const [isWindowOpen, setIsWindowOpen] = useState<boolean>(() => isAssessmentWindowOpen());
  const [tutorSearch, setTutorSearch] = useState<string>('');
  const [leftColHeight, setLeftColHeight] = useState<number | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));
  const leftColRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let animId: number;
    const updateSize = () => {
      if (typeof window !== 'undefined') {
        setIsDesktop(window.innerWidth >= 1024);
      }
      if (leftColRef.current) {
        const h = leftColRef.current.offsetHeight;
        if (h > 0) setLeftColHeight(h);
      }
    };

    updateSize();
    animId = requestAnimationFrame(updateSize);
    const timeout = setTimeout(updateSize, 300);

    const ro = new ResizeObserver(updateSize);
    if (leftColRef.current) {
      ro.observe(leftColRef.current);
    }
    window.addEventListener('resize', updateSize);
    return () => {
      cancelAnimationFrame(animId);
      clearTimeout(timeout);
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [isLoading]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (tutorDropdownRef.current && !tutorDropdownRef.current.contains(target)) {
        setIsTutorMenuOpen(false);
      }
      if (classDropdownRef.current && !classDropdownRef.current.contains(target)) {
        setIsClassMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    const loadDashboard = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const [statsData, tutorsData, studentsData, gradesData, attendanceData, adminsData] = await Promise.all([
          userService.getStats().catch((err) => {
            console.warn('Could not load stats for admin dashboard:', err);
            return null;
          }),
          userService.getAllUsers({ role: 'tutor' }).catch((err) => {
            console.warn('Could not load tutors:', err);
            return [] as User[];
          }),
          userService.getAllUsers({ role: 'student' }).catch((err) => {
            console.warn('Could not load students:', err);
            return [] as User[];
          }),
          academicService.getGrades().catch((err) => {
            console.warn('Could not load grades for admin dashboard:', err);
            return [] as Grade[];
          }),
          academicService.getAttendanceHistory().catch(() => [] as Attendance[]),
          userService.getAllUsers({ role: 'admin' }).catch(() => [] as User[]),
        ]);

        setStats(statsData);
        setTutors(Array.isArray(tutorsData) ? tutorsData : []);
        setStudents(Array.isArray(studentsData) ? studentsData : []);
        setGrades(Array.isArray(gradesData) ? gradesData : []);
        setAttendance(Array.isArray(attendanceData) ? attendanceData : []);
        setAdminsList(Array.isArray(adminsData) ? adminsData : []);
      } catch (err: any) {
        console.error('AdminHome fetch error:', err);
        setError(err?.response?.data?.detail || 'Failed to load school administration dashboard.');
      } finally {
        setIsLoading(false);
      }
    };

    loadDashboard();
  }, []);

  useEffect(() => {
    academicService
      .getCurrentSchoolYear()
      .then((sy) => {
        if (sy && sy.current_semester) {
          setActiveSystemSemester(sy.current_semester as any);
          setActiveSystemSem(sy.current_semester as any);
          if (typeof sy.is_assessment_window_open === 'boolean') {
            setAssessmentWindowOpen(sy.is_assessment_window_open, sy.current_semester as any);
            setIsWindowOpen(sy.is_assessment_window_open);
          } else {
            setIsWindowOpen(isAssessmentWindowOpen(sy.current_semester as any));
          }
        }
      })
      .catch(() => {});

    const handleSemChange = (e: any) => {
      const newSem = e?.detail?.semester || getActiveSystemSemester();
      setActiveSystemSem(newSem);
      setIsWindowOpen(isAssessmentWindowOpen(newSem));
    };

    const handleWindowChange = (e: any) => {
      if (typeof e?.detail?.isOpen === 'boolean') {
        setIsWindowOpen(e.detail.isOpen);
      } else {
        setIsWindowOpen(isAssessmentWindowOpen());
      }
    };

    window.addEventListener('system_semester_changed', handleSemChange);
    window.addEventListener('assessment_window_changed', handleWindowChange);
    return () => {
      window.removeEventListener('system_semester_changed', handleSemChange);
      window.removeEventListener('assessment_window_changed', handleWindowChange);
    };
  }, []);

  const adminMilestone = useMemo(() => {
    return getActiveSystemMilestone();
  }, [activeSystemSem]);

  const handleToggleAssessmentWindow = async () => {
    const nextState = !isWindowOpen;
    setIsWindowOpen(nextState);
    setAssessmentWindowOpen(nextState, activeSystemSem);
    try {
      await academicService.toggleAssessmentWindow(nextState, activeSystemSem);
    } catch (err) {
      console.warn('Failed to sync assessment window toggle to server:', err);
    }
  };

  const selectedTutorObj = useMemo(() => {
    if (selectedTutorId === 'all') return null;
    return tutors.find((t) => String(t.id) === String(selectedTutorId)) || null;
  }, [tutors, selectedTutorId]);

  const selectedTutorLabel = useMemo(() => {
    if (selectedTutorId === 'all') return 'ALL TUTORS';
    const tutor = tutors.find((t) => String(t.id) === String(selectedTutorId));
    if (!tutor) return 'ALL TUTORS';
    return (tutor.full_name || `${tutor.first_name} ${tutor.last_name}`).trim().toUpperCase() || 'ALL TUTORS';
  }, [selectedTutorId, tutors]);

  const selectedClassLabel = useMemo(() => {
    if (selectedClass === 'all') return 'ALL CLASSES';
    return selectedClass;
  }, [selectedClass]);

  // Classes handled by the selected tutor (empty if all tutors selected, defaulting to all students)
  const chartClasses = useMemo(() => {
    if (!selectedTutorObj) return [];
    return getChartAvailableClasses(selectedTutorObj, students);
  }, [selectedTutorObj, students]);

  // When selected tutor changes, auto-reset class filter to default all students ('all')
  const prevTutorIdRef = useRef(selectedTutorId);
  useEffect(() => {
    if (prevTutorIdRef.current !== selectedTutorId) {
      prevTutorIdRef.current = selectedTutorId;
      setSelectedClass('all');
    }
  }, [selectedTutorId]);

  // Reset class filter if the currently selected class is not handled by the tutor
  useEffect(() => {
    if (selectedClass !== 'all' && !chartClasses.includes(selectedClass)) {
      setSelectedClass('all');
    }
  }, [selectedClass, chartClasses]);

  // Filter students based on selected tutor and class cohort
  const filteredStudents = useMemo(() => {
    return students.filter((s) =>
      isStudentMatchingChartFilters(s, {
        tutorId: selectedTutorId,
        aralLevel: 'all',
        subject: 'all',
        classCohort: selectedClass,
      })
    );
  }, [students, selectedTutorId, selectedClass]);

  // ── Stakeholder-Validated Overall Metrics Calculations (Always for ALL students) ──
  const studentRiskRows = useMemo(() => {
    if (students.length === 0) return [];
    return computeStudentRiskRows(students, grades, attendance);
  }, [students, grades, attendance]);

  const highRiskStudents = useMemo(
    () => studentRiskRows.filter((s) => s.riskTier === 'High'),
    [studentRiskRows]
  );

  const hasAttendanceData = useMemo(() => {
    const studentIds = new Set(students.map((s) => String(s.id)));
    const hasLogs = attendance.some((a) => {
      const aUser = typeof a.user === 'object' && a.user !== null ? (a.user as any).id : a.user;
      const aUserId = (a as any).user_id || (a as any).student_id;
      return studentIds.has(String(aUser)) || studentIds.has(String(aUserId));
    });
    if (hasLogs) return true;
    if ((stats?.attendance_summary?.total_logs ?? 0) > 0) return true;
    if ((stats?.academic_summary?.average_attendance_rate ?? 0) > 0) return true;
    return false;
  }, [students, attendance, stats]);

  const hasScoreData = useMemo(() => {
    const studentIds = new Set(students.map((s) => String(s.id)));
    const hasScores = grades.some((g) => {
      const gStudent = typeof g.student === 'object' && g.student !== null ? (g.student as any).id : g.student;
      const gStudentId = (g as any).student_id;
      const isStudent = studentIds.has(String(gStudent)) || studentIds.has(String(gStudentId));
      return isStudent && g.component_type !== 'attendance' && g.remarks?.trim().toLowerCase() !== 'not taken';
    });
    if (hasScores) return true;
    if ((stats?.academic_summary?.average_score ?? 0) > 0) return true;
    return false;
  }, [students, grades, stats]);

  const overallAttendanceRate = useMemo(() => {
    if (studentRiskRows.length > 0 && attendance.length > 0) {
      const studentIds = new Set(students.map((s) => String(s.id)));
      const matchingAtt = attendance.filter((a) => {
        const aUser = typeof a.user === 'object' && a.user !== null ? (a.user as any).id : a.user;
        const aUserId = (a as any).user_id || (a as any).student_id;
        return studentIds.has(String(aUser)) || studentIds.has(String(aUserId));
      });
      if (matchingAtt.length > 0) {
        const presentCount = matchingAtt.filter((a) => a.status === 'present').length;
        return Math.round((presentCount / matchingAtt.length) * 1000) / 10;
      }
    }
    if (stats?.academic_summary?.average_attendance_rate !== undefined && stats.academic_summary.average_attendance_rate > 0) {
      return stats.academic_summary.average_attendance_rate;
    }
    if (stats?.attendance_summary && stats.attendance_summary.total_logs > 0) {
      return Math.round((stats.attendance_summary.present / stats.attendance_summary.total_logs) * 1000) / 10;
    }
    return 0;
  }, [studentRiskRows, attendance, students, stats]);

  const overallAvgScore = useMemo(() => {
    if (studentRiskRows.length > 0 && hasScoreData) {
      const validScores = studentRiskRows.filter((r) => r.scoreAvg > 0);
      if (validScores.length > 0) {
        const total = validScores.reduce((sum, r) => sum + r.scoreAvg, 0);
        return Math.round((total / validScores.length) * 10) / 10;
      }
    }
    if (stats?.academic_summary?.average_score !== undefined && stats.academic_summary.average_score > 0) {
      return stats.academic_summary.average_score;
    }
    return 0;
  }, [studentRiskRows, hasScoreData, stats]);

  const overallCompositeScore = useMemo(() => {
    if (overallAttendanceRate > 0 && overallAvgScore > 0) {
      return Math.round(((overallAttendanceRate * 0.4) + (overallAvgScore * 0.6)) * 10) / 10;
    }
    if (overallAttendanceRate > 0) return overallAttendanceRate;
    if (overallAvgScore > 0) return overallAvgScore;
    return 0;
  }, [overallAttendanceRate, overallAvgScore]);

  // Compute performance trend combining composite scores
  const chartTrendData = useMemo(() => {
    return buildCompositeTrendPoints({
      students: filteredStudents,
      grades,
      attendanceLogs: attendance,
      trendFilter,
      trendPage,
      activeMilestone: adminMilestone,
    });
  }, [filteredStudents, grades, attendance, trendFilter, adminMilestone, trendPage]);

  // Per-tutor intersecting trend lines (varying shades of blue) when consolidated ("ALL TUTORS")
  const multiTutorTrendSeries = useMemo<AdminTutorSeries[]>(() => {
    if (selectedTutorId !== 'all' || tutors.length === 0) return [];

    const sortedTutors = [...tutors].sort((a, b) => {
      const nameA = (a.full_name || `${a.first_name || ''} ${a.last_name || ''}`).trim().toUpperCase();
      const nameB = (b.full_name || `${b.first_name || ''} ${b.last_name || ''}`).trim().toUpperCase();
      return nameA.localeCompare(nameB);
    });

    const result: AdminTutorSeries[] = [];
    sortedTutors.forEach((tutor) => {
      const tutorStudents = students.filter((s) =>
        isStudentMatchingChartFilters(s, {
          tutorId: String(tutor.id),
          aralLevel: 'all',
          subject: 'all',
          classCohort: selectedClass,
        })
      );
      if (tutorStudents.length === 0) return;

      const points = buildCompositeTrendPoints({
        students: tutorStudents,
        grades,
        attendanceLogs: attendance,
        trendFilter,
        trendPage,
        activeMilestone: adminMilestone,
      });

      const hasAnyValue = points.some((p) => p.value !== null);
      if (!hasAnyValue) return;

      const fullName = (tutor.full_name || `${tutor.first_name || ''} ${tutor.last_name || ''}`).trim();
      const shortName = formatTutorShortLabel(tutor);

      result.push({
        id: String(tutor.id),
        name: fullName || shortName,
        shortName,
        color: TUTOR_BLUE_PALETTE[result.length % TUTOR_BLUE_PALETTE.length],
        data: points,
      });
    });

    return result;
  }, [selectedTutorId, selectedClass, tutors, students, grades, attendance, trendFilter, trendPage, adminMilestone]);

  const validTrendValues = useMemo(
    () => chartTrendData.map((d) => d.value).filter((v): v is number => v !== null),
    [chartTrendData]
  );

  const highestScore = useMemo(() => (validTrendValues.length === 0 ? 0 : Math.max(...validTrendValues)), [validTrendValues]);
  const lowestScore = useMemo(() => (validTrendValues.length === 0 ? 0 : Math.min(...validTrendValues)), [validTrendValues]);

  const trendDir = useMemo(() => {
    if (validTrendValues.length < 2) return 'stable';
    const first = validTrendValues[0];
    const last = validTrendValues[validTrendValues.length - 1];
    return last > first ? 'up' : last < first ? 'down' : 'stable';
  }, [validTrendValues]);

  const totalStudentsCount = stats?.students ?? students.length;
  const totalTutorsCount = stats?.tutors ?? tutors.length;
  const totalPrincipalsCount = stats?.principals ?? 0;
  const totalAdminsCount = stats?.admins ?? 0;

  // ── Tutor Assessment Status Derivations ──────────────────────────────────────
  const milestoneEvaluatedStudentIds = useMemo(() => {
    const set = new Set<string>();
    grades.forEach((g) => {
      if (g.component_type === 'assessment' && g.remarks?.trim().toLowerCase() !== 'not taken') {
        const sub = (g.subject || '').toUpperCase();
        const remarks = (g.remarks || '').toUpperCase();
        const matchMilestone =
          adminMilestone === 'ARAL Summer Assessment'
            ? sub.includes('SUMMER') || sub.includes('BOSY') || remarks.includes('SUMMER')
            : sub.includes(adminMilestone.toUpperCase()) || remarks.includes(adminMilestone.toUpperCase());
        if (matchMilestone) {
          const studentId = typeof g.student === 'object' && g.student !== null ? (g.student as any).id : g.student;
          if (studentId) set.add(String(studentId));
        }
      }
    });
    return set;
  }, [grades, adminMilestone]);

  const tutorAssessmentStatusList = useMemo(() => {
    const list = tutors.map((tutor) => {
      const tutorStudents = students.filter((s) => String(s.assigned_tutor) === String(tutor.id));
      const assignedCount = tutorStudents.length;
      const evaluatedCount = tutorStudents.filter((s) => milestoneEvaluatedStudentIds.has(String(s.id))).length;

      const isEvaluated = assignedCount > 0 && evaluatedCount >= assignedCount;

      let status: 'PENDING' | 'SUBMITTED' | 'COMPLETED' | 'CLOSED';
      let label: string;
      let badgeClass: string;

      if (!isWindowOpen) {
        if (isEvaluated) {
          status = 'COMPLETED';
          label = `${adminMilestone} Completed`;
          badgeClass = 'bg-emerald-50 dark:bg-emerald-950/40 text-risk-low border-emerald-200 dark:border-emerald-800/60';
        } else {
          status = 'CLOSED';
          label = `${adminMilestone} Closed`;
          badgeClass = 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-zinc-700';
        }
      } else if (isEvaluated) {
        status = 'SUBMITTED';
        label = `${adminMilestone} Submitted`;
        badgeClass = 'bg-emerald-50 dark:bg-emerald-950/40 text-risk-low border-emerald-200 dark:border-emerald-800/60';
      } else {
        status = 'PENDING';
        label = `${adminMilestone} Pending`;
        badgeClass = 'bg-amber-50 dark:bg-amber-950/40 text-risk-moderate border-amber-200 dark:border-amber-800/60';
      }

      return {
        tutor,
        assignedCount,
        evaluatedCount,
        status,
        label,
        badgeClass,
        isEvaluated,
      };
    });

    return list.sort((a, b) => {
      // Always show pending/closed tutors on top and completed/submitted at the bottom
      if (!a.isEvaluated && b.isEvaluated) return -1;
      if (a.isEvaluated && !b.isEvaluated) return 1;
      return compareNamesByLastName(a.tutor, b.tutor);
    });
  }, [tutors, students, milestoneEvaluatedStudentIds, isWindowOpen, adminMilestone]);

  const filteredTutorStatusList = useMemo(() => {
    if (!tutorSearch.trim()) return tutorAssessmentStatusList;
    return tutorAssessmentStatusList.filter((item) => {
      return matchesSearch(
        tutorSearch,
        item.tutor.full_name,
        item.tutor.first_name,
        item.tutor.last_name,
        item.tutor.middle_name,
        item.tutor.email
      );
    });
  }, [tutorAssessmentStatusList, tutorSearch]);

  const conductedCount = useMemo(
    () => tutorAssessmentStatusList.filter((t) => t.isEvaluated).length,
    [tutorAssessmentStatusList]
  );

  const ratioBadgeClass = useMemo(() => {
    if (!isWindowOpen) {
      if (tutors.length > 0 && conductedCount >= tutors.length) {
        return 'bg-emerald-50 dark:bg-emerald-950/40 text-risk-low border-emerald-200 dark:border-emerald-800/60';
      }
      return 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-zinc-700';
    }
    if (tutors.length > 0 && conductedCount >= tutors.length) {
      return 'bg-emerald-50 dark:bg-emerald-950/40 text-risk-low border-emerald-200 dark:border-emerald-800/60';
    }
    if (conductedCount > 0) {
      return 'bg-amber-50 dark:bg-amber-950/40 text-risk-moderate border-amber-200 dark:border-amber-800/60';
    }
    return 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-zinc-700';
  }, [isWindowOpen, tutors.length, conductedCount]);

  const milestoneShortLabel =
    adminMilestone === 'ARAL Summer Assessment'
      ? 'SUMMER'
      : adminMilestone.toUpperCase();

  // ─── Loading Skeleton ────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="flex flex-col gap-3 data-loaded-content w-full min-w-0 max-w-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          <div className="lg:col-span-9 xl:col-span-9 flex flex-col gap-3">
            {/* 2 Multi-Layer Top KPI Cards Skeleton */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 shrink-0">
              {[1, 2].map((card) => (
                <div
                  key={card}
                  className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] overflow-hidden h-[156px] animate-pulse divide-y divide-gray-100 dark:divide-[#1A1A1A] flex flex-col justify-between shadow-sm"
                >
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="flex-1 flex items-center justify-between px-3.5 py-1.5">
                      <div className="h-2.5 w-28 rounded bg-gray-200 dark:bg-gray-800" />
                      {i > 1 && <div className="h-3.5 w-10 rounded bg-gray-200 dark:bg-gray-800" />}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div className="bg-white dark:bg-[#111111] border border-gray-200 dark:border-[#1A1A1A] rounded-md p-4 animate-pulse min-h-[380px] shadow-sm flex flex-col justify-between">
              <div className="h-4 w-56 rounded bg-gray-200 dark:bg-gray-800" />
              <div className="my-4 flex-1 bg-gray-50/60 dark:bg-[#111111] rounded-lg min-h-[200px]" />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[1, 2, 3, 4].map((j) => (
                  <div key={j} className="h-12 rounded bg-gray-50 dark:bg-[#111111]" />
                ))}
              </div>
            </div>
          </div>
          <div className="lg:col-span-3 xl:col-span-3 flex flex-col gap-3">
            <div className="bg-white dark:bg-[#111111] border border-gray-200 dark:border-[#1A1A1A] rounded-md p-4 animate-pulse flex-1 min-h-[540px] shadow-sm">
              <div className="h-4 w-32 rounded bg-gray-200 dark:bg-gray-800 mb-3" />
              <div className="space-y-2">
                {[1, 2, 3, 4, 5, 6, 7].map((k) => (
                  <div key={k} className="h-10 rounded bg-gray-50 dark:bg-[#111111]" />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─── Error State ─────────────────────────────────────────────────────────────
  if (error) {
    return (
      <div className="flex items-start gap-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 rounded-md p-4">
        <AlertCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-bold">Failed to load dashboard</p>
          <p className="text-xs mt-0.5 text-rose-700 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-3 inline-flex items-center gap-1.5 px-4 py-1.5 bg-rose-600 text-white rounded-md text-xs font-bold hover:bg-rose-700 transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  // ─── Main Render ─────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-3 data-loaded-content w-full min-w-0 max-w-full">
      {/* ── Main Section: Summary Cards + Trend Chart (Left 9 cols) & Full-Height Submission Status (Right 3 cols) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch w-full min-w-0 max-w-full">
        {/* ── Left Column (9 cols on lg & xl): 2 Top Summary Panels + Performance Trend Chart ── */}
        <div ref={leftColRef} className="lg:col-span-9 xl:col-span-9 flex flex-col gap-3 w-full min-w-0 max-w-full">
          {/* ── 1. Top Summary KPI Cards (2 Titled 4-Row Containers) ────────── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 shrink-0 w-full min-w-0 max-w-full">
            {/* Container 1: CURRENT TOTAL USERS (Students, Tutors, Principal, Admin) */}
            <div className="flex flex-col rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] overflow-hidden min-h-[156px] w-full min-w-0 shadow-sm">
              <div className="px-3.5 py-1.5 bg-gray-50/80 dark:bg-[#161616] border-b border-gray-100 dark:border-[#1A1A1A] shrink-0">
                <h2 className="text-[10.5px] font-bold uppercase tracking-wider text-gray-700 dark:text-slate-200 truncate">
                  CURRENT TOTAL USERS
                </h2>
              </div>
              <div className="flex-1 flex flex-col justify-between divide-y divide-gray-100 dark:divide-[#1A1A1A]">
                <Link
                  to={studentPath}
                  className="flex-1 flex items-center justify-between px-3.5 py-1.5 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-500 truncate mr-2">
                    TOTAL STUDENTS
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold tracking-tight text-gray-900 dark:text-slate-100 shrink-0 tabular-nums">
                    <AnimatedCounter value={totalStudentsCount} />
                  </p>
                </Link>
                <Link
                  to={user?.is_superuser ? "/superadmin/tutors" : "/admin/tutors"}
                  className="flex-1 flex items-center justify-between px-3.5 py-1.5 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-500 truncate mr-2">
                    TOTAL TUTORS
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold text-gray-900 dark:text-slate-100 shrink-0 tabular-nums">
                    <AnimatedCounter value={totalTutorsCount} />
                  </p>
                </Link>
                <Link
                  to={user?.is_superuser ? "/superadmin/principals" : "/admin/principals"}
                  className="flex-1 flex items-center justify-between px-3.5 py-1.5 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-500 truncate mr-2">
                    TOTAL PRINCIPALS
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold text-gray-900 dark:text-slate-100 shrink-0 tabular-nums">
                    <AnimatedCounter value={totalPrincipalsCount} />
                  </p>
                </Link>
                <Link
                  to={user?.is_superuser ? "/superadmin/admins" : "/admin/admins"}
                  className="flex-1 flex items-center justify-between px-3.5 py-1.5 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-500 truncate mr-2">
                    TOTAL ADMINS
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold text-gray-900 dark:text-slate-100 shrink-0 tabular-nums">
                    <AnimatedCounter value={totalAdminsCount} />
                  </p>
                </Link>
              </div>
            </div>

            {/* Container 2: CURRENT STATUS OF THE ARAL PROGRAM (Attendance, Score, Composite, High Risk) */}
            <div className="flex flex-col rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] overflow-hidden min-h-[156px] w-full min-w-0 shadow-sm">
              <div className="px-3.5 py-1.5 bg-gray-50/80 dark:bg-[#161616] border-b border-gray-100 dark:border-[#1A1A1A] shrink-0">
                <h2 className="text-[10.5px] font-bold uppercase tracking-wider text-gray-700 dark:text-slate-200 truncate">
                  CURRENT STATUS OF THE ARAL PROGRAM
                </h2>
              </div>
              <div className="flex-1 flex flex-col justify-between divide-y divide-gray-100 dark:divide-[#1A1A1A]">
                <div className="flex-1 flex items-center justify-between px-3.5 py-1.5 min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-500 truncate mr-2">
                    OVERALL AVERAGE ATTENDANCE RATE
                  </p>
                  <p
                    className={`text-xs sm:text-sm font-extrabold shrink-0 tabular-nums ${
                      !hasAttendanceData
                        ? 'text-gray-400 dark:text-slate-500'
                        : getAttendanceRiskTextClass(overallAttendanceRate)
                    }`}
                  >
                    {!hasAttendanceData ? '—' : <AnimatedCounter value={overallAttendanceRate} suffix="%" />}
                  </p>
                </div>
                <Link
                  to={evaluationPath}
                  className="flex-1 flex items-center justify-between px-3.5 py-1.5 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-500 truncate mr-2">
                    OVERALL AVERAGE SCORE RATE
                  </p>
                  <p
                    className={`text-xs sm:text-sm font-extrabold shrink-0 tabular-nums ${
                      !hasScoreData
                        ? 'text-gray-400 dark:text-slate-500'
                        : getScoreRiskTextClass(overallAvgScore)
                    }`}
                  >
                    {!hasScoreData ? '—' : <AnimatedCounter value={overallAvgScore} decimals={overallAvgScore % 1 !== 0 ? 1 : 0} suffix="%" />}
                  </p>
                </Link>
                <Link
                  to={evaluationPath}
                  className="flex-1 flex items-center justify-between px-3.5 py-1.5 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-500 truncate mr-2">
                    OVERALL COMPOSITE RATING
                  </p>
                  <p
                    className={`text-xs sm:text-sm font-extrabold shrink-0 tabular-nums ${
                      overallCompositeScore === 0
                        ? 'text-gray-400 dark:text-slate-500'
                        : overallCompositeScore >= RISK_THRESHOLDS.lowMinComposite
                        ? 'text-risk-low'
                        : overallCompositeScore >= RISK_THRESHOLDS.moderateMinComposite
                        ? 'text-risk-moderate'
                        : 'text-risk-high'
                    }`}
                  >
                    {overallCompositeScore > 0 ? <AnimatedCounter value={overallCompositeScore} decimals={overallCompositeScore % 1 !== 0 ? 1 : 0} suffix="%" /> : '—'}
                  </p>
                </Link>
                <Link
                  to={studentPath}
                  className="flex-1 flex items-center justify-between px-3.5 py-1.5 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-[10px] font-bold uppercase tracking-widest text-risk-high truncate mr-2">
                    TOTAL HIGH RISK STUDENTS
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold text-risk-high shrink-0 tabular-nums">
                    <AnimatedCounter value={highRiskStudents.length} />
                  </p>
                </Link>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-[#111111] border border-gray-200 dark:border-[#1A1A1A] rounded-md p-3.5 sm:p-4 flex flex-col w-full min-w-0 max-w-full shadow-sm">
            {/* ── Row 1: Card Title ── */}
            <div className="shrink-0 pb-2 border-b border-gray-100 dark:border-[#1A1A1A] min-w-0">
              <h3 className="text-[11px] sm:text-sm font-bold text-gray-900 dark:text-slate-100 uppercase tracking-tight truncate">
                {selectedTutorObj
                  ? `${(selectedTutorObj.first_name || selectedTutorObj.full_name?.split(' ')[0] || '').trim().toUpperCase()}'S STUDENTS PERFORMANCE TREND`
                  : 'PNAHS ARAL PERFORMANCE TREND'}
              </h3>
            </div>

            {/* ── Row 2: All Filters in One Line (Tutor & Class Dropdowns + Date Period Filters) ── */}
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 pt-2.5 pb-1 w-full relative z-30">
              {/* Left: Tutor & Class Filter Dropdowns */}
              <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap sm:flex-nowrap">
                {/* Tutor Filter Dropdown */}
                <div className={`relative min-w-[125px] flex-1 sm:flex-initial sm:w-[165px] ${isTutorMenuOpen ? 'z-50' : 'z-20'}`} ref={tutorDropdownRef}>
                  <button
                    type="button"
                    aria-label="Filter by Tutor"
                    aria-haspopup="listbox"
                    aria-expanded={isTutorMenuOpen}
                    onClick={() => {
                      setIsTutorMenuOpen((prev) => !prev);
                      setIsClassMenuOpen(false);
                    }}
                    className="flex h-8 w-full items-center justify-between gap-1.5 rounded-xl border border-gray-200 bg-gray-50 dark:border-[#1A1A1A] dark:bg-[#111111] px-2.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-normal text-gray-700 dark:text-slate-200 transition hover:border-gray-300 dark:hover:border-[#262626] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20 cursor-pointer shadow-2xs"
                  >
                    <span className="truncate">{selectedTutorLabel}</span>
                    <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-gray-400 transition-transform ${isTutorMenuOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isTutorMenuOpen && (
                    <div
                      className="absolute left-0 top-full z-50 mt-1 w-56 sm:w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-xl overflow-hidden"
                    >
                      <div
                        className="max-h-60 overflow-y-auto dropdown-scroll p-1.5"
                        role="listbox"
                      >
                        <button
                          type="button"
                          role="option"
                          aria-selected={selectedTutorId === 'all'}
                          onClick={() => {
                            setSelectedTutorId('all');
                            setTrendPage(0);
                            setIsTutorMenuOpen(false);
                          }}
                          className={`block w-full truncate rounded-lg px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                            selectedTutorId === 'all'
                              ? 'bg-[var(--brand)] text-white'
                              : 'text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-[#1A1A1A]'
                          }`}
                        >
                          ALL TUTORS
                        </button>
                        {[...tutors]
                          .sort((a, b) => {
                            const nameA = (a.full_name || `${a.first_name} ${a.last_name}`).trim().toUpperCase();
                            const nameB = (b.full_name || `${b.first_name} ${b.last_name}`).trim().toUpperCase();
                            return nameA.localeCompare(nameB);
                          })
                          .map((tutor) => {
                            const isSel = String(selectedTutorId) === String(tutor.id);
                            const fullName = (tutor.full_name || `${tutor.first_name} ${tutor.last_name}`).trim().toUpperCase();
                            return (
                              <button
                                key={tutor.id}
                                type="button"
                                role="option"
                                aria-selected={isSel}
                                onClick={() => {
                                  setSelectedTutorId(String(tutor.id));
                                  setTrendPage(0);
                                  setIsTutorMenuOpen(false);
                                }}
                                className={`block w-full truncate rounded-lg px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                                  isSel
                                    ? 'bg-[var(--brand)] text-white'
                                    : 'text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-[#1A1A1A]'
                                }`}
                              >
                                {fullName}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Class Filter Dropdown (defaults to ALL CLASSES, filled with tutor's classes once selected) */}
                <div className={`relative min-w-[120px] flex-1 sm:flex-initial sm:w-[155px] ${isClassMenuOpen ? 'z-50' : 'z-20'}`} ref={classDropdownRef}>
                  <button
                    type="button"
                    aria-label="Filter by Class"
                    aria-haspopup="listbox"
                    aria-expanded={isClassMenuOpen}
                    onClick={() => {
                      setIsClassMenuOpen((prev) => !prev);
                      setIsTutorMenuOpen(false);
                    }}
                    className="flex h-8 w-full items-center justify-between gap-1.5 rounded-xl border border-gray-200 bg-gray-50 dark:border-[#1A1A1A] dark:bg-[#111111] px-2.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-normal text-gray-700 dark:text-slate-200 transition hover:border-gray-300 dark:hover:border-[#262626] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20 cursor-pointer shadow-2xs"
                  >
                    <span className="truncate">{selectedClassLabel}</span>
                    <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-gray-400 transition-transform ${isClassMenuOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isClassMenuOpen && (
                    <div
                      className="absolute right-0 sm:left-0 top-full z-50 mt-1 w-56 sm:w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white dark:border-[#1A1A1A] dark:bg-[#0A0A0A] shadow-xl overflow-hidden"
                    >
                      <div
                        className="max-h-60 overflow-y-auto dropdown-scroll p-1.5"
                        role="listbox"
                      >
                        <button
                          type="button"
                          role="option"
                          aria-selected={selectedClass === 'all'}
                          onClick={() => {
                            setSelectedClass('all');
                            setTrendPage(0);
                            setIsClassMenuOpen(false);
                          }}
                          className={`block w-full truncate rounded-lg px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                            selectedClass === 'all'
                              ? 'bg-[var(--brand)] text-white'
                              : 'text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-[#1A1A1A]'
                          }`}
                        >
                          ALL CLASSES
                        </button>
                        {chartClasses.map((cls) => {
                          const isSel = selectedClass === cls;
                          return (
                            <button
                              key={cls}
                              type="button"
                              role="option"
                              aria-selected={isSel}
                              onClick={() => {
                                setSelectedClass(cls);
                                setTrendPage(0);
                                setIsClassMenuOpen(false);
                              }}
                              className={`block w-full truncate rounded-lg px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                                isSel
                                  ? 'bg-[var(--brand)] text-white'
                                  : 'text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-[#1A1A1A]'
                              }`}
                            >
                              {cls}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Period Toggles (DAY / WEEK / MONTH) + Date Range Navigation */}
              <div className="flex items-center justify-between md:justify-end gap-1.5 sm:gap-2 w-full md:w-auto shrink-0 flex-nowrap">
                <SlidingPeriodToggle
                  options={['day', 'week', 'month'] as const}
                  value={trendFilter}
                  onChange={(filter) => {
                    setTrendFilter(filter);
                    setTrendPage(0);
                  }}
                  ariaLabel="Performance trend period"
                  buttonClassName="px-1.5 sm:px-3 py-1 sm:py-1.5 text-[9px] sm:text-[10px]"
                />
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

            {/* ── Row 3: Dedicated Line for Multi-Tutor Legend (Right-Aligned) ── */}
            {selectedTutorId === 'all' && multiTutorTrendSeries.length > 0 && (
              <div
                className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1.5 pt-2 pb-0.5 w-full"
                onMouseLeave={() => setHighlightedTutorId(null)}
              >
                {multiTutorTrendSeries.map((series) => {
                  const isDimmed =
                    highlightedTutorId !== null && highlightedTutorId !== series.id;
                  return (
                    <button
                      key={series.id}
                      type="button"
                      onMouseEnter={() => setHighlightedTutorId(series.id)}
                      onMouseLeave={() => setHighlightedTutorId(null)}
                      onClick={() => {
                        setSelectedTutorId(series.id);
                        setHighlightedTutorId(null);
                        setTrendPage(0);
                      }}
                      title={`Click to filter by ${series.name}`}
                      className={`inline-flex items-center gap-1.5 text-[10.5px] font-semibold transition-opacity cursor-pointer select-none ${
                        isDimmed
                          ? 'opacity-40 text-gray-500 dark:text-slate-500'
                          : 'text-gray-700 dark:text-slate-200 hover:text-[var(--brand)]'
                      }`}
                    >
                      <span
                        className="inline-block h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: series.color }}
                      />
                      <span className="max-w-[155px] truncate">{series.shortName}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Chart Canvas */}
            <div className="relative h-[210px] sm:h-[240px] w-full mt-3 sm:mt-4 bg-gray-50/60 dark:bg-[#111111] border border-gray-100 dark:border-[#1A1A1A] rounded-lg px-2 py-2 sm:px-4 sm:py-3 overflow-hidden">
              {chartTrendData.length > 0 ? (
                <InteractiveAdminPerformanceChart
                  data={chartTrendData}
                  trendFilter={trendFilter}
                  tutorSeries={selectedTutorId === 'all' ? multiTutorTrendSeries : undefined}
                  highlightedTutorId={highlightedTutorId}
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 sm:gap-2 px-4 text-center select-none">
                  <BarChart2 className="w-8 h-8 text-gray-200 dark:text-gray-700" />
                  <p className="text-xs font-semibold text-gray-400 dark:text-slate-500">
                    {trendFilter === 'day' ? 'No recorded score today' : trendFilter === 'week' ? 'No recorded score this week' : 'No recorded score this month'}
                  </p>
                  <p className="text-[11px] text-gray-300 dark:text-slate-600 max-w-xs leading-snug">
                    Data will appear once scores and attendance are logged for students
                  </p>
                </div>
              )}
            </div>

            {/* Bottom Metrics Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 mt-3 border-t border-gray-100 dark:border-[#1A1A1A]">
              {[
                {
                  label: 'Highest',
                  value: validTrendValues.length === 0 ? '—' : `${highestScore}%`,
                  color: validTrendValues.length === 0 ? 'text-gray-400 dark:text-slate-500' : getScoreRiskTextClass(highestScore),
                },
                {
                  label: 'Lowest',
                  value: validTrendValues.length === 0 ? '—' : `${lowestScore}%`,
                  color: validTrendValues.length === 0 ? 'text-gray-400 dark:text-slate-500' : getScoreRiskTextClass(lowestScore),
                },
              ].map((stat) => (
                <div key={stat.label} className="bg-gray-50/80 dark:bg-[#111111] p-2.5 rounded-lg border border-gray-100 dark:border-[#1A1A1A] text-center flex flex-col justify-center min-w-0">
                  <p className="text-[10px] font-bold text-gray-400 dark:text-slate-500 uppercase tracking-wide whitespace-nowrap truncate">{stat.label}</p>
                  <p className={`text-base sm:text-lg font-extrabold mt-0.5 whitespace-nowrap truncate ${stat.color}`}>{stat.value}</p>
                </div>
              ))}
              <div className="bg-gray-50/80 dark:bg-[#111111] p-2.5 rounded-lg border border-gray-100 dark:border-[#1A1A1A] text-center flex flex-col justify-center min-w-0">
                <p className="text-[10px] font-bold text-gray-400 dark:text-slate-500 uppercase tracking-wide whitespace-nowrap truncate">Trend</p>
                <div className="mt-0.5 whitespace-nowrap truncate">
                  {validTrendValues.length === 0 ? (
                    <span className="text-base sm:text-lg font-extrabold text-gray-400 dark:text-slate-500 whitespace-nowrap">—</span>
                  ) : trendDir === 'up' ? (
                    <span className="text-base sm:text-lg font-extrabold text-risk-low whitespace-nowrap">Improving</span>
                  ) : trendDir === 'down' ? (
                    <span className="text-base sm:text-lg font-extrabold text-risk-high whitespace-nowrap">Declining</span>
                  ) : (
                    <span className="text-base sm:text-lg font-extrabold text-gray-500 dark:text-slate-400 whitespace-nowrap">Stable</span>
                  )}
                </div>
              </div>
              <Link
                to={evaluationPath}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 dark:border-[#222222] bg-gray-50 dark:bg-[#141414] px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-[#1f1f1f] transition-all whitespace-nowrap cursor-pointer"
              >
                <span className="whitespace-nowrap">See More</span>
                <span className="font-bold text-gray-400" aria-hidden="true">&gt;</span>
              </Link>
            </div>
          </div>

</div>

        {/* ── Right Column (3 cols on lg & xl: ~25% width): ASSESSMENT STATUS ── */}
        <div className="lg:col-span-3 xl:col-span-3 lg:relative flex flex-col w-full min-w-0 max-w-full">
          <div
            style={
              isDesktop && leftColHeight
                ? { height: `${leftColHeight}px`, maxHeight: `${leftColHeight}px` }
                : undefined
            }
            className="lg:absolute lg:inset-0 bg-white dark:bg-[#111111] border border-gray-200 dark:border-[#1A1A1A] rounded-md p-3.5 sm:p-4 flex flex-col w-full max-h-[500px] lg:max-h-none shadow-sm overflow-hidden"
          >
            {/* Header */}
            <div className="pb-3 border-b border-gray-100 dark:border-[#1A1A1A] shrink-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-bold text-gray-900 dark:text-slate-100 uppercase tracking-tight whitespace-nowrap truncate">
                  TUTOR {milestoneShortLabel} SUBMISSION STATUS
                </h3>
                <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold border shrink-0 tabular-nums ${ratioBadgeClass}`}>
                  {conductedCount}/{tutors.length}
                </span>
              </div>
            </div>

            {/* Quick Search */}
            <div className="mt-3 relative w-full shrink-0">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={tutorSearch}
                onChange={(e) => setTutorSearch(e.target.value)}
                placeholder="Search Tutor Name"
                className="w-full h-7.5 pl-8 pr-2.5 rounded-sm bg-gray-50 dark:bg-[#111111] border border-gray-200 dark:border-[#1A1A1A] text-xs text-gray-800 dark:text-slate-200 placeholder-gray-400 focus:outline-none focus:border-[var(--brand)]"
              />
            </div>

            {/* Tutors Status List */}
            <div className="mt-2 flex-1 min-h-0 overflow-y-auto space-y-2 -mx-1 px-1 py-1 flex flex-col">
              {filteredTutorStatusList.length === 0 ? (
                <div className="risk-card-cascade flex-1 min-h-[200px] flex flex-col items-center justify-center p-6 text-center select-none bg-gray-50/50 dark:bg-[#111111]/40 border border-dashed border-gray-200 dark:border-[#1E1E1E] rounded-lg">
                  <Users className="w-8 h-8 text-gray-200 dark:text-gray-700 mb-2" />
                  <p className="text-xs font-semibold text-gray-400 dark:text-slate-500">
                    {tutors.length === 0 ? 'No tutors enrolled in ARAL Program' : 'No tutors matching search'}
                  </p>
                  <p className="text-[11px] text-gray-400/80 dark:text-slate-600 mt-1 max-w-[220px] leading-relaxed">
                    {tutors.length === 0
                      ? 'Assessment tracking will appear once tutors are added to the system'
                      : 'Try checking for typos or searching by another tutor name'}
                  </p>
                </div>
              ) : (
                filteredTutorStatusList.map((item, idx) => {
                  const tutorName = item.tutor.full_name || `${item.tutor.first_name} ${item.tutor.last_name}`;
                  const cascadeDelay = Math.min(idx * 50, 500);

                  return (
                    <div
                      key={item.tutor.id}
                      className="risk-card-cascade"
                      style={{ animationDelay: `${cascadeDelay}ms` }}
                    >
                      <Link
                        to={evaluationPath}
                        className="group relative block p-2.5 rounded-md border border-gray-100 dark:border-[#1A1A1A] bg-gray-50/50 dark:bg-[#111111]/70 hover:bg-gray-100/60 dark:hover:bg-white/[0.03] hover:border-gray-300 dark:hover:border-zinc-700 transition-all duration-150 ease-out cursor-pointer shadow-xs hover:z-10 hover:scale-[1.018] hover:-translate-y-0.5 hover:shadow-[0_4px_12px_rgba(0,0,0,0.08)] dark:hover:shadow-[0_4px_12px_rgba(0,0,0,0.5)]"
                        title={`View evaluation management for ${tutorName}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-[10.5px] leading-snug font-bold text-gray-900 dark:text-slate-100 group-hover:text-[var(--brand)] transition-colors break-words">
                              {tutorName}
                            </p>
                            <p className="text-[10.5px] text-gray-400 dark:text-slate-500 mt-0.5">
                              {item.assignedCount} assigned student{item.assignedCount === 1 ? '' : 's'}
                            </p>
                          </div>
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-bold border shrink-0 transition-transform duration-150 group-hover:scale-105 ${item.badgeClass}`}
                          >
                            {item.label}
                          </span>
                        </div>
                      </Link>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminHome;
