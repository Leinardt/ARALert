import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { userService } from '../../services/userService';
import { academicService } from '../../services/academicService';
import type { Attendance, Grade, User } from '../../types';
import {
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Users,
  X,
  BarChart2,
} from 'lucide-react';
import {
  buildCompositeTrendPoints,
  buildDirectionalSegments,
  computeStudentRiskRows,
  getAttendanceRiskTextClass,
  getScoreRiskColorHex,
  getScoreRiskTextClass,
  type CompositeTrendPoint,
  type StudentRiskRow,
  getRiskAvatarClass,
} from '../../utils/analyticsHelpers';
import { formatChartPeriodRange } from '../../utils/studentFormatters';
import {
  getCurrentSemesterMilestone,
  getActiveSystemMilestone,
  getActiveSystemSemester,
  setActiveSystemSemester,
} from '../../utils/sessionDescriptionHelpers';
import { TutorCohortFilter } from '../../components/TutorCohortFilter';
import { SlidingPeriodToggle } from '../../components/SlidingTabs';
import { AnimatedCounter } from '../../components/AnimatedCounter';
import {
  useTutorCohortFilter,
  isStudentInCohort,
  getTutorClassViewLabel,
  getCachedTutorStudents,
  buildTutorClassSections,
  parseStudentGradeAndSection,
} from '../../utils/tutorCohortHelpers';

type TutorChartPoint = CompositeTrendPoint;

interface TutorClassSeries {
  id: string;
  label: string;
  shortLabel: string;
  aralLevel: 'basic' | 'plus' | 'summer';
  subject: string;
  cohort: string;
  color: string;
  data: TutorChartPoint[];
}

const TUTOR_CLASS_LINE_PALETTE = [
  '#2563EB', // Royal Blue
  '#9333EA', // Vivid Purple
  '#EC4899', // Magenta Pink
  '#06B6D4', // Bright Cyan
  '#64748B', // Cool Slate
  '#A16207', // Bronze Brown
  '#D946EF', // Fuchsia
  '#0284C7', // Deep Sky
] as const;

