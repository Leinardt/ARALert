import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Download } from 'lucide-react';
import {
  StudentQrData,
  getStudentDisplayName,
  getStudentManualCode,
  generateStudentQrDataUrl,
  INSTRUCTION_GUIDES,
  PIN_HELPER_GUIDE,
  exportStudentQrToDocx,
  exportStudentQrToPdf,
  exportStudentQrToJpeg,
} from '../utils/studentQrExportService';
import aralertLogo from '../assets/ARALert_Logo_LIGHT.png';

export interface ExportStudentQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: StudentQrData | null;
}

export type QrPaperSize = 'letter' | 'a4' | 'folio';

export const QR_PAPER_CONFIG: Record<
  QrPaperSize,
  { width: string; minHeight: string; label: string; shortLabel: string; dimensions: string }
> = {
  letter: {
    width: '540px',
    minHeight: '700px',
    label: 'Short / Letter (8.5 × 11 in)',
    shortLabel: 'Short',
    dimensions: '8.5 × 11 in',
  },
  a4: {
    width: '540px',
    minHeight: '764px',
    label: 'A4 (210 × 297 mm)',
    shortLabel: 'A4',
    dimensions: '210 × 297 mm',
  },
  folio: {
    width: '540px',
    minHeight: '826px',
    label: 'Long / Folio (8.5 × 13 in)',
    shortLabel: 'Long',
    dimensions: '8.5 × 13 in',
  },
};

