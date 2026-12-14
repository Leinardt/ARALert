import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  ImageRun,
} from 'docx';
import { extractLastNameAndFirstName } from './studentFormatters';
import aralertLogoUrl from '../assets/ARALert_Logo_LIGHT.png';

const loadImageElement = (src: string): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

const loadAssetAsDataUrl = async (src: string): Promise<string | null> => {
  try {
    const response = await fetch(src);
    const blob = await response.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
};

const loadAssetAsBytes = async (src: string): Promise<Uint8Array | null> => {
  try {
    const response = await fetch(src);
    const buffer = await response.arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
};

export interface StudentQrData {
  id: string;
  name?: string | null;
  full_name?: string | null;
  first_name?: string | null;
  middle_name?: string | null;
  last_name?: string | null;
  lrn?: string | null;
  gradeLevel?: string | null;
  section?: string | null;
  assignedTutorName?: string | null;
}

/**
 * Safely resolves the display name for a student record in LASTNAME, FIRSTNAME M.I. format.
 */
export const getStudentDisplayName = (student: StudentQrData): string => {
  if (student.name && student.name.includes(',')) {
    return student.name;
  }
  if (student.last_name && student.first_name) {
    const mi = student.middle_name?.trim() ? ` ${student.middle_name.trim()[0].toUpperCase()}.` : '';
    return `${student.last_name.toUpperCase()}, ${student.first_name.toUpperCase()}${mi}`;
  }
  const candidate = student.name || student.full_name;
  if (candidate) {
    const { lastName, firstName } = extractLastNameAndFirstName(candidate);
    if (lastName && firstName) {
      return `${lastName.toUpperCase()}, ${firstName.toUpperCase()}`;
    }
  }
  return (
    student.name ||
    student.full_name ||
    `${student.first_name || ''} ${student.last_name || ''}`.trim() ||
    'Student'
  );
};

/**
 * Returns a clean 6-character alphanumeric manual code derived from the student's ID.
 */
export const getStudentManualCode = (studentId: string): string => {
  return studentId.replace(/-/g, '').slice(0, 6).toUpperCase();
};

/**
 * Returns the permanent QR code payload for a student.
 * Format: ARALERT:STUDENT:<UUID>
 */
export const getStudentPermanentQrToken = (studentId: string): string => {
  return `ARALERT:STUDENT:${studentId}`;
};

/**
 * Generates a high-resolution base64 PNG data URL of the student's QR code.
 */
export const generateStudentQrDataUrl = async (
  studentId: string,
  width: number = 300
): Promise<string> => {
  const token = getStudentPermanentQrToken(studentId);
  return await QRCode.toDataURL(token, {
    width,
    margin: 2,
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
    errorCorrectionLevel: 'H',
  });
};

/**
 * Helper to wrap text cleanly onto an HTML5 canvas.
 */
const wrapCanvasText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number => {
  const words = text.split(' ');
  let line = '';
  let curY = y;
  for (let n = 0; n < words.length; n++) {
    const testLine = line + words[n] + ' ';
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && n > 0) {
      ctx.fillText(line.trim(), x, curY);
      line = words[n] + ' ';
      curY += lineHeight;
    } else {
      line = testLine;
    }
  }
  ctx.fillText(line.trim(), x, curY);
  return curY + lineHeight;
};

export interface InstructionGuideItem {
  en: string;
  mb: string;
}

export const PIN_HELPER_GUIDE: InstructionGuideItem = {
  mb: 'Gamiton ini na 6-digit PIN kun may problema sa pag-scan san QR code.',
  en: 'Use this 6-digit PIN if there are problems scanning the QR code.',
};

export const INSTRUCTION_GUIDES: InstructionGuideItem[] = [
  {
    mb: '• Ini po na QR code kag 6-digit PIN kay unique para sa kada estudyante.',
    en: 'This QR code and 6-digit PIN is unique to each student.',
  },
  {
    mb: '• Pwede ini na QR code ipresent san kada estudyante gamit an inda phone o pwede man magdara san printed na copy.',
    en: 'Students can show this QR code on their phone or bring a printed copy to class.',
  },
  {
    mb: '• An tutor an maga-scan sani na QR code gamit an scanner sa ARALert kada session.',
    en: 'Your tutor scans this QR code using the ARALert scanner during class sessions.',
  },
  {
    mb: '• Kun mangyari man na mawara an printed copy, magtugon sa iyo ARAL tutor para mabuligan kamo magprint utro san iyo QR code. Pwede man pod an estudyante magprint san inda sadiri na QR code sa inda ARALert account matapos mag-log in gamit an inda LRN.',
    en: 'If you lose your printed copy, ask your ARAL tutor to help reprint it, or log in to your ARALert account using your LRN to print a new copy.',
  },
];

/**
 * Exports a high-resolution, ink-saving black & white JPEG Attendance Pass for the student.
 */
export const exportStudentQrToJpeg = async (
  student: StudentQrData,
  paperSize: 'letter' | 'a4' | 'folio' = 'a4'
): Promise<void> => {
  const studentName = getStudentDisplayName(student);
  const qrDataUrl = await generateStudentQrDataUrl(student.id, 400);

  // Ensure fonts like Poppins are ready before drawing to canvas
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.ready;
    } catch (e) {
      // ignore
    }
  }

  const dimensions = {
    letter: { width: 850, height: 1100 },
    a4: { width: 800, height: 1130 },
    folio: { width: 850, height: 1300 },
  }[paperSize];

  const canvas = document.createElement('canvas');
  const cardWidth = dimensions.width;
  const cardHeight = dimensions.height;
  canvas.width = cardWidth;
  canvas.height = cardHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Pure white card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, cardWidth, cardHeight);

  // Top Header with Blue ARALert Book Logo + Blue Brand Name
  const logoImage = await loadImageElement(aralertLogoUrl);
  ctx.font = "bold 34px 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif";
  const brandText = 'ARALert';
  const brandTextWidth = ctx.measureText(brandText).width;
  const logoSize = 38;
  const logoGap = 10;
  if (logoImage) {
    const totalHeaderWidth = logoSize + logoGap + brandTextWidth;
    const startX = (cardWidth - totalHeaderWidth) / 2;
    ctx.drawImage(logoImage, startX, 27, logoSize, logoSize);
    ctx.fillStyle = '#0052B7';
    ctx.textAlign = 'left';
    ctx.fillText(brandText, startX + logoSize + logoGap, 58);
  } else {
    ctx.fillStyle = '#0052B7';
    ctx.textAlign = 'center';
    ctx.fillText(brandText, cardWidth / 2, 58);
  }

  ctx.textAlign = 'center';
  ctx.font = "600 17px 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillStyle = '#111111';
  ctx.fillText('Palanas National Agriculture High School • ARAL Program', cardWidth / 2, 92);

  // Thin clean divider
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(50, 115);
  ctx.lineTo(cardWidth - 50, 115);
  ctx.stroke();

  // QR Code Image
  const qrImage = new Image();
  qrImage.src = qrDataUrl;
  await new Promise((resolve) => {
    qrImage.onload = resolve;
  });

  const qrBoxSize = 350;
  const qrBoxX = (cardWidth - qrBoxSize) / 2;
  const qrBoxY = 132;

  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);

  const qrDrawSize = 320;
  const qrDrawX = (cardWidth - qrDrawSize) / 2;
  const qrDrawY = qrBoxY + (qrBoxSize - qrDrawSize) / 2;
  ctx.drawImage(qrImage, qrDrawX, qrDrawY, qrDrawSize, qrDrawSize);

  // LASTNAME, FIRSTNAME M.I.
  ctx.fillStyle = '#000000';
  ctx.font = "bold 28px 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = 'center';
  ctx.fillText(studentName.toUpperCase(), cardWidth / 2, qrBoxY + qrBoxSize + 44);

  // UNIQUE STUDENT PIN (6-DIGIT CODE):
  const manualLabelY = qrBoxY + qrBoxSize + 80;
  ctx.font = "bold 16px 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillStyle = '#111111';
  ctx.fillText('UNIQUE STUDENT PIN (6-DIGIT CODE):', cardWidth / 2, manualLabelY);

  // [6-DIGIT PIN] highlighted in Red
  const manualCode = getStudentManualCode(student.id);
  const badgeWidth = 190;
  const badgeHeight = 44;
  const badgeX = (cardWidth - badgeWidth) / 2;
  const badgeY = manualLabelY + 10;

  ctx.fillStyle = '#FEF2F2';
  ctx.fillRect(badgeX, badgeY, badgeWidth, badgeHeight);
  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = 2;
  ctx.strokeRect(badgeX, badgeY, badgeWidth, badgeHeight);

  ctx.font = 'bold 26px "Poppins", "Courier New", monospace';
  ctx.fillStyle = '#DC2626';
  ctx.fillText(manualCode, cardWidth / 2, badgeY + 31);

  // Helper instruction text (Bold Minasbate primary, smaller English below)
  ctx.font = "bold 13px 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillStyle = '#111111';
  ctx.fillText(PIN_HELPER_GUIDE.mb, cardWidth / 2, badgeY + badgeHeight + 23);

  ctx.font = "500 11.5px 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillStyle = '#4B5563';
  ctx.fillText(PIN_HELPER_GUIDE.en, cardWidth / 2, badgeY + badgeHeight + 40);

  // Bottom Section: INSTRUCTIONS & GUIDELINES
  const bottomY = badgeY + badgeHeight + 58;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(50, bottomY);
  ctx.lineTo(cardWidth - 50, bottomY);
  ctx.stroke();

  ctx.fillStyle = '#000000';
  ctx.font = "bold 16.5px 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = 'left';
  ctx.fillText('PAAGI', 50, bottomY + 26);

  ctx.fillStyle = '#4B5563';
  ctx.font = "500 12px 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText('Instructions & Guidelines', 50, bottomY + 42);

  let curY = bottomY + 64;
  for (const guide of INSTRUCTION_GUIDES) {
    ctx.font = "bold 13.5px 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillStyle = '#000000';
    curY = wrapCanvasText(ctx, guide.mb, 50, curY, cardWidth - 100, 20) + 2;

    ctx.font = "500 11.5px 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillStyle = '#4B5563';
    curY = wrapCanvasText(ctx, guide.en, 66, curY, cardWidth - 116, 17) + 10;
  }

  // Trigger download as JPEG
  const safeFilename = `Student_QR_Code_${studentName.replace(/[^a-zA-Z0-9]+/g, '_')}.jpeg`;
  const link = document.createElement('a');
  link.download = safeFilename;
  link.href = canvas.toDataURL('image/jpeg', 0.95);
  link.click();
};

