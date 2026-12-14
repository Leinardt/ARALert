import React, { useEffect, useState, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { authService } from '../../services/authService';
import { academicService } from '../../services/academicService';
import type { Attendance, Grade, StudentAcademicProfile } from '../../types';
import {
  AlertCircle,
  BarChart2,
  ChevronLeft,
  ChevronRight,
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
import { RISK_THRESHOLDS, getRiskThresholds } from '../../config/academicConfig';
import { formatChartPeriodRange } from '../../utils/studentFormatters';
import {
  getCurrentSemesterMilestone,
  getActiveSystemMilestone,
  getActiveSystemSemester,
  setActiveSystemSemester,
} from '../../utils/sessionDescriptionHelpers';
import { AnimatedCounter } from '../../components/AnimatedCounter';
import { SlidingPeriodToggle } from '../../components/SlidingTabs';

// ─── Chart Types & Interactive Bézier Chart ──────────────────────────────────

type StudentChartPoint = CompositeTrendPoint;

type TrendFilter = 'day' | 'week' | 'month';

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

const InteractiveStudentChart: React.FC<{ data: StudentChartPoint[]; trendFilter: TrendFilter }> = ({ data, trendFilter }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 260 });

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

  let pathD = '';
  if (validPoints.length > 0) {
    pathD = `M ${validPoints[0].x} ${validPoints[0].y}`;
    for (let i = 1; i < validPoints.length; i++) {
      const p0 = validPoints[i - 1];
      const p1 = validPoints[i];
      const cp1x = p0.x + (p1.x - p0.x) / 3;
      const cp1y = p0.y;
      const cp2x = p1.x - (p1.x - p0.x) / 3;
      const cp2y = p1.y;
      pathD += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p1.x} ${p1.y}`;
    }
  }

  const areaD = validPoints.length > 1
    ? `${pathD} L ${validPoints[validPoints.length - 1].x} ${paddingTop + chartH} L ${validPoints[0].x} ${paddingTop + chartH} Z`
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

  const chartAnimationKey = `studentHome_${trendFilter}_${points.length}_${points.map((p) => p.value).join('-')}`;

  return (
    <div ref={containerRef} className="relative flex-1 w-full h-full min-h-[196px] sm:min-h-[220px] select-none min-w-0 overflow-hidden">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full min-h-[196px] sm:min-h-[220px] block" role="img" aria-label="Student Performance Trend Chart">
        <defs>
          <style>{`
            @keyframes traceLine {
              0% {
                stroke-dashoffset: 1000;
              }
              100% {
                stroke-dashoffset: 0;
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
            @keyframes sweepLineClip {
              0% {
                transform: scaleX(0);
              }
              100% {
                transform: scaleX(1);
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
          <linearGradient id="studentHomeChartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0.01" />
          </linearGradient>
          <filter id="studentHomeChartGlow" x="-20%" y="-30%" width="140%" height="160%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Horizontal grid lines */}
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
              <text
                x={paddingLeft - 7}
                y={y + 3}
                className="fill-slate-400 font-semibold text-[9px] sm:text-[10px]"
                textAnchor="end"
              >
                {val}%
              </text>
            </g>
          );
        })}

        {/* Milestone guide lines */}
        {points.map((p, idx) => {
          if (p.assessmentLabels.length === 0) return null;
          return (
            <g key={`milestone-guide-${idx}`}>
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
                  className="fill-slate-500 dark:fill-slate-400 font-semibold text-[8.5px] sm:text-[9px]"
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
                className="fill-slate-500 dark:fill-slate-400 font-semibold text-[9px]"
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
              className="fill-slate-500 dark:fill-slate-400 font-semibold text-[10px]"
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
            const segments = buildDirectionalSegments(
              validPoints.map((p) => ({ x: p.x, y: p.y, value: p.value })),
              paddingTop + chartH
            );
            return (
              <>
                <clipPath id="student-home-line-clip">
                  <rect
                    x={paddingLeft - 12}
                    y={paddingTop - 20}
                    width={chartW + 24}
                    height={chartH + 40}
                    className="chart-line-sweep"
                    style={{ transformOrigin: `${paddingLeft - 12}px 0px` }}
                  />
                </clipPath>
                <g clipPath="url(#student-home-line-clip)">
                  {segments.map((seg, segIdx) => (
                    <g key={`student-seg-${segIdx}`}>
                      <path d={seg.areaD} fill={seg.color} fillOpacity="0.09" className="chart-area-reveal" />
                      <path
                        d={seg.d}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.22"
                        filter="url(#studentHomeChartGlow)"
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

        {/* Milestone assessment dots */}
        {validPoints.map((p, idx) =>
          p.assessmentLabels.length > 0 ? (
            <g key={`milestone-dot-${idx}`}>
              <circle cx={p.x} cy={p.y} r="8.5" fill="#38BDF8" opacity="0.45" filter="url(#studentHomeChartGlow)" />
              <circle cx={p.x} cy={p.y} r="4.5" fill="#0284C7" stroke="#BAE6FD" strokeWidth="2" />
            </g>
          ) : null
        )}

        {/* Hover vertical line and dots */}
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
            {points[hoveredIdx].y !== null && points[hoveredIdx].value !== null && (() => {
              const hoverColor = getScoreRiskColorHex(points[hoveredIdx].value as number);
              return (
                <>
                  <circle cx={points[hoveredIdx].x} cy={points[hoveredIdx].y} r="8" fill={hoverColor} opacity="0.22" />
                  <circle cx={points[hoveredIdx].x} cy={points[hoveredIdx].y} r="4.5" fill={hoverColor} stroke="#FFFFFF" strokeWidth="1.5" />
                </>
              );
            })()}
          </g>
        )}

        {/* Hover hit regions */}
        {points.map((p, idx) => {
          const barW = chartW / (data.length - 1 || 1);
          const xStart = idx === 0 ? paddingLeft : p.x - barW / 2;
          const xEnd = idx === data.length - 1 ? width - paddingRight : p.x + barW / 2;
          return (
            <rect
              key={`hit-${idx}`}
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
          </div>
        );
      })()}
    </div>
  );
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

const formatDateString = (value: string | null | undefined): string => {
  if (!value) return '—';
  const date = new Date(value.includes('T') ? value : `${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  const weekday = date.toLocaleDateString('en-US', { weekday: 'short' });
  const month = date.toLocaleDateString('en-US', { month: 'short' });
  const day = date.getDate();
  const year = date.getFullYear();
  return `${weekday}, ${month} ${day}, ${year}`;
};

// ─── Main StudentHome Component ──────────────────────────────────────────────

export const StudentHome: React.FC = () => {
  const { user } = useAuth();
  const [profile, setProfile] = useState<StudentAcademicProfile | null>(null);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<Attendance[]>([]);
  const [liveCustomRemark, setLiveCustomRemark] = useState<string>(user?.custom_risk_remark || '');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [trendFilter, setTrendFilter] = useState<TrendFilter>('week');
  const [trendPage, setTrendPage] = useState<number>(0);

  useEffect(() => {
    const fetchData = async () => {
      if (!user) return;
      setIsLoading(true);
      setError(null);
      try {
        const [profData, gradesData, attendanceData, freshProfile] = await Promise.all([
          academicService.getMyProfile().catch(() => null),
          academicService.getGrades({ student_id: user.id }).catch(() => []),
          academicService.getAttendanceHistory({ user_id: user.id }).catch(() => []),
          authService.getProfile().catch(() => null),
        ]);
        setProfile(profData);
        setGrades(Array.isArray(gradesData) ? gradesData : []);
        setAttendanceLogs(Array.isArray(attendanceData) ? attendanceData : []);
        setLiveCustomRemark(freshProfile?.custom_risk_remark ?? user.custom_risk_remark ?? '');
      } catch (err) {
        console.error('StudentHome fetch error:', err);
        setError('Failed to load student dashboard. Please try again.');
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [user]);

  // ── Strict Student Data Isolation ──────────────────────────────────────────
  const studentId = user?.id ? String(user.id) : '';

  const isStudentGrade = (g: Grade) => {
    if (!studentId) return true;
    const gStudent = typeof g.student === 'object' && g.student !== null ? (g.student as any).id : g.student;
    const gStudentId = (g as any).student_id;
    return String(gStudent) === studentId || String(gStudentId) === studentId;
  };

  const isStudentAttendance = (a: Attendance) => {
    if (!studentId) return true;
    const aUser = typeof a.user === 'object' && a.user !== null ? (a.user as any).id : a.user;
    const aUserId = (a as any).user_id || (a as any).student_id;
    return String(aUser) === studentId || String(aUserId) === studentId;
  };

  const currentStudentGrades = useMemo(() => {
    return grades.filter(isStudentGrade);
  }, [grades, studentId]);

  const currentStudentAttendance = useMemo(() => {
    return attendanceLogs.filter(isStudentAttendance);
  }, [attendanceLogs, studentId]);

  // ── Stakeholder-Validated Metrics Calculation ──────────────────────────────
  const studentStats = useMemo(() => {
    if (!user) return [];
    return computeStudentRiskRows([user], currentStudentGrades, currentStudentAttendance);
  }, [user, currentStudentGrades, currentStudentAttendance]);

  const studentStat = studentStats[0];

  const avgAttendance = useMemo(() => {
    if (currentStudentAttendance.length === 0) return 0;
    return studentStat?.attendanceRate ?? Math.round((profile?.attendance.attendance_rate ?? 0) * 10) / 10;
  }, [currentStudentAttendance, studentStat, profile]);

  const avgScore = useMemo(() => {
    if (studentStat && studentStat.scoreAvg > 0) return studentStat.scoreAvg;
    return profile?.gpa ?? 0;
  }, [studentStat, profile]);

  const compositeRating = useMemo(() => {
    return studentStat ? studentStat.compositeScore : 100;
  }, [studentStat]);

  const hasScoreData = useMemo(() => {
    return currentStudentGrades.some((g) => g.remarks?.trim().toLowerCase() !== 'not taken');
  }, [currentStudentGrades]);

  const hasCompositeData = useMemo(() => {
    return currentStudentAttendance.length > 0 || hasScoreData;
  }, [currentStudentAttendance, hasScoreData]);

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

  // Student Milestone
  const studentMilestone = useMemo(() => {
    return getActiveSystemMilestone();
  }, [activeSystemSem]);

  // Student Risk Tier
  const studentRiskTier = studentStat?.riskTier || (profile?.computed_risk_level === 'high' ? 'High' : (profile?.computed_risk_level === 'moderate' || profile?.computed_risk_level === 'medium') ? 'Moderate' : 'Low');

  // Dynamic bilingual progress narratives (Minasbate/Bikol primary + English beneath)
  const progressNarratives = useMemo(() => {
    const thresholds = getRiskThresholds();
    const presentDays = studentStat?.presentDays ?? 0;
    const totalDays = studentStat?.totalDays ?? currentStudentAttendance.length;
    const scoreCount = studentStat?.scoreCount ?? 0;
    const activityWord = scoreCount === 1 ? 'activity' : 'activities';

    let attendanceText: { bikol: string; english: string };
    if (currentStudentAttendance.length === 0) {
      attendanceText = {
        bikol: 'Wara pa sin naka-record na attendance sa klase.',
        english: 'No class attendance has been recorded yet.',
      };
    } else if (avgAttendance >= thresholds.lowMinComposite) {
      attendanceText = {
        bikol: `Maayo an imo attendance (${presentDays} sa ${totalDays} na klase). Padayon lang!`,
        english: `Your attendance is strong (present in ${presentDays} of ${totalDays} sessions). Keep it up!`,
      };
    } else if (avgAttendance > thresholds.highAttendanceGate) {
      attendanceText = {
        bikol: `Tama-tama an imo attendance (${presentDays} sa ${totalDays} na klase), pero kailangan pa dagdagan.`,
        english: `Your attendance is fair (${presentDays} of ${totalDays} sessions) — try not to miss class.`,
      };
    } else {
      attendanceText = {
        bikol: `Hamubo an imo attendance (${presentDays} sa ${totalDays} na klase). Mag-attend pirmi para makabawi.`,
        english: `Your attendance is low (${presentDays} of ${totalDays} sessions). Attend regularly to catch up.`,
      };
    }

    let scoreText: { bikol: string; english: string };
    const scoreScopeBikol = scoreCount > 0 ? `sa ${scoreCount} na activity` : 'sa imo mga activity';
    const scoreScopeEnglish = scoreCount > 0 ? `across ${scoreCount} ${activityWord}` : 'in your activities';
    if (!hasScoreData) {
      scoreText = {
        bikol: 'Wara pa sin naka-record na score sa mga activity.',
        english: 'No activity scores have been recorded yet.',
      };
    } else if (avgScore >= thresholds.lowMinComposite) {
      scoreText = {
        bikol: `Maayo an imo mga score ${scoreScopeBikol}. Padayon lang!`,
        english: `Your scores ${scoreScopeEnglish} are doing well. Keep it up!`,
      };
    } else if (avgScore >= thresholds.moderateMinComposite) {
      scoreText = {
        bikol: `Tama-tama an imo mga score ${scoreScopeBikol}, pero pwede pa pataason.`,
        english: `Your scores ${scoreScopeEnglish} are moderate and can still improve.`,
      };
    } else {
      scoreText = {
        bikol: `Hamubo an imo mga score ${scoreScopeBikol}. Mag-praktis pa kag mangayo bulig sa tutor.`,
        english: `Your scores ${scoreScopeEnglish} need attention. Practice more and ask your tutor for help.`,
      };
    }

    let overallText: { bikol: string; english: string };
    if (!hasCompositeData) {
      overallText = {
        bikol: 'Wara pa sin average na progreso kay wara pa sin attendance kag score.',
        english: 'No overall progress yet — waiting for attendance and score records.',
      };
    } else if (studentRiskTier === 'Low') {
      overallText = {
        bikol: 'Maayo an imo average na progreso sa attendance kag mga activity.',
        english: 'Your overall progress across attendance and scores is on track.',
      };
    } else if (studentRiskTier === 'Moderate' || studentRiskTier === 'Medium') {
      overallText = {
        bikol: 'Tama-tama an imo average na progreso — bantayan an attendance kag mga score.',
        english: 'Your overall progress is moderate — keep watching your attendance and scores.',
      };
    } else if (
      compositeRating >= thresholds.moderateMinComposite &&
      currentStudentAttendance.length > 0 &&
      avgAttendance <= thresholds.highAttendanceGate
    ) {
      overallText = {
        bikol: 'Nasa High Risk an imo average na progreso tungod sa hamubo na attendance.',
        english: 'Your overall standing is at High Risk due to low attendance.',
      };
    } else {
      overallText = {
        bikol: 'Kinahanglan san dugang na suporta an imo average na progreso para makabawi.',
        english: 'Your overall progress needs extra support to help you catch up.',
      };
    }

    return { attendance: attendanceText, score: scoreText, overall: overallText };
  }, [
    studentStat,
    currentStudentAttendance.length,
    avgAttendance,
    hasScoreData,
    avgScore,
    hasCompositeData,
    studentRiskTier,
    compositeRating,
  ]);

  // ── Performance Trend Data (10 days / 6 weeks / 6 months) ───────────────────
  const last4WeeksData = useMemo(() => {
    if (!user) return [];
    return buildCompositeTrendPoints({
      students: [user],
      grades: currentStudentGrades,
      attendanceLogs: currentStudentAttendance,
      trendFilter,
      trendPage,
      activeMilestone: studentMilestone,
    });
  }, [user, currentStudentGrades, currentStudentAttendance, trendFilter, studentMilestone, trendPage]);

  const validTrendValues = useMemo(
    () => last4WeeksData.map((d) => d.value).filter((v): v is number => v !== null),
    [last4WeeksData]
  );

  const highestScore = useMemo(() => (validTrendValues.length === 0 ? 0 : Math.max(...validTrendValues)), [validTrendValues]);
  const lowestScore = useMemo(() => (validTrendValues.length === 0 ? 0 : Math.min(...validTrendValues)), [validTrendValues]);

  const studentTrendDir = useMemo(() => {
    if (validTrendValues.length < 2) return 'stable';
    const first = validTrendValues[0];
    const last = validTrendValues[validTrendValues.length - 1];
    return last > first ? 'up' : last < first ? 'down' : 'stable';
  }, [validTrendValues]);

  const studentFirstName = user?.first_name || user?.full_name?.trim().split(' ')[0] || 'Student';

  // ── Render Loading Skeleton ─────────────────────────────────────────────────

  if (isLoading) {
    return (
      <div className="flex flex-col lg:h-[calc(100vh-8.5rem)] lg:min-h-[30rem] gap-3 skeleton-container">
        {/* KPI Cards skeleton — hero + stacked */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-3 shrink-0 skeleton-row-1">
          <div className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] p-4 animate-pulse shadow-sm">
            <div className="h-2.5 w-28 rounded bg-gray-200 dark:bg-gray-800 mb-3" />
            <div className="h-12 w-24 rounded bg-gray-200 dark:bg-gray-800" />
          </div>
          <div className="rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] overflow-hidden animate-pulse divide-y divide-gray-100 dark:divide-[#1A1A1A] shadow-sm">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between px-4 py-3">
                <div className="h-2.5 w-24 rounded bg-gray-200 dark:bg-gray-800" />
                <div className="h-5 w-10 rounded bg-gray-200 dark:bg-gray-800" />
              </div>
            ))}
          </div>
        </div>

        {/* Content row skeleton (Chart fills space) */}
        <div className="flex-1 flex flex-col min-h-0 skeleton-row-2">
          {/* Chart card skeleton */}
          <div className="w-full bg-white dark:bg-[#111111] border border-gray-200 dark:border-[#1A1A1A] rounded-md px-4 py-4 sm:px-5 flex flex-col h-full min-h-0 animate-pulse shadow-sm">
            <div className="flex items-center justify-between gap-2 shrink-0 pb-3 border-b border-gray-100 dark:border-[#1A1A1A] min-w-0">
              <div className="min-w-0 flex-1">
                <div className="h-4 w-44 rounded bg-gray-200 dark:bg-gray-800" />
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-nowrap">
                <div className="h-4 w-28 rounded-full bg-gray-100 dark:bg-gray-800 hidden sm:block" />
                <div className="h-4 w-20 rounded-full bg-gray-100 dark:bg-gray-800 hidden sm:block" />
                <div className="h-7 w-24 rounded-md bg-gray-100 dark:bg-gray-800" />
              </div>
            </div>

            <div className="flex-1 flex flex-col min-h-0 gap-3 mt-3.5 sm:mt-4">
              <div className="relative flex-1 min-h-0 w-full bg-gray-50/60 dark:bg-[#111111] border border-gray-100 dark:border-[#1A1A1A] rounded-md" />
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-1 shrink-0">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1 skeleton-row-3">
                  {[1, 2, 3, 4].map((j) => (
                    <div
                      key={j}
                      className="bg-gray-50 dark:bg-[#111111] p-2 rounded-md border border-gray-100 dark:border-[#1A1A1A] text-center"
                    >
                      <div className="h-2.5 w-12 rounded bg-gray-200 dark:bg-gray-800 mx-auto" />
                      <div className="h-5 w-14 rounded bg-gray-200 dark:bg-gray-800 mx-auto mt-1" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Render Error View ───────────────────────────────────────────────────────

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
            className="mt-3 px-4 py-1.5 bg-rose-600 text-white rounded-md text-xs font-bold hover:bg-rose-700 transition cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:min-h-[calc(100vh-8.5rem)] gap-3 pb-2 data-loaded-content w-full min-w-0 max-w-full">
      {/* ── KPI Cards — hero left, 3 secondaries stacked right ──────── */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-3 shrink-0 w-full min-w-0 max-w-full">
        {/* Hero: Risk Level (Swapped with Composite Rating, outline-only consistent with analytics cards) */}
        <Link
          to="/student/analytics"
          className={`rounded-md border bg-white dark:bg-[#111111] p-3.5 sm:p-4 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] flex flex-col justify-between w-full min-w-0 max-w-full shadow-sm ${
            studentRiskTier === 'High'
              ? 'border-rose-500 dark:border-rose-500 hover:border-rose-600 dark:hover:border-rose-400'
              : (studentRiskTier === 'Moderate' || studentRiskTier === 'Medium')
                ? 'border-amber-500 dark:border-amber-500 hover:border-amber-600 dark:hover:border-amber-400'
                : 'border-emerald-500 dark:border-emerald-500 hover:border-emerald-600 dark:hover:border-emerald-400'
          }`}
        >
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-gray-900/80 dark:text-white/85 leading-tight">
              An Yana na Risk Level ni {studentFirstName}
            </p>
            <p className="text-[9.5px] font-medium text-gray-500 dark:text-slate-400 leading-tight mt-0.5">
              {studentFirstName}'s Current Risk Level
            </p>
            <p
              className={`text-2xl sm:text-3xl lg:text-4xl font-black mt-1.5 sm:mt-2 tracking-tight ${
                studentRiskTier === 'High'
                  ? 'text-risk-high'
                  : (studentRiskTier === 'Moderate' || studentRiskTier === 'Medium')
                    ? 'text-risk-moderate'
                    : 'text-risk-low'
              }`}
            >
              {studentRiskTier ? `${studentRiskTier === 'Medium' ? 'MODERATE' : studentRiskTier.toUpperCase()} RISK` : 'LOW RISK'}
            </p>
          </div>
          <div className="mt-2 flex flex-col items-start gap-1">
            {studentRiskTier === 'High' ? (
              <>
                {studentStat && studentStat.compositeScore >= RISK_THRESHOLDS.moderateMinComposite && studentStat.attendanceRate <= RISK_THRESHOLDS.highAttendanceGate && (
                  <div className="rounded bg-rose-50 px-2.5 py-1 text-rose-800 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-200 leading-snug">
                    <p className="text-[11px] font-bold">
                      Delikado an imo attendance na {avgAttendance}%
                    </p>
                    <p className="text-[10px] opacity-80">
                      Marked High Risk because attendance is {RISK_THRESHOLDS.highAttendanceGate}% or lower.
                    </p>
                  </div>
                )}
                {(studentStat?.neededPresentAttendance ?? 0) > 0 && (
                  <div className="rounded bg-rose-50 px-2.5 py-1 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 leading-snug">
                    <p className="text-[11px] font-bold">
                      Kinahanglan pa san +{studentStat?.neededPresentAttendance} na Present sa klase para tumaas an kamutangan san imo grado.
                    </p>
                    <p className="text-[10px] opacity-80">
                      Attend +{studentStat?.neededPresentAttendance} more class sessions to improve your standing.
                    </p>
                  </div>
                )}
                {(studentStat?.neededPassedScores ?? 0) > 0 && (
                  <div className="rounded bg-rose-50 px-2.5 py-1 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 leading-snug">
                    <p className="text-[11px] font-bold">
                      Kinahanglan pa san +{studentStat?.neededPassedScores} na pasado na activity para tumaas an kamutangan san imo grado.
                    </p>
                    <p className="text-[10px] opacity-80">
                      Pass +{studentStat?.neededPassedScores} more activities to improve your standing.
                    </p>
                  </div>
                )}
                {(studentStat?.neededPresentAttendance ?? 0) === 0 && (studentStat?.neededPassedScores ?? 0) === 0 && (
                  <div className="rounded bg-rose-50 px-2.5 py-1 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300 leading-snug">
                    <p className="text-[11px] font-bold">
                      Kinahanglan pa san +1 na pasado na activity para tumaas an kamutangan san imo grado.
                    </p>
                    <p className="text-[10px] opacity-80">
                      Pass +1 more activity to improve your standing.
                    </p>
                  </div>
                )}
              </>
            ) : (studentRiskTier === 'Moderate' || studentRiskTier === 'Medium') ? (
              <>
                {(studentStat?.neededPresentAttendance ?? 0) > 0 && (
                  <div className="rounded bg-amber-50 px-2.5 py-1 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 leading-snug">
                    <p className="text-[11px] font-bold">
                      Kinahanglan pa san +{studentStat?.neededPresentAttendance} na Present sa klase para tumaas an kamutangan san imo grado.
                    </p>
                    <p className="text-[10px] opacity-80">
                      Attend +{studentStat?.neededPresentAttendance} more class sessions to reach Low Risk.
                    </p>
                  </div>
                )}
                {(studentStat?.neededPassedScores ?? 0) > 0 && (
                  <div className="rounded bg-amber-50 px-2.5 py-1 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 leading-snug">
                    <p className="text-[11px] font-bold">
                      Kinahanglan pa san +{studentStat?.neededPassedScores} na pasado na activity para tumaas an kamutangan san imo grado.
                    </p>
                    <p className="text-[10px] opacity-80">
                      Pass +{studentStat?.neededPassedScores} more activities to reach Low Risk.
                    </p>
                  </div>
                )}
                {(studentStat?.neededPresentAttendance ?? 0) === 0 && (studentStat?.neededPassedScores ?? 0) === 0 && (
                  <div className="rounded bg-amber-50 px-2.5 py-1 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/40 dark:text-amber-300 leading-snug">
                    <p className="text-[11px] font-bold">
                      Padayon lang! Bantayan an imo attendance kag imo scores sa mga activity.
                    </p>
                    <p className="text-[10px] opacity-80">
                      Moderate standing — keep watching your attendance and scores.
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded bg-emerald-50 px-2.5 py-1 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-900/40 dark:text-emerald-300 leading-snug">
                <p className="text-[11px] font-bold">
                  Maayo an imo grado! Padayon lang sa pagsulod sa ARAL.
                </p>
                <p className="text-[10px] opacity-80">
                  On track — you are doing well in your ARAL classes.
                </p>
              </div>
            )}
            {liveCustomRemark.trim() && (
              <span className="inline-flex flex-wrap items-baseline rounded bg-blue-50/90 dark:bg-blue-950/35 px-2 py-0.5 text-[11px] text-blue-900 dark:text-blue-200 border border-blue-200 dark:border-blue-900/50 leading-snug">
                <span className="font-bold uppercase tracking-wide text-[10px] whitespace-nowrap mr-1">Tutor Remark:</span>
                <span>{liveCustomRemark.trim()}</span>
              </span>
            )}
          </div>
        </Link>

        {/* 3 Secondary progress narratives stacked */}
        <div className="flex flex-col divide-y divide-gray-100 dark:divide-[#1A1A1A] rounded-md border border-gray-200 dark:border-[#1A1A1A] bg-white dark:bg-[#111111] overflow-hidden w-full min-w-0 max-w-full shadow-sm">
          <Link
            to="/student/attendance"
            className="flex-1 flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 min-h-[52px] hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
          >
            <div className="min-w-0 flex-1 leading-snug">
              <p className="text-[11px] sm:text-xs font-bold text-gray-800 dark:text-slate-100">
                {progressNarratives.attendance.bikol}
              </p>
              <p className="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">
                {progressNarratives.attendance.english}
              </p>
            </div>
            <p
              className={`text-base sm:text-xl font-black shrink-0 tracking-tight ${currentStudentAttendance.length === 0
                  ? 'text-gray-400 dark:text-slate-500'
                  : getAttendanceRiskTextClass(avgAttendance)
                }`}
            >
              {currentStudentAttendance.length === 0 ? '—' : <AnimatedCounter value={avgAttendance} suffix="%" />}
            </p>
          </Link>

          <Link
            to="/student/scores"
            className="flex-1 flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 min-h-[52px] hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
          >
            <div className="min-w-0 flex-1 leading-snug">
              <p className="text-[11px] sm:text-xs font-bold text-gray-800 dark:text-slate-100">
                {progressNarratives.score.bikol}
              </p>
              <p className="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">
                {progressNarratives.score.english}
              </p>
            </div>
            <p
              className={`text-base sm:text-xl font-black shrink-0 tracking-tight ${!hasScoreData
                  ? 'text-gray-400 dark:text-slate-500'
                  : getScoreRiskTextClass(avgScore)
                }`}
            >
              {!hasScoreData ? '—' : <AnimatedCounter value={avgScore} decimals={avgScore % 1 !== 0 ? 1 : 0} suffix="%" />}
            </p>
          </Link>

          <Link
            to="/student/analytics"
            className="flex-1 flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 min-h-[52px] hover:bg-gray-50/60 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-none focus-visible:ring-inset focus-visible:ring-1 focus-visible:ring-[var(--brand)] min-w-0"
          >
            <div className="min-w-0 flex-1 leading-snug">
              <p className="text-[11px] sm:text-xs font-bold text-gray-800 dark:text-slate-100">
                {progressNarratives.overall.bikol}
              </p>
              <p className="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">
                {progressNarratives.overall.english}
              </p>
            </div>
            <p
              className={`text-base sm:text-xl font-black shrink-0 tracking-tight ${!hasCompositeData
                  ? 'text-gray-400 dark:text-slate-500'
                  : getScoreRiskTextClass(compositeRating)
                }`}
            >
              {!hasCompositeData ? '—' : <AnimatedCounter value={compositeRating} decimals={1} suffix="%" />}
            </p>
          </Link>
        </div>
      </div>

      {/* ── Main Performance Trend (Full Width) ── */}
      <div className="flex-1 flex flex-col w-full min-w-0 max-w-full">
        <div className="flex-1 w-full max-w-full min-w-0 bg-white dark:bg-[#111111] border border-gray-200 dark:border-[#1A1A1A] rounded-md px-3 py-3 sm:px-5 sm:py-3.5 flex flex-col shadow-sm">
          {/* Chart Header */}
          <div className="flex flex-col gap-2 sm:gap-1.5 shrink-0 pb-2.5 sm:pb-3 border-b border-gray-100 dark:border-[#1A1A1A] min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 min-w-0">
              <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-w-0 sm:flex-1">
                <div className="min-w-0">
                  <h3 className="text-[11px] sm:text-sm font-bold text-gray-900 dark:text-slate-100 uppercase tracking-tight truncate leading-tight" title={`Pag-abante san Performance ni ${studentFirstName} — ${studentFirstName}'s Performance Trend`}>
                    Pag-abante san Performance ni {studentFirstName}
                  </h3>
                  <p className="text-[9.5px] sm:text-[10px] font-medium text-gray-500 dark:text-slate-400 truncate leading-tight">
                    {studentFirstName}'s Performance Trend
                  </p>
                </div>
                {/* Mobile Legend Row (< 640px) inline with Chart Name */}
                <div className="flex sm:hidden items-center gap-1.5 shrink-0 whitespace-nowrap text-[9px] font-semibold">
                  <div className="flex items-center gap-1 text-gray-600 dark:text-slate-300 whitespace-nowrap">
                    <span className="h-1.5 w-3.5 rounded-full bg-gradient-to-r from-[#22C55E] via-[#F59E0B] to-[#EF4444] inline-block shrink-0" />
                    <span>Composite rating</span>
                  </div>
                  <div className="flex items-center gap-1 text-sky-600 dark:text-sky-400 whitespace-nowrap">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8] inline-block shrink-0" />
                    <span className="truncate max-w-[64px]">{studentMilestone}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-3 w-full sm:w-auto shrink-0 flex-nowrap">
                <div className="hidden sm:flex items-center gap-3 shrink-0 whitespace-nowrap">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-slate-300 whitespace-nowrap">
                    <span className="h-1.5 w-4 rounded-full bg-gradient-to-r from-[#22C55E] via-[#F59E0B] to-[#EF4444] inline-block shrink-0" />
                    <span className="whitespace-nowrap">Composite rating</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 whitespace-nowrap">
                    <span className="h-2 w-2 rounded-full bg-[#38BDF8] inline-block shrink-0" />
                    <span className="whitespace-nowrap">{studentMilestone}</span>
                  </div>
                </div>
                <SlidingPeriodToggle
                  options={['day', 'week', 'month'] as const}
                  value={trendFilter}
                  onChange={(filter) => {
                    setTrendFilter(filter);
                    setTrendPage(0);
                  }}
                  ariaLabel="Student performance trend period"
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

          {/* Chart Canvas & Bottom Stats */}
          <div className="flex-1 flex flex-col gap-2.5 mt-2.5 sm:mt-3">
            <div className="relative flex-1 flex flex-col min-h-[210px] sm:min-h-[225px] w-full min-w-0 max-w-full bg-gray-50/60 dark:bg-[#111111] border border-gray-100 dark:border-[#1A1A1A] rounded-lg px-2 py-2 sm:px-5 sm:py-2.5 overflow-hidden">
              {last4WeeksData.length > 0 ? (
                <InteractiveStudentChart data={last4WeeksData} trendFilter={trendFilter} />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center select-none">
                  <BarChart2 className="w-8 h-8 text-gray-200 dark:text-gray-700" />
                  <p className="text-xs font-bold text-gray-500 dark:text-slate-300">
                    Wara pa sin naka-record na score.
                  </p>
                  <p className="text-[10.5px] text-gray-400 dark:text-slate-500">
                    No score records submitted yet — data will appear once scores and attendance are logged.
                  </p>
                </div>
              )}
            </div>

            {/* Bottom 4 KPI Stats Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0 pt-1">
              {[
                {
                  bikol: 'Pinakahitaas',
                  english: 'Highest',
                  value: validTrendValues.length === 0 ? '—' : `${highestScore}%`,
                  color:
                    validTrendValues.length === 0
                      ? 'text-gray-400 dark:text-slate-500'
                      : getScoreRiskTextClass(highestScore),
                },
                {
                  bikol: 'Pinakahamubo',
                  english: 'Lowest',
                  value: validTrendValues.length === 0 ? '—' : `${lowestScore}%`,
                  color:
                    validTrendValues.length === 0
                      ? 'text-gray-400 dark:text-slate-500'
                      : getScoreRiskTextClass(lowestScore),
                },
              ].map((stat) => (
                <div
                  key={stat.english}
                  className="bg-gray-50/80 dark:bg-[#111111] px-2.5 py-2 rounded-lg border border-gray-100 dark:border-[#1A1A1A] text-center flex flex-col justify-center"
                >
                  <p className="text-[10px] font-bold text-gray-600 dark:text-slate-300 uppercase tracking-wide leading-tight">
                    {stat.bikol}
                  </p>
                  <p className="text-[9px] font-medium text-gray-400 dark:text-slate-500 leading-tight">
                    {stat.english}
                  </p>
                  <p className={`text-base sm:text-lg font-extrabold mt-0.5 ${stat.color}`}>{stat.value}</p>
                </div>
              ))}

              <div className="bg-gray-50/80 dark:bg-[#111111] px-2.5 py-2 rounded-lg border border-gray-100 dark:border-[#1A1A1A] text-center flex flex-col justify-center">
                <p className="text-[10px] font-bold text-gray-600 dark:text-slate-300 uppercase tracking-wide leading-tight">
                  Dagan
                </p>
                <p className="text-[9px] font-medium text-gray-400 dark:text-slate-500 leading-tight">
                  Trend
                </p>
                <div className="mt-0.5 leading-tight">
                  {validTrendValues.length === 0 ? (
                    <span className="text-base sm:text-lg font-extrabold text-gray-400 dark:text-slate-500">—</span>
                  ) : studentTrendDir === 'up' ? (
                    <div className="flex flex-col items-center">
                      <span className="text-sm sm:text-base font-extrabold text-risk-low leading-tight">Nagtaas</span>
                      <span className="text-[9px] font-semibold text-risk-low/80 leading-tight">Improving</span>
                    </div>
                  ) : studentTrendDir === 'down' ? (
                    <div className="flex flex-col items-center">
                      <span className="text-sm sm:text-base font-extrabold text-risk-high leading-tight">Naghamubo</span>
                      <span className="text-[9px] font-semibold text-risk-high/80 leading-tight">Declining</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center">
                      <span className="text-sm sm:text-base font-extrabold text-gray-600 dark:text-slate-300 leading-tight">Pareho lang</span>
                      <span className="text-[9px] font-semibold text-gray-400 dark:text-slate-500 leading-tight">Stable</span>
                    </div>
                  )}
                </div>
              </div>

              <Link
                to="/student/analytics#student-performance-details"
                className="flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 dark:border-[#222222] bg-gray-50 dark:bg-[#141414] px-2.5 py-1.5 text-xs font-semibold text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-[#1f1f1f] transition-all cursor-pointer text-center"
              >
                <span className="flex flex-col items-center leading-tight min-w-0">
                  <span className="text-[10.5px] sm:text-[11px] font-bold leading-snug">Aramon pa an iba na detalye</span>
                  <span className="text-[9.5px] font-medium text-gray-500 dark:text-slate-400">See More</span>
                </span>
                <span className="font-bold text-gray-400 shrink-0" aria-hidden="true">&gt;</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudentHome;