export const ExportStudentQrModal: React.FC<ExportStudentQrModalProps> = ({
  isOpen,
  onClose,
  student,
}) => {
  const [paperSize, setPaperSize] = useState<QrPaperSize>('a4');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isExportingFormat, setIsExportingFormat] = useState<'docx' | 'pdf' | 'jpeg' | null>(null);
  const previewWrapRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [sheetScale, setSheetScale] = useState<number>(1);
  const [sheetHeight, setSheetHeight] = useState<number>(764);

  useEffect(() => {
    if (!isOpen) return;
    const updateScale = () => {
      const wrapEl = previewWrapRef.current;
      const sheetEl = sheetRef.current;
      if (!wrapEl) return;
      const style = window.getComputedStyle(wrapEl);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const availW = Math.max(200, wrapEl.clientWidth - padX);
      const nextScale = availW < 540 ? availW / 540 : 1;
      setSheetScale(nextScale);
      if (sheetEl) {
        setSheetHeight(sheetEl.offsetHeight || parseInt(QR_PAPER_CONFIG[paperSize].minHeight, 10) || 764);
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    if (previewWrapRef.current) ro.observe(previewWrapRef.current);
    if (sheetRef.current) ro.observe(sheetRef.current);
    window.addEventListener('resize', updateScale);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateScale);
    };
  }, [isOpen, paperSize, qrDataUrl]);

  useEffect(() => {
    if (!student?.id) return;
    let isMounted = true;
    generateStudentQrDataUrl(student.id, 400)
      .then((url) => {
        if (isMounted) setQrDataUrl(url);
      })
      .catch((err) => {
        console.error('Failed to generate preview QR code:', err);
      });
    return () => {
      isMounted = false;
    };
  }, [student?.id]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !student) return null;

  const displayName = getStudentDisplayName(student);
  const manualCode = getStudentManualCode(student.id);

  const handleDownload = async (format: 'docx' | 'pdf' | 'jpeg') => {
    try {
      setIsExportingFormat(format);
      if (format === 'docx') {
        await exportStudentQrToDocx(student, paperSize);
      } else if (format === 'pdf') {
        await exportStudentQrToPdf(student, paperSize);
      } else if (format === 'jpeg') {
        await exportStudentQrToJpeg(student, paperSize);
      }
    } catch (err) {
      console.error(`Export to ${format} failed:`, err);
    } finally {
      setIsExportingFormat(null);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 p-2 sm:p-4 md:p-6 backdrop-blur-sm animate-fade-in"
      style={{ fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif" }}
    >
      <div className="relative w-full max-w-[96vw] 2xl:max-w-[1440px] h-[95vh] max-h-[95vh] rounded-3xl bg-white dark:bg-[#0A0A0A] shadow-2xl border border-slate-200 dark:border-[#1A1A1A] flex flex-col overflow-hidden">
        {/* Fixed Top Header (Clean title without icon or subtitle) */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-[#1A1A1A] px-4 sm:px-6 py-3 sm:py-3.5 flex-shrink-0 bg-white dark:bg-[#0A0A0A] z-20">
          <div className="min-w-0 flex-1">
            <h3 className="text-xs sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight whitespace-nowrap truncate">
              EXPORT STUDENT ATTENDANCE QR CODE
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto px-3.5 sm:px-6 py-3.5 sm:py-4 space-y-4 scroll-smooth">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column: Student Details & Paper Size Selection */}
            <div className="lg:col-span-4 xl:col-span-4 space-y-3.5 lg:sticky lg:top-0">
              {/* Card 1: Student Information Details */}
              <div className="rounded-2xl border border-slate-200 dark:border-[#1A1A1A] bg-white dark:bg-[#0E0E0E] p-4 space-y-3 shadow-xs text-xs">
                <div className="border-b border-slate-100 dark:border-slate-800/80 pb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    STUDENT DETAILS
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                      STUDENT NAME
                    </label>
                    <p className="font-bold text-slate-900 dark:text-slate-100 text-sm mt-0.5">
                      {displayName}
                    </p>
                  </div>

                  {student.lrn && (
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                        LEARNER REFERENCE NUMBER (LRN)
                      </label>
                      <p className="font-semibold text-slate-700 dark:text-slate-300 text-xs mt-0.5 font-mono">
                        {student.lrn}
                      </p>
                    </div>
                  )}

                  {student.gradeLevel && (
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                        GRADE & SECTION
                      </label>
                      <p className="font-semibold text-slate-700 dark:text-slate-300 text-xs mt-0.5">
                        {student.gradeLevel} {student.section ? `• ${student.section}` : ''}
                      </p>
                    </div>
                  )}

                  {student.assignedTutorName && (
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                        ASSIGNED TUTOR
                      </label>
                      <p className="font-semibold text-slate-700 dark:text-slate-300 text-xs mt-0.5">
                        {student.assignedTutorName}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Card 2: Paper Size Selection */}
              <div className="rounded-2xl border border-slate-200 dark:border-[#1A1A1A] bg-slate-50/80 dark:bg-[#0E0E0E] p-3.5 space-y-2 text-xs shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    PAPER SIZE
                  </span>
                  <span className="text-[10.5px] font-bold text-[var(--brand)] dark:text-blue-400">
                    {QR_PAPER_CONFIG[paperSize].label}
                  </span>
                </div>

                <div className="flex bg-white dark:bg-[#141414] border border-slate-200 dark:border-slate-800 rounded-xl p-0.5 gap-1 shadow-2xs">
                  {(['letter', 'a4', 'folio'] as const).map((sizeKey) => (
                    <button
                      key={sizeKey}
                      type="button"
                      onClick={() => setPaperSize(sizeKey)}
                      title={QR_PAPER_CONFIG[sizeKey].label}
                      className={`flex-1 rounded-lg h-7 py-1 px-1.5 text-[11px] font-bold uppercase transition-all cursor-pointer text-center whitespace-nowrap flex items-center justify-center ${
                        paperSize === sizeKey
                          ? 'bg-[var(--brand)] text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {QR_PAPER_CONFIG[sizeKey].shortLabel}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Column: Physical Paper Sheet Preview (Accurate to printed output) */}
            <div className="lg:col-span-8 xl:col-span-8 flex flex-col min-w-0">
              <div
                ref={previewWrapRef}
                className="rounded-2xl border border-slate-200 dark:border-[#1A1A1A] bg-slate-100/90 dark:bg-[#111111] p-3 sm:p-6 overflow-x-auto flex flex-col items-center shadow-inner sm:min-h-[640px]"
              >
                <div
                  style={
                    sheetScale < 1
                      ? {
                          width: `${Math.round(540 * sheetScale)}px`,
                          height: `${Math.round(sheetHeight * sheetScale)}px`,
                          position: 'relative',
                        }
                      : undefined
                  }
                >
                  {/* Physical Sheet Card with Clean Flow Matching Print Output */}
                  <div
                    ref={sheetRef}
                    style={{
                      width: QR_PAPER_CONFIG[paperSize].width,
                      minHeight: QR_PAPER_CONFIG[paperSize].minHeight,
                      fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif",
                      colorScheme: 'light',
                      backgroundColor: '#FFFFFF',
                      color: '#000000',
                      ...(sheetScale < 1
                        ? {
                            transform: `scale(${sheetScale})`,
                            transformOrigin: 'top left',
                          }
                        : {}),
                    }}
                    className="export-paper-sheet bg-white text-black shadow-lg border border-slate-300 rounded-none p-6 sm:p-8 select-none flex flex-col transition-all duration-200"
                  >
                  {/* Top Header with Blue ARALert Book Logo */}
                  <div className="text-center">
                    <div className="inline-flex items-center justify-center gap-2">
                      <img
                        src={aralertLogo}
                        alt="ARALert Logo"
                        className="w-7 h-7 object-contain shrink-0"
                      />
                      <h1 className="text-2xl font-bold tracking-tight" style={{ color: '#0052B7' }}>
                        ARALert
                      </h1>
                    </div>
                    <p className="text-xs font-semibold text-gray-800 mt-1" style={{ color: '#1F2937' }}>
                      Palanas National Agriculture High School • ARAL Program
                    </p>
                    <div className="w-full h-[1.5px] bg-slate-200 mt-3 mb-5" style={{ backgroundColor: '#E2E8F0' }} />
                  </div>

                  {/* QR Code Presentation */}
                  <div className="flex flex-col items-center justify-center">
                    <div className="p-2 border border-black rounded-none bg-white" style={{ borderColor: '#000000', backgroundColor: '#FFFFFF' }}>
                      {qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt="Student QR Code"
                          className="w-48 h-48 object-contain block"
                        />
                      ) : (
                        <div className="w-48 h-48 flex items-center justify-center bg-gray-50 text-gray-400 text-xs" style={{ color: '#9CA3AF', backgroundColor: '#F9FAFB' }}>
                          Generating QR...
                        </div>
                      )}
                    </div>

                    {/* Student Name */}
                    <h2 className="text-lg font-bold uppercase tracking-tight text-black mt-3.5 text-center" style={{ color: '#000000' }}>
                      {displayName}
                    </h2>

                    {/* Unique Student PIN (6-Digit Code) Highlighted in Red */}
                    <div className="mt-2.5 flex flex-col items-center">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-black" style={{ color: '#111111' }}>
                        UNIQUE STUDENT PIN (6-DIGIT CODE):
                      </span>
                      <div className="mt-1 px-4 py-1 border-2 rounded-none" style={{ borderColor: '#DC2626', backgroundColor: '#FEF2F2' }}>
                        <span className="font-mono text-xl font-extrabold tracking-widest" style={{ color: '#DC2626' }}>
                          {manualCode}
                        </span>
                      </div>
                      <p className="text-[10.5px] font-bold mt-1.5 text-center max-w-[340px] leading-snug" style={{ color: '#111111' }}>
                        {PIN_HELPER_GUIDE.mb}
                      </p>
                      <p className="text-[9.5px] mt-0.5 text-center max-w-[340px] leading-snug" style={{ color: '#4B5563' }}>
                        {PIN_HELPER_GUIDE.en}
                      </p>
                    </div>
                  </div>

                  {/* Divider line before instructions */}
                  <div className="w-full h-[1.5px] bg-slate-200 mt-5 mb-4" style={{ backgroundColor: '#E2E8F0' }} />

                  {/* Instructions & Guidelines (Bold Minasbate Primary, Smaller English Below) */}
                  <div>
                    <div className="mb-2.5 leading-tight">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-black" style={{ color: '#000000' }}>
                        PAAGI
                      </h3>
                      <p className="text-[9.5px] font-medium" style={{ color: '#4B5563' }}>
                        Instructions &amp; Guidelines
                      </p>
                    </div>
                    <div className="space-y-2 text-[10.5px] leading-relaxed">
                      {INSTRUCTION_GUIDES.map((guide, idx) => (
                        <div key={idx} className="space-y-0.5">
                          <p className="font-bold text-black" style={{ color: '#000000' }}>{guide.mb}</p>
                          <p className="text-[9.5px] pl-3" style={{ color: '#4B5563' }}>{guide.en}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Bottom Footer (Without LRN) */}
        <div className="flex-shrink-0 bg-white dark:bg-[#0A0A0A] border-t border-slate-200 dark:border-[#1A1A1A] px-4 sm:px-5 py-2.5 sm:py-3 flex flex-col sm:flex-row items-center justify-between gap-2 sm:gap-3 z-20 shadow-[0_-4px_20px_rgba(0,0,0,0.04)]">
          <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-center sm:justify-start gap-1.5 sm:gap-2">
            <span className="font-bold text-slate-900 dark:text-slate-100">{displayName}</span>
            <span>•</span>
            <span className="uppercase font-semibold text-slate-700 dark:text-slate-300">
              {QR_PAPER_CONFIG[paperSize].label}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-1.5 sm:gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              disabled={isExportingFormat !== null}
              onClick={onClose}
              className="w-full sm:w-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-1.5 sm:py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={isExportingFormat !== null}
              onClick={() => handleDownload('docx')}
              className="w-full sm:w-auto rounded-xl bg-[var(--brand)] px-4 py-1.5 sm:py-2 text-xs font-bold text-white hover:bg-[var(--brand-dark)] transition shadow-xs disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              {isExportingFormat === 'docx' ? (
                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 text-white" />
              )}
              <span>Download Document (.docx)</span>
            </button>

            <button
              type="button"
              disabled={isExportingFormat !== null}
              onClick={() => handleDownload('pdf')}
              className="w-full sm:w-auto rounded-xl bg-[var(--brand)] px-4 py-1.5 sm:py-2 text-xs font-bold text-white hover:bg-[var(--brand-dark)] transition shadow-xs disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              {isExportingFormat === 'pdf' ? (
                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 text-white" />
              )}
              <span>Download PDF (.pdf)</span>
            </button>

            <button
              type="button"
              disabled={isExportingFormat !== null}
              onClick={() => handleDownload('jpeg')}
              className="w-full sm:w-auto rounded-xl bg-[var(--brand)] px-4 py-1.5 sm:py-2 text-xs font-bold text-white hover:bg-[var(--brand-dark)] transition shadow-xs disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              {isExportingFormat === 'jpeg' ? (
                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 text-white" />
              )}
              <span>Download JPEG (.jpeg)</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ExportStudentQrModal;