/**
 * Exports an official printable PDF Student Attendance QR Code in black & white.
 */
export const exportStudentQrToPdf = async (
  student: StudentQrData,
  paperSize: 'letter' | 'a4' | 'folio' = 'a4'
): Promise<void> => {
  const studentName = getStudentDisplayName(student);
  const manualCode = getStudentManualCode(student.id);
  const qrDataUrl = await generateStudentQrDataUrl(student.id, 500);

  const formatConfig = {
    letter: [215.9, 279.4],
    a4: 'a4',
    folio: [215.9, 330.2],
  }[paperSize];

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: formatConfig as any,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const logoDataUrl = await loadAssetAsDataUrl(aralertLogoUrl);

  // Top Header with Blue ARALert Book Logo + Blue Brand Name
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(20);
  pdf.setTextColor(0, 82, 183);
  const titleText = 'ARALert';
  const titleW = pdf.getTextWidth(titleText);
  const logoMm = 9;
  const logoGapMm = 2.5;
  if (logoDataUrl) {
    const startX = (pageWidth - (logoMm + logoGapMm + titleW)) / 2;
    pdf.addImage(logoDataUrl, 'PNG', startX, 12.5, logoMm, logoMm);
    pdf.text(titleText, startX + logoMm + logoGapMm, 19.5, { align: 'left' });
  } else {
    pdf.text(titleText, pageWidth / 2, 19.5, { align: 'center' });
  }

  pdf.setTextColor(17, 17, 17);
  pdf.setFontSize(10.5);
  pdf.text('Palanas National Agriculture High School • ARAL Program', pageWidth / 2, 27, { align: 'center' });

  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.3);
  pdf.line(20, 31.5, pageWidth - 20, 31.5);

  // Center QR Box
  const qrSizeMm = 72;
  const qrX = (pageWidth - qrSizeMm) / 2;
  const qrY = 38;

  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.4);
  pdf.rect(qrX - 2, qrY - 2, qrSizeMm + 4, qrSizeMm + 4, 'S');

  pdf.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSizeMm, qrSizeMm);

  // LASTNAME, FIRSTNAME M.I.
  pdf.setTextColor(0, 0, 0);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15.5);
  pdf.text(studentName.toUpperCase(), pageWidth / 2, qrY + qrSizeMm + 13, { align: 'center' });

  // UNIQUE STUDENT PIN (6-DIGIT CODE):
  const manualLabelY = qrY + qrSizeMm + 22;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(17, 17, 17);
  pdf.text('UNIQUE STUDENT PIN (6-DIGIT CODE):', pageWidth / 2, manualLabelY, { align: 'center' });

  // [6-DIGIT PIN] box highlighted in Red
  const badgeW = 46;
  const badgeH = 9.5;
  const badgeX = (pageWidth - badgeW) / 2;
  const badgeY = manualLabelY + 2.8;

  pdf.setFillColor(254, 242, 242);
  pdf.setDrawColor(220, 38, 38);
  pdf.setLineWidth(0.5);
  pdf.rect(badgeX, badgeY, badgeW, badgeH, 'FD');

  pdf.setFont('courier', 'bold');
  pdf.setFontSize(14);
  pdf.setTextColor(220, 38, 38);
  pdf.text(manualCode, pageWidth / 2, badgeY + 6.8, { align: 'center' });

  // Helper text (Bold Minasbate primary, smaller English below)
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.2);
  pdf.setTextColor(17, 17, 17);
  pdf.text(PIN_HELPER_GUIDE.mb, pageWidth / 2, badgeY + badgeH + 5.5, { align: 'center' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.2);
  pdf.setTextColor(75, 85, 99);
  pdf.text(PIN_HELPER_GUIDE.en, pageWidth / 2, badgeY + badgeH + 9.5, { align: 'center' });

  // Bottom Section: INSTRUCTIONS & GUIDELINES
  const bottomY = badgeY + badgeH + 14;
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.3);
  pdf.line(20, bottomY, pageWidth - 20, bottomY);

  pdf.setTextColor(0, 0, 0);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text('PAAGI', 20, bottomY + 6.2);

  pdf.setTextColor(75, 85, 99);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.text('Instructions & Guidelines', 20, bottomY + 10.2);

  const maxWidth = pageWidth - 40;
  let bY = bottomY + 15.5;
  for (const guide of INSTRUCTION_GUIDES) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.2);
    pdf.setTextColor(0, 0, 0);
    const mbLines = pdf.splitTextToSize(guide.mb, maxWidth);
    pdf.text(mbLines, 20, bY);
    bY += mbLines.length * 3.9 + 1.0;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.1);
    pdf.setTextColor(75, 85, 99);
    const enLines = pdf.splitTextToSize(guide.en, maxWidth - 4);
    pdf.text(enLines, 24, bY);
    bY += enLines.length * 3.5 + 2.6;
  }

  const safeFilename = `Student_QR_Code_${studentName.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`;
  pdf.save(safeFilename);
};

