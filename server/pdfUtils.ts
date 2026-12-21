import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import mammoth from 'mammoth';
import path from 'path';
import type { ExtractionResult, GeneratedReport } from '../src/types.ts';

export interface UploadedDocInput {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
}

export interface InspectedDoc {
  name: string;
  mimeType: string;
  ext: string;
  size: number;
  pageCount?: number;
  extractedText?: string;
  previewText?: string;
  isImage: boolean;
  isPdf: boolean;
}

/**
 * Normalizes strings for PDF StandardFonts (WinAnsi encoding) so special Unicode
 * symbols (em dashes, smart quotes, bullets, etc.) never throw encoding errors.
 */
export function toWinAnsiSafe(input: string): string {
  return (input || '')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/\u2014/g, ' - ')
    .replace(/\u2013/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u2023\u25E6\u2043]/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA1-\xFF\n\r\t]/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
}

export async function inspectUploadedFile(file: UploadedDocInput): Promise<InspectedDoc> {
  const ext = path.extname(file.originalname).toLowerCase().replace(/^\./, '');
  const mime = (file.mimetype || '').toLowerCase();
  const isPdf = ext === 'pdf' || mime === 'application/pdf';
  const isImage =
    ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext) || mime.startsWith('image/');

  let pageCount: number | undefined;
  let extractedText: string | undefined;

  if (isPdf) {
    try {
      const pdfDoc = await PDFDocument.load(file.buffer, { ignoreEncryption: true });
      pageCount = pdfDoc.getPageCount();
    } catch {
      pageCount = 1;
    }
  } else if (ext === 'docx') {
    try {
      const result = await mammoth.extractRawText({ buffer: file.buffer });
      extractedText = result.value.trim();
    } catch {
      extractedText = '';
    }
  } else if (!isImage) {
    extractedText = file.buffer.toString('utf-8').trim();
  }

  const previewText = extractedText
    ? extractedText.slice(0, 400) + (extractedText.length > 400 ? '...' : '')
    : undefined;

  return {
    name: file.originalname,
    mimeType: file.mimetype || 'application/octet-stream',
    ext: ext || 'bin',
    size: file.size,
    pageCount,
    extractedText,
    previewText,
    isImage,
    isPdf,
  };
}

function wrapLines(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safe = toWinAnsiSafe(text);
  const paragraphs = safe.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      const width = font.widthOfTextAtSize(testLine, fontSize);
      if (width <= maxWidth) {
        currentLine = testLine;
      } else {
        if (currentLine) {
          lines.push(currentLine);
        }
        // Handle extremely long single words/URLs
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) > maxWidth) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          currentLine = chunk;
        } else {
          currentLine = word;
        }
      }
    }
    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines;
}

function parsePageRange(rangeStr: string | undefined, maxPages: number): number[] {
  if (!rangeStr || !rangeStr.trim() || rangeStr.trim().toLowerCase() === 'all') {
    return Array.from({ length: maxPages }, (_, i) => i);
  }
  const indices = new Set<number>();
  const parts = rangeStr.split(',');
  for (const part of parts) {
    const clean = part.trim();
    if (!clean) continue;
    if (clean.includes('-')) {
      const [startStr, endStr] = clean.split('-');
      const start = Math.max(1, parseInt(startStr, 10) || 1);
      const end = Math.min(maxPages, parseInt(endStr, 10) || maxPages);
      for (let p = start; p <= end; p++) {
        indices.add(p - 1);
      }
    } else {
      const single = parseInt(clean, 10);
      if (!Number.isNaN(single) && single >= 1 && single <= maxPages) {
        indices.add(single - 1);
      }
    }
  }
  const sorted = Array.from(indices).sort((a, b) => a - b);
  return sorted.length > 0 ? sorted : Array.from({ length: maxPages }, (_, i) => i);
}

/**
 * Generates a structured, multi-page PDF combining extracted records, merged fields,
 * and synthesized report findings.
 */
