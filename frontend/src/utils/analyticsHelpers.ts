import type { Attendance, Grade, User } from '../types';
import {
  PASSING_SCORE_PERCENTAGE,
  getCompositeWeights,
  getRiskThresholds,
  isNotTakenGrade,
} from '../config/academicConfig';
import { getRecentSchoolWeekdays } from './studentFormatters';

export interface StudentRiskRow {
  student: User;
  attendanceRate: number;
  scoreAvg: number;
  compositeScore: number;
  riskTier: string;
  presentDays: number;
  totalDays: number;
  scoreCount: number;
  totalScorePercent: number;
  neededPresentAttendance: number;
  neededPassedScores: number;
  pointsToRecover: number;
}

export const getRiskTier = (score: number) => {
  const thresholds = getRiskThresholds();
  if (score >= thresholds.lowMinComposite) return 'Low';
  if (score >= thresholds.moderateMinComposite) return 'Moderate';
  return 'High';
};

export const getRiskAvatarClass = (riskTier?: string | null): string => {
  switch (riskTier?.toLowerCase()) {
    case 'high':
      return 'risk-avatar-high';
    case 'medium':
    case 'moderate':
      return 'risk-avatar-medium';
    case 'low':
    default:
      return 'risk-avatar-low';
  }
};

export const getRiskBadgeClass = (riskTier?: string | null): string => {
  switch (riskTier?.toLowerCase()) {
    case 'high':
      return 'risk-badge-high';
    case 'medium':
    case 'moderate':
      return 'risk-badge-medium';
    case 'low':
    default:
      return 'risk-badge-low';
  }
};

export const getRiskCardClass = (riskTier?: string | null): string => {
  switch (riskTier?.toLowerCase()) {
    case 'high':
      return 'risk-card-high';
    case 'medium':
    case 'moderate':
      return 'risk-card-medium';
    case 'low':
    default:
      return 'risk-card-low';
  }
};

export const getRiskColorHex = (riskTier?: string | null): string => {
  switch (riskTier?.toLowerCase()) {
    case 'high':
      return '#EF4444';
    case 'medium':
    case 'moderate':
      return '#F59E0B';
    case 'low':
    default:
      return '#22C55E';
  }
};

/**
 * Shared risk text class for academic score or composite percentages.
 * Aligns with active getRiskThresholds():
 * - Low (Green):      >= lowMinComposite (86%)
 * - Moderate (Orange): >= moderateMinComposite (70%) and < lowMinComposite
 * - High (Red):       < moderateMinComposite (< 70%)
 */
export const getScoreRiskTextClass = (score: number): string => {
  const { lowMinComposite, moderateMinComposite } = getRiskThresholds();
  if (score >= lowMinComposite) return 'text-risk-low';
  if (score >= moderateMinComposite) return 'text-risk-moderate';
  return 'text-risk-high';
};

/**
 * Shared risk text class for attendance rate percentages.
 * Aligns with active getRiskThresholds():
 * - Low (Green):      >= lowMinComposite (86%)
 * - Moderate (Orange): > highAttendanceGate (75%) and < lowMinComposite
 * - High (Red):       <= highAttendanceGate (<= 75%)
 */
export const getAttendanceRiskTextClass = (rate: number): string => {
  const { lowMinComposite, highAttendanceGate } = getRiskThresholds();
  if (rate >= lowMinComposite) return 'text-risk-low';
  if (rate > highAttendanceGate) return 'text-risk-moderate';
  return 'text-risk-high';
};

/**
 * Shared hex color for academic score or composite values (tooltips / SVG).
 */
export const getScoreRiskColorHex = (score: number): string => {
  const { lowMinComposite, moderateMinComposite } = getRiskThresholds();
  if (score >= lowMinComposite) return '#22C55E';
  if (score >= moderateMinComposite) return '#F59E0B';
  return '#EF4444';
};

/**
 * Shared hex color for attendance rate values (tooltips / SVG).
 */
export const getAttendanceRiskColorHex = (rate: number): string => {
  const { lowMinComposite, highAttendanceGate } = getRiskThresholds();
  if (rate >= lowMinComposite) return '#22C55E';
  if (rate > highAttendanceGate) return '#F59E0B';
  return '#EF4444';
};

export interface DirectionalCurveSegment {
  d: string;
  areaD: string;
  color: string;
  direction: 'up' | 'flat' | 'down';
}