/**
 * Exports a printable Microsoft Word DOCX Student Attendance QR Code in black & white.
 */
export const exportStudentQrToDocx = async (
  student: StudentQrData,
  paperSize: 'letter' | 'a4' | 'folio' = 'a4'
): Promise<void> => {
  const studentName = getStudentDisplayName(student);
  const [qrDataUrl, logoBytes] = await Promise.all([
    generateStudentQrDataUrl(student.id, 500),
    loadAssetAsBytes(aralertLogoUrl),
  ]);

  // Convert base64 data url to Uint8Array for docx ImageRun
  const base64Data = qrDataUrl.split(',')[1];
  const binaryString = atob(base64Data);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  const pageDimensions = {
    letter: { width: 12240, height: 15840 },
    a4: { width: 11906, height: 16838 },
    folio: { width: 12240, height: 18720 },
  }[paperSize];

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: pageDimensions,
            margin: {
              top: 720,
              bottom: 720,
              left: 720,
              right: 720,
            },
          },
        },
        children: [
          // Top Header with Blue ARALert Book Logo + Blue Brand Name
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 80, after: 40 },
            children: [
              ...(logoBytes
                ? [
                    new ImageRun({
                      data: logoBytes,
                      transformation: {
                        width: 26,
                        height: 26,
                      },
                      type: 'png',
                    }),
                    new TextRun({ text: '  ', size: 34 }),
                  ]
                : []),
              new TextRun({
                text: 'ARALert',
                bold: true,
                size: 34,
                color: '0052B7',
                font: 'Poppins',
              }),
            ],
          }),

          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: 'Palanas National Agriculture High School • ARAL Program',
                bold: true,
                size: 20,
                color: '111111',
                font: 'Poppins',
              }),
            ],
          }),

          // QR Code Image
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 80, after: 120 },
            children: [
              new ImageRun({
                data: bytes,
                transformation: {
                  width: 220,
                  height: 220,
                },
                type: 'png',
              }),
            ],
          }),

          // LASTNAME, FIRSTNAME M.I.
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: studentName.toUpperCase(),
                bold: true,
                size: 26,
                color: '000000',
                font: 'Poppins',
              }),
            ],
          }),

          // UNIQUE STUDENT PIN (6-DIGIT CODE):
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 40 },
            children: [
              new TextRun({
                text: 'UNIQUE STUDENT PIN (6-DIGIT CODE):',
                bold: true,
                size: 19,
                color: '111111',
                font: 'Poppins',
              }),
            ],
          }),

          // [6-DIGIT PIN] highlighted in Red
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 45 },
            children: [
              new TextRun({
                text: getStudentManualCode(student.id),
                bold: true,
                size: 28,
                color: 'DC2626',
                font: 'Poppins',
              }),
            ],
          }),

          // Helper text (Bold Minasbate primary, smaller English below)
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 20 },
            children: [
              new TextRun({
                text: PIN_HELPER_GUIDE.mb,
                bold: true,
                size: 17,
                color: '111111',
                font: 'Poppins',
              }),
            ],
          }),

          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 160 },
            children: [
              new TextRun({
                text: PIN_HELPER_GUIDE.en,
                size: 15,
                color: '4B5563',
                font: 'Poppins',
              }),
            ],
          }),

          // Bottom Section: PAAGI (Instructions & Guidelines)
          new Paragraph({
            alignment: AlignmentType.LEFT,
            spacing: { before: 120, after: 12 },
            children: [
              new TextRun({
                text: 'PAAGI',
                bold: true,
                size: 20,
                color: '000000',
                font: 'Poppins',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.LEFT,
            spacing: { before: 0, after: 60 },
            children: [
              new TextRun({
                text: 'Instructions & Guidelines',
                size: 16,
                color: '4B5563',
                font: 'Poppins',
              }),
            ],
          }),

          ...INSTRUCTION_GUIDES.flatMap((guide) => [
            new Paragraph({
              spacing: { before: 35, after: 8 },
              children: [
                new TextRun({
                  text: guide.mb,
                  bold: true,
                  size: 17,
                  color: '000000',
                  font: 'Poppins',
                }),
              ],
            }),
            new Paragraph({
              spacing: { before: 0, after: 50 },
              indent: { left: 240 },
              children: [
                new TextRun({
                  text: guide.en,
                  size: 15,
                  color: '4B5563',
                  font: 'Poppins',
                }),
              ],
            }),
          ]),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const safeFilename = `Student_QR_Code_${studentName.replace(/[^a-zA-Z0-9]+/g, '_')}.docx`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeFilename;
  link.click();
  URL.revokeObjectURL(url);
};