const buildSmoothLinePath = (pts: Array<{ x: number; y: number }>): string => {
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

const shortenSubjectTag = (subject?: string | null): string => {
  const s = (subject || '').trim().toLowerCase();
  if (s.includes('english')) return 'ENG';
  if (s.includes('filipino') || s.includes('reading')) return 'FIL';
  if (s.includes('science')) return 'SCI';
  if (s.includes('math')) return 'MATH';
  return s ? s.slice(0, 4).toUpperCase() : '';
};

const formatCompactClassLabel = (
  cohort: string,
  subject: string,
  includeSubject: boolean
): string => {
  const compactCohort = cohort.replace(/^GRADE\s+/i, 'G').replace(/\s*-\s*/g, '-').trim();
  const subjTag = includeSubject ? shortenSubjectTag(subject) : '';
  return subjTag ? `${compactCohort} (${subjTag})` : compactCohort;
};

const formatShortDateRange = (label: string): string => {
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

const InteractiveTutorChart: React.FC<{
  data: TutorChartPoint[];
  trendFilter: TrendFilter;
  classSeries?: TutorClassSeries[];
  highlightedClassId?: string | null;
}> = ({ data, trendFilter, classSeries, highlightedClassId = null }) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 260 });
  const isMultiClassMode = Boolean(classSeries && classSeries.length > 1);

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

  const plottedClassSeries = useMemo(() => {
    if (!classSeries || classSeries.length <= 1) return [];
    const slotCount = Math.max(1, data.length - 1);
    return classSeries.map((series) => {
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
  }, [classSeries, data.length, paddingLeft, chartW, paddingTop, chartH]);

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

  const chartAnimationKey = useMemo(() => {
    if (isMultiClassMode) {
      return `multi-${trendFilter}-${plottedClassSeries.map((s) => `${s.id}:${s.points.map((p) => p.value).join(',')}`).join('|')}`;
    }
    return `${trendFilter}-${points.map((p) => `${p.x.toFixed(0)},${p.y !== null ? p.y.toFixed(0) : 'n'}`).join('-')}`;
  }, [isMultiClassMode, trendFilter, points, plottedClassSeries]);

  return (
    <div ref={containerRef} className="relative flex-1 w-full h-full min-h-[196px] sm:min-h-[220px] select-none min-w-0 overflow-hidden">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full min-h-[196px] sm:min-h-[220px] block" role="img" aria-label="Students Performance Trend Chart">
        <defs>
          <linearGradient id="tutorChartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0.01" />
          </linearGradient>
          <filter id="tutorChartGlow" x="-20%" y="-30%" width="140%" height="160%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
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
        </defs>

        {[0, 25, 50, 75, 100].map((val) => {
          const y = paddingTop + chartH - (val / 100) * chartH;
          return (
            <g key={val}>
              <line x1={paddingLeft} y1={y} x2={width - paddingRight} y2={y} stroke="var(--slate-200)" strokeWidth="0.5" strokeDasharray="3 3" opacity="0.6" />
              <text x={paddingLeft - 7} y={y + 3} className="fill-slate-400 font-semibold text-[9px] sm:text-[10px]" textAnchor="end">{val}%</text>
            </g>
          );
        })}

        {/* Milestone guide lines (Lighter Accent) */}
        {points.map((p, idx) => {
          if (p.assessmentLabels.length === 0) return null;

          return (
            <g key={`milestone-${idx}`}>
              <title>{p.assessmentLabels.join(', ')}</title>
              {/* Subtle vertical reference line */}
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

        {/* X-axis date labels (complete dates for every point) */}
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

        {/* Animated Group (traces left-to-right on mount or filter change) */}
        <g key={chartAnimationKey}>
          {isMultiClassMode ? (
            plottedClassSeries.map((series, sIdx) => {
              const isDimmed =
                highlightedClassId !== null && highlightedClassId !== series.id;
              const isFocused = highlightedClassId === series.id;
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
                  <clipPath id={`tutor-series-clip-${sIdx}`}>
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
                  <g clipPath={`url(#tutor-series-clip-${sIdx})`}>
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
                {/* Directional Trend Line & Subtle Area (Green up, Orange flat, Red down) */}
                <clipPath id="tutor-single-line-clip">
                  <rect
                    x={paddingLeft - 12}
                    y={paddingTop - 20}
                    width={chartW + 24}
                    height={chartH + 40}
                    className="chart-line-sweep"
                    style={{ transformOrigin: `${paddingLeft - 12}px 0px` }}
                  />
                </clipPath>
                <g clipPath="url(#tutor-single-line-clip)">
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
                        filter="url(#tutorChartGlow)"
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
                {validPoints.map((p, idx) => {
                  const markerDelay = validPoints.length > 1
                    ? ((idx / (validPoints.length - 1)) * 1.3).toFixed(2)
                    : '0';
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
                      style={{ animationDelay: `${markerDelay}s` }}
                    />
                  );
                })}

                {/* Milestone assessment dots */}
                {validPoints.map((p, idx) => {
                  if (p.assessmentLabels.length === 0) return null;
                  const markerDelay = validPoints.length > 1
                    ? ((idx / (validPoints.length - 1)) * 1.3).toFixed(2)
                    : '0';
                  return (
                    <g
                      key={`milestone-dot-${idx}`}
                      className="chart-marker-pop"
                      style={{ animationDelay: `${markerDelay}s` }}
                    >
                      <circle cx={p.x} cy={p.y} r="8.5" fill="#38BDF8" opacity="0.45" filter="url(#tutorChartGlow)" />
                      <circle cx={p.x} cy={p.y} r="4.5" fill="#0284C7" stroke="#BAE6FD" strokeWidth="2" />
                    </g>
                  );
                })}
              </>
            );
          })()}
        </g>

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
            {isMultiClassMode ? (
              plottedClassSeries.map((series) => {
                const pt = series.points[hoveredIdx];
                if (!pt || pt.y === null) return null;
                const isDimmed =
                  highlightedClassId !== null && highlightedClassId !== series.id;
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

      {/* Floating Tooltip (Guaranteed zero-overflow) */}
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
            className="pointer-events-none absolute z-20 w-max rounded-xl border border-slate-200 dark:border-zinc-700/60 bg-white/95 dark:bg-zinc-900/95 p-3 text-left text-[11px] font-medium leading-normal text-slate-800 dark:text-white shadow-xl dark:shadow-2xl shadow-slate-900/10 dark:shadow-black/60 backdrop-blur-md transition-all duration-150 overflow-hidden"
            style={tooltipStyle}
          >
            <div className="font-extrabold text-[11px] text-[#0052B7] dark:text-[#60A5FA] break-words">
              {p.fullDateLabel || p.label}
            </div>
            {isMultiClassMode ? (
              <div className="mt-1.5 space-y-1">
                {plottedClassSeries
                  .map((series) => ({
                    series,
                    pt: series.points[hoveredIdx],
                  }))
                  .sort((a, b) => (b.pt?.value ?? -1) - (a.pt?.value ?? -1))
                  .map(({ series, pt }) => (
                    <div
                      key={series.id}
                      className="flex items-center justify-between gap-3 text-[10.5px]"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: series.color }}
                        />
                        <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                          {series.shortLabel}
                        </span>
                      </span>
                      <span
                        className="font-extrabold tabular-nums shrink-0"
                        style={{
                          color:
                            pt?.value === null || pt?.value === undefined
                              ? '#94A3B8'
                              : getScoreRiskColorHex(pt.value),
                        }}
                      >
                        {pt?.value !== null && pt?.value !== undefined ? `${pt.value}%` : '—'}
                      </span>
                    </div>
                  ))}
              </div>
            ) : (
              <>
                <div className="flex items-baseline gap-1 mt-1">
                  {p.value !== null ? (
                    <>
                      <span
                        className="text-sm font-extrabold"
                        style={{
                          color: getScoreRiskColorHex(p.value),
                        }}
                      >
                        {p.value}%
                      </span>
                      <span className="text-[9px] text-slate-500 dark:text-zinc-400">Total Composite Rating</span>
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
                      ? `${p.actualCount} ${p.actualCount === 1 ? 'score' : 'scores'} logged`
                      : 'No scores logged'}
                  </div>
                  <div>
                    {(p.attendanceCount ?? 0) > 0
                      ? `${p.attendanceCount} attendance record${p.attendanceCount === 1 ? '' : 's'} logged`
                      : 'No attendance records logged'}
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

// ─── Types & Helpers ────────────────────────────────────────────────────────────
interface StudentStat extends StudentRiskRow { }
type TrendFilter = 'day' | 'week' | 'month';

function computeStudentStats(students: User[], grades: Grade[], attendanceLogs: Attendance[]): StudentStat[] {
  return computeStudentRiskRows(students, grades, attendanceLogs);
}

import { getStudentAvatarColor as avatarColor } from '../../utils/studentFormatters';


// ─── Main Component ─────────────────────────────────────────────────────────────
export const TutorHome: React.FC = () => {
  const { user } = useAuth();

  const [students, setStudents] = useState<User[]>(() => getCachedTutorStudents(user?.id));
  const [grades, setGrades] = useState<Grade[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [isLoading, setIsLoading] = useState(() => getCachedTutorStudents(user?.id).length === 0);
  const [error, setError] = useState<string | null>(null);
  const [trendFilter, setTrendFilter] = useState<TrendFilter>('week');
  const [trendPage, setTrendPage] = useState<number>(0);
  const [highlightedClassId, setHighlightedClassId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const [studentRes, gradesRes, attRes] = await Promise.all([
          userService.getAllUsers({ role: 'student', assigned_tutor: user.id }),
          academicService.getGrades(),
          academicService.getAttendanceHistory(),
        ]);
        setStudents(Array.isArray(studentRes) ? studentRes : []);
        setGrades(Array.isArray(gradesRes) ? gradesRes : []);
        setAttendance(Array.isArray(attRes) ? attRes : []);
      } catch (err: any) {
        console.error('TutorHome fetch error:', err);
        setError(err?.response?.data?.detail || 'Failed to load dashboard data.');
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [user]);

  const {
    selectedAralLevel,
    setSelectedAralLevel,
    selectedSubject,
    setSelectedSubject,
    selectedCohort,
    setSelectedCohort,
    setSelectedCohortFilter,
  } = useTutorCohortFilter(user, { allowAll: true, defaultToAll: true });

  const filteredStudents = useMemo(() => {
    return students.filter((s) =>
      isStudentInCohort(s, {
        aral_level: selectedAralLevel,
        subject: selectedSubject,
        cohort: selectedCohort,
      })
    );
  }, [students, selectedAralLevel, selectedSubject, selectedCohort]);

  useEffect(() => {
    setTrendPage(0);
  }, [selectedAralLevel, selectedSubject, selectedCohort]);

  const studentStats = useMemo(
    () => computeStudentStats(filteredStudents, grades, attendance),
    [filteredStudents, grades, attendance]
  );
  const totalStudents = filteredStudents.length;

  const avgAttendance = useMemo(() => {
    if (studentStats.length === 0) return 0;
    return Math.round((studentStats.reduce((acc, s) => acc + s.attendanceRate, 0) / studentStats.length) * 10) / 10;
  }, [studentStats]);

  const avgScore = useMemo(() => {
    const withScores = studentStats.filter((s) => s.scoreAvg > 0);
    if (withScores.length === 0) return 0;
    return Math.round((withScores.reduce((acc, s) => acc + s.scoreAvg, 0) / withScores.length) * 10) / 10;
  }, [studentStats]);

  const filteredStudentIds = useMemo(() => new Set(filteredStudents.map((s) => String(s.id))), [filteredStudents]);

  const hasScoreData = useMemo(() => {
    return grades.some(
      (grade) =>
        filteredStudentIds.has(String(grade.student)) &&
        grade.remarks?.trim().toLowerCase() !== 'not taken'
    );
  }, [grades, filteredStudentIds]);

  const hasAttendanceData = useMemo(() => {
    return attendance.some((att) => {
      const uid = String((att as any).user?.id || (att as any).user || (att as any).student?.id || (att as any).student || '');
      return filteredStudentIds.has(uid);
    });
  }, [attendance, filteredStudentIds]);

  const atRiskStudents = useMemo(
    () => studentStats
      .filter((s) => s.riskTier === 'High' || s.riskTier === 'Moderate' || s.riskTier === 'Medium')
      .sort((a, b) => {
        const tierOrder = (tier: string) => tier === 'High' ? 0 : 1;
        return tierOrder(a.riskTier) - tierOrder(b.riskTier) || a.compositeScore - b.compositeScore;
      }),
    [studentStats]
  );

  const highRiskStudents = useMemo(
    () => studentStats.filter((s) => s.riskTier === 'High'),
    [studentStats]
  );
  const moderateRiskStudents = useMemo(
    () => studentStats.filter((s) => s.riskTier === 'Moderate' || s.riskTier === 'Medium'),
    [studentStats]
  );
  const mediumRiskStudents = moderateRiskStudents;
  const lowRiskStudents = useMemo(
    () => studentStats.filter((s) => s.riskTier === 'Low'),
    [studentStats]
  );

  const [activeSystemSem, setActiveSystemSem] = useState(() => getActiveSystemSemester());

  useEffect(() => {
    academicService.getCurrentSchoolYear().then((sy) => {
      if (sy && sy.current_semester) {
        setActiveSystemSemester(sy.current_semester as any);
        setActiveSystemSem(sy.current_semester as any);
      }
    }).catch(() => { });

    const handleSemChange = (e: any) => {
      const newSem = e?.detail?.semester || getActiveSystemSemester();
      setActiveSystemSem(newSem);
    };

    window.addEventListener('system_semester_changed', handleSemChange);
    return () => window.removeEventListener('system_semester_changed', handleSemChange);
  }, []);

  const tutorMilestone = useMemo(() => {
    return getActiveSystemMilestone();
  }, [activeSystemSem]);

  const classViewLabel = useMemo(() => {
    return getTutorClassViewLabel({
      user,
      selectedAralLevel,
      selectedSubject,
      selectedCohort,
    });
  }, [user, selectedAralLevel, selectedSubject, selectedCohort]);

  const performanceTrendTitle = 'Class Performance Trend';
  const topAtRiskTitle = 'Top At-Risk Students';

  const isViewingAllClasses =
    (!selectedAralLevel || selectedAralLevel.toLowerCase() === 'all') &&
    (!selectedSubject || selectedSubject.toLowerCase() === 'all') &&
    (!selectedCohort ||
      selectedCohort.toLowerCase() === 'all' ||
      selectedCohort.toUpperCase() === 'ALL - ALL');

  const handledClassSections = useMemo(() => {
    const studentBuckets = new Map<
      string,
      { key: string; label: string; cohort: string; subject: string; aralLevel: string; students: User[] }
    >();

    students.forEach((student) => {
      const { grade, section } = parseStudentGradeAndSection(student);
      const cohort =
        grade && section
          ? `${grade} - ${section}`
          : grade || section || (student.grade_level || 'UNASSIGNED SECTION').toUpperCase();
      const aralLevel = (student.aral_level || 'basic').toLowerCase().trim();
      const rawSubject = (student.subject || '').trim() || (aralLevel.includes('plus') ? 'English' : 'Filipino');
      const subjNorm = shortenSubjectTag(rawSubject) || rawSubject.toUpperCase();
      const key = `${aralLevel}|${subjNorm}|${cohort}`.toLowerCase();

      const existing = studentBuckets.get(key);
      if (existing) {
        existing.students.push(student);
      } else {
        studentBuckets.set(key, {
          key,
          label: `${aralLevel.toUpperCase()} • ${rawSubject.toUpperCase()} • ${cohort}`,
          cohort,
          subject: rawSubject,
          aralLevel,
          students: [student],
        });
      }
    });

    const derivedFromStudents = Array.from(studentBuckets.values()).sort(
      (a, b) =>
        a.cohort.localeCompare(b.cohort, undefined, { numeric: true }) ||
        a.subject.localeCompare(b.subject)
    );

    const configuredSections = buildTutorClassSections(user, students).filter(
      (cls) => cls.students.length > 0
    );

    return derivedFromStudents.length >= configuredSections.length
      ? derivedFromStudents
      : configuredSections;
  }, [user, students]);

  const last4WeeksData = useMemo(() => {
    return buildCompositeTrendPoints({
      students: filteredStudents,
      grades,
      attendanceLogs: attendance,
      trendFilter,
      trendPage,
      activeMilestone: tutorMilestone,
    });
  }, [filteredStudents, grades, attendance, trendFilter, tutorMilestone, trendPage]);

  const classTrendSeries = useMemo<TutorClassSeries[]>(() => {
    if (!isViewingAllClasses || handledClassSections.length <= 1 || last4WeeksData.length === 0) {
      return [];
    }
    const distinctSubjects = new Set(handledClassSections.map((c) => c.subject.toLowerCase()));
    const includeSubject = distinctSubjects.size > 1;
    const seriesList: TutorClassSeries[] = [];

    handledClassSections.forEach((cls) => {
      const clsPoints = buildCompositeTrendPoints({
        students: cls.students,
        grades,
        attendanceLogs: attendance,
        trendFilter,
        trendPage,
        activeMilestone: tutorMilestone,
      });
      const clsByRange = new Map(clsPoints.map((pt) => [pt.dateRange, pt]));
      const aligned = last4WeeksData.map((slot) => {
        const match =
          clsByRange.get(slot.dateRange) ||
          clsPoints.find((pt) => pt.label === slot.label);
        return match
          ? match
          : {
              ...slot,
              value: null,
              actualCount: 0,
              attendanceCount: 0,
              assessmentLabels: [],
            };
      });
      const normalizedLevel: 'basic' | 'plus' | 'summer' = cls.aralLevel.includes('summer')
        ? 'summer'
        : cls.aralLevel.includes('plus')
          ? 'plus'
          : 'basic';
      seriesList.push({
        id: cls.key,
        label: cls.label,
        shortLabel: formatCompactClassLabel(cls.cohort, cls.subject, includeSubject),
        aralLevel: normalizedLevel,
        subject: cls.subject,
        cohort: cls.cohort,
        color: TUTOR_CLASS_LINE_PALETTE[seriesList.length % TUTOR_CLASS_LINE_PALETTE.length],
        data: aligned,
      });
    });

    return seriesList;
  }, [isViewingAllClasses, handledClassSections, last4WeeksData, grades, attendance, trendFilter, trendPage, tutorMilestone]);

  const groupedAtRiskStudents = useMemo(() => {
    if (!isViewingAllClasses || atRiskStudents.length === 0) return [];
    const groups = new Map<string, { key: string; title: string; items: StudentStat[] }>();
    atRiskStudents.forEach((row) => {
      const { grade, section } = parseStudentGradeAndSection(row.student);
      const cohortLabel =
        grade && section
          ? `${grade} - ${section}`
          : grade || section || (row.student.grade_level || 'UNASSIGNED SECTION').toUpperCase();
      const aralLvl = (row.student.aral_level || 'basic').toLowerCase().trim();
      const effectiveSubject =
        (row.student.subject || '').trim() || (aralLvl.includes('plus') ? 'English' : 'Filipino');
      const subjTag = shortenSubjectTag(effectiveSubject);
      const key = `${cohortLabel}|${subjTag}`;
      const existing = groups.get(key);
      if (existing) {
        existing.items.push(row);
      } else {
        groups.set(key, {
          key,
          title: subjTag ? `${cohortLabel} • ${subjTag}` : cohortLabel,
          items: [row],
        });
      }
    });
    if (groups.size <= 1) return [];
    return Array.from(groups.values()).sort((a, b) => {
      const aHigh = a.items.filter((i) => i.riskTier === 'High').length;
      const bHigh = b.items.filter((i) => i.riskTier === 'High').length;
      if (bHigh !== aHigh) return bHigh - aHigh;
      if (b.items.length !== a.items.length) return b.items.length - a.items.length;
      return a.title.localeCompare(b.title);
    });
  }, [isViewingAllClasses, atRiskStudents]);

  const validTrendValues = useMemo(
    () => last4WeeksData.map((d) => d.value).filter((v): v is number => v !== null),
    [last4WeeksData]
  );

  const highestScore = useMemo(() => (validTrendValues.length === 0 ? 0 : Math.max(...validTrendValues)), [validTrendValues]);
  const lowestScore = useMemo(() => (validTrendValues.length === 0 ? 0 : Math.min(...validTrendValues)), [validTrendValues]);
  const tutorTrendDir = useMemo(() => {
    if (validTrendValues.length < 2) return 'stable';
    const first = validTrendValues[0];
    const last = validTrendValues[validTrendValues.length - 1];
    return last > first ? 'up' : last < first ? 'down' : 'stable';
  }, [validTrendValues]);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  }, []);

  if (isLoading) {
    return (
      <div className="space-y-3 w-full min-w-0 max-w-full skeleton-container animate-pulse">
        <div className="grid grid-cols-1 lg:grid-cols-4 lg:items-start gap-3 w-full min-w-0 max-w-full">
          {/* Left Section skeleton: 3 top cards + Chart below */}
          <div className="lg:col-span-3 flex flex-col gap-3 w-full min-w-0 max-w-full">
            {/* 3 KPI Cards skeleton */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">
              <div className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] p-3.5 h-[116px] sm:h-[120px] flex flex-col justify-between shadow-sm">
                <div>
                  <div className="h-2.5 w-20 rounded bg-gray-200 dark:bg-gray-800 mb-2" />
                  <div className="h-7 w-14 rounded bg-gray-200 dark:bg-gray-800" />
                </div>
                <div className="h-2.5 w-24 rounded bg-gray-100 dark:bg-gray-800" />
              </div>
              <div className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] overflow-hidden h-[116px] sm:h-[120px] divide-y divide-gray-100 dark:divide-[#1A1A1A] flex flex-col justify-between shadow-sm">
                {[1, 2].map((i) => (
                  <div key={i} className="flex-1 flex items-center justify-between px-3.5 py-2">
                    <div className="h-2.5 w-24 rounded bg-gray-200 dark:bg-gray-800" />
                    <div className="h-4 w-10 rounded bg-gray-200 dark:bg-gray-800" />
                  </div>
                ))}
              </div>
              <div className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] overflow-hidden h-[116px] sm:h-[120px] divide-y divide-gray-100 dark:divide-[#1A1A1A] flex flex-col justify-between shadow-sm">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex-1 flex items-center justify-between px-3.5 py-1.5">
                    <div className="h-2.5 w-20 rounded bg-gray-200 dark:bg-gray-800" />
                    <div className="h-3.5 w-8 rounded bg-gray-200 dark:bg-gray-800" />
                  </div>
                ))}
              </div>
            </div>

            {/* Chart card skeleton */}
            <div className="bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1A1A1A] rounded-md px-4 py-3.5 sm:px-5 flex flex-col h-[372px] sm:h-[388px] overflow-hidden shadow-sm">
              <div className="flex items-center justify-between gap-2 shrink-0 pb-3 border-b border-gray-100 dark:border-[#1A1A1A] min-w-0">
                <div className="min-w-0 flex-1">
                  <div className="h-4 w-44 rounded bg-gray-200 dark:bg-gray-800" />
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-nowrap">
                  <div className="h-4 w-28 rounded bg-gray-100 dark:bg-gray-800 hidden sm:block" />
                  <div className="h-4 w-20 rounded bg-gray-100 dark:bg-gray-800 hidden sm:block" />
                  <div className="h-7 w-24 rounded-md bg-gray-100 dark:bg-gray-800" />
                </div>
              </div>

              <div className="flex-1 flex flex-col min-h-0 gap-2.5 mt-3">
                <div className="relative flex-1 min-h-0 w-full bg-gray-50/60 dark:bg-[#111111] border border-gray-100 dark:border-[#1A1A1A] rounded-sm" />
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 shrink-0">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1">
                    {[1, 2, 3, 4].map((j) => (
                      <div key={j} className="bg-gray-50 dark:bg-[#111111] px-2 py-1.5 rounded-sm border border-gray-100 dark:border-[#1A1A1A] text-center">
                        <div className="h-2.5 w-12 rounded bg-gray-200 dark:bg-gray-800 mx-auto" />
                        <div className="h-4 w-14 rounded bg-gray-200 dark:bg-gray-800 mx-auto mt-1" />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* At-Risk panel skeleton */}
          <div className="lg:col-span-1 bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1A1A1A] rounded-md flex flex-col h-[420px] lg:h-[520px] overflow-hidden shadow-sm">
            <div className="px-4 py-3 border-b border-gray-100 dark:border-[#1A1A1A] flex items-center justify-between shrink-0">
              <div className="h-4 w-36 rounded bg-gray-200 dark:bg-gray-800" />
              <div className="h-5 w-7 rounded-full bg-rose-100 dark:bg-rose-950/40" />
            </div>
            <div className="p-2 space-y-1 flex-1 min-h-0 overflow-y-auto">
              {[1, 2, 3, 4, 5, 6, 7].map((j) => (
                <div key={j} className="px-3 py-2 rounded-sm border border-gray-100 dark:border-[#1A1A1A] bg-gray-50/50 dark:bg-[#111111] flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <div className="h-3 w-28 rounded bg-gray-200 dark:bg-gray-800" />
                    <div className="h-3.5 w-10 rounded-full bg-rose-100 dark:bg-rose-950/50 shrink-0" />
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1">
                    <div className="h-2.5 w-20 rounded bg-gray-100 dark:bg-gray-800" />
                    <div className="h-2.5 w-8 rounded bg-gray-200 dark:bg-gray-800" />
                  </div>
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
          <p className="text-sm font-bold">Failed to load dashboard</p>
          <p className="text-xs mt-0.5 text-rose-700 dark:text-rose-300">{error}</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-3 px-4 py-1.5 bg-rose-600 text-white rounded-md text-xs font-bold hover:bg-rose-700 transition">
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 w-full min-w-0 max-w-full data-loaded-content">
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
        allowAll={true}
        title="Current Class for View"
      />

      <div className="grid grid-cols-1 lg:grid-cols-4 lg:items-start gap-3 w-full min-w-0 max-w-full">
        {/* ── Left 3-Column Section: 3 Top Summary Cards + Chart Below ──── */}
        <div className="lg:col-span-3 flex flex-col gap-3 w-full min-w-0 max-w-full">
          {/* Row 1: My Students | Average Ratings | Risk Classification */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0 w-full min-w-0 max-w-full">
            {/* 1. Selected Class / Enrolled Students */}
            <Link
              to="/tutor/students"
              className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] overflow-hidden transition-all hover:bg-gray-50/60 dark:hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] flex flex-col justify-between h-[134px] sm:h-[140px] w-full min-w-0 shadow-sm hover:shadow-md"
            >
              <div className="px-3.5 py-1.5 border-b border-gray-100 dark:border-[#1A1A1A] bg-gray-50/70 dark:bg-[#141414] shrink-0">
                <p
                  className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 truncate"
                  title={classViewLabel || 'All Classes'}
                >
                  {classViewLabel || 'All Classes'}
                </p>
              </div>
              <div className="flex-1 px-3.5 py-2 flex items-center justify-between gap-2 min-w-0">
                <p className="text-xs font-medium text-gray-600 dark:text-slate-400 truncate">Enrolled Students</p>
                <p className="text-3xl sm:text-4xl font-extrabold leading-none tracking-tight text-gray-900 dark:text-slate-100 tabular-nums shrink-0">
                  <AnimatedCounter value={totalStudents} />
                </p>
              </div>
            </Link>

            {/* 2. Students Average Ratings */}
            <div className="flex flex-col rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] overflow-hidden h-[134px] sm:h-[140px] w-full min-w-0 shadow-sm">
              <div className="px-3.5 py-1.5 border-b border-gray-100 dark:border-[#1A1A1A] bg-gray-50/70 dark:bg-[#141414] shrink-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">Students Average Ratings</p>
              </div>
              <div className="flex-1 flex flex-col justify-between divide-y divide-gray-100 dark:divide-[#1A1A1A]">
                <Link
                  to="/tutor/analytics?tab=attendance"
                  className="flex-1 flex items-center justify-between px-3.5 py-1.5 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-xs font-medium text-gray-600 dark:text-slate-400 truncate mr-2">Average Attendance Rate</p>
                  <p className={`text-base sm:text-lg font-bold shrink-0 ${!hasAttendanceData ? 'text-gray-400 dark:text-slate-500' : getAttendanceRiskTextClass(avgAttendance)}`}>
                    {!hasAttendanceData ? '—' : <AnimatedCounter value={avgAttendance} suffix="%" />}
                  </p>
                </Link>
                <Link
                  to="/tutor/analytics?tab=score"
                  className="flex-1 flex items-center justify-between px-3.5 py-1.5 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-xs font-medium text-gray-600 dark:text-slate-400 truncate mr-2">Average Score Rate</p>
                  <p className={`text-base sm:text-lg font-bold shrink-0 ${!hasScoreData ? 'text-gray-400 dark:text-slate-500' : getScoreRiskTextClass(avgScore)}`}>
                    {!hasScoreData ? '—' : <AnimatedCounter value={avgScore} decimals={avgScore % 1 !== 0 ? 1 : 0} suffix="%" />}
                  </p>
                </Link>
              </div>
            </div>

            {/* 3. Students Risk Classification */}
            <div className="flex flex-col rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] overflow-hidden h-[134px] sm:h-[140px] w-full min-w-0 shadow-sm">
              <div className="px-3.5 py-1.5 border-b border-gray-100 dark:border-[#1A1A1A] bg-gray-50/70 dark:bg-[#141414] shrink-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">Students Risk Classification</p>
              </div>
              <div className="flex-1 flex flex-col justify-between divide-y divide-gray-100 dark:divide-[#1A1A1A]">
                <Link
                  to="/tutor/analytics"
                  className="flex-1 flex items-center justify-between px-3.5 py-1 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-xs font-medium text-gray-600 dark:text-slate-400 truncate mr-2">High Risk</p>
                  <p className="text-xs sm:text-sm font-bold text-risk-high shrink-0">
                    <AnimatedCounter value={highRiskStudents.length} />
                  </p>
                </Link>
                <Link
                  to="/tutor/analytics"
                  className="flex-1 flex items-center justify-between px-3.5 py-1 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-xs font-medium text-gray-600 dark:text-slate-400 truncate mr-2">Moderate Risk</p>
                  <p className="text-xs sm:text-sm font-bold text-risk-medium shrink-0">
                    <AnimatedCounter value={moderateRiskStudents.length} />
                  </p>
                </Link>
                <Link
                  to="/tutor/analytics"
                  className="flex-1 flex items-center justify-between px-3.5 py-1 hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
                >
                  <p className="text-xs font-medium text-gray-600 dark:text-slate-400 truncate mr-2">Low Risk</p>
                  <p className="text-xs sm:text-sm font-bold text-risk-low shrink-0">
                    <AnimatedCounter value={lowRiskStudents.length} />
                  </p>
                </Link>
              </div>
            </div>
          </div>

          {/* Row 2: Performance Trend Chart (matches AdminHome chart formatting) */}
          <div className="bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1A1A1A] rounded-md p-3.5 sm:p-4 flex flex-col w-full min-w-0 max-w-full shadow-sm">
            {/* ── Row 1: Card Title + Period Toggles & Date Navigation ── */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-2 border-b border-gray-100 dark:border-[#1A1A1A] min-w-0 shrink-0">
              <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-w-0 sm:flex-1">
                <h3
                  className="text-[11px] sm:text-sm font-bold text-gray-900 dark:text-slate-100 uppercase tracking-tight truncate"
                  title={performanceTrendTitle}
                >
                  {performanceTrendTitle}
                </h3>
                {/* Mobile Legend Row (< 640px) when single-class */}
                {classTrendSeries.length <= 1 && (
                  <div className="flex sm:hidden items-center gap-1.5 shrink-0 whitespace-nowrap text-[9px] font-semibold">
                    <div className="flex items-center gap-1 text-gray-600 dark:text-slate-300 whitespace-nowrap">
                      <span className="h-1.5 w-3.5 rounded-full bg-gradient-to-r from-[#22C55E] via-[#F59E0B] to-[#EF4444] inline-block shrink-0" />
                      <span>Composite rating</span>
                    </div>
                    <div className="flex items-center gap-1 text-sky-600 dark:text-sky-400 whitespace-nowrap">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8] inline-block shrink-0" />
                      <span className="truncate max-w-[64px]">{tutorMilestone}</span>
                    </div>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 w-full sm:w-auto shrink-0 flex-nowrap">
                {classTrendSeries.length <= 1 && (
                  <div className="hidden sm:flex items-center gap-3 mr-1 shrink-0 whitespace-nowrap">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-slate-300 whitespace-nowrap">
                      <span className="h-1.5 w-4 rounded-full bg-gradient-to-r from-[#22C55E] via-[#F59E0B] to-[#EF4444] inline-block shrink-0" />
                      <span className="whitespace-nowrap">Composite rating</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 whitespace-nowrap">
                      <span className="h-2 w-2 rounded-full bg-[#38BDF8] inline-block shrink-0" />
                      <span className="truncate max-w-[120px] whitespace-nowrap">{tutorMilestone}</span>
                    </div>
                  </div>
                )}
                <SlidingPeriodToggle
                  options={['day', 'week', 'month'] as const}
                  value={trendFilter}
                  onChange={(filter) => {
                    setTrendFilter(filter);
                    setTrendPage(0);
                  }}
                  ariaLabel="Tutor performance trend period"
                  buttonClassName="px-1.5 sm:px-3 py-1 sm:py-1.5 text-[9px] sm:text-[10px]"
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

            {/* ── Row 2: Dedicated Right-Aligned Multi-Class Legend ── */}
            {classTrendSeries.length > 1 && (
              <div
                className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1.5 pt-2 pb-0.5 w-full"
                onMouseLeave={() => setHighlightedClassId(null)}
              >
                {classTrendSeries.map((series) => {
                  const isDimmed =
                    highlightedClassId !== null && highlightedClassId !== series.id;
                  return (
                    <button
                      key={series.id}
                      type="button"
                      onMouseEnter={() => setHighlightedClassId(series.id)}
                      onMouseLeave={() => setHighlightedClassId(null)}
                      onFocus={() => setHighlightedClassId(series.id)}
                      onBlur={() => setHighlightedClassId(null)}
                      onClick={() => {
                        setSelectedCohortFilter({
                          aral_level: series.aralLevel,
                          subject: series.subject,
                          cohort: series.cohort,
                        });
                        setHighlightedClassId(null);
                        setTrendPage(0);
                      }}
                      title={`Click to filter by ${series.label}`}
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
                      <span className="max-w-[165px] truncate">{series.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* ── Chart Canvas ── */}
            <div className="relative h-[210px] sm:h-[240px] w-full mt-3 bg-gray-50/60 dark:bg-[#111111] border border-gray-100 dark:border-[#1A1A1A] rounded-lg px-2 py-2 sm:px-4 sm:py-3 overflow-hidden">
              {last4WeeksData.length > 0 ? (
                <InteractiveTutorChart
                  data={last4WeeksData}
                  trendFilter={trendFilter}
                  classSeries={classTrendSeries.length > 1 ? classTrendSeries : undefined}
                  highlightedClassId={highlightedClassId}
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 sm:gap-2 px-4 text-center select-none">
                  <BarChart2 className="w-8 h-8 text-gray-200 dark:text-gray-700" />
                  <p className="text-xs font-semibold text-gray-400 dark:text-slate-500">
                    {trendFilter === 'day' ? 'No recorded score today' : trendFilter === 'week' ? 'No recorded score this week' : 'No recorded score this month'}
                  </p>
                  <p className="text-[11px] text-gray-300 dark:text-slate-600 max-w-xs leading-snug">
                    Data will appear once scores and attendance are logged for your students
                  </p>
                </div>
              )}
            </div>

            {/* ── Bottom Metrics Bar ── */}
            <div
              key={`trend-stats-${selectedAralLevel}-${selectedSubject}-${selectedCohort}-${trendFilter}`}
              className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 mt-3 border-t border-gray-100 dark:border-[#1A1A1A]"
            >
              {[
                {
                  label: 'Highest',
                  numValue: validTrendValues.length === 0 ? null : highestScore,
                  color: validTrendValues.length === 0 ? 'text-gray-400 dark:text-slate-500' : getScoreRiskTextClass(highestScore),
                },
                {
                  label: 'Lowest',
                  numValue: validTrendValues.length === 0 ? null : lowestScore,
                  color: validTrendValues.length === 0 ? 'text-gray-400 dark:text-slate-500' : getScoreRiskTextClass(lowestScore),
                },
              ].map((stat) => (
                <div key={stat.label} className="bg-gray-50/80 dark:bg-[#111111] p-2.5 rounded-lg border border-gray-100 dark:border-[#1A1A1A] text-center flex flex-col justify-center min-w-0">
                  <p className="text-[10px] font-bold text-gray-400 dark:text-slate-500 uppercase tracking-wide whitespace-nowrap truncate">{stat.label}</p>
                  <p className={`text-base sm:text-lg font-extrabold mt-0.5 whitespace-nowrap truncate ${stat.color}`}>
                    <AnimatedCounter
                      value={stat.numValue}
                      duration={850}
                      decimals={stat.numValue !== null && stat.numValue % 1 !== 0 ? 1 : 0}
                      suffix="%"
                      fallback="—"
                      alwaysFromZero
                    />
                  </p>
                </div>
              ))}
              <div className="bg-gray-50/80 dark:bg-[#111111] p-2.5 rounded-lg border border-gray-100 dark:border-[#1A1A1A] text-center flex flex-col justify-center min-w-0">
                <p className="text-[10px] font-bold text-gray-400 dark:text-slate-500 uppercase tracking-wide whitespace-nowrap truncate">Trend</p>
                <div className="mt-0.5 whitespace-nowrap truncate">
                  {validTrendValues.length === 0 ? (
                    <span className="text-base sm:text-lg font-extrabold text-gray-400 dark:text-slate-500 whitespace-nowrap">—</span>
                  ) : tutorTrendDir === 'up' ? (
                    <span className="text-base sm:text-lg font-extrabold text-risk-low whitespace-nowrap">Improving</span>
                  ) : tutorTrendDir === 'down' ? (
                    <span className="text-base sm:text-lg font-extrabold text-risk-high whitespace-nowrap">Declining</span>
                  ) : (
                    <span className="text-base sm:text-lg font-extrabold text-gray-500 dark:text-slate-400 whitespace-nowrap">Stable</span>
                  )}
                </div>
              </div>
              <Link
                to="/tutor/analytics#student-performance-details"
                className="flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 dark:border-[#222222] bg-gray-50 dark:bg-[#141414] px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-[#1f1f1f] transition-all whitespace-nowrap cursor-pointer"
              >
                <span className="whitespace-nowrap">See More</span>
                <span className="font-bold text-gray-400" aria-hidden="true">&gt;</span>
              </Link>
            </div>
          </div>
        </div>

        {/* ── Right 1-Column Section: Top At-Risk Panel (Matches Left Column Height) ──── */}
        <div className="lg:col-span-1 min-h-0">
          <div className="bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1A1A1A] rounded-md overflow-hidden h-[420px] lg:h-[588px] flex flex-col shadow-sm">
            <div className="flex items-center justify-between gap-1.5 px-3 sm:px-3.5 py-3 border-b border-gray-100 dark:border-[#1A1A1A] shrink-0">
              <h3
                className="text-xs sm:text-sm font-bold text-gray-900 dark:text-slate-100 tracking-tight whitespace-nowrap truncate min-w-0"
                title={topAtRiskTitle}
              >
                {topAtRiskTitle}
              </h3>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className="inline-flex min-w-5 items-center justify-center rounded-full bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300"
                  title="High Risk Students"
                >
                  <AnimatedCounter value={highRiskStudents.length} />
                </span>
                <span
                  className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300"
                  title="Moderate Risk Students"
                >
                  <AnimatedCounter value={moderateRiskStudents.length} />
                </span>
              </div>
            </div>

            <div
              key={`risk-list-${selectedAralLevel}-${selectedSubject}-${selectedCohort}`}
              className="p-1.5 space-y-1 flex-1 min-h-0 overflow-y-auto"
            >
              {atRiskStudents.length === 0 ? (
                <div className="risk-card-cascade flex flex-col items-center justify-center text-center py-12 px-4 gap-2">
                  <CheckCircle className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                  <p className="text-sm font-semibold text-gray-700 dark:text-slate-300">All students on track</p>
                  <p className="text-xs text-gray-400 dark:text-slate-500">No high or moderate risk students.</p>
                </div>
              ) : groupedAtRiskStudents.length > 1 ? (
                <div className="space-y-1.5">
                  {groupedAtRiskStudents.map((group) => (
                    <div key={group.key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 px-2 py-0.5 rounded bg-gray-100 dark:bg-[#161616] border border-gray-200/70 dark:border-[#242424]">
                        <span className="text-[9px] font-extrabold uppercase tracking-wider text-gray-600 dark:text-slate-300 truncate" title={group.title}>
                          {group.title}
                        </span>
                        <span className="text-[9px] font-bold text-gray-500 dark:text-slate-400 shrink-0">
                          {group.items.length}
                        </span>
                      </div>
                      {group.items.map((s, idx) => {
                        const cascadeDelay = Math.min(idx * 35, 350);
                        const isHighRisk = s.riskTier === 'High';
                        return (
                          <div
                            key={s.student.id}
                            className="risk-card-cascade"
                            style={{ animationDelay: `${cascadeDelay}ms` }}
                          >
                            <Link
                              to={`/tutor/students/${s.student.id}`}
                              state={{ from: 'dashboard' }}
                              title={`${s.student.full_name} — ${s.riskTier} Risk (${s.compositeScore.toFixed(1)}%)`}
                              className={`group relative flex items-center justify-between gap-1.5 rounded-sm border px-2 py-1.5 bg-white dark:bg-[#0A0A0A] transition-all duration-150 ease-out cursor-pointer hover:z-10 hover:scale-[1.015] hover:-translate-y-px hover:shadow-[0_3px_10px_rgba(0,0,0,0.08)] dark:hover:shadow-[0_3px_10px_rgba(0,0,0,0.5)] ${
                                isHighRisk
                                  ? 'border-[var(--risk-high-border)] hover:border-[var(--risk-high)]'
                                  : 'border-[var(--risk-medium-border)] hover:border-[var(--risk-medium)]'
                              }`}
                            >
                              <span className="font-semibold text-[10.5px] text-gray-900 dark:text-slate-100 group-hover:text-black dark:group-hover:text-white truncate leading-tight transition-colors">
                                {s.student.full_name}
                              </span>
                              <span
                                className={`text-[10.5px] font-bold tabular-nums shrink-0 leading-tight ${
                                  isHighRisk
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {s.compositeScore.toFixed(1)}%
                              </span>
                            </Link>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ) : (
                atRiskStudents.map((s, idx) => {
                  const cascadeDelay = Math.min(idx * 35, 350);
                  const isHighRisk = s.riskTier === 'High';
                  return (
                    <div
                      key={s.student.id}
                      className="risk-card-cascade"
                      style={{ animationDelay: `${cascadeDelay}ms` }}
                    >
                      <Link
                        to={`/tutor/students/${s.student.id}`}
                        state={{ from: 'dashboard' }}
                        title={`${s.student.full_name} — ${s.riskTier} Risk (${s.compositeScore.toFixed(1)}%)`}
                        className={`group relative flex items-center justify-between gap-1.5 rounded-sm border px-2 py-1.5 bg-white dark:bg-[#0A0A0A] transition-all duration-150 ease-out cursor-pointer hover:z-10 hover:scale-[1.015] hover:-translate-y-px hover:shadow-[0_3px_10px_rgba(0,0,0,0.08)] dark:hover:shadow-[0_3px_10px_rgba(0,0,0,0.5)] ${
                          isHighRisk
                            ? 'border-[var(--risk-high-border)] hover:border-[var(--risk-high)]'
                            : 'border-[var(--risk-medium-border)] hover:border-[var(--risk-medium)]'
                        }`}
                      >
                        <span className="font-semibold text-[10.5px] text-gray-900 dark:text-slate-100 group-hover:text-black dark:group-hover:text-white truncate leading-tight transition-colors">
                          {s.student.full_name}
                        </span>
                        <span
                          className={`text-[10.5px] font-bold tabular-nums shrink-0 leading-tight ${
                            isHighRisk
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {s.compositeScore.toFixed(1)}%
                        </span>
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

export default TutorHome;