/**
 * Trend segment direction color:
 * - Ascending (toValue > fromValue): Green (#22C55E)
 * - Flat (toValue === fromValue):    Orange (#F59E0B)
 * - Descending (toValue < fromValue): Red (#EF4444)
 */
export const getTrendSegmentColor = (
  fromValue: number,
  toValue: number
): { color: string; direction: 'up' | 'flat' | 'down' } => {
  const diff = Number((toValue - fromValue).toFixed(2));
  if (diff > 0) return { color: '#22C55E', direction: 'up' };
  if (diff < 0) return { color: '#EF4444', direction: 'down' };
  return { color: '#F59E0B', direction: 'flat' };
};

/**
 * Builds per-segment cubic-Bezier paths with directional colors (Green/Orange/Red)
 * and matching baseline-closed area paths.
 */
export const buildDirectionalSegments = (
  points: Array<{ x: number; y: number; value: number }>,
  baselineY: number
): DirectionalCurveSegment[] => {
  const segments: DirectionalCurveSegment[] = [];
  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 1];
    const p1 = points[i];
    const cp1x = p0.x + (p1.x - p0.x) / 3;
    const cp1y = p0.y;
    const cp2x = p1.x - (p1.x - p0.x) / 3;
    const cp2y = p1.y;
    const d = `M ${p0.x} ${p0.y} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p1.x} ${p1.y}`;
    const areaD = `${d} L ${p1.x} ${baselineY} L ${p0.x} ${baselineY} Z`;
    const { color, direction } = getTrendSegmentColor(p0.value, p1.value);
    segments.push({ d, areaD, color, direction });
  }
  return segments;
};

const toArray = <T>(value: unknown): T[] => {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === 'object' && Array.isArray((value as any).results)) {
    return (value as any).results as T[];
  }
  return [];
};

export const computeStudentRiskRows = (
  students: User[],
  grades: Grade[],
  attendanceLogs: Attendance[]
): StudentRiskRow[] => {
  // Defensive: always work with arrays and exclude archived/inactive students from analytics
  const safeStudents: User[] = toArray<User>(students).filter(
    (student) => student.is_active !== false && !student.is_archived
  );
  const safeGrades: Grade[] = toArray<Grade>(grades);
  const safeAtt: Attendance[] = toArray<Attendance>(attendanceLogs);

  const studentIds = new Set(safeStudents.map((student) => String(student.id)));

  const getLogUserId = (log: any): string => {
    if (!log) return '';
    if (typeof log.user === 'object' && log.user !== null) return String(log.user.id ?? log.user.pk ?? log.user.user_id ?? '');
    if (typeof log.student === 'object' && log.student !== null) return String(log.student.id ?? log.student.pk ?? log.student.user_id ?? '');
    return String(log.user ?? log.student ?? log.user_id ?? '');
  };

  const getGradeStudentId = (grade: any): string => {
    if (!grade) return '';
    if (typeof grade.student === 'object' && grade.student !== null) return String(grade.student.id ?? grade.student.pk ?? grade.student.user_id ?? '');
    return String(grade.student ?? grade.student_id ?? '');
  };

  const isAttended = (status?: string | null): boolean => {
    if (!status) return false;
    const s = String(status).trim().toLowerCase();
    return s === 'present' || s === 'p';
  };

  const scoreTotals = safeGrades
    .filter(
      (grade: Grade) =>
        grade.component_type !== 'attendance' &&
        !isNotTakenGrade(grade) &&
        studentIds.has(getGradeStudentId(grade))
    )
    .reduce((acc: Map<string, { totalPercent: number; count: number }>, grade: Grade) => {
      const sid = getGradeStudentId(grade);
      const existing = acc.get(sid) ?? { totalPercent: 0, count: 0 };
      const scoreValue = Number(grade.score);
      const totalValue = Number(grade.total_score || 100);
      const percent = totalValue > 0 ? (scoreValue / totalValue) * 100 : 0;
      existing.totalPercent += percent;
      existing.count += 1;
      acc.set(sid, existing);
      return acc;
    }, new Map<string, { totalPercent: number; count: number }>());

  const attendanceByStudent = safeAtt.reduce(
    (acc: Map<string, Attendance[]>, attendance: Attendance) => {
      const uid = getLogUserId(attendance);
      if (!studentIds.has(uid)) return acc;
      const list = acc.get(uid) ?? [];
      list.push(attendance);
      acc.set(uid, list);
      return acc;
    },
    new Map<string, Attendance[]>()
  );

  return safeStudents.map((student: User) => {
    const studentIdStr = String(student.id);
    const attendanceRecords = attendanceByStudent.get(studentIdStr) ?? [];
    const totalDays = attendanceRecords.length;
    const presentDays = attendanceRecords.filter((record: Attendance) => isAttended(record.status)).length;
    const attendanceRate = totalDays > 0 ? Number(((presentDays / totalDays) * 100).toFixed(2)) : 100;

    const scoreData = scoreTotals.get(studentIdStr);
    const scoreCount = scoreData?.count || 0;
    const totalScorePercent = scoreData?.totalPercent || 0;
    const scoreAvg = scoreCount > 0 ? Number((totalScorePercent / scoreCount).toFixed(2)) : 100;

    const weights = getCompositeWeights();
    const thresholds = getRiskThresholds();
    const compositeScore = Number(
      (
        attendanceRate * weights.attendance +
        scoreAvg * weights.score
      ).toFixed(2)
    );
    const baseRiskTier = getRiskTier(compositeScore);
    // Attendance Safety Gate: attendance <= threshold automatically overrides and classifies student as High Risk
    const isAttendanceOverridden = totalDays > 0 && attendanceRate <= thresholds.highAttendanceGate;
    const riskTier = isAttendanceOverridden ? 'High' : baseRiskTier;

    // Number of consecutive present sessions needed to reach > gate% attendance rate (exit High Risk override)
    const gateRatio = thresholds.highAttendanceGate / 100;
    const neededPresentAttendance = isAttendanceOverridden && gateRatio < 1
      ? Math.max(0, Math.floor((gateRatio * totalDays - presentDays) / (1 - gateRatio)) + 1)
      : 0;

    // Number of passed scores (assuming 100% or passing score mastery) needed to raise score average to >= 75%
    const neededPassedScores = scoreCount > 0 && scoreAvg < 75
      ? Math.max(0, Math.ceil((75 * scoreCount - totalScorePercent) / 25))
      : 0;

    const pointsToRecover = Math.max(0, Number((PASSING_SCORE_PERCENTAGE - compositeScore).toFixed(1)));

    return {
      student,
      attendanceRate,
      scoreAvg,
      compositeScore,
      riskTier,
      presentDays,
      totalDays,
      scoreCount,
      totalScorePercent,
      neededPresentAttendance,
      neededPassedScores,
      pointsToRecover,
    };
  });
};