export async function buildMergedDataPdf(params: {
  title: string;
  sourceFiles: string[];
  extractionResult?: ExtractionResult | null;
  report?: GeneratedReport | null;
}): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 48;
  const marginBottom = 54;
  const contentWidth = pageWidth - marginX * 2;

  const inkDark = rgb(0.06, 0.09, 0.16);
  const inkMuted = rgb(0.39, 0.45, 0.55);
  const borderGray = rgb(0.88, 0.91, 0.94);
  const accentBlue = rgb(0.11, 0.31, 0.85);
  const surfaceLight = rgb(0.96, 0.97, 0.99);

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - 52;

  const addNewPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    cursorY = pageHeight - 52;
  };

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < marginBottom) {
      addNewPage();
    }
  };

  const drawTextLines = (
    lines: string[],
    font: PDFFont,
    size: number,
    color = inkDark,
    lineGap = 4,
    indentX = 0
  ) => {
    for (const line of lines) {
      ensureSpace(size + lineGap);
      if (line.length > 0) {
        page.drawText(line, {
          x: marginX + indentX,
          y: cursorY,
          size,
          font,
          color,
        });
      }
      cursorY -= size + lineGap;
    }
  };

  // Document Header Block
  const docTitle = toWinAnsiSafe(params.title || 'Merged Data & Analysis Report');
  const titleLines = wrapLines(docTitle, fontBold, 20, contentWidth);
  for (const line of titleLines) {
    page.drawText(line, {
      x: marginX,
      y: cursorY,
      size: 20,
      font: fontBold,
      color: inkDark,
    });
    cursorY -= 26;
  }

  const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const metaLine = toWinAnsiSafe(
    `Generated: ${timestamp}  |  Sources: ${params.sourceFiles.length} document(s)`
  );
  page.drawText(metaLine, {
    x: marginX,
    y: cursorY,
    size: 9.5,
    font: fontRegular,
    color: inkMuted,
  });
  cursorY -= 14;

  if (params.sourceFiles.length > 0) {
    const srcText = toWinAnsiSafe(`Files: ${params.sourceFiles.join(', ')}`);
    const srcLines = wrapLines(srcText, fontRegular, 9, contentWidth);
    drawTextLines(srcLines, fontRegular, 9, inkMuted, 3);
  }

  cursorY -= 6;
  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: pageWidth - marginX, y: cursorY },
    thickness: 1.5,
    color: accentBlue,
  });
  cursorY -= 20;

  // Section 1: Generated Report (if provided)
  if (params.report) {
    ensureSpace(40);
    page.drawText('EXECUTIVE REPORT', {
      x: marginX,
      y: cursorY,
      size: 11,
      font: fontBold,
      color: accentBlue,
    });
    cursorY -= 16;

    if (params.report.executiveSummary) {
      const execLines = wrapLines(params.report.executiveSummary, fontRegular, 10, contentWidth);
      drawTextLines(execLines, fontRegular, 10, inkDark, 4);
      cursorY -= 8;
    }

    for (const sec of params.report.sections || []) {
      ensureSpace(36);
      const headingLines = wrapLines(sec.heading, fontBold, 12, contentWidth);
      drawTextLines(headingLines, fontBold, 12, inkDark, 4);
      cursorY -= 2;

      if (sec.content) {
        const bodyLines = wrapLines(sec.content, fontRegular, 10, contentWidth);
        drawTextLines(bodyLines, fontRegular, 10, inkDark, 4);
      }

      if (sec.bullets && sec.bullets.length > 0) {
        cursorY -= 2;
        for (const bullet of sec.bullets) {
          const bLines = wrapLines(`* ${bullet}`, fontRegular, 9.5, contentWidth - 12);
          drawTextLines(bLines, fontRegular, 9.5, inkDark, 3.5, 10);
        }
      }
      cursorY -= 10;
    }

    if (params.report.keyTakeaways && params.report.keyTakeaways.length > 0) {
      ensureSpace(36);
      page.drawText('Key Takeaways', {
        x: marginX,
        y: cursorY,
        size: 11,
        font: fontBold,
        color: inkDark,
      });
      cursorY -= 15;
      for (const tk of params.report.keyTakeaways) {
        const tkLines = wrapLines(`* ${tk}`, fontRegular, 9.5, contentWidth - 12);
        drawTextLines(tkLines, fontRegular, 9.5, inkDark, 3.5, 10);
      }
      cursorY -= 14;
    }
  }

  // Section 2: Merged Cross-Document Records
  const mergedRecords = params.extractionResult?.mergedRecords || [];
  if (mergedRecords.length > 0) {
    ensureSpace(50);
    page.drawText('MERGED & CONSOLIDATED DATA', {
      x: marginX,
      y: cursorY,
      size: 11,
      font: fontBold,
      color: accentBlue,
    });
    cursorY -= 16;

    for (let i = 0; i < mergedRecords.length; i++) {
      const rec = mergedRecords[i];
      const fieldLines = wrapLines(rec.field, fontBold, 9.5, 145);
      const valLines = wrapLines(rec.consolidatedValue, fontRegular, 9.5, 225);
      const srcLines = wrapLines(rec.sources.join(', '), fontRegular, 8.5, 105);
      const rowLines = Math.max(fieldLines.length, valLines.length, srcLines.length);
      const rowHeight = rowLines * 13 + 12;

      ensureSpace(rowHeight + 6);

      if (i % 2 === 0) {
        page.drawRectangle({
          x: marginX,
          y: cursorY - rowHeight + 10,
          width: contentWidth,
          height: rowHeight,
          color: surfaceLight,
        });
      }

      let rowY = cursorY;
      for (const fl of fieldLines) {
        page.drawText(fl, { x: marginX + 6, y: rowY, size: 9.5, font: fontBold, color: inkDark });
        rowY -= 13;
      }

      rowY = cursorY;
      for (const vl of valLines) {
        page.drawText(vl, { x: marginX + 158, y: rowY, size: 9.5, font: fontRegular, color: inkDark });
        rowY -= 13;
      }

      rowY = cursorY;
      for (const sl of srcLines) {
        page.drawText(sl, { x: marginX + 392, y: rowY, size: 8.5, font: fontRegular, color: inkMuted });
        rowY -= 13;
      }

      cursorY -= rowHeight;
      page.drawLine({
        start: { x: marginX, y: cursorY + 8 },
        end: { x: pageWidth - marginX, y: cursorY + 8 },
        thickness: 0.5,
        color: borderGray,
      });
    }
    cursorY -= 14;
  }

  // Section 3: Detailed Extracted Items
  const items = params.extractionResult?.items || [];
  if (items.length > 0) {
    ensureSpace(50);
    page.drawText('EXTRACTED DATA INVENTORY', {
      x: marginX,
      y: cursorY,
      size: 11,
      font: fontBold,
      color: accentBlue,
    });
    cursorY -= 16;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const header = toWinAnsiSafe(`[${item.category}] ${item.label}  (${item.sourceFile})`);
      const hLines = wrapLines(header, fontBold, 9.5, contentWidth - 12);
      const vLines = wrapLines(item.value, fontRegular, 9.5, contentWidth - 12);
      const cLines = item.context
        ? wrapLines(`Context: ${item.context}`, fontRegular, 8.5, contentWidth - 12)
        : [];
      const blockHeight = (hLines.length + vLines.length + cLines.length) * 12.5 + 10;

      ensureSpace(blockHeight + 4);
      if (i % 2 === 0) {
        page.drawRectangle({
          x: marginX,
          y: cursorY - blockHeight + 10,
          width: contentWidth,
          height: blockHeight,
          color: surfaceLight,
        });
      }

      drawTextLines(hLines, fontBold, 9.5, inkDark, 3, 6);
      drawTextLines(vLines, fontRegular, 9.5, inkDark, 3, 6);
      if (cLines.length > 0) {
        drawTextLines(cLines, fontRegular, 8.5, inkMuted, 3, 6);
      }
      cursorY -= 8;
    }
  }

  // Add page numbers to all pages
  const totalPages = pdfDoc.getPageCount();
  for (let p = 0; p < totalPages; p++) {
    const targetPage = pdfDoc.getPage(p);
    targetPage.drawLine({
      start: { x: marginX, y: 36 },
      end: { x: pageWidth - marginX, y: 36 },
      thickness: 0.5,
      color: borderGray,
    });
    targetPage.drawText(`FolioDesk Export`, {
      x: marginX,
      y: 22,
      size: 8.5,
      font: fontRegular,
      color: inkMuted,
    });
    const pageLabel = `Page ${p + 1} of ${totalPages}`;
    const labelWidth = fontRegular.widthOfTextAtSize(pageLabel, 8.5);
    targetPage.drawText(pageLabel, {
      x: pageWidth - marginX - labelWidth,
      y: 22,
      size: 8.5,
      font: fontRegular,
      color: inkMuted,
    });
  }

  return await pdfDoc.save();
}

