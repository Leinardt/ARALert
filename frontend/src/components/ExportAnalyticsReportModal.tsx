import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Download } from 'lucide-react';
import type { Attendance, Grade, User } from '../types';
import { academicService } from '../services/academicService';
import { userService } from '../services/userService';
import { SCHOOL_METADATA_DEFAULTS } from '../config/academicConfig';
import { DEPED_LOGO_SRC, PNAHS_LOGO_SRC } from '../assets/template_logos/logosBase64';
import { formatStudentName, compareNamesByLastName } from '../utils/studentFormatters';
import { getActiveSystemSemester } from '../utils/sessionDescriptionHelpers';
import type { TutorHandledClassSection } from '../utils/tutorCohortHelpers';
import {
  buildAnalyticsReportData,
  buildDefaultInterventionNarrative,
  getAvailableReportPeriods,
  type AnalyticsPaperSize,
  type AnalyticsReportGranularity,
  type AnalyticsReportScope,
  type StudentAnalyticsReportRow,
} from '../utils/analyticsReportBuilder';
import {
  exportAnalyticsReportToDocx,
  exportAnalyticsReportToExcel,
  exportAnalyticsReportToPdf,
} from '../utils/analyticsReportExportService';

export interface ExportAnalyticsReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  allStudents: User[];
  classSections: TutorHandledClassSection<User>[];
  grades: Grade[];
  attendanceLogs: Attendance[];
  initialClassKey?: string | null;
  initialStudentId?: string | null;
}

const PAPER_CONFIG: Record<
  AnalyticsPaperSize,
  { widthPx: number; heightPx: number; usableHeightPx: number; label: string }
> = {
  letter: { widthPx: 816, heightPx: 1056, usableHeightPx: 960, label: 'Short / Letter (8.5 × 11 in)' },
  a4: { widthPx: 794, heightPx: 1123, usableHeightPx: 1025, label: 'A4 (8.27 × 11.69 in)' },
  folio: { widthPx: 816, heightPx: 1248, usableHeightPx: 1150, label: 'Long / Folio (8.5 × 13 in)' },
};

