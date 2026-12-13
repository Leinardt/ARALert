import type { Attendance, Grade, User } from '../types';
import { computeStudentRiskRows, getRiskFactorText, type StudentRiskRow } from './analyticsHelpers';
import { formatStudentName, compareNamesByLastName } from './studentFormatters';
import { isNotTakenGrade } from '../config/academicConfig';
import type { TutorHandledClassSection } from './tutorCohortHelpers';

export type AnalyticsReportScope = 'all_classes' | 'specific_class' | 'specific_student';
export type AnalyticsReportGranularity = 'weekly' | 'monthly';
export type AnalyticsPaperSize = 'letter' | 'a4' | 'folio';

export interface AvailablePeriodOption {
  key: string; // YYYY-MM-DD (Monday of week) or YYYY-MM (month)
  label: string; // e.g. "Nov 2 - Nov 6, 2026" or "Nov 2026"
  dateRangeStr: string; // e.g. "11/02/2026 - 11/06/2026" or "11/01/2026 - 11/30/2026"
  start: Date;
  endExclusive: Date;
}

export interface RiskHistoryPeriodRow {
  periodKey: string;
  label: string;
  highCount: number;
  moderateCount: number;
  lowCount: number;
  totalEvaluated: number;
  avgAttendanceRate: number;
  avgScoreRate: number;
  avgCompositeRating: number;
  dominantRiskTier: 'High' | 'Moderate' | 'Low';
}

export interface StudentAnalyticsReportRow {
  id: string;
  name: string;
  lrn: string;
  classLabel: string;
  aralLevel: string;
  attendanceRate: number;
  scoreAvg: number;
  compositeScore: number;
  riskTier: 'High' | 'Moderate' | 'Low';
  riskFactor: string;
  automatedRemark: string;
  customRemark: string;
  presentCount: number;
  totalAttendanceCount: number;
  passedScoreCount: number;
  totalScoreCount: number;
  latestRiskTrajectory: string;
}

export interface AnalyticsReportData {
  // Template & School Metadata (matches Attendance / Score Sheet exports)
  division: string;
  district: string;
  schoolName: string;
  schoolAddress: string;
  reportTitle: string;
  scopeType: AnalyticsReportScope;
  scopeLabel: string;
  granularity: AnalyticsReportGranularity;
  periodLabel: string;
  dateStr: string;
  schoolYearLabel: string;
  paperSize: AnalyticsPaperSize;
  tutorName: string;
  tutorTitle: string;
  checkedName: string;
  checkedTitle: string;
  notedName: string;
  notedTitle: string;

  // Executive Summary
  summary: {
    totalStudents: number;
    highRiskCount: number;
    moderateRiskCount: number;
    lowRiskCount: number;
    avgAttendanceRate: number;
    avgScoreRate: number;
    avgCompositeRating: number;
    totalAttendanceSessions: number;
    totalActivityEntries: number;
    customRemarksCount: number;
  };

  // Part I: Risk Level History & Unified Student Risk + Intervention Standing
  riskHistoryPeriods: RiskHistoryPeriodRow[];
  studentSummaries: StudentAnalyticsReportRow[];

  // Part II: Intervention Report (Tutor to Principal)
  tutorInterventionNarrative: string;
}