export interface CompositeTrendPoint {
  label: string;
  fullDateLabel?: string;
  dateRange: string;
  value: number | null;
  actualCount: number;
  attendanceCount: number;
  assessmentLabels: string[];
}

const parseRecordDate = (dateStr?: string | null): Date | null => {
  if (!dateStr) return null;
  const isoDay = String(dateStr).slice(0, 10);
  if (!isoDay) return null;
  const parsed = new Date(`${isoDay}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const getTrendLogUserId = (log: any): string => {
  if (!log) return '';
  if (typeof log.user === 'object' && log.user !== null) return String(log.user.id ?? log.user.pk ?? log.user.user_id ?? '');
  if (typeof log.student === 'object' && log.student !== null) return String(log.student.id ?? log.student.pk ?? log.student.user_id ?? '');
  return String(log.user ?? log.student ?? log.user_id ?? log.student_id ?? '');
};

const getTrendGradeStudentId = (grade: any): string => {
  if (!grade) return '';
  if (typeof grade.student === 'object' && grade.student !== null) return String(grade.student.id ?? grade.student.pk ?? grade.student.user_id ?? '');
  return String(grade.student ?? grade.student_id ?? '');
};

/**
 * Builds cumulative 60% Score / 40% Attendance Composite Rating trend points
 * using the exact same `computeStudentRiskRows` calculation as dashboard KPI cards.
 * Periods before any recorded score or attendance remain `value: null` instead of
 * injecting a fabricated baseline.
 */
export const buildCompositeTrendPoints = ({
  students,
  grades,
  attendanceLogs,
  trendFilter,
  trendPage,
  activeMilestone,
}: {
  students: User[];
  grades: Grade[];
  attendanceLogs: Attendance[];
  trendFilter: 'day' | 'week' | 'month';
  trendPage: number;
  activeMilestone: string;
}): CompositeTrendPoint[] => {
  const safeStudents = toArray<User>(students).filter(
    (student) => student.is_active !== false && !student.is_archived
  );
  const safeGrades = toArray<Grade>(grades);
  const safeAtt = toArray<Attendance>(attendanceLogs);

  if (safeStudents.length === 0) return [];

  const studentIds = new Set(safeStudents.map((s) => String(s.id)));

  const relevantGrades = safeGrades
    .filter(
      (g) =>
        studentIds.has(getTrendGradeStudentId(g)) &&
        g.component_type !== 'attendance' &&
        !isNotTakenGrade(g)
    )
    .map((g) => ({
      grade: g,
      date: parseRecordDate(g.date_logged || g.created_at),
    }))
    .filter((entry): entry is { grade: Grade; date: Date } => entry.date !== null);

  const relevantAttendance = safeAtt
    .filter((att) => studentIds.has(getTrendLogUserId(att)))
    .map((att) => ({
      att,
      date: parseRecordDate(att.date),
    }))
    .filter((entry): entry is { att: Attendance; date: Date } => entry.date !== null);

  if (relevantGrades.length === 0 && relevantAttendance.length === 0) {
    return [];
  }

  const now = new Date();
  const oneDay = 24 * 60 * 60 * 1000;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const formatDate = (date: Date) => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const formatMonth = (date: Date) => date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

  interface PeriodBucket {
    label: string;
    fullDateLabel: string;
    dateRange: string;
    start: Date;
    end: Date;
    scoreCount: number;
    attendanceCount: number;
    assessmentLabels: Set<string>;
  }

  let periods: PeriodBucket[];

  if (trendFilter === 'day') {
    const count = 10 * (trendPage + 1);
    const allSchoolDays = getRecentSchoolWeekdays(count, now);
    const schoolDays = allSchoolDays.slice(0, 10);
    periods = schoolDays.map((d) => {
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
      const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0);
      const weekdayName = start.toLocaleDateString('en-US', { weekday: 'long' });
      const monthFull = start.toLocaleDateString('en-US', { month: 'long' });
      const dayNum = start.getDate();
      const year = start.getFullYear();
      const label = formatDate(start);
      const fullDateLabel = `${monthFull} ${dayNum}, ${year} | ${weekdayName}`;
      return {
        label,
        fullDateLabel,
        dateRange: fullDateLabel,
        start,
        end,
        scoreCount: 0,
        attendanceCount: 0,
        assessmentLabels: new Set<string>(),
      };
    });
  } else {
    const periodCount = 6;
    periods = Array.from({ length: periodCount }).map((_, index) => {
      let start: Date;
      let end: Date;
      let label: string;
      let fullDateLabel: string;
      const totalOffset = (periodCount - 1 - index) + trendPage * periodCount;
      if (trendFilter === 'month') {
        start = new Date(now.getFullYear(), now.getMonth() - totalOffset, 1);
        end = new Date(now.getFullYear(), now.getMonth() - totalOffset + 1, 1);
        label = formatMonth(start);
        const monthFull = start.toLocaleDateString('en-US', { month: 'long' });
        const year = start.getFullYear();
        fullDateLabel = `${monthFull} ${year}`;
      } else {
        const dayOfWeek = now.getDay();
        const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        const currentWeekMon = new Date(startOfToday.getTime() + diffToMon * oneDay);
        start = new Date(currentWeekMon.getTime() - totalOffset * 7 * oneDay);
        const fri = new Date(start.getTime() + 4 * oneDay);
        end = new Date(start.getTime() + 5 * oneDay);
        label = `${formatDate(start)} – ${formatDate(fri)}`;
        const startMonth = start.toLocaleDateString('en-US', { month: 'long' });
        const friMonth = fri.toLocaleDateString('en-US', { month: 'long' });
        const startDay = start.getDate();
        const friDay = fri.getDate();
        const friYear = fri.getFullYear();
        const rangeText =
          startMonth === friMonth
            ? `${startMonth} ${startDay}–${friDay}, ${friYear}`
            : `${startMonth} ${startDay} – ${friMonth} ${friDay}, ${friYear}`;
        fullDateLabel = `${rangeText} | Monday – Friday`;
      }
      return {
        label,
        fullDateLabel,
        dateRange: fullDateLabel,
        start,
        end,
        scoreCount: 0,
        attendanceCount: 0,
        assessmentLabels: new Set<string>(),
      };
    });
  }

  relevantGrades.forEach(({ grade, date }) => {
    for (const p of periods) {
      if (date >= p.start && date < p.end) {
        p.scoreCount += 1;
        const assessmentText = `${grade.subject} ${grade.remarks ?? ''}`.toUpperCase();
        if (activeMilestone && assessmentText.includes(activeMilestone.toUpperCase())) {
          p.assessmentLabels.add(activeMilestone);
        } else if (assessmentText.includes('ARAL SUMMER') || assessmentText.includes('SUMMER') || assessmentText.includes('BOSY')) {
          p.assessmentLabels.add('ARAL Summer Assessment');
        } else if (assessmentText.includes('MOSY')) {
          p.assessmentLabels.add('MOSY');
        } else if (assessmentText.includes('EOSY')) {
          p.assessmentLabels.add('EOSY');
        }
        break;
      }
    }
  });

  relevantAttendance.forEach(({ date }) => {
    for (const p of periods) {
      if (date >= p.start && date < p.end) {
        p.attendanceCount += 1;
        break;
      }
    }
  });

  const points: CompositeTrendPoint[] = periods.map((p) => {
    const cumulativeGrades = relevantGrades
      .filter((entry) => entry.date < p.end)
      .map((entry) => entry.grade);
    const cumulativeAtt = relevantAttendance
      .filter((entry) => entry.date < p.end)
      .map((entry) => entry.att);

    if (cumulativeGrades.length === 0 && cumulativeAtt.length === 0) {
      return {
        label: p.label,
        fullDateLabel: p.fullDateLabel,
        dateRange: p.dateRange,
        value: null,
        actualCount: p.scoreCount,
        attendanceCount: p.attendanceCount,
        assessmentLabels: Array.from(p.assessmentLabels),
      };
    }

    const snapshot = computeStudentRiskRows(safeStudents, cumulativeGrades, cumulativeAtt);
    const activeRows = snapshot.filter((row) => row.totalDays > 0 || row.scoreCount > 0);
    const avgComposite =
      activeRows.length > 0
        ? Number((activeRows.reduce((sum, row) => sum + row.compositeScore, 0) / activeRows.length).toFixed(1))
        : null;

    return {
      label: p.label,
      fullDateLabel: p.fullDateLabel,
      dateRange: p.dateRange,
      value: avgComposite,
      actualCount: p.scoreCount,
      attendanceCount: p.attendanceCount,
      assessmentLabels: Array.from(p.assessmentLabels),
    };
  });

  if (points.every((p) => p.value === null)) {
    return trendPage > 0 ? points : [];
  }

  return points;
};

/**
 * Returns a brief, plain-English explanation of which factor(s) — current
 * attendance rate and/or score rate — drove a student's current Risk Level.
 */
export const getRiskFactorText = ({
  riskTier,
  attendanceRate,
  scoreAvg,
  totalDays,
  scoreCount,
}: {
  riskTier: string;
  compositeScore?: number;
  attendanceRate: number;
  scoreAvg: number;
  totalDays?: number;
  scoreCount?: number;
}): string => {
  const thresholds = getRiskThresholds();
  const tier = riskTier.toLowerCase();
  const hasLowAttendance = (totalDays === undefined || totalDays > 0) && attendanceRate <= thresholds.highAttendanceGate;
  const hasLowScore = (scoreCount === undefined || scoreCount > 0) && scoreAvg < 75;

  if (tier === 'high') {
    if (hasLowAttendance && hasLowScore) {
      return `Current average attendance rate is ${thresholds.highAttendanceGate}% or less and current average score rate is low.`;
    }
    if (hasLowAttendance) {
      return `Current average attendance rate is ${thresholds.highAttendanceGate}% or less, which automatically flags high risk despite a good average score rate.`;
    }
    if (hasLowScore) {
      return 'Current average score rate is low despite regular attendance.';
    }
    return 'Current average attendance rate and score rate are low.';
  }

  if (tier === 'moderate' || tier === 'medium') {
    const modAttendance = (totalDays === undefined || totalDays > 0) && attendanceRate < thresholds.lowMinComposite;
    const modScore = (scoreCount === undefined || scoreCount > 0) && scoreAvg < thresholds.lowMinComposite;
    if (modAttendance && modScore) {
      return 'Current average attendance rate and score rate are slightly below target and need monitoring.';
    }
    if (modAttendance) {
      return 'Current average attendance rate is slightly below target and needs monitoring.';
    }
    if (modScore) {
      return 'Current average score rate is slightly below target and needs monitoring.';
    }
    return 'Current performance is moderate and requires monitoring.';
  }

  return 'Current average attendance rate and score rate are strong.';
};