/**
 * Merges multiple PDFs and non-PDF documents (images, TXT, MD, CSV, JSON, DOCX, HTML)
 * into a single unified PDF file in exact user order.
 */
export async function mergeDocumentsToPdf(
  files: UploadedDocInput[],
  options: {
    includeCover?: boolean;
    includeDividers?: boolean;
    pageRanges?: string[];
  }
): Promise<{ pdfBytes: Uint8Array; totalPages: number; fileBreakdown: { name: string; pages: number }[] }> {
  const mergedPdf = await PDFDocument.create();
  const fontRegular = await mergedPdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await mergedPdf.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 48;
  const contentWidth = pageWidth - marginX * 2;
  const inkDark = rgb(0.06, 0.09, 0.16);
  const inkMuted = rgb(0.39, 0.45, 0.55);
  const accentBlue = rgb(0.11, 0.31, 0.85);
  const borderGray = rgb(0.88, 0.91, 0.94);

  const fileBreakdown: { name: string; pages: number }[] = [];

  let coverPage: PDFPage | null = null;
  if (options.includeCover) {
    coverPage = mergedPdf.addPage([pageWidth, pageHeight]);
    coverPage.drawText('Combined Document Package', {
      x: marginX,
      y: pageHeight - 90,
      size: 24,
      font: fontBold,
      color: inkDark,
    });
    coverPage.drawText(
      toWinAnsiSafe(`Generated ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`),
      {
        x: marginX,
        y: pageHeight - 114,
        size: 10,
        font: fontRegular,
        color: inkMuted,
      }
    );
    coverPage.drawLine({
      start: { x: marginX, y: pageHeight - 130 },
      end: { x: pageWidth - marginX, y: pageHeight - 130 },
      thickness: 1.5,
      color: accentBlue,
    });
  }

  for (let idx = 0; idx < files.length; idx++) {
    const file = files[idx];
    const inspected = await inspectUploadedFile(file);
    const rangeStr = options.pageRanges?.[idx];
    let addedPagesForFile = 0;

    if (options.includeDividers) {
      const divPage = mergedPdf.addPage([pageWidth, pageHeight]);
      divPage.drawText(`Document ${String(idx + 1).padStart(2, '0')}`, {
        x: marginX,
        y: pageHeight / 2 + 30,
        size: 12,
        font: fontBold,
        color: accentBlue,
      });
      const nameLines = wrapLines(file.originalname, fontBold, 20, contentWidth);
      let y = pageHeight / 2;
      for (const nl of nameLines) {
        divPage.drawText(nl, { x: marginX, y, size: 20, font: fontBold, color: inkDark });
        y -= 26;
      }
      divPage.drawText(
        toWinAnsiSafe(
          `Format: ${inspected.ext.toUpperCase()}  |  Size: ${(file.size / 1024).toFixed(1)} KB`
        ),
        {
          x: marginX,
          y: y - 8,
          size: 10,
          font: fontRegular,
          color: inkMuted,
        }
      );
      addedPagesForFile += 1;
    }

    if (inspected.isPdf) {
      const srcDoc = await PDFDocument.load(file.buffer, { ignoreEncryption: true });
      const targetIndices = parsePageRange(rangeStr, srcDoc.getPageCount());
      const copiedPages = await mergedPdf.copyPages(srcDoc, targetIndices);
      for (const cp of copiedPages) {
        mergedPdf.addPage(cp);
        addedPagesForFile += 1;
      }
    } else if (inspected.isImage && ['png', 'jpg', 'jpeg'].includes(inspected.ext)) {
      const imgPage = mergedPdf.addPage([pageWidth, pageHeight]);
      const embedded =
        inspected.ext === 'png'
          ? await mergedPdf.embedPng(file.buffer)
          : await mergedPdf.embedJpg(file.buffer);
      const maxW = contentWidth;
      const maxH = pageHeight - 140;
      const scale = Math.min(maxW / embedded.width, maxH / embedded.height, 1);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;
      imgPage.drawText(toWinAnsiSafe(file.originalname), {
        x: marginX,
        y: pageHeight - 48,
        size: 11,
        font: fontBold,
        color: inkDark,
      });
      imgPage.drawImage(embedded, {
        x: (pageWidth - drawW) / 2,
        y: (pageHeight - drawH) / 2,
        width: drawW,
        height: drawH,
      });
      addedPagesForFile += 1;
    } else {
      const textBody = inspected.extractedText || `[Binary or empty file: ${file.originalname}]`;
      const lines = wrapLines(textBody, fontRegular, 10, contentWidth);
      let textPage = mergedPdf.addPage([pageWidth, pageHeight]);
      addedPagesForFile += 1;
      textPage.drawText(toWinAnsiSafe(file.originalname), {
        x: marginX,
        y: pageHeight - 44,
        size: 11,
        font: fontBold,
        color: inkDark,
      });
      textPage.drawLine({
        start: { x: marginX, y: pageHeight - 52 },
        end: { x: pageWidth - marginX, y: pageHeight - 52 },
        thickness: 0.75,
        color: borderGray,
      });
      let y = pageHeight - 72;
      for (const line of lines) {
        if (y < 52) {
          textPage = mergedPdf.addPage([pageWidth, pageHeight]);
          addedPagesForFile += 1;
          y = pageHeight - 52;
        }
        if (line.length > 0) {
          textPage.drawText(line, {
            x: marginX,
            y,
            size: 10,
            font: fontRegular,
            color: inkDark,
          });
        }
        y -= 14;
      }
    }

    fileBreakdown.push({ name: file.originalname, pages: addedPagesForFile });
  }

  // Populate Cover TOC after knowing page counts
  if (coverPage) {
    let tocY = pageHeight - 165;
    coverPage.drawText('Included Documents', {
      x: marginX,
      y: tocY,
      size: 12,
      font: fontBold,
      color: inkDark,
    });
    tocY -= 22;
    for (let i = 0; i < fileBreakdown.length; i++) {
      if (tocY < 70) break;
      const item = fileBreakdown[i];
      const row = toWinAnsiSafe(`${i + 1}. ${item.name}`);
      const pageTxt = `${item.pages} page${item.pages === 1 ? '' : 's'}`;
      coverPage.drawText(row.slice(0, 72), {
        x: marginX,
        y: tocY,
        size: 10.5,
        font: fontRegular,
        color: inkDark,
      });
      const pw = fontRegular.widthOfTextAtSize(pageTxt, 10.5);
      coverPage.drawText(pageTxt, {
        x: pageWidth - marginX - pw,
        y: tocY,
        size: 10.5,
        font: fontRegular,
        color: inkMuted,
      });
      tocY -= 20;
    }
  }

  const pdfBytes = await mergedPdf.save();
  return {
    pdfBytes,
    totalPages: mergedPdf.getPageCount(),
    fileBreakdown,
  };
}