const getRecordDate = (rec: {
  date?: string | null;
  date_logged?: string | null;
  created_at?: string | null;
  time_in?: string | null;
}): Date | null => {
  const raw = rec.date || rec.date_logged || rec.created_at || rec.time_in || '';
  if (!raw || typeof raw !== 'string') return null;
  const datePart = raw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;
  const parsed = new Date(`${datePart}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatDateMMDDYYYY = (d: Date): string => {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${mm}/${dd}/${d.getFullYear()}`;
};

const formatShortRange = (start: Date, end: Date): string => {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  const s = start.toLocaleDateString('en-US', opts);
  const e = end.toLocaleDateString('en-US', { ...opts, year: 'numeric' });
  return `${s} - ${e}`;
};

const normalizeTier = (tier: string): 'High' | 'Moderate' | 'Low' => {
  if (tier === 'High') return 'High';
  if (tier === 'Moderate' || tier === 'Medium') return 'Moderate';
  return 'Low';
};

const buildAutomatedRemarkText = (row: StudentRiskRow): string => {
  const tier = normalizeTier(row.riskTier);
  const parts: string[] = [];
  if (tier === 'High' || tier === 'Moderate') {
    if (row.neededPresentAttendance > 0) {
      parts.push(`Need +${row.neededPresentAttendance} more Present records to improve risk level`);
    }
    if (row.neededPassedScores > 0) {
      parts.push(`Need +${row.neededPassedScores} more Passed records to improve risk level`);
    }
    if (parts.length === 0) {
      return tier === 'High'
        ? 'Need +1 more Passed record to improve risk level'
        : 'Moderate Standing (On Track)';
    }
    return parts.join('; ');
  }
  return 'On Track (Safe Standing)';
};

const buildClassLabelForStudent = (
  student: User,
  classSections: TutorHandledClassSection<User>[]
): string => {
  const matched = classSections.find((cls) =>
    cls.students.some((s) => String(s.id) === String(student.id))
  );
  if (matched) {
    return `${matched.gradeLevel}${matched.section ? ` - ${matched.section}` : ''} (${matched.aralLevel.toUpperCase()} · ${matched.subject})`;
  }
  const level = (student.aral_level || 'basic').toUpperCase();
  const gradeSec = (student.grade_level || '').trim();
  return gradeSec ? `${gradeSec} (${level})` : level;
};

const isGradeForStudent = (grade: Grade, student: User): boolean => {
  const ids = new Set<string>([String(student.id)]);
  if (student.lrn) ids.add(String(student.lrn));
  const rawStudent =
    typeof grade.student === 'object' && grade.student !== null ? (grade.student as any).id : grade.student;
  const altId = (grade as any).student_id;
  return (rawStudent != null && ids.has(String(rawStudent))) || (altId != null && ids.has(String(altId)));
};

const isAttendanceForStudent = (att: Attendance, student: User): boolean => {
  const ids = new Set<string>([String(student.id)]);
  if (student.lrn) ids.add(String(student.lrn));
  const rawUser = typeof att.user === 'object' && att.user !== null ? (att.user as any).id : att.user;
  const altId = (att as any).user_id || (att as any).student_id;
  return (rawUser != null && ids.has(String(rawUser))) || (altId != null && ids.has(String(altId)));
};

const isAttended = (status?: string | null): boolean => {
  const s = String(status || '').trim().toLowerCase();
  return s === 'present' || s === 'p' || s === 'late';
};

/**
 * Computes all available Weekly (Mon-Fri) or Monthly periods from recorded grades & attendance.
 */
export const getAvailableReportPeriods = (
  students: User[],
  grades: Grade[],
  attendanceLogs: Attendance[],
  granularity: AnalyticsReportGranularity
): AvailablePeriodOption[] => {
  const scopedGrades = grades.filter((g) => !isNotTakenGrade(g) && students.some((s) => isGradeForStudent(g, s)));
  const scopedAttendance = attendanceLogs.filter((a) => students.some((s) => isAttendanceForStudent(a, s)));

  const allDates: Date[] = [];
  scopedGrades.forEach((g) => {
    const d = getRecordDate(g);
    if (d) allDates.push(d);
  });
  scopedAttendance.forEach((a) => {
    const d = getRecordDate(a);
    if (d) allDates.push(d);
  });
  allDates.sort((a, b) => a.getTime() - b.getTime());

  if (allDates.length === 0) return [];

  const minDate = allDates[0];
  const maxDate = allDates[allDates.length - 1];
  const options: AvailablePeriodOption[] = [];
  const seen = new Set<string>();

  if (granularity === 'monthly') {
    const cursor = new Date(minDate.getFullYear(), minDate.getMonth(), 1);
    const limit = new Date(maxDate.getFullYear(), maxDate.getMonth(), 1);
    while (cursor <= limit) {
      const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      const endInclusive = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
      const endExclusive = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`;
      if (!seen.has(key)) {
        seen.add(key);
        options.push({
          key,
          label: start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
          dateRangeStr: `${formatDateMMDDYYYY(start)} - ${formatDateMMDDYYYY(endInclusive)}`,
          start,
          endExclusive,
        });
      }
      cursor.setMonth(cursor.getMonth() + 1);
    }
  } else {
    const getMonday = (d: Date) => {
      const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const day = copy.getDay();
      const diff = day === 0 ? -6 : 1 - day;
      copy.setDate(copy.getDate() + diff);
      return copy;
    };
    const cursor = getMonday(minDate);
    const limit = getMonday(maxDate);
    while (cursor <= limit) {
      const start = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
      const friday = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 4);
      const endExclusive = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
      const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
      if (!seen.has(key)) {
        seen.add(key);
        options.push({
          key,
          label: formatShortRange(start, friday),
          dateRangeStr: `${formatDateMMDDYYYY(start)} - ${formatDateMMDDYYYY(friday)}`,
          start,
          endExclusive,
        });
      }
      cursor.setDate(cursor.getDate() + 7);
    }
  }

  return options;
};

export interface BuildAnalyticsReportInput {
  students: User[];
  classSections: TutorHandledClassSection<User>[];
  grades: Grade[];
  attendanceLogs: Attendance[];
  scopeType: AnalyticsReportScope;
  scopeLabel: string;
  granularity: AnalyticsReportGranularity;
  /** 'all' for full timeline, or a specific period key from getAvailableReportPeriods() */
  selectedPeriodKey: string;
  tutorInterventionNarrative: string;
  metadata: {
    division: string;
    district: string;
    schoolName: string;
    schoolAddress: string;
    reportTitle: string;
    dateStr: string;
    schoolYearLabel: string;
    paperSize: AnalyticsPaperSize;
    tutorName: string;
    tutorTitle: string;
    checkedName: string;
    checkedTitle: string;
    notedName: string;
    notedTitle: string;
  };
}

export const buildDefaultInterventionNarrative = (
  scopeLabel: string,
  periodLabel: string,
  totalStudents: number,
  highCount: number,
  moderateCount: number,
  totalAttendanceSessions: number,
  totalActivityEntries: number,
  customRemarksCount: number
): string => {
  const atRiskTotal = highCount + moderateCount;
  const parts: string[] = [
    `Conducted regular ARAL intervention monitoring for ${scopeLabel} (${periodLabel}) covering ${totalStudents} learner${totalStudents === 1 ? '' : 's'} (${totalAttendanceSessions} attendance session date${totalAttendanceSessions === 1 ? '' : 's'} and ${totalActivityEntries} scored intervention activity record${totalActivityEntries === 1 ? '' : 's'} logged).`,
  ];
  if (atRiskTotal > 0) {
    parts.push(
      `Identified ${highCount} High-Risk and ${moderateCount} Moderate-Risk learner${atRiskTotal === 1 ? '' : 's'} for targeted remediation, attendance follow-ups, and scaffolded skill drills.`
    );
  } else {
    parts.push('All covered learners are currently in Low-Risk standing and continue to receive reinforcement exercises.');
  }
  if (customRemarksCount > 0) {
    parts.push(
      `Provided ${customRemarksCount} customized risk level remark${customRemarksCount === 1 ? '' : 's'} to guide learner progress and inform stakeholders.`
    );
  }
  return parts.join(' ');
};

export const buildAnalyticsReportData = (input: BuildAnalyticsReportInput): AnalyticsReportData => {
  const {
    students,
    classSections,
    grades,
    attendanceLogs,
    scopeType,
    scopeLabel,
    granularity,
    selectedPeriodKey,
    tutorInterventionNarrative,
    metadata,
  } = input;

  const sortedStudents = [...students].sort((a, b) =>
    compareNamesByLastName(a.full_name || '', b.full_name || '')
  );

  // Filter records to scoped students
  const allScopedGrades = grades.filter((g) => sortedStudents.some((s) => isGradeForStudent(g, s)));
  const allScopedAttendance = attendanceLogs.filter((a) => sortedStudents.some((s) => isAttendanceForStudent(a, s)));

  const availablePeriods = getAvailableReportPeriods(sortedStudents, allScopedGrades, allScopedAttendance, granularity);
  const selectedPeriod =
    selectedPeriodKey && selectedPeriodKey !== 'all'
      ? availablePeriods.find((p) => p.key === selectedPeriodKey) || null
      : null;

  const periodLabel = selectedPeriod
    ? `${granularity === 'monthly' ? 'Month' : 'Week'}: ${selectedPeriod.label}`
    : granularity === 'monthly'
      ? 'All Recorded Months'
      : 'All Recorded Weeks';

  // If a specific week/month is selected, compute cumulative standing UP TO the end of that period
  // and build Risk History buckets up through that selected period.
  const cutoffEnd = selectedPeriod ? selectedPeriod.endExclusive : null;
  const scopedGrades = cutoffEnd
    ? allScopedGrades.filter((g) => {
        const d = getRecordDate(g);
        return d !== null && d < cutoffEnd;
      })
    : allScopedGrades;
  const scopedAttendance = cutoffEnd
    ? allScopedAttendance.filter((a) => {
        const d = getRecordDate(a);
        return d !== null && d < cutoffEnd;
      })
    : allScopedAttendance;

  const currentRows = computeStudentRiskRows(sortedStudents, scopedGrades, scopedAttendance);
  const currentRowMap = new Map<string, StudentRiskRow>();
  currentRows.forEach((r) => currentRowMap.set(String(r.student.id), r));

  // Choose which periods appear in the Risk Level History table:
  // - If specific week selected: show that week (and up to 5 preceding weeks for context/history, or when specific month selected, show weekly breakdown inside that month!)
  // - If 'all': show up to the most recent 10 periods.
  let bucketsToEvaluate: AvailablePeriodOption[] = [];
  if (selectedPeriod) {
    if (granularity === 'monthly') {
      // Show weekly progression inside the selected month so Risk History still shows rich progression
      const weeklyAll = getAvailableReportPeriods(sortedStudents, allScopedGrades, allScopedAttendance, 'weekly');
      const monthWeeks = weeklyAll.filter(
        (w) => w.start < selectedPeriod.endExclusive && w.endExclusive > selectedPeriod.start
      );
      bucketsToEvaluate = monthWeeks.length > 0 ? monthWeeks : [selectedPeriod];
    } else {
      // Selected a specific week: show up through that week (up to 6 weeks ending on the selected week)
      const idx = availablePeriods.findIndex((p) => p.key === selectedPeriod.key);
      bucketsToEvaluate = idx >= 0 ? availablePeriods.slice(Math.max(0, idx - 5), idx + 1) : [selectedPeriod];
    }
  } else {
    bucketsToEvaluate = availablePeriods.slice(-10);
  }

  const perStudentPeriodTiers = new Map<string, string[]>();

  const riskHistoryPeriods: RiskHistoryPeriodRow[] = bucketsToEvaluate
    .map((bucket) => {
      const cumGrades = allScopedGrades.filter((g) => {
        if (isNotTakenGrade(g)) return false;
        const d = getRecordDate(g);
        return d !== null && d < bucket.endExclusive;
      });
      const cumAttendance = allScopedAttendance.filter((a) => {
        const d = getRecordDate(a);
        return d !== null && d < bucket.endExclusive;
      });

      if (cumGrades.length === 0 && cumAttendance.length === 0) return null;

      const periodRows = computeStudentRiskRows(sortedStudents, cumGrades, cumAttendance);
      const activeRows = periodRows.filter((r) => r.totalDays > 0 || r.scoreCount > 0);
      if (activeRows.length === 0) return null;

      let highCount = 0;
      let moderateCount = 0;
      let lowCount = 0;
      let sumAtt = 0;
      let sumScore = 0;
      let sumComp = 0;

      activeRows.forEach((r) => {
        const tier = normalizeTier(r.riskTier);
        if (tier === 'High') highCount += 1;
        else if (tier === 'Moderate') moderateCount += 1;
        else lowCount += 1;
        sumAtt += r.attendanceRate;
        sumScore += r.scoreAvg;
        sumComp += r.compositeScore;

        const sid = String(r.student.id);
        const trail = perStudentPeriodTiers.get(sid) || [];
        trail.push(tier);
        perStudentPeriodTiers.set(sid, trail);
      });

      const count = activeRows.length;
      const dominantRiskTier: 'High' | 'Moderate' | 'Low' =
        highCount > 0 && highCount >= moderateCount && highCount >= lowCount
          ? 'High'
          : moderateCount > 0 && moderateCount >= lowCount
            ? 'Moderate'
            : 'Low';

      return {
        periodKey: bucket.key,
        label: bucket.label,
        highCount,
        moderateCount,
        lowCount,
        totalEvaluated: count,
        avgAttendanceRate: Number((sumAtt / count).toFixed(2)),
        avgScoreRate: Number((sumScore / count).toFixed(2)),
        avgCompositeRating: Number((sumComp / count).toFixed(2)),
        dominantRiskTier,
      };
    })
    .filter((p): p is RiskHistoryPeriodRow => p !== null);

  const studentSummaries: StudentAnalyticsReportRow[] = sortedStudents.map((student) => {
    const sid = String(student.id);
    const row = currentRowMap.get(sid);
    const stAtt = scopedAttendance.filter((a) => isAttendanceForStudent(a, student));
    const stGrades = scopedGrades.filter((g) => isGradeForStudent(g, student) && !isNotTakenGrade(g));

    const presentCount = stAtt.filter((a) => isAttended(a.status)).length;
    const passedScoreCount = stGrades.filter((g) => {
      const total = Number(g.total_score || 0);
      const score = Number(g.score || 0);
      if (total > 0) return (score / total) * 100 >= 70;
      return score >= 70;
    }).length;

    const trail = perStudentPeriodTiers.get(sid) || [];
    let latestRiskTrajectory = 'No History Yet';
    if (trail.length === 1) {
      latestRiskTrajectory = trail[0];
    } else if (trail.length >= 2) {
      const firstTier = trail[0];
      const lastTier = trail[trail.length - 1];
      latestRiskTrajectory = firstTier === lastTier ? `Remained ${lastTier}` : `${firstTier} -> ${lastTier}`;
    }

    const tier = row ? normalizeTier(row.riskTier) : 'Low';
    return {
      id: sid,
      name: formatStudentName(student),
      lrn: student.lrn || 'N/A',
      classLabel: buildClassLabelForStudent(student, classSections),
      aralLevel: (student.aral_level || 'basic').toUpperCase(),
      attendanceRate: Number((row?.attendanceRate ?? 0).toFixed(2)),
      scoreAvg: Number((row?.scoreAvg ?? 0).toFixed(2)),
      compositeScore: Number((row?.compositeScore ?? 0).toFixed(2)),
      riskTier: tier,
      riskFactor: row ? getRiskFactorText(row) : 'No recorded data yet.',
      automatedRemark: row ? buildAutomatedRemarkText(row) : 'No recorded data yet.',
      customRemark: (student.custom_risk_remark || '').trim(),
      presentCount,
      totalAttendanceCount: stAtt.length,
      passedScoreCount,
      totalScoreCount: stGrades.length,
      latestRiskTrajectory,
    };
  });

  const totalStudents = studentSummaries.length;
  const highRiskCount = studentSummaries.filter((s) => s.riskTier === 'High').length;
  const moderateRiskCount = studentSummaries.filter((s) => s.riskTier === 'Moderate').length;
  const lowRiskCount = studentSummaries.filter((s) => s.riskTier === 'Low').length;
  const avgAttendanceRate =
    totalStudents > 0
      ? Number((studentSummaries.reduce((acc, s) => acc + s.attendanceRate, 0) / totalStudents).toFixed(2))
      : 0;
  const avgScoreRate =
    totalStudents > 0
      ? Number((studentSummaries.reduce((acc, s) => acc + s.scoreAvg, 0) / totalStudents).toFixed(2))
      : 0;
  const avgCompositeRating =
    totalStudents > 0
      ? Number((studentSummaries.reduce((acc, s) => acc + s.compositeScore, 0) / totalStudents).toFixed(2))
      : 0;

  const uniqueAttendanceDates = new Set(
    scopedAttendance
      .map((a) => getRecordDate(a))
      .filter((d): d is Date => d !== null)
      .map((d) => formatDateMMDDYYYY(d))
  );
  const validActivityEntries = scopedGrades.filter((g) => !isNotTakenGrade(g)).length;
  const customRemarksCount = studentSummaries.filter((s) => Boolean(s.customRemark)).length;

  return {
    ...metadata,
    scopeType,
    scopeLabel,
    granularity,
    periodLabel,
    summary: {
      totalStudents,
      highRiskCount,
      moderateRiskCount,
      lowRiskCount,
      avgAttendanceRate,
      avgScoreRate,
      avgCompositeRating,
      totalAttendanceSessions: uniqueAttendanceDates.size,
      totalActivityEntries: validActivityEntries,
      customRemarksCount,
    },
    riskHistoryPeriods,
    studentSummaries,
    tutorInterventionNarrative: tutorInterventionNarrative.trim(),
  };
};

export const buildAnalyticsReportFilename = (
  data: Pick<AnalyticsReportData, 'scopeType' | 'scopeLabel' | 'dateStr' | 'paperSize'>,
  ext: 'docx' | 'pdf' | 'xlsx'
): string => {
  const scopeSlug =
    (data.scopeLabel || data.scopeType)
      .toUpperCase()
      .trim()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'REPORT';

  const dateSlug = (data.dateStr || formatDateMMDDYYYY(new Date()))
    .trim()
    .replace(/\s*-\s*/g, '-')
    .replace(/\//g, '_')
    .replace(/[^A-Z0-9_-]/gi, '');

  const paperLabel =
    data.paperSize === 'folio' ? 'LONG' : data.paperSize === 'letter' ? 'SHORT' : 'A4';

  return `ANALYTICS_INTERVENTION_REPORT_${scopeSlug}_${dateSlug}_${paperLabel}.${ext}`;
};
