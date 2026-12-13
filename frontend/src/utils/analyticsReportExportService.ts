import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import {
  Document,
  Packer,
  Paragraph,
  Table,
  TableRow,
  TableCell,
  TextRun,
  ImageRun,
  AlignmentType,
  WidthType,
  BorderStyle,
  VerticalAlign,
  PageOrientation,
} from 'docx';
import { DEPED_LOGO_BASE64, PNAHS_LOGO_BASE64 } from '../assets/template_logos/logosBase64';
import {
  buildAnalyticsReportFilename,
  type AnalyticsReportData,
} from './analyticsReportBuilder';

function base64ToUint8Array(base64Str: string): Uint8Array {
  const clean = base64Str.replace(/^data:image\/\w+;base64,/, '');
  const binaryString = atob(clean);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

const triggerBlobDownload = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const fmtPct = (v: number): string => `${(Number.isFinite(v) ? v : 0).toFixed(2)}%`;

const tableBorderThin = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: '1E293B',
};

const cellBordersAll = {
  top: tableBorderThin,
  bottom: tableBorderThin,
  left: tableBorderThin,
  right: tableBorderThin,
};

const invisibleBorder = {
  style: BorderStyle.NONE,
  size: 0,
  color: 'FFFFFF',
};

const cellBordersNone = {
  top: invisibleBorder,
  bottom: invisibleBorder,
  left: invisibleBorder,
  right: invisibleBorder,
};

const makeDocxCell = (
  text: string,
  widthDxa: number,
  options: {
    bold?: boolean;
    size?: number;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    fill?: string;
    color?: string;
  } = {}
): TableCell =>
  new TableCell({
    width: { size: widthDxa, type: WidthType.DXA },
    borders: cellBordersAll,
    verticalAlign: VerticalAlign.CENTER,
    shading: options.fill ? { fill: options.fill } : undefined,
    margins: { top: 45, bottom: 45, left: 70, right: 70 },
    children: [
      new Paragraph({
        alignment: options.align || AlignmentType.LEFT,
        spacing: { before: 0, after: 0, line: 215 },
        children: [
          new TextRun({
            text,
            font: 'Times New Roman',
            size: options.size ?? 16,
            bold: Boolean(options.bold),
            color: options.color ?? '0F172A',
          }),
        ],
      }),
    ],
  });

const makeSectionHeading = (title: string): Paragraph =>
  new Paragraph({
    spacing: { before: 150, after: 65 },
    children: [
      new TextRun({
        text: title.toUpperCase(),
        font: 'Times New Roman',
        size: 19,
        bold: true,
        color: '0F172A',
      }),
    ],
  });