const formatTodayMMDDYYYY = (): string => {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${mm}/${dd}/${now.getFullYear()}`;
};

const fmtPct = (v: number): string => `${(Number.isFinite(v) ? v : 0).toFixed(2)}%`;

interface PaginatedPreviewPage {
  includeHeaderAndKpis: boolean;
  includeRiskHistory: boolean;
  includeNarrative: boolean;
  studentChunk: {
    rows: Array<{ st: StudentAnalyticsReportRow; index: number }>;
    isContinuation: boolean;
  } | null;
  includeSignatures: boolean;
  compactSignatures?: boolean;
}

export const ExportAnalyticsReportModal: React.FC<ExportAnalyticsReportModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  allStudents,
  classSections,
  grades,
  attendanceLogs,
  initialClassKey,
  initialStudentId,
}) => {
  // Scope & period selection
  const [scopeType, setScopeType] = useState<AnalyticsReportScope>('all_classes');
  const [selectedClassKey, setSelectedClassKey] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [granularity, setGranularity] = useState<AnalyticsReportGranularity>('weekly');
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>('all');
  const [paperSize, setPaperSize] = useState<AnalyticsPaperSize>('letter');

  // Template metadata (matching ExportAttendanceModal / ExportScoreModal)
  const [showSettings, setShowSettings] = useState(false);
  const [division, setDivision] = useState<string>(SCHOOL_METADATA_DEFAULTS.division);
  const [district, setDistrict] = useState<string>(SCHOOL_METADATA_DEFAULTS.district);
  const [schoolName, setSchoolName] = useState<string>(SCHOOL_METADATA_DEFAULTS.schoolName);
  const [schoolAddress, setSchoolAddress] = useState<string>(SCHOOL_METADATA_DEFAULTS.schoolAddress);
  const [reportTitle, setReportTitle] = useState<string>('ARAL DATA ANALYTICS & INTERVENTION REPORT');
  const [dateStr, setDateStr] = useState<string>(() => formatTodayMMDDYYYY());
  const [schoolYearLabel, setSchoolYearLabel] = useState<string>(() => {
    const sem = getActiveSystemSemester();
    const semLabel = sem === '1st' ? '1st Semester' : sem === 'summer' ? 'Summer' : '2nd Semester';
    return `Active School Year · ${semLabel}`;
  });
  const [tutorName, setTutorName] = useState<string>('');
  const [tutorTitle, setTutorTitle] = useState<string>('ARAL Tutor');
  const [checkedName, setCheckedName] = useState<string>('FIRSTNAME M.I. LASTNAME');
  const [checkedTitle, setCheckedTitle] = useState<string>('HT/Asst. to the Principal');
  const [notedName, setNotedName] = useState<string>('FIRSTNAME M.I. LASTNAME');
  const [notedTitle, setNotedTitle] = useState<string>('Principal I');

  // Editable tutor intervention narrative
  const [tutorNarrative, setTutorNarrative] = useState<string>('');
  const [hasManuallyEditedNarrative, setHasManuallyEditedNarrative] = useState(false);

  // Download confirmation & loading state
  const [confirmDownloadFormat, setConfirmDownloadFormat] = useState<'docx' | 'pdf' | 'excel' | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Preview responsive scaling & exact DOM-measured pagination
  const previewWrapRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const [sheetScale, setSheetScale] = useState(1);
  const [measuredHeights, setMeasuredHeights] = useState<{
    header: number;
    riskHistory: number;
    narrative: number;
    studentHeading: number;
    studentThead: number;
    studentRows: number[];
    sigNormal: number;
    sigCompact: number;
    footer: number;
  } | null>(null);

  const sortedAllStudents = useMemo(
    () => [...allStudents].sort((a, b) => compareNamesByLastName(a.full_name || '', b.full_name || '')),
    [allStudents]
  );

  // Initialize defaults whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setConfirmDownloadFormat(null);
    setExportError(null);
    setSelectedPeriodKey('all');
    setDateStr(formatTodayMMDDYYYY());

    if (currentUser) {
      const fullName = currentUser.full_name || `${currentUser.first_name || ''} ${currentUser.last_name || ''}`.trim();
      if (fullName) setTutorName(fullName.toUpperCase());
    }

    if (initialStudentId && initialStudentId !== 'all') {
      setScopeType('specific_student');
      setSelectedStudentId(initialStudentId);
    } else if (initialClassKey) {
      setScopeType('specific_class');
      setSelectedClassKey(initialClassKey);
    } else {
      setScopeType('all_classes');
    }

    if (!selectedClassKey && classSections.length > 0) {
      setSelectedClassKey(classSections[0].key);
    }
    if (!selectedStudentId && sortedAllStudents.length > 0) {
      setSelectedStudentId(String(sortedAllStudents[0].id));
    }

    let cancelled = false;
    Promise.all([
      academicService.getCurrentSchoolYear().catch(() => null),
      userService.getAllUsers({ role: 'principal' }).catch(() => []),
    ]).then(([syData, principals]) => {
      if (cancelled) return;
      if (syData?.school_year) {
        const sem = syData.current_semester || getActiveSystemSemester();
        const semLabel = sem === '1st' ? '1st Semester' : sem === 'summer' ? 'Summer' : '2nd Semester';
        setSchoolYearLabel(`S.Y. ${syData.school_year} · ${semLabel}`);
      }
      if (Array.isArray(principals) && principals.length > 0) {
        const activePrincipal = principals.find((p) => p.is_active) || principals[0];
        const pName = activePrincipal?.full_name || `${activePrincipal?.first_name || ''} ${activePrincipal?.last_name || ''}`.trim();
        if (pName) setNotedName(pName.toUpperCase());
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Resolve scoped students & scope label
  const { scopedStudents, scopeLabel } = useMemo(() => {
    if (scopeType === 'specific_student') {
      const st = sortedAllStudents.find((s) => String(s.id) === String(selectedStudentId)) || sortedAllStudents[0];
      if (!st) return { scopedStudents: [] as User[], scopeLabel: 'SPECIFIC STUDENT' };
      return {
        scopedStudents: [st],
        scopeLabel: `${formatStudentName(st)}${st.lrn ? ` (LRN: ${st.lrn})` : ''}`,
      };
    }

    if (scopeType === 'specific_class') {
      const cls = classSections.find((c) => c.key === selectedClassKey) || classSections[0];
      if (!cls) return { scopedStudents: sortedAllStudents, scopeLabel: 'ALL HANDLED CLASSES' };
      const secText = cls.section ? ` - ${cls.section}` : '';
      return {
        scopedStudents: cls.students,
        scopeLabel: `${cls.gradeLevel}${secText} (${cls.aralLevel.toUpperCase()} · ${cls.subject.toUpperCase()})`,
      };
    }

    return {
      scopedStudents: sortedAllStudents,
      scopeLabel: `ALL HANDLED CLASSES (${classSections.length || 1} ${classSections.length === 1 ? 'CLASS' : 'CLASSES'})`,
    };
  }, [scopeType, selectedClassKey, selectedStudentId, classSections, sortedAllStudents]);

  // Compute available Weeks or Months for the selected scope
  const availablePeriods = useMemo(
    () => getAvailableReportPeriods(scopedStudents, grades, attendanceLogs, granularity),
    [scopedStudents, grades, attendanceLogs, granularity]
  );

  // Reset selectedPeriodKey if switching granularity or if previously selected key is no longer present
  useEffect(() => {
    if (selectedPeriodKey !== 'all' && !availablePeriods.some((p) => p.key === selectedPeriodKey)) {
      setSelectedPeriodKey('all');
    }
  }, [availablePeriods, selectedPeriodKey]);

  // Keep dateStr in sync with selected week/month
  useEffect(() => {
    if (selectedPeriodKey === 'all') {
      if (availablePeriods.length > 0) {
        const firstRange = availablePeriods[0].dateRangeStr.split(' - ')[0];
        const lastRange = availablePeriods[availablePeriods.length - 1].dateRangeStr.split(' - ').pop();
        setDateStr(firstRange && lastRange ? `${firstRange} - ${lastRange}` : formatTodayMMDDYYYY());
      } else {
        setDateStr(formatTodayMMDDYYYY());
      }
    } else {
      const matched = availablePeriods.find((p) => p.key === selectedPeriodKey);
      if (matched) setDateStr(matched.dateRangeStr);
    }
  }, [selectedPeriodKey, availablePeriods]);

  // Build combined report payload
  const reportData = useMemo(
    () =>
      buildAnalyticsReportData({
        students: scopedStudents,
        classSections,
        grades,
        attendanceLogs,
        scopeType,
        scopeLabel,
        granularity,
        selectedPeriodKey,
        tutorInterventionNarrative: tutorNarrative,
        metadata: {
          division,
          district,
          schoolName,
          schoolAddress,
          reportTitle,
          dateStr,
          schoolYearLabel,
          paperSize,
          tutorName: tutorName || 'ARAL TUTOR',
          tutorTitle,
          checkedName,
          checkedTitle,
          notedName,
          notedTitle,
        },
      }),
    [
      scopedStudents,
      classSections,
      grades,
      attendanceLogs,
      scopeType,
      scopeLabel,
      granularity,
      selectedPeriodKey,
      tutorNarrative,
      division,
      district,
      schoolName,
      schoolAddress,
      reportTitle,
      dateStr,
      schoolYearLabel,
      paperSize,
      tutorName,
      tutorTitle,
      checkedName,
      checkedTitle,
      notedName,
      notedTitle,
    ]
  );

  // Auto-generate helpful default narrative when scope/period changes (unless tutor manually edited)
  const autoNarrative = useMemo(
    () =>
      buildDefaultInterventionNarrative(
        scopeLabel,
        reportData.periodLabel,
        reportData.summary.totalStudents,
        reportData.summary.highRiskCount,
        reportData.summary.moderateRiskCount,
        reportData.summary.totalAttendanceSessions,
        reportData.summary.totalActivityEntries,
        reportData.summary.customRemarksCount
      ),
    [scopeLabel, reportData.periodLabel, reportData.summary]
  );

  useEffect(() => {
    if (!hasManuallyEditedNarrative) {
      setTutorNarrative(autoNarrative);
    }
  }, [autoNarrative, hasManuallyEditedNarrative]);

  // Measure REAL rendered block & row heights off-screen at the exact paper width
  // so pagination never clips rows and never wastes blank space.
  useLayoutEffect(() => {
    if (!isOpen) return;
    const container = measureRef.current;
    if (!container) return;

    const getH = (selector: string, fallback: number): number => {
      const el = container.querySelector<HTMLElement>(selector);
      if (!el) return fallback;
      const rectH = el.getBoundingClientRect().height;
      return rectH > 0 ? Math.ceil(rectH) : fallback;
    };

    const rowEls = Array.from(container.querySelectorAll<HTMLElement>('[data-measure-row]'));
    const studentRows = rowEls.map((el) => Math.ceil(el.getBoundingClientRect().height || 26));

    setMeasuredHeights({
      header: getH('[data-measure="header"]', 200),
      riskHistory: getH('[data-measure="riskHistory"]', 120),
      narrative: getH('[data-measure="narrative"]', 85),
      studentHeading: getH('[data-measure="studentHeading"]', 20),
      studentThead: getH('[data-measure="studentThead"]', 24),
      studentRows,
      sigNormal: getH('[data-measure="sigNormal"]', 150),
      sigCompact: getH('[data-measure="sigCompact"]', 120),
      footer: getH('[data-measure="footer"]', 24),
    });
  }, [
    isOpen,
    paperSize,
    reportData,
    division,
    district,
    schoolName,
    schoolAddress,
    reportTitle,
    dateStr,
    schoolYearLabel,
    tutorName,
    tutorTitle,
    checkedName,
    checkedTitle,
    notedName,
    notedTitle,
  ]);

  // Paginate report content into exact physical paper pages using REAL measured DOM heights
  const previewPages = useMemo<PaginatedPreviewPage[]>(() => {
    const paperH = PAPER_CONFIG[paperSize].heightPx;
    const footerH = measuredHeights?.footer ?? 24;
    // Exact inner content budget: paper height - vertical padding (64px: pt-8 + pb-8) - footer - 10px cushion
    const budget = paperH - 64 - footerH - 10;
    const BLOCK_GAP = 12; // matches flex-col gap-3
    const pages: PaginatedPreviewPage[] = [];

    const createBlankPage = (): PaginatedPreviewPage => ({
      includeHeaderAndKpis: false,
      includeRiskHistory: false,
      includeNarrative: false,
      studentChunk: null,
      includeSignatures: false,
    });

    const headerH = measuredHeights?.header ?? 210;
    const riskHistoryH = measuredHeights?.riskHistory ?? (42 + Math.max(1, reportData.riskHistoryPeriods.length) * 20);
    const narrativeH = measuredHeights?.narrative ?? 90;
    const tableHeaderH = (measuredHeights?.studentHeading ?? 20) + (measuredHeights?.studentThead ?? 24) + 2;
    const sigNormalH = measuredHeights?.sigNormal ?? 155;
    const sigCompactH = measuredHeights?.sigCompact ?? 125;

    let current = createBlankPage();
    current.includeHeaderAndKpis = true;
    let used = headerH;

    if (used + BLOCK_GAP + riskHistoryH <= budget) {
      current.includeRiskHistory = true;
      used += BLOCK_GAP + riskHistoryH;
    } else {
      pages.push(current);
      current = createBlankPage();
      current.includeRiskHistory = true;
      used = riskHistoryH;
    }

    if (used + BLOCK_GAP + narrativeH <= budget) {
      current.includeNarrative = true;
      used += BLOCK_GAP + narrativeH;
    } else {
      pages.push(current);
      current = createBlankPage();
      current.includeNarrative = true;
      used = narrativeH;
    }

    const getRowH = (idx: number): number => {
      if (measuredHeights && measuredHeights.studentRows[idx] > 0) {
        return measuredHeights.studentRows[idx];
      }
      const st = reportData.studentSummaries[idx];
      const lines = Math.max(2, Math.ceil((st?.automatedRemark.length || 30) / 50));
      return 10 + lines * 13;
    };

    // Pack Student Risk & Intervention Summary rows using real measured row heights
    if (reportData.studentSummaries.length > 0) {
      let idx = 0;
      let startedStudents = false;
      while (idx < reportData.studentSummaries.length) {
        const gapBefore = used > 0 ? BLOCK_GAP : 0;
        const firstRowH = getRowH(idx);
        if (used + gapBefore + tableHeaderH + firstRowH > budget && used > 0) {
          pages.push(current);
          current = createBlankPage();
          used = 0;
        }
        used += (used > 0 ? BLOCK_GAP : 0) + tableHeaderH;

        const chunkRows: Array<{ st: StudentAnalyticsReportRow; index: number }> = [];
        while (idx < reportData.studentSummaries.length) {
          const rowH = getRowH(idx);
          if (chunkRows.length > 0 && used + rowH > budget) break;
          chunkRows.push({ st: reportData.studentSummaries[idx], index: idx });
          used += rowH;
          idx += 1;
        }
        current.studentChunk = {
          rows: chunkRows,
          isContinuation: startedStudents,
        };
        startedStudents = true;
        if (idx < reportData.studentSummaries.length) {
          pages.push(current);
          current = createBlankPage();
          used = 0;
        }
      }
    }

    // Pack 3-Signatory Footer using exact measured heights (anti-orphan rule)
    const gapBeforeSig = used > 0 ? BLOCK_GAP : 0;
    if (used + gapBeforeSig + sigNormalH <= budget || used === 0) {
      current.includeSignatures = true;
      pages.push(current);
    } else if (used + gapBeforeSig + sigCompactH <= budget) {
      current.includeSignatures = true;
      current.compactSignatures = true;
      pages.push(current);
    } else {
      const nextPage = createBlankPage();
      if (current.studentChunk && current.studentChunk.rows.length > 3) {
        const carryCount = Math.min(2, current.studentChunk.rows.length - 2);
        const carriedRows = current.studentChunk.rows.splice(-carryCount);
        nextPage.studentChunk = {
          rows: carriedRows,
          isContinuation: true,
        };
      }
      pages.push(current);
      nextPage.includeSignatures = true;
      pages.push(nextPage);
    }

    return pages;
  }, [paperSize, reportData, measuredHeights]);

  // Responsive paper sheet scaling (matches ExportAttendanceModal / ExportScoreModal)
  useEffect(() => {
    if (!isOpen) return;
    const recalcScale = () => {
      const wrap = previewWrapRef.current;
      if (!wrap) return;
      const paperPx = PAPER_CONFIG[paperSize].widthPx;
      const avail = wrap.clientWidth - 28;
      if (avail > 0 && avail < paperPx) {
        setSheetScale(Math.max(0.45, avail / paperPx));
      } else {
        setSheetScale(1);
      }
    };
    recalcScale();
    const ro = new ResizeObserver(recalcScale);
    if (previewWrapRef.current) ro.observe(previewWrapRef.current);
    window.addEventListener('resize', recalcScale);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recalcScale);
    };
  }, [isOpen, paperSize, confirmDownloadFormat]);

  if (!isOpen) return null;

  const handleToggleSettings = () => {
    setShowSettings((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => {
          settingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 50);
      }
      return next;
    });
  };

  const handleExecuteConfirmedDownload = async () => {
    if (!confirmDownloadFormat) return;
    setIsExporting(true);
    setExportError(null);
    try {
      if (confirmDownloadFormat === 'docx') {
        await exportAnalyticsReportToDocx(reportData);
      } else if (confirmDownloadFormat === 'pdf') {
        await exportAnalyticsReportToPdf(reportData);
      } else {
        await exportAnalyticsReportToExcel(reportData);
      }
      setConfirmDownloadFormat(null);
    } catch (err: any) {
      console.error('Analytics report export failed:', err);
      setExportError(err?.message || 'Failed to generate export file. Please try again.');
    } finally {
      setIsExporting(false);
    }
  };

  const currentPaper = PAPER_CONFIG[paperSize];

  const renderHeaderAndKpis = () => (
    <div className="space-y-2.5">
      <div className="flex flex-nowrap items-center justify-center gap-5 pb-1.5 mx-auto w-full max-w-3xl">
        <div className="flex-shrink-0 w-14 h-14 flex items-center justify-center">
          <img src={DEPED_LOGO_SRC} alt="DepEd Logo" className="w-14 h-14 object-contain select-none" />
        </div>
        <div className="text-center px-2 space-y-0.5 min-w-0 flex-shrink-0">
          <p className="text-[11px] uppercase tracking-wider text-slate-600">{division}</p>
          <p className="text-[11px] uppercase tracking-wider text-slate-600">{district}</p>
          <h4 className="text-[13px] font-bold uppercase tracking-wide text-slate-900 leading-tight">{schoolName}</h4>
          <p className="text-[10.5px] text-slate-500">{schoolAddress}</p>
        </div>
        <div className="flex-shrink-0 w-14 h-14 flex items-center justify-center">
          <img src={PNAHS_LOGO_SRC} alt="PNAHS Logo" className="w-14 h-14 object-contain select-none" />
        </div>
      </div>

      <div className="text-center pt-1 pb-2 border-b border-slate-800">
        <h2 className="text-[14px] font-bold uppercase tracking-wide text-slate-900">{reportTitle}</h2>
        <p className="text-[10.5px] font-bold uppercase text-slate-700 mt-0.5">
          {scopeLabel} &nbsp;|&nbsp; {reportData.periodLabel} &nbsp;|&nbsp; {schoolYearLabel} &nbsp;|&nbsp; DATE: {dateStr}
        </p>
      </div>

      <table className="w-full border-collapse border border-slate-800 text-[10.5px]">
        <tbody>
          <tr className="bg-slate-50 font-bold text-center">
            <td className="border border-slate-800 px-2 py-1">TOTAL LEARNERS: {reportData.summary.totalStudents}</td>
            <td className="border border-slate-800 px-2 py-1 text-rose-700 bg-rose-50/70">HIGH RISK: {reportData.summary.highRiskCount}</td>
            <td className="border border-slate-800 px-2 py-1 text-amber-700 bg-amber-50/70">MODERATE RISK: {reportData.summary.moderateRiskCount}</td>
            <td className="border border-slate-800 px-2 py-1 text-emerald-700 bg-emerald-50/70">LOW RISK: {reportData.summary.lowRiskCount}</td>
          </tr>
          <tr className="text-center">
            <td className="border border-slate-800 px-2 py-0.5">Avg Attendance: {fmtPct(reportData.summary.avgAttendanceRate)}</td>
            <td className="border border-slate-800 px-2 py-0.5">Avg Score: {fmtPct(reportData.summary.avgScoreRate)}</td>
            <td className="border border-slate-800 px-2 py-0.5 font-bold">Composite Rating: {fmtPct(reportData.summary.avgCompositeRating)}</td>
            <td className="border border-slate-800 px-2 py-0.5">Custom Remarks: {reportData.summary.customRemarksCount}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );

  const renderRiskHistory = () => (
    <div>
      <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-900 mb-1">
        I. RISK LEVEL HISTORY ({reportData.periodLabel.toUpperCase()})
      </h3>
      {reportData.riskHistoryPeriods.length === 0 ? (
        <p className="text-[10.5px] italic text-slate-500">No historical attendance or score records logged yet for this scope and period.</p>
      ) : scopeType === 'specific_student' ? (
        <table className="w-full border-collapse border border-slate-800 text-[10px]">
          <thead>
            <tr className="bg-slate-100 font-bold">
              <th className="border border-slate-800 px-2 py-0.5 text-left">PERIOD</th>
              <th className="border border-slate-800 px-2 py-0.5 text-right">AVG ATTENDANCE</th>
              <th className="border border-slate-800 px-2 py-0.5 text-right">AVG SCORE</th>
              <th className="border border-slate-800 px-2 py-0.5 text-right">COMPOSITE</th>
              <th className="border border-slate-800 px-2 py-0.5 text-center">RISK LEVEL</th>
            </tr>
          </thead>
          <tbody>
            {reportData.riskHistoryPeriods.map((p) => (
              <tr key={p.periodKey}>
                <td className="border border-slate-800 px-2 py-0.5">{p.label}</td>
                <td className="border border-slate-800 px-2 py-0.5 text-right tabular-nums">{fmtPct(p.avgAttendanceRate)}</td>
                <td className="border border-slate-800 px-2 py-0.5 text-right tabular-nums">{fmtPct(p.avgScoreRate)}</td>
                <td className="border border-slate-800 px-2 py-0.5 text-right font-bold tabular-nums">{fmtPct(p.avgCompositeRating)}</td>
                <td className={`border border-slate-800 px-2 py-0.5 text-center font-bold uppercase ${p.dominantRiskTier === 'High' ? 'text-rose-700' : p.dominantRiskTier === 'Moderate' ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {p.dominantRiskTier}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <table className="w-full border-collapse border border-slate-800 text-[10px]">
          <thead>
            <tr className="bg-slate-100 font-bold">
              <th className="border border-slate-800 px-2 py-0.5 text-left">PERIOD</th>
              <th className="border border-slate-800 px-2 py-0.5 text-right text-rose-700">HIGH</th>
              <th className="border border-slate-800 px-2 py-0.5 text-right text-amber-700">MODERATE</th>
              <th className="border border-slate-800 px-2 py-0.5 text-right text-emerald-700">LOW</th>
              <th className="border border-slate-800 px-2 py-0.5 text-right">AVG ATT.</th>
              <th className="border border-slate-800 px-2 py-0.5 text-right">AVG SCORE</th>
              <th className="border border-slate-800 px-2 py-0.5 text-right">COMPOSITE</th>
            </tr>
          </thead>
          <tbody>
            {reportData.riskHistoryPeriods.map((p) => (
              <tr key={p.periodKey}>
                <td className="border border-slate-800 px-2 py-0.5">{p.label}</td>
                <td className="border border-slate-800 px-2 py-0.5 text-right font-bold text-rose-700 tabular-nums">{p.highCount}</td>
                <td className="border border-slate-800 px-2 py-0.5 text-right font-bold text-amber-700 tabular-nums">{p.moderateCount}</td>
                <td className="border border-slate-800 px-2 py-0.5 text-right font-bold text-emerald-700 tabular-nums">{p.lowCount}</td>
                <td className="border border-slate-800 px-2 py-0.5 text-right tabular-nums">{fmtPct(p.avgAttendanceRate)}</td>
                <td className="border border-slate-800 px-2 py-0.5 text-right tabular-nums">{fmtPct(p.avgScoreRate)}</td>
                <td className="border border-slate-800 px-2 py-0.5 text-right font-bold tabular-nums">{fmtPct(p.avgCompositeRating)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );

  const renderNarrative = () => (
    <div>
      <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-900 mb-1">
        II. INTERVENTION REPORT — SUMMARY OF TUTOR ACTIONS CONDUCTED
      </h3>
      <div className="border border-slate-800 px-2.5 py-1.5 text-[10.5px] leading-snug whitespace-pre-wrap">
        {reportData.tutorInterventionNarrative || 'No custom tutor intervention narrative provided.'}
      </div>
    </div>
  );

  const renderStudentTableColGroup = () => (
    <colgroup>
      <col style={{ width: '4.5%' }} />
      <col style={{ width: '20.5%' }} />
      <col style={{ width: '12.5%' }} />
      <col style={{ width: '12.5%' }} />
      <col style={{ width: '8.5%' }} />
      <col style={{ width: '12%' }} />
      <col style={{ width: '29.5%' }} />
    </colgroup>
  );

  const renderStudentTableThead = (measureAttr?: boolean) => (
    <thead {...(measureAttr ? { 'data-measure': 'studentThead' } : {})}>
      <tr className="bg-slate-100 font-bold">
        <th className="border border-slate-800 px-1 py-0.5 text-center">#</th>
        <th className="border border-slate-800 px-1.5 py-0.5 text-left">STUDENT NAME</th>
        <th className="border border-slate-800 px-1 py-0.5 text-right">ATTENDANCE</th>
        <th className="border border-slate-800 px-1 py-0.5 text-right">SCORE</th>
        <th className="border border-slate-800 px-1 py-0.5 text-right">COMP.</th>
        <th className="border border-slate-800 px-1 py-0.5 text-center">RISK / HISTORY</th>
        <th className="border border-slate-800 px-1.5 py-0.5 text-left">REMARKS &amp; TUTOR INTERVENTION</th>
      </tr>
    </thead>
  );

  const renderStudentRow = (st: StudentAnalyticsReportRow, index: number, measureAttr?: boolean) => (
    <tr key={st.id} {...(measureAttr ? { 'data-measure-row': index } : {})}>
      <td className="border border-slate-800 px-1 py-0.5 text-center">{index + 1}</td>
      <td className="border border-slate-800 px-1.5 py-0.5 font-bold break-words">{st.name}</td>
      <td className="border border-slate-800 px-1 py-0.5 text-right tabular-nums whitespace-nowrap">
        {fmtPct(st.attendanceRate)} ({st.presentCount}/{st.totalAttendanceCount})
      </td>
      <td className="border border-slate-800 px-1 py-0.5 text-right tabular-nums whitespace-nowrap">
        {fmtPct(st.scoreAvg)} ({st.passedScoreCount}/{st.totalScoreCount})
      </td>
      <td className="border border-slate-800 px-1 py-0.5 text-right font-bold tabular-nums whitespace-nowrap">
        {fmtPct(st.compositeScore)}
      </td>
      <td className={`border border-slate-800 px-1 py-0.5 text-center font-bold uppercase ${st.riskTier === 'High' ? 'text-rose-700' : st.riskTier === 'Moderate' ? 'text-amber-700' : 'text-emerald-700'}`}>
        <div>{st.riskTier}</div>
        <div className="text-[8.5px] font-normal normal-case text-slate-600 leading-tight">{st.latestRiskTrajectory}</div>
      </td>
      <td className="border border-slate-800 px-1.5 py-0.5 leading-tight break-words">
        <div>{st.automatedRemark}</div>
        {st.customRemark && (
          <div className="font-semibold text-blue-900">Tutor Remark: {st.customRemark}</div>
        )}
      </td>
    </tr>
  );

  const renderSignaturesBlock = (compact = false) => (
    <div className={`${compact ? 'pt-2 space-y-2.5' : 'pt-3 space-y-3.5'} text-xs`}>
      <div className="flex justify-start">
        <div className="text-center w-60">
          <p className={`italic text-left ${compact ? 'mb-4' : 'mb-6'}`}>Prepared:</p>
          <div className="flex flex-col items-center w-full">
            <div className="w-full h-[1.5px] bg-slate-900 mb-1" />
            <span className="font-bold uppercase tracking-wide text-slate-900 text-center leading-tight break-words w-full text-[11px]">
              {tutorName || 'ARAL TUTOR'}
            </span>
            <p className="text-[10.5px] text-slate-600 mt-0.5 leading-tight">{tutorTitle}</p>
          </div>
        </div>
      </div>

      <div className={`flex justify-between items-start ${compact ? 'pt-1' : 'pt-1.5'}`}>
        <div className="text-center w-60">
          <p className={`italic text-left ${compact ? 'mb-4' : 'mb-6'}`}>Checked:</p>
          <div className="flex flex-col items-center w-full">
            <div className="w-full h-[1.5px] bg-slate-900 mb-1" />
            <span className="font-bold uppercase tracking-wide text-slate-900 text-center leading-tight break-words w-full text-[11px]">
              {checkedName}
            </span>
            <p className="text-[10.5px] text-slate-600 mt-0.5 leading-tight">{checkedTitle}</p>
          </div>
        </div>

        <div className="text-center w-60">
          <p className={`italic text-left ${compact ? 'mb-4' : 'mb-6'}`}>Noted:</p>
          <div className="flex flex-col items-center w-full">
            <div className="w-full h-[1.5px] bg-slate-900 mb-1" />
            <span className="font-bold uppercase tracking-wide text-slate-900 text-center leading-tight break-words w-full text-[11px]">
              {notedName}
            </span>
            <p className="text-[10.5px] text-slate-600 mt-0.5 leading-tight">{notedTitle}</p>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 p-2 sm:p-4 md:p-6 backdrop-blur-sm"
      style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}
    >
      <div className="relative w-full max-w-[96vw] 2xl:max-w-[1640px] h-[95vh] max-h-[95vh] rounded-3xl bg-white dark:bg-[#0A0A0A] shadow-2xl border border-slate-200 dark:border-[#1A1A1A] flex flex-col overflow-hidden">
        {/* Fixed Top Header (Matches ExportAttendanceModal & ExportScoreModal) */}
        {confirmDownloadFormat ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-200 dark:border-[#1A1A1A] px-5 py-2.5 sm:py-3 flex-shrink-0 bg-white dark:bg-[#0A0A0A] z-20 animate-fade-in">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 uppercase">
                Full Export Preview — {confirmDownloadFormat === 'docx' ? 'Word Document (.docx)' : confirmDownloadFormat === 'pdf' ? 'PDF Document (.pdf)' : 'Excel Spreadsheet (.xlsx)'}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDownloadFormat(null)}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Back to Edit
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-200 dark:border-[#1A1A1A] px-5 py-2.5 sm:py-3 flex-shrink-0 bg-white dark:bg-[#0A0A0A] z-20">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">EXPORT DATA ANALYTICS REPORT</h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleSettings}
                className="rounded-xl bg-[var(--brand)] px-3.5 py-1.5 text-[11px] font-bold tracking-wide text-white hover:bg-[var(--brand-dark)] transition shadow-xs cursor-pointer"
              >
                {showSettings ? 'Hide Template Details' : 'Edit Template Details'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Content Body */}
        <div ref={scrollBodyRef} className="flex-1 overflow-y-auto px-4 sm:px-5 py-2.5 space-y-2.5 scroll-smooth">
          {exportError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">
              {exportError}
            </div>
          )}

          {/* Collapsible Template Details Settings Form */}
          {!confirmDownloadFormat && showSettings && (
            <div ref={settingsRef} className="rounded-2xl border border-slate-200 dark:border-[#1A1A1A] bg-slate-50 dark:bg-[#0E0E0E] p-4 sm:p-5 space-y-6 text-xs shadow-xs">
              <div className="pb-1">
                <div className="mb-4">
                  <span className="font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider text-sm">HEADER</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider mb-1.5 text-[11px]">DIVISION</label>
                    <input type="text" value={division} onChange={(e) => setDivision(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161616] px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-xs" />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider mb-1.5 text-[11px]">DISTRICT</label>
                    <input type="text" value={district} onChange={(e) => setDistrict(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161616] px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-xs" />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider mb-1.5 text-[11px]">SCHOOL NAME</label>
                    <input type="text" value={schoolName} onChange={(e) => setSchoolName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161616] px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-xs" />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider mb-1.5 text-[11px]">SCHOOL ADDRESS</label>
                    <input type="text" value={schoolAddress} onChange={(e) => setSchoolAddress(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161616] px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-xs" />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider mb-1.5 text-[11px]">DOCUMENT TITLE</label>
                    <input type="text" value={reportTitle} onChange={(e) => setReportTitle(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161616] px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-xs" />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider mb-1.5 text-[11px]">SCHOOL YEAR &amp; SEMESTER</label>
                    <input type="text" value={schoolYearLabel} onChange={(e) => setSchoolYearLabel(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161616] px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-xs" />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider mb-1.5 text-[11px]">REPORT DATE / RANGE</label>
                    <input type="text" value={dateStr} onChange={(e) => setDateStr(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161616] px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-xs" />
                  </div>
                </div>
              </div>

              <div className="pt-5 border-t border-slate-200 dark:border-[#1A1A1A] pb-2">
                <div className="mb-4">
                  <span className="font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider text-sm">SIGNATURES</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider mb-1.5 text-[11px]">PREPARED BY (TUTOR NAME)</label>
                    <input type="text" value={tutorName} onChange={(e) => setTutorName(e.target.value)} placeholder="TUTOR FULL NAME" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161616] px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-xs" />
                    <input type="text" value={tutorTitle} onChange={(e) => setTutorTitle(e.target.value)} placeholder="ARAL Tutor" className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161616] px-3 py-1 font-normal text-slate-600 dark:text-slate-300 outline-none focus:border-[var(--brand)] text-[11px]" />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider mb-1.5 text-[11px]">CHECKED BY (HT / ASST. NAME)</label>
                    <input type="text" value={checkedName} onChange={(e) => setCheckedName(e.target.value)} placeholder="FIRSTNAME M.I. LASTNAME" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161616] px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-xs" />
                    <input type="text" value={checkedTitle} onChange={(e) => setCheckedTitle(e.target.value)} placeholder="HT/Asst. to the Principal" className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161616] px-3 py-1 font-normal text-slate-600 dark:text-slate-300 outline-none focus:border-[var(--brand)] text-[11px]" />
                  </div>
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider mb-1.5 text-[11px]">NOTED BY (PRINCIPAL NAME)</label>
                    <input type="text" value={notedName} onChange={(e) => setNotedName(e.target.value)} placeholder="FIRSTNAME M.I. LASTNAME" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161616] px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-xs" />
                    <input type="text" value={notedTitle} onChange={(e) => setNotedTitle(e.target.value)} placeholder="Principal I" className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161616] px-3 py-1 font-normal text-slate-600 dark:text-slate-300 outline-none focus:border-[var(--brand)] text-[11px]" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Two-Column Body: Left (Report Controls), Right (Exact Paper-Size Paginated Sheets) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {!confirmDownloadFormat && (
              <div className="lg:col-span-4 xl:col-span-3 2xl:col-span-3 space-y-2.5 lg:sticky lg:top-0">
                {/* Report Scope Selector */}
                <div className="rounded-2xl border border-slate-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] p-2.5 shadow-sm text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">REPORT SCOPE</span>
                    <span className="text-[9.5px] font-bold text-[var(--brand)] dark:text-blue-400">
                      {scopedStudents.length} {scopedStudents.length === 1 ? 'STUDENT' : 'STUDENTS'}
                    </span>
                  </div>
                  <div className="flex bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-slate-800 rounded-xl p-0.5 gap-1">
                    {(
                      [
                        { id: 'all_classes', label: 'All Classes' },
                        { id: 'specific_class', label: 'Class' },
                        { id: 'specific_student', label: 'Student' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setScopeType(opt.id)}
                        className={`flex-1 rounded-lg h-7 px-1.5 text-[10.5px] font-bold uppercase transition-all cursor-pointer whitespace-nowrap ${
                          scopeType === opt.id
                            ? 'bg-[var(--brand)] text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {scopeType === 'specific_class' && (
                    <select
                      value={selectedClassKey}
                      onChange={(e) => setSelectedClassKey(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141414] px-2.5 py-1.5 font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-[11px] cursor-pointer"
                    >
                      {classSections.length === 0 ? (
                        <option value="">No handled classes found</option>
                      ) : (
                        classSections.map((cls) => (
                          <option key={cls.key} value={cls.key}>
                            {cls.gradeLevel}{cls.section ? ` - ${cls.section}` : ''} ({cls.aralLevel.toUpperCase()} · {cls.subject}) — {cls.students.length}
                          </option>
                        ))
                      )}
                    </select>
                  )}

                  {scopeType === 'specific_student' && (
                    <select
                      value={selectedStudentId}
                      onChange={(e) => setSelectedStudentId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141414] px-2.5 py-1.5 font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-[11px] cursor-pointer"
                    >
                      {sortedAllStudents.length === 0 ? (
                        <option value="">No students found</option>
                      ) : (
                        sortedAllStudents.map((st) => (
                          <option key={st.id} value={String(st.id)}>
                            {formatStudentName(st)}{st.lrn ? ` (${st.lrn})` : ''}
                          </option>
                        ))
                      )}
                    </select>
                  )}
                </div>

                {/* Period Selector (Weekly / Monthly + Specific Week or Month Picker) */}
                <div className="rounded-2xl border border-slate-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] p-2.5 shadow-sm text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      SELECT PERIOD
                    </span>
                    <span className="text-[9.5px] font-bold text-[var(--brand)] dark:text-blue-400">
                      {availablePeriods.length} {granularity === 'monthly' ? (availablePeriods.length === 1 ? 'MONTH' : 'MONTHS') : (availablePeriods.length === 1 ? 'WEEK' : 'WEEKS')}
                    </span>
                  </div>
                  <div className="flex bg-slate-50 dark:bg-[#141414] border border-slate-200 dark:border-slate-800 rounded-xl p-0.5 gap-1">
                    {(['weekly', 'monthly'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => {
                          setGranularity(g);
                          setSelectedPeriodKey('all');
                        }}
                        className={`flex-1 rounded-lg h-7 px-2 text-[10.5px] font-bold uppercase transition-all cursor-pointer ${
                          granularity === g
                            ? 'bg-[var(--brand)] text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {g === 'weekly' ? 'Week' : 'Month'}
                      </button>
                    ))}
                  </div>
                  <select
                    value={selectedPeriodKey}
                    onChange={(e) => setSelectedPeriodKey(e.target.value)}
                    disabled={availablePeriods.length === 0}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141414] px-2.5 py-1.5 font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-[var(--brand)] text-[11px] cursor-pointer disabled:opacity-50"
                  >
                    <option value="all">
                      {granularity === 'monthly' ? 'All Recorded Months' : 'All Recorded Weeks'}
                    </option>
                    {availablePeriods.slice().reverse().map((p) => (
                      <option key={p.key} value={p.key}>
                        {granularity === 'monthly' ? p.label : `Week of ${p.label}`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Editable Tutor Interventions Conducted Narrative */}
                <div className="rounded-2xl border border-slate-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0A0A0A] p-2.5 shadow-sm text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      TUTOR INTERVENTIONS CONDUCTED
                    </span>
                    {hasManuallyEditedNarrative && (
                      <button
                        type="button"
                        onClick={() => {
                          setHasManuallyEditedNarrative(false);
                          setTutorNarrative(autoNarrative);
                        }}
                        className="text-[10px] font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                      >
                        Reset Auto
                      </button>
                    )}
                  </div>
                  <textarea
                    value={tutorNarrative}
                    onChange={(e) => {
                      setHasManuallyEditedNarrative(true);
                      setTutorNarrative(e.target.value);
                    }}
                    rows={5}
                    placeholder="Describe the interventions conducted (remedial drills, follow-up sessions, parent outreach, coaching)..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#141414] px-2.5 py-2 text-[11px] leading-relaxed text-slate-800 dark:text-slate-100 outline-none focus:border-[var(--brand)] focus:bg-white dark:focus:bg-[#161616] resize-y"
                  />
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-snug">
                    Combined Risk History &amp; Intervention Report for submission to Principal.
                  </p>
                </div>

                {/* Paper Size Selector (Identical to ExportAttendanceModal & ExportScoreModal) */}
                <div className="rounded-2xl border border-slate-200 dark:border-[#1A1A1A] bg-slate-50/80 dark:bg-[#0E0E0E] p-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Paper Size</span>
                    <span className="text-[10px] font-bold text-[var(--brand)] dark:text-blue-400">
                      {currentPaper.label}
                    </span>
                  </div>
                  <div className="flex bg-white dark:bg-[#141414] border border-slate-200 dark:border-slate-800 rounded-xl p-0.5 gap-1 shadow-2xs">
                    {(['letter', 'a4', 'folio'] as const).map((sizeKey) => (
                      <button
                        key={sizeKey}
                        type="button"
                        onClick={() => setPaperSize(sizeKey)}
                        title={PAPER_CONFIG[sizeKey].label}
                        className={`flex-1 rounded-lg h-7 py-1 px-1.5 text-[11px] font-bold uppercase transition-all cursor-pointer text-center whitespace-nowrap flex items-center justify-center ${
                          paperSize === sizeKey
                            ? 'bg-[var(--brand)] text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {sizeKey === 'letter' ? 'Short' : sizeKey === 'a4' ? 'A4' : 'Long'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Right Column: Exact Physical Paper-Size Paginated Sheets */}
            <div
              className={
                confirmDownloadFormat
                  ? 'col-span-12 flex flex-col items-center justify-center min-w-0 animate-fade-in'
                  : 'lg:col-span-8 xl:col-span-9 2xl:col-span-9 flex flex-col min-w-0'
              }
            >
              <div
                ref={previewWrapRef}
                className="rounded-2xl border border-slate-200 dark:border-[#1A1A1A] bg-slate-100/90 dark:bg-[#111111] p-3 sm:p-5 overflow-x-auto flex flex-col items-center gap-4 shadow-inner"
              >
                <div className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400 px-1">
                  <span>{currentPaper.label}</span>
                  <span>
                    {previewPages.length} {previewPages.length === 1 ? 'Page' : 'Pages'}
                  </span>
                </div>

                {previewPages.map((page, pageIdx) => (
                  <div
                    key={`preview-page-${paperSize}-${pageIdx}`}
                    style={{
                      width: `${Math.round(currentPaper.widthPx * sheetScale)}px`,
                      height: `${Math.round(currentPaper.heightPx * sheetScale)}px`,
                      position: 'relative',
                      flexShrink: 0,
                    }}
                  >
                    <div
                      data-print-container="true"
                      style={{
                        width: `${currentPaper.widthPx}px`,
                        height: `${currentPaper.heightPx}px`,
                        fontFamily: "'Times New Roman', Times, Georgia, serif",
                        colorScheme: 'light',
                        backgroundColor: '#ffffff',
                        color: '#0f172a',
                        ...(sheetScale < 1
                          ? { transform: `scale(${sheetScale})`, transformOrigin: 'top left' }
                          : {}),
                      }}
                      className="export-paper-sheet bg-white shadow-xl border border-slate-300 pt-8 pb-8 px-10 text-slate-900 font-serif flex flex-col justify-between overflow-hidden"
                    >
                      <div className="flex flex-col gap-3">
                        {page.includeHeaderAndKpis && renderHeaderAndKpis()}
                        {page.includeRiskHistory && renderRiskHistory()}
                        {page.includeNarrative && renderNarrative()}

                        {page.studentChunk && (
                          <div>
                            <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-900 mb-1">
                              III. STUDENT RISK LEVEL &amp; INTERVENTION SUMMARY{page.studentChunk.isContinuation ? ' (CONT.)' : ''}
                            </h3>
                            <table className="w-full table-fixed border-collapse border border-slate-800 text-[9.5px]">
                              {renderStudentTableColGroup()}
                              {renderStudentTableThead(false)}
                              <tbody>
                                {page.studentChunk.rows.map(({ st, index }) => renderStudentRow(st, index, false))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {page.includeSignatures && renderSignaturesBlock(Boolean(page.compactSignatures))}
                      </div>

                      {/* Physical Page Number Footer */}
                      <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[9.5px] text-slate-500">
                        <span>{reportTitle} — {scopeLabel}</span>
                        <span>Page {pageIdx + 1} of {previewPages.length}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Off-screen exact-width DOM measurer so pagination uses real rendered pixel heights */}
        <div
          ref={measureRef}
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: '-99999px',
            top: 0,
            width: `${currentPaper.widthPx}px`,
            fontFamily: "'Times New Roman', Times, Georgia, serif",
            visibility: 'hidden',
            pointerEvents: 'none',
          }}
          className="px-10 text-slate-900 font-serif"
        >
          <div data-measure="header">{renderHeaderAndKpis()}</div>
          <div data-measure="riskHistory">{renderRiskHistory()}</div>
          <div data-measure="narrative">{renderNarrative()}</div>
          <div data-measure="studentHeading">
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-900 mb-1">
              III. STUDENT RISK LEVEL &amp; INTERVENTION SUMMARY
            </h3>
          </div>
          <table className="w-full table-fixed border-collapse border border-slate-800 text-[9.5px]">
            {renderStudentTableColGroup()}
            {renderStudentTableThead(true)}
            <tbody>
              {reportData.studentSummaries.map((st, idx) => renderStudentRow(st, idx, true))}
            </tbody>
          </table>
          <div data-measure="sigNormal">{renderSignaturesBlock(false)}</div>
          <div data-measure="sigCompact">{renderSignaturesBlock(true)}</div>
          <div data-measure="footer" className="pt-2 border-t border-slate-200 flex items-center justify-between text-[9.5px] text-slate-500">
            <span>{reportTitle} — {scopeLabel}</span>
            <span>Page 1 of 1</span>
          </div>
        </div>

        {/* Fixed Solid Opaque Footer (Matches ExportAttendanceModal & ExportScoreModal) */}
        {confirmDownloadFormat ? (
          <div className="flex-shrink-0 bg-white dark:bg-[#0A0A0A] border-t border-slate-200 dark:border-[#1A1A1A] px-5 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 z-20 shadow-[0_-4px_20px_rgba(0,0,0,0.04)] animate-fade-in">
            <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-2">
              <span className="font-bold text-slate-900 dark:text-slate-100">{reportTitle}</span>
              <span>•</span>
              <span className="font-semibold text-[var(--brand)]">{reportData.periodLabel}</span>
              <span>•</span>
              <span>{scopedStudents.length} Student{scopedStudents.length !== 1 ? 's' : ''}</span>
              <span>•</span>
              <span className="uppercase font-semibold text-slate-700 dark:text-slate-300">
                {currentPaper.label} ({previewPages.length} {previewPages.length === 1 ? 'Page' : 'Pages'})
              </span>
            </div>
            <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setConfirmDownloadFormat(null)}
                className="w-full sm:w-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Back to Edit
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleExecuteConfirmedDownload}
                className="w-full sm:w-auto rounded-xl bg-[var(--brand)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--brand-dark)] transition shadow-sm disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-2"
              >
                {isExporting ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Generating {confirmDownloadFormat === 'docx' ? '.docx' : confirmDownloadFormat === 'pdf' ? '.pdf' : '.xlsx'}...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Confirm Download {confirmDownloadFormat === 'docx' ? 'Document (.docx)' : confirmDownloadFormat === 'pdf' ? 'PDF (.pdf)' : 'Excel (.xlsx)'}
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-shrink-0 bg-white dark:bg-[#0A0A0A] border-t border-slate-200 dark:border-[#1A1A1A] px-5 py-2.5 flex flex-col sm:flex-row items-center justify-end gap-2 z-20 shadow-[0_-4px_20px_rgba(0,0,0,0.04)]">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setConfirmDownloadFormat('docx')}
              disabled={isExporting || scopedStudents.length === 0}
              className="w-full sm:w-auto rounded-xl bg-[var(--brand)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--brand-dark)] transition shadow-xs disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              Download Document (.docx)
            </button>
            <button
              type="button"
              onClick={() => setConfirmDownloadFormat('pdf')}
              disabled={isExporting || scopedStudents.length === 0}
              className="w-full sm:w-auto rounded-xl bg-[var(--brand)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--brand-dark)] transition shadow-xs disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              Download PDF (.pdf)
            </button>
            <button
              type="button"
              onClick={() => setConfirmDownloadFormat('excel')}
              disabled={isExporting || scopedStudents.length === 0}
              className="w-full sm:w-auto rounded-xl bg-[var(--brand)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--brand-dark)] transition shadow-xs disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              Download Excel (.xlsx)
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default ExportAnalyticsReportModal;