// ═══════════════════════════════════════════════════════════════════════════
// 1. WORD (.DOCX) EXPORTER
// ═══════════════════════════════════════════════════════════════════════════
export const exportAnalyticsReportToDocx = async (data: AnalyticsReportData): Promise<void> => {
  const paper = data.paperSize || 'letter';
  let pageWidth = 12240; // 8.5 in
  let pageHeight = 15840; // 11 in
  if (paper === 'a4') {
    pageWidth = 11906;
    pageHeight = 16838;
  } else if (paper === 'folio') {
    pageWidth = 12240;
    pageHeight = 18720;
  }

  const marginX = 620;
  const availWidth = pageWidth - marginX * 2;

  let depedBytes: Uint8Array | null = null;
  let pnahsBytes: Uint8Array | null = null;
  try {
    depedBytes = base64ToUint8Array(DEPED_LOGO_BASE64);
  } catch {
    // ignore
  }
  try {
    pnahsBytes = base64ToUint8Array(PNAHS_LOGO_BASE64);
  } catch {
    // ignore
  }

  const logoColW = 1150;
  const centerColW = availWidth - logoColW * 2;

  const headerTable = new Table({
    alignment: AlignmentType.CENTER,
    width: { size: availWidth, type: WidthType.DXA },
    columnWidths: [logoColW, centerColW, logoColW],
    borders: cellBordersNone,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: logoColW, type: WidthType.DXA },
            borders: cellBordersNone,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              depedBytes
                ? new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    children: [
                      new ImageRun({
                        type: 'png',
                        data: depedBytes,
                        transformation: { width: 40, height: 40 },
                      }),
                    ],
                  })
                : new Paragraph({ children: [] }),
            ],
          }),
          new TableCell({
            width: { size: centerColW, type: WidthType.DXA },
            borders: cellBordersNone,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 10 },
                children: [new TextRun({ text: data.division.toUpperCase(), font: 'Times New Roman', size: 17, color: '475569' })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 10 },
                children: [new TextRun({ text: data.district.toUpperCase(), font: 'Times New Roman', size: 17, color: '475569' })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 10 },
                children: [new TextRun({ text: data.schoolName.toUpperCase(), font: 'Times New Roman', size: 21, bold: true, color: '0F172A' })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 0 },
                children: [new TextRun({ text: data.schoolAddress, font: 'Times New Roman', size: 15, color: '64748B' })],
              }),
            ],
          }),
          new TableCell({
            width: { size: logoColW, type: WidthType.DXA },
            borders: cellBordersNone,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              pnahsBytes
                ? new Paragraph({
                    alignment: AlignmentType.LEFT,
                    children: [
                      new ImageRun({
                        type: 'png',
                        data: pnahsBytes,
                        transformation: { width: 40, height: 40 },
                      }),
                    ],
                  })
                : new Paragraph({ children: [] }),
            ],
          }),
        ],
      }),
    ],
  });

  const children: Array<Paragraph | Table> = [
    headerTable,
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 25 },
      children: [
        new TextRun({
          text: data.reportTitle.toUpperCase(),
          font: 'Times New Roman',
          size: 22,
          bold: true,
          color: '0F172A',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 60 },
      children: [
        new TextRun({
          text: `${data.scopeLabel}  |  ${data.periodLabel}  |  ${data.schoolYearLabel}  |  DATE: ${data.dateStr}`,
          font: 'Times New Roman',
          size: 16,
          bold: true,
          color: '334155',
        }),
      ],
    }),
  ];

  // Executive Summary KPI Table
  const kpiColW = Math.floor(availWidth / 4);
  const kpiLastW = availWidth - kpiColW * 3;
  children.push(
    new Table({
      alignment: AlignmentType.CENTER,
      width: { size: availWidth, type: WidthType.DXA },
      columnWidths: [kpiColW, kpiColW, kpiColW, kpiLastW],
      rows: [
        new TableRow({
          children: [
            makeDocxCell(`TOTAL LEARNERS: ${data.summary.totalStudents}`, kpiColW, { bold: true, align: AlignmentType.CENTER, fill: 'F1F5F9', size: 15 }),
            makeDocxCell(`HIGH RISK: ${data.summary.highRiskCount}`, kpiColW, { bold: true, align: AlignmentType.CENTER, fill: 'FEF2F2', color: 'B91C1C', size: 15 }),
            makeDocxCell(`MODERATE RISK: ${data.summary.moderateRiskCount}`, kpiColW, { bold: true, align: AlignmentType.CENTER, fill: 'FFFBEB', color: 'B45309', size: 15 }),
            makeDocxCell(`LOW RISK: ${data.summary.lowRiskCount}`, kpiLastW, { bold: true, align: AlignmentType.CENTER, fill: 'ECFDF5', color: '047857', size: 15 }),
          ],
        }),
        new TableRow({
          children: [
            makeDocxCell(`AVG ATTENDANCE: ${fmtPct(data.summary.avgAttendanceRate)}`, kpiColW, { align: AlignmentType.CENTER, size: 15 }),
            makeDocxCell(`AVG SCORE: ${fmtPct(data.summary.avgScoreRate)}`, kpiColW, { align: AlignmentType.CENTER, size: 15 }),
            makeDocxCell(`COMPOSITE: ${fmtPct(data.summary.avgCompositeRating)}`, kpiColW, { bold: true, align: AlignmentType.CENTER, size: 15 }),
            makeDocxCell(`CUSTOM REMARKS: ${data.summary.customRemarksCount}`, kpiLastW, { align: AlignmentType.CENTER, size: 15 }),
          ],
        }),
      ],
    })
  );

  // I. RISK LEVEL HISTORY
  children.push(
    makeSectionHeading(`I. Risk Level History (${data.periodLabel})`)
  );

  const isSingle = data.scopeType === 'specific_student';
  if (data.riskHistoryPeriods.length === 0) {
    children.push(
      new Paragraph({
        spacing: { before: 30, after: 80 },
        children: [new TextRun({ text: 'No historical attendance or score records logged yet for this scope and period.', font: 'Times New Roman', size: 16, italics: true, color: '64748B' })],
      })
    );
  } else if (isSingle) {
    const cols = [
      Math.floor(availWidth * 0.30),
      Math.floor(availWidth * 0.17),
      Math.floor(availWidth * 0.17),
      Math.floor(availWidth * 0.18),
      availWidth - Math.floor(availWidth * 0.30) - Math.floor(availWidth * 0.17) * 2 - Math.floor(availWidth * 0.18),
    ];
    children.push(
      new Table({
        alignment: AlignmentType.CENTER,
        width: { size: availWidth, type: WidthType.DXA },
        columnWidths: cols,
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              makeDocxCell('PERIOD', cols[0], { bold: true, fill: 'F1F5F9', size: 15 }),
              makeDocxCell('AVG ATTENDANCE', cols[1], { bold: true, align: AlignmentType.RIGHT, fill: 'F1F5F9', size: 15 }),
              makeDocxCell('AVG SCORE', cols[2], { bold: true, align: AlignmentType.RIGHT, fill: 'F1F5F9', size: 15 }),
              makeDocxCell('COMPOSITE', cols[3], { bold: true, align: AlignmentType.RIGHT, fill: 'F1F5F9', size: 15 }),
              makeDocxCell('RISK LEVEL', cols[4], { bold: true, align: AlignmentType.CENTER, fill: 'F1F5F9', size: 15 }),
            ],
          }),
          ...data.riskHistoryPeriods.map(
            (p) =>
              new TableRow({
                children: [
                  makeDocxCell(p.label, cols[0], { size: 15 }),
                  makeDocxCell(fmtPct(p.avgAttendanceRate), cols[1], { align: AlignmentType.RIGHT, size: 15 }),
                  makeDocxCell(fmtPct(p.avgScoreRate), cols[2], { align: AlignmentType.RIGHT, size: 15 }),
                  makeDocxCell(fmtPct(p.avgCompositeRating), cols[3], { bold: true, align: AlignmentType.RIGHT, size: 15 }),
                  makeDocxCell(p.dominantRiskTier.toUpperCase(), cols[4], {
                    bold: true,
                    align: AlignmentType.CENTER,
                    size: 15,
                    color: p.dominantRiskTier === 'High' ? 'B91C1C' : p.dominantRiskTier === 'Moderate' ? 'B45309' : '047857',
                  }),
                ],
              })
          ),
        ],
      })
    );
  } else {
    const cols = [
      Math.floor(availWidth * 0.25),
      Math.floor(availWidth * 0.10),
      Math.floor(availWidth * 0.11),
      Math.floor(availWidth * 0.10),
      Math.floor(availWidth * 0.15),
      Math.floor(availWidth * 0.14),
      availWidth -
        Math.floor(availWidth * 0.25) -
        Math.floor(availWidth * 0.10) * 2 -
        Math.floor(availWidth * 0.11) -
        Math.floor(availWidth * 0.15) -
        Math.floor(availWidth * 0.14),
    ];
    children.push(
      new Table({
        alignment: AlignmentType.CENTER,
        width: { size: availWidth, type: WidthType.DXA },
        columnWidths: cols,
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              makeDocxCell('PERIOD', cols[0], { bold: true, fill: 'F1F5F9', size: 15 }),
              makeDocxCell('HIGH', cols[1], { bold: true, align: AlignmentType.RIGHT, fill: 'FEF2F2', color: 'B91C1C', size: 15 }),
              makeDocxCell('MODERATE', cols[2], { bold: true, align: AlignmentType.RIGHT, fill: 'FFFBEB', color: 'B45309', size: 15 }),
              makeDocxCell('LOW', cols[3], { bold: true, align: AlignmentType.RIGHT, fill: 'ECFDF5', color: '047857', size: 15 }),
              makeDocxCell('AVG ATT.', cols[4], { bold: true, align: AlignmentType.RIGHT, fill: 'F1F5F9', size: 15 }),
              makeDocxCell('AVG SCORE', cols[5], { bold: true, align: AlignmentType.RIGHT, fill: 'F1F5F9', size: 15 }),
              makeDocxCell('COMPOSITE', cols[6], { bold: true, align: AlignmentType.RIGHT, fill: 'F1F5F9', size: 15 }),
            ],
          }),
          ...data.riskHistoryPeriods.map(
            (p) =>
              new TableRow({
                children: [
                  makeDocxCell(p.label, cols[0], { size: 15 }),
                  makeDocxCell(String(p.highCount), cols[1], { align: AlignmentType.RIGHT, size: 15, color: 'B91C1C', bold: p.highCount > 0 }),
                  makeDocxCell(String(p.moderateCount), cols[2], { align: AlignmentType.RIGHT, size: 15, color: 'B45309', bold: p.moderateCount > 0 }),
                  makeDocxCell(String(p.lowCount), cols[3], { align: AlignmentType.RIGHT, size: 15, color: '047857', bold: p.lowCount > 0 }),
                  makeDocxCell(fmtPct(p.avgAttendanceRate), cols[4], { align: AlignmentType.RIGHT, size: 15 }),
                  makeDocxCell(fmtPct(p.avgScoreRate), cols[5], { align: AlignmentType.RIGHT, size: 15 }),
                  makeDocxCell(fmtPct(p.avgCompositeRating), cols[6], { bold: true, align: AlignmentType.RIGHT, size: 15 }),
                ],
              })
          ),
        ],
      })
    );
  }

  // II. TUTOR INTERVENTIONS CONDUCTED
  children.push(makeSectionHeading('II. Intervention Report — Summary of Tutor Actions Conducted'));
  children.push(
    new Table({
      alignment: AlignmentType.CENTER,
      width: { size: availWidth, type: WidthType.DXA },
      columnWidths: [availWidth],
      rows: [
        new TableRow({
          children: [
            makeDocxCell(
              data.tutorInterventionNarrative || 'No custom tutor intervention narrative provided.',
              availWidth,
              { size: 16 }
            ),
          ],
        }),
      ],
    })
  );

  // III. UNIFIED STUDENT RISK LEVEL & INTERVENTION SUMMARY
  children.push(makeSectionHeading('III. Student Risk Level & Intervention Summary'));
  const sCols = [
    Math.floor(availWidth * 0.045),
    Math.floor(availWidth * 0.205),
    Math.floor(availWidth * 0.105),
    Math.floor(availWidth * 0.105),
    Math.floor(availWidth * 0.09),
    Math.floor(availWidth * 0.12),
    availWidth -
      Math.floor(availWidth * 0.045) -
      Math.floor(availWidth * 0.205) -
      Math.floor(availWidth * 0.105) * 2 -
      Math.floor(availWidth * 0.09) -
      Math.floor(availWidth * 0.12),
  ];

  children.push(
    new Table({
      alignment: AlignmentType.CENTER,
      width: { size: availWidth, type: WidthType.DXA },
      columnWidths: sCols,
      rows: [
        new TableRow({
          tableHeader: true,
          children: [
            makeDocxCell('#', sCols[0], { bold: true, align: AlignmentType.CENTER, fill: 'F1F5F9', size: 14 }),
            makeDocxCell('STUDENT NAME', sCols[1], { bold: true, fill: 'F1F5F9', size: 14 }),
            makeDocxCell('ATTENDANCE', sCols[2], { bold: true, align: AlignmentType.RIGHT, fill: 'F1F5F9', size: 14 }),
            makeDocxCell('SCORE', sCols[3], { bold: true, align: AlignmentType.RIGHT, fill: 'F1F5F9', size: 14 }),
            makeDocxCell('COMP.', sCols[4], { bold: true, align: AlignmentType.RIGHT, fill: 'F1F5F9', size: 14 }),
            makeDocxCell('RISK / HISTORY', sCols[5], { bold: true, align: AlignmentType.CENTER, fill: 'F1F5F9', size: 14 }),
            makeDocxCell('REMARKS & TUTOR INTERVENTION', sCols[6], { bold: true, fill: 'F1F5F9', size: 14 }),
          ],
        }),
        ...data.studentSummaries.map((st, idx) => {
          const remarkParts = [st.automatedRemark];
          if (st.customRemark) remarkParts.push(`Tutor Remark: ${st.customRemark}`);
          return new TableRow({
            children: [
              makeDocxCell(String(idx + 1), sCols[0], { align: AlignmentType.CENTER, size: 14 }),
              makeDocxCell(st.name, sCols[1], { bold: true, size: 14 }),
              makeDocxCell(`${fmtPct(st.attendanceRate)} (${st.presentCount}/${st.totalAttendanceCount})`, sCols[2], { align: AlignmentType.RIGHT, size: 14 }),
              makeDocxCell(`${fmtPct(st.scoreAvg)} (${st.passedScoreCount}/${st.totalScoreCount})`, sCols[3], { align: AlignmentType.RIGHT, size: 14 }),
              makeDocxCell(fmtPct(st.compositeScore), sCols[4], { bold: true, align: AlignmentType.RIGHT, size: 14 }),
              makeDocxCell(`${st.riskTier.toUpperCase()} (${st.latestRiskTrajectory})`, sCols[5], {
                bold: true,
                align: AlignmentType.CENTER,
                size: 13,
                color: st.riskTier === 'High' ? 'B91C1C' : st.riskTier === 'Moderate' ? 'B45309' : '047857',
              }),
              makeDocxCell(remarkParts.join(' | '), sCols[6], { size: 13 }),
            ],
          });
        }),
      ],
    })
  );

  // Official 3-Signatory Block (compact vertical spacing so signatures stay on the final data page whenever room permits)
  const halfW = Math.floor(availWidth / 2);
  children.push(
    new Paragraph({ spacing: { before: 140, after: 20 }, children: [] }),
    new Table({
      alignment: AlignmentType.CENTER,
      width: { size: availWidth, type: WidthType.DXA },
      columnWidths: [halfW, availWidth - halfW],
      borders: cellBordersNone,
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: halfW, type: WidthType.DXA },
              borders: cellBordersNone,
              children: [
                new Paragraph({
                  spacing: { before: 0, after: 200 },
                  keepNext: true,
                  children: [new TextRun({ text: 'Prepared:', font: 'Times New Roman', size: 17, italics: true })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 15 },
                  keepNext: true,
                  children: [
                    new TextRun({
                      text: (data.tutorName || '______________________________').toUpperCase(),
                      font: 'Times New Roman',
                      size: 18,
                      bold: true,
                      underline: {},
                    }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 0 },
                  keepNext: true,
                  children: [new TextRun({ text: data.tutorTitle || 'ARAL Tutor', font: 'Times New Roman', size: 16, color: '475569' })],
                }),
              ],
            }),
            new TableCell({
              width: { size: availWidth - halfW, type: WidthType.DXA },
              borders: cellBordersNone,
              children: [new Paragraph({ children: [] })],
            }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: halfW, type: WidthType.DXA },
              borders: cellBordersNone,
              margins: { top: 150, bottom: 0, left: 0, right: 120 },
              children: [
                new Paragraph({
                  spacing: { before: 0, after: 200 },
                  keepNext: true,
                  children: [new TextRun({ text: 'Checked:', font: 'Times New Roman', size: 17, italics: true })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 15 },
                  keepNext: true,
                  children: [
                    new TextRun({
                      text: (data.checkedName || '______________________________').toUpperCase(),
                      font: 'Times New Roman',
                      size: 18,
                      bold: true,
                      underline: {},
                    }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 0 },
                  children: [new TextRun({ text: data.checkedTitle || 'HT/Asst. to the Principal', font: 'Times New Roman', size: 16, color: '475569' })],
                }),
              ],
            }),
            new TableCell({
              width: { size: availWidth - halfW, type: WidthType.DXA },
              borders: cellBordersNone,
              margins: { top: 150, bottom: 0, left: 120, right: 0 },
              children: [
                new Paragraph({
                  spacing: { before: 0, after: 200 },
                  keepNext: true,
                  children: [new TextRun({ text: 'Noted:', font: 'Times New Roman', size: 17, italics: true })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 15 },
                  keepNext: true,
                  children: [
                    new TextRun({
                      text: (data.notedName || '______________________________').toUpperCase(),
                      font: 'Times New Roman',
                      size: 18,
                      bold: true,
                      underline: {},
                    }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 0 },
                  children: [new TextRun({ text: data.notedTitle || 'Principal I', font: 'Times New Roman', size: 16, color: '475569' })],
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              width: pageWidth,
              height: pageHeight,
              orientation: PageOrientation.PORTRAIT,
            },
            margin: {
              top: 560,
              bottom: 500,
              left: marginX,
              right: marginX,
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, buildAnalyticsReportFilename(data, 'docx'));
};

// ═══════════════════════════════════════════════════════════════════════════
// 2. PDF (.PDF) EXPORTER
// ═══════════════════════════════════════════════════════════════════════════
export const exportAnalyticsReportToPdf = async (data: AnalyticsReportData): Promise<void> => {
  const paper = data.paperSize || 'letter';
  let pageWidth = 612;
  let pageHeight = 792;
  let pageFormat: string | [number, number] = 'letter';
  if (paper === 'a4') {
    pageWidth = 595.28;
    pageHeight = 841.89;
    pageFormat = 'a4';
  } else if (paper === 'folio') {
    pageWidth = 612;
    pageHeight = 936;
    pageFormat = [612, 936];
  }

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: pageFormat });
  const marginX = 34;
  const marginTop = 34;
  const marginBottom = 34;
  const availWidth = pageWidth - marginX * 2;
  let curY = marginTop;

  const ensureSpace = (neededHeight: number) => {
    if (curY + neededHeight > pageHeight - marginBottom) {
      pdf.addPage();
      curY = marginTop;
    }
  };

  // Official DepEd/PNAHS Letterhead
  const logoSize = 36;
  pdf.setFont('times', 'bold');
  pdf.setFontSize(10.5);
  const schoolNameText = data.schoolName.toUpperCase();
  const schoolNameWidth = pdf.getTextWidth(schoolNameText);

  pdf.setFont('times', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text(data.division.toUpperCase(), pageWidth / 2, curY + 8, { align: 'center' });
  pdf.text(data.district.toUpperCase(), pageWidth / 2, curY + 18, { align: 'center' });
  pdf.setFont('times', 'bold');
  pdf.setFontSize(10.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text(schoolNameText, pageWidth / 2, curY + 29, { align: 'center' });
  pdf.setFont('times', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(data.schoolAddress, pageWidth / 2, curY + 38, { align: 'center' });

  const logoGap = 18;
  const leftLogoX = Math.max(marginX, pageWidth / 2 - schoolNameWidth / 2 - logoGap - logoSize);
  const rightLogoX = Math.min(pageWidth - marginX - logoSize, pageWidth / 2 + schoolNameWidth / 2 + logoGap);
  try {
    if (DEPED_LOGO_BASE64) pdf.addImage(DEPED_LOGO_BASE64, 'PNG', leftLogoX, curY + 2, logoSize, logoSize);
    if (PNAHS_LOGO_BASE64) pdf.addImage(PNAHS_LOGO_BASE64, 'PNG', rightLogoX, curY + 2, logoSize, logoSize);
  } catch {
    // ignore
  }

  curY += 50;
  pdf.setFont('times', 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(15, 23, 42);
  pdf.text(data.reportTitle.toUpperCase(), pageWidth / 2, curY, { align: 'center' });
  curY += 12;
  pdf.setFont('times', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(51, 65, 85);
  pdf.text(`${data.scopeLabel}  |  ${data.periodLabel}  |  ${data.schoolYearLabel}  |  DATE: ${data.dateStr}`, pageWidth / 2, curY, { align: 'center' });
  curY += 10;

  const drawTable = (
    headers: Array<{ label: string; width: number; align?: 'left' | 'center' | 'right' }>,
    rows: Array<Array<{ text: string; bold?: boolean; color?: [number, number, number]; align?: 'left' | 'center' | 'right' }>>,
    fontSize = 7.2
  ) => {
    const drawHeader = () => {
      ensureSpace(16);
      pdf.setFillColor(241, 245, 249);
      pdf.setDrawColor(30, 41, 59);
      pdf.setLineWidth(0.5);
      pdf.rect(marginX, curY, availWidth, 15, 'FD');
      let x = marginX;
      pdf.setFont('times', 'bold');
      pdf.setFontSize(fontSize);
      pdf.setTextColor(15, 23, 42);
      headers.forEach((h) => {
        pdf.rect(x, curY, h.width, 15, 'S');
        const tx = h.align === 'right' ? x + h.width - 3 : h.align === 'center' ? x + h.width / 2 : x + 3;
        pdf.text(h.label, tx, curY + 10, { align: h.align || 'left' });
        x += h.width;
      });
      curY += 15;
    };

    drawHeader();

    rows.forEach((cells) => {
      pdf.setFontSize(fontSize);
      const wrappedCells = cells.map((cell, idx) => {
        pdf.setFont('times', cell.bold ? 'bold' : 'normal');
        const maxW = Math.max(10, headers[idx].width - 6);
        return pdf.splitTextToSize(cell.text || '—', maxW) as string[];
      });
      const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
      const rowH = Math.max(14, maxLines * (fontSize + 1.8) + 4);

      if (curY + rowH > pageHeight - marginBottom) {
        pdf.addPage();
        curY = marginTop;
        drawHeader();
      }

      let x = marginX;
      pdf.setDrawColor(30, 41, 59);
      pdf.setLineWidth(0.4);
      cells.forEach((cell, idx) => {
        const w = headers[idx].width;
        const align = cell.align || headers[idx].align || 'left';
        pdf.rect(x, curY, w, rowH, 'S');
        pdf.setFont('times', cell.bold ? 'bold' : 'normal');
        pdf.setFontSize(fontSize);
        if (cell.color) pdf.setTextColor(cell.color[0], cell.color[1], cell.color[2]);
        else pdf.setTextColor(15, 23, 42);

        const lines = wrappedCells[idx];
        const startTextY = curY + 9;
        lines.forEach((line, lIdx) => {
          const tx = align === 'right' ? x + w - 3 : align === 'center' ? x + w / 2 : x + 3;
          pdf.text(line, tx, startTextY + lIdx * (fontSize + 1.8), { align });
        });
        x += w;
      });
      curY += rowH;
    });
  };

  const drawSectionTitle = (title: string) => {
    curY += 9;
    ensureSpace(20);
    pdf.setFont('times', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(15, 23, 42);
    pdf.text(title.toUpperCase(), marginX, curY);
    curY += 5;
  };

  // Summary Strip
  const qW = availWidth / 4;
  drawTable(
    [
      { label: `LEARNERS: ${data.summary.totalStudents}`, width: qW, align: 'center' },
      { label: `HIGH RISK: ${data.summary.highRiskCount}`, width: qW, align: 'center' },
      { label: `MODERATE: ${data.summary.moderateRiskCount}`, width: qW, align: 'center' },
      { label: `LOW RISK: ${data.summary.lowRiskCount}`, width: qW, align: 'center' },
    ],
    [
      [
        { text: `Avg Attendance: ${fmtPct(data.summary.avgAttendanceRate)}`, align: 'center' },
        { text: `Avg Score: ${fmtPct(data.summary.avgScoreRate)}`, align: 'center' },
        { text: `Composite: ${fmtPct(data.summary.avgCompositeRating)}`, bold: true, align: 'center' },
        { text: `Custom Remarks: ${data.summary.customRemarksCount}`, align: 'center' },
      ],
    ],
    7.2
  );

  // I. Risk Level History
  drawSectionTitle(`I. Risk Level History (${data.periodLabel})`);
  if (data.riskHistoryPeriods.length === 0) {
    pdf.setFont('times', 'italic');
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text('No historical attendance or score records logged yet for this scope and period.', marginX, curY + 9);
    curY += 14;
  } else if (data.scopeType === 'specific_student') {
    const w0 = availWidth * 0.30;
    const w1 = availWidth * 0.17;
    const w2 = availWidth * 0.17;
    const w3 = availWidth * 0.18;
    const w4 = availWidth - w0 - w1 - w2 - w3;
    drawTable(
      [
        { label: 'PERIOD', width: w0 },
        { label: 'AVG ATT.', width: w1, align: 'right' },
        { label: 'AVG SCORE', width: w2, align: 'right' },
        { label: 'COMPOSITE', width: w3, align: 'right' },
        { label: 'RISK LEVEL', width: w4, align: 'center' },
      ],
      data.riskHistoryPeriods.map((p) => [
        { text: p.label },
        { text: fmtPct(p.avgAttendanceRate), align: 'right' },
        { text: fmtPct(p.avgScoreRate), align: 'right' },
        { text: fmtPct(p.avgCompositeRating), bold: true, align: 'right' },
        {
          text: p.dominantRiskTier.toUpperCase(),
          bold: true,
          align: 'center',
          color: p.dominantRiskTier === 'High' ? [185, 28, 28] : p.dominantRiskTier === 'Moderate' ? [180, 83, 9] : [4, 120, 87],
        },
      ])
    );
  } else {
    const w0 = availWidth * 0.25;
    const w1 = availWidth * 0.10;
    const w2 = availWidth * 0.11;
    const w3 = availWidth * 0.10;
    const w4 = availWidth * 0.15;
    const w5 = availWidth * 0.14;
    const w6 = availWidth - w0 - w1 - w2 - w3 - w4 - w5;
    drawTable(
      [
        { label: 'PERIOD', width: w0 },
        { label: 'HIGH', width: w1, align: 'right' },
        { label: 'MOD.', width: w2, align: 'right' },
        { label: 'LOW', width: w3, align: 'right' },
        { label: 'AVG ATT.', width: w4, align: 'right' },
        { label: 'AVG SCORE', width: w5, align: 'right' },
        { label: 'COMPOSITE', width: w6, align: 'right' },
      ],
      data.riskHistoryPeriods.map((p) => [
        { text: p.label },
        { text: String(p.highCount), align: 'right', color: [185, 28, 28], bold: p.highCount > 0 },
        { text: String(p.moderateCount), align: 'right', color: [180, 83, 9], bold: p.moderateCount > 0 },
        { text: String(p.lowCount), align: 'right', color: [4, 120, 87], bold: p.lowCount > 0 },
        { text: fmtPct(p.avgAttendanceRate), align: 'right' },
        { text: fmtPct(p.avgScoreRate), align: 'right' },
        { text: fmtPct(p.avgCompositeRating), bold: true, align: 'right' },
      ])
    );
  }

  // II. Intervention Narrative
  drawSectionTitle('II. Intervention Report — Summary of Tutor Actions Conducted');
  drawTable(
    [{ label: 'TUTOR INTERVENTIONS CONDUCTED', width: availWidth }],
    [[{ text: data.tutorInterventionNarrative || 'No custom narrative provided.' }]],
    7.5
  );

  // III. Unified Student Risk & Intervention Summary
  drawSectionTitle('III. Student Risk Level & Intervention Summary');
  const c0 = availWidth * 0.045;
  const c1 = availWidth * 0.205;
  const c2 = availWidth * 0.105;
  const c3 = availWidth * 0.105;
  const c4 = availWidth * 0.09;
  const c5 = availWidth * 0.12;
  const c6 = availWidth - c0 - c1 - c2 - c3 - c4 - c5;
  drawTable(
    [
      { label: '#', width: c0, align: 'center' },
      { label: 'STUDENT NAME', width: c1 },
      { label: 'ATTENDANCE', width: c2, align: 'right' },
      { label: 'SCORE', width: c3, align: 'right' },
      { label: 'COMP.', width: c4, align: 'right' },
      { label: 'RISK / HISTORY', width: c5, align: 'center' },
      { label: 'REMARKS & TUTOR INTERVENTION', width: c6 },
    ],
    data.studentSummaries.map((st, idx) => {
      const remarkParts = [st.automatedRemark];
      if (st.customRemark) remarkParts.push(`Tutor Remark: ${st.customRemark}`);
      return [
        { text: String(idx + 1), align: 'center' },
        { text: st.name, bold: true },
        { text: `${fmtPct(st.attendanceRate)} (${st.presentCount}/${st.totalAttendanceCount})`, align: 'right' },
        { text: `${fmtPct(st.scoreAvg)} (${st.passedScoreCount}/${st.totalScoreCount})`, align: 'right' },
        { text: fmtPct(st.compositeScore), bold: true, align: 'right' },
        {
          text: `${st.riskTier.toUpperCase()} (${st.latestRiskTrajectory})`,
          bold: true,
          align: 'center',
          color: st.riskTier === 'High' ? [185, 28, 28] : st.riskTier === 'Moderate' ? [180, 83, 9] : [4, 120, 87],
        },
        { text: remarkParts.join(' | ') },
      ];
    }),
    6.8
  );

  // Official 3-Signatory Footer (fits compactly into remaining page space to avoid orphan signature pages)
  const remainingPdfSpace = pageHeight - marginBottom - curY;
  const isTightSig = remainingPdfSpace >= 84 && remainingPdfSpace < 105;
  if (remainingPdfSpace < 84) {
    pdf.addPage();
    curY = marginTop;
  }
  curY += isTightSig ? 8 : 12;
  const sigW = 190;
  const leftSigX = marginX + 10;
  const rightSigX = pageWidth - marginX - sigW - 10;
  const lineGap = isTightSig ? 16 : 20;
  const rowGap = isTightSig ? 38 : 44;

  const drawSigBlock = (label: string, name: string, title: string, x: number, y: number) => {
    pdf.setFont('times', 'italic');
    pdf.setFontSize(8.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(label, x, y);
    const lineY = y + lineGap;
    pdf.setDrawColor(15, 23, 42);
    pdf.setLineWidth(0.75);
    pdf.line(x, lineY, x + sigW, lineY);
    pdf.setFont('times', 'bold');
    pdf.setFontSize(8.5);
    pdf.text((name || '').toUpperCase(), x + sigW / 2, lineY + 9, { align: 'center' });
    pdf.setFont('times', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(title || '', x + sigW / 2, lineY + 17, { align: 'center' });
  };

  drawSigBlock('Prepared:', data.tutorName, data.tutorTitle, leftSigX, curY);
  curY += rowGap;
  drawSigBlock('Checked:', data.checkedName, data.checkedTitle, leftSigX, curY);
  drawSigBlock('Noted:', data.notedName, data.notedTitle, rightSigX, curY);

  pdf.save(buildAnalyticsReportFilename(data, 'pdf'));
};

// ═══════════════════════════════════════════════════════════════════════════
// 3. EXCEL (.XLSX) EXPORTER
// ═══════════════════════════════════════════════════════════════════════════
export const exportAnalyticsReportToExcel = async (data: AnalyticsReportData): Promise<void> => {
  const workbook = new ExcelJS.Workbook();
  const paperCode: any = data.paperSize === 'letter' ? 1 : data.paperSize === 'folio' ? 14 : 9;

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF1E293B' } },
    bottom: { style: 'thin', color: { argb: 'FF1E293B' } },
    left: { style: 'thin', color: { argb: 'FF1E293B' } },
    right: { style: 'thin', color: { argb: 'FF1E293B' } },
  };

  const addSheetHeader = (ws: ExcelJS.Worksheet, colCount: number, subtitle: string) => {
    ws.pageSetup = {
      orientation: 'portrait',
      paperSize: paperCode,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.4, header: 0.15, footer: 0.15 },
    };

    const mergeFull = (rowIdx: number, text: string, opts: { bold?: boolean; size?: number; color?: string } = {}) => {
      ws.mergeCells(rowIdx, 1, rowIdx, colCount);
      const cell = ws.getCell(rowIdx, 1);
      cell.value = text;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.font = {
        name: 'Times New Roman',
        size: opts.size ?? 10,
        bold: Boolean(opts.bold),
        color: { argb: opts.color ?? 'FF0F172A' },
      };
    };

    mergeFull(1, data.division.toUpperCase(), { size: 9, color: 'FF475569' });
    mergeFull(2, data.district.toUpperCase(), { size: 9, color: 'FF475569' });
    mergeFull(3, data.schoolName.toUpperCase(), { bold: true, size: 11 });
    mergeFull(4, data.schoolAddress, { size: 8, color: 'FF64748B' });
    mergeFull(5, `${data.reportTitle.toUpperCase()} — ${subtitle}`, { bold: true, size: 11 });
    mergeFull(6, `${data.scopeLabel}  |  ${data.periodLabel}  |  ${data.schoolYearLabel}  |  DATE: ${data.dateStr}`, { bold: true, size: 9, color: 'FF334155' });
  };

  const styleHeaderRow = (row: ExcelJS.Row) => {
    row.eachCell((cell) => {
      cell.font = { name: 'Times New Roman', size: 9, bold: true, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = thinBorder;
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    });
    row.height = 20;
  };

  // Sheet 1: Combined Risk History & Student Summary
  const ws = workbook.addWorksheet('Risk & Intervention Report');
  addSheetHeader(ws, 7, 'RISK HISTORY & INTERVENTION SUMMARY');
  ws.columns = [
    { width: 6 },
    { width: 28 },
    { width: 16 },
    { width: 16 },
    { width: 13 },
    { width: 20 },
    { width: 46 },
  ];

  ws.addRow([]);
  const sumHeader = ws.addRow([
    'LEARNERS',
    'HIGH / MOD / LOW',
    'AVG ATT.',
    'AVG SCORE',
    'COMPOSITE',
    'SESSIONS / ACT.',
    'CUSTOM REMARKS',
  ]);
  styleHeaderRow(sumHeader);
  const sumRow = ws.addRow([
    data.summary.totalStudents,
    `${data.summary.highRiskCount} / ${data.summary.moderateRiskCount} / ${data.summary.lowRiskCount}`,
    fmtPct(data.summary.avgAttendanceRate),
    fmtPct(data.summary.avgScoreRate),
    fmtPct(data.summary.avgCompositeRating),
    `${data.summary.totalAttendanceSessions} / ${data.summary.totalActivityEntries}`,
    data.summary.customRemarksCount,
  ]);
  sumRow.eachCell((cell) => {
    cell.font = { name: 'Times New Roman', size: 9, bold: true };
    cell.border = thinBorder;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  ws.addRow([]);
  const histTitle = ws.addRow([`I. RISK LEVEL HISTORY (${data.periodLabel.toUpperCase()})`]);
  histTitle.getCell(1).font = { name: 'Times New Roman', size: 10, bold: true };

  const histHeader = ws.addRow(['#', 'PERIOD', 'HIGH', 'MODERATE', 'LOW', 'AVG ATT. / SCORE', 'AVG COMPOSITE']);
  styleHeaderRow(histHeader);
  data.riskHistoryPeriods.forEach((p, idx) => {
    const r = ws.addRow([
      idx + 1,
      p.label,
      p.highCount,
      p.moderateCount,
      p.lowCount,
      `${fmtPct(p.avgAttendanceRate)} / ${fmtPct(p.avgScoreRate)}`,
      `${fmtPct(p.avgCompositeRating)} (${p.dominantRiskTier})`,
    ]);
    r.eachCell((cell, col) => {
      cell.font = { name: 'Times New Roman', size: 9 };
      cell.border = thinBorder;
      cell.alignment = { horizontal: col === 1 ? 'center' : col === 2 ? 'left' : 'right', vertical: 'middle' };
    });
  });

  ws.addRow([]);
  const narHeader = ws.addRow(['II. SUMMARY OF TUTOR INTERVENTIONS CONDUCTED']);
  ws.mergeCells(narHeader.number, 1, narHeader.number, 7);
  styleHeaderRow(narHeader);
  const narBody = ws.addRow([data.tutorInterventionNarrative || 'No custom narrative provided.']);
  ws.mergeCells(narBody.number, 1, narBody.number, 7);
  narBody.getCell(1).font = { name: 'Times New Roman', size: 9.5 };
  narBody.getCell(1).border = thinBorder;
  narBody.getCell(1).alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
  narBody.height = 48;

  ws.addRow([]);
  const stTitle = ws.addRow(['III. STUDENT RISK LEVEL & INTERVENTION SUMMARY']);
  stTitle.getCell(1).font = { name: 'Times New Roman', size: 10, bold: true };
  const stHeader = ws.addRow([
    '#',
    'STUDENT NAME',
    'ATTENDANCE',
    'SCORE',
    'COMPOSITE',
    'RISK / HISTORY',
    'REMARKS & TUTOR INTERVENTION',
  ]);
  styleHeaderRow(stHeader);

  data.studentSummaries.forEach((st, idx) => {
    const remarkParts = [st.automatedRemark];
    if (st.customRemark) remarkParts.push(`Tutor Remark: ${st.customRemark}`);
    const r = ws.addRow([
      idx + 1,
      st.name,
      `${fmtPct(st.attendanceRate)} (${st.presentCount}/${st.totalAttendanceCount})`,
      `${fmtPct(st.scoreAvg)} (${st.passedScoreCount}/${st.totalScoreCount})`,
      fmtPct(st.compositeScore),
      `${st.riskTier.toUpperCase()} (${st.latestRiskTrajectory})`,
      remarkParts.join(' | '),
    ]);
    r.eachCell((cell, col) => {
      cell.font = { name: 'Times New Roman', size: 9, bold: col === 2 || col === 6 };
      cell.border = thinBorder;
      cell.alignment = {
        horizontal: col === 1 || col === 6 ? 'center' : col >= 3 && col <= 5 ? 'right' : 'left',
        vertical: 'middle',
        wrapText: true,
      };
    });
  });

  ws.addRow([]);
  ws.addRow(['', `Prepared: ${data.tutorName} (${data.tutorTitle})`, '', `Checked: ${data.checkedName} (${data.checkedTitle})`, '', '', `Noted: ${data.notedName} (${data.notedTitle})`]);

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, buildAnalyticsReportFilename(data, 'xlsx'));
};
