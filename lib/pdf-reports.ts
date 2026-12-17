'use client';

import type { ErpSettings } from './types';
import { DEFAULT_APP_LOGO_URL, DEFAULT_APP_NAME, DEFAULT_APP_VERSION } from './brand';

export interface PdfFilterBadge {
  label: string;
  value: string;
}

export interface PdfSummaryStat {
  label: string;
  value: string;
}

export interface PdfTableColumn {
  header: string;
  align?: 'left' | 'right' | 'center';
  width?: number;
}

export interface PdfReportRequest {
  settings: ErpSettings;
  title: string;
  subtitle?: string;
  fileName: string;
  filters: PdfFilterBadge[];
  stats?: PdfSummaryStat[];
  columns: PdfTableColumn[];
  rows: (string | number)[][];
  totalsRow?: (string | number)[];
  orientation?: 'portrait' | 'landscape';
}

interface LoadedImage {
  dataUrl: string;
  width: number;
  height: number;
}

function loadImageAsPngDataUrl(src: string): Promise<LoadedImage | null> {
  return new Promise((resolve) => {
    if (!src || typeof window === 'undefined') {
      resolve(null);
      return;
    }
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        // Cap canvas dimensions for crisp, lightweight PDF embedding
        const maxDim = 600;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          width: cw,
          height: ch,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function getCompanyInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 1 && !['de', 'del', 'la', 'las', 'el', 'los', 'y', 's.l.', 's.a.'].includes(w.toLowerCase()));
  if (words.length === 0) return name.slice(0, 2).toUpperCase() || 'EM';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function formatNowEs(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function slugifyFileName(base: string): string {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const clean = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${clean || 'informe_minetrace'}_${stamp}.pdf`;
}

/**
 * Generates and downloads a formatted MINETRACE PDF report using the official template:
 * 1. Top App Header Bar: Small app logo + small two-tone MINETRACE name + timestamp.
 * 2. Below App Header: Prominent larger Company Logo + prominent Company Name & fiscal details.
 * 3. Report title, active filters summary block, KPI summary strip, and paginated table.
 */
export async function downloadErpPdfReport(req: PdfReportRequest): Promise<void> {
  const [{ jsPDF }, autoTableMod] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const autoTable = autoTableMod.default;

  const orientation =
    req.orientation ?? (req.columns.length >= 7 ? 'landscape' : 'portrait');

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  const appName = DEFAULT_APP_NAME;
  const appLogoUrl = DEFAULT_APP_LOGO_URL;
  const companyName = req.settings?.general?.company_name?.trim() || 'Empresa';
  const companyLogoUrl = req.settings?.general?.company_logo_url?.trim() || '';
  const companyCif = req.settings?.general?.quarry_cif?.trim() || '';
  const companyAddress = req.settings?.general?.address?.trim() || '';
  const companyPhone = req.settings?.general?.phone?.trim() || '';
  const companyEmail = req.settings?.general?.email?.trim() || '';

  const [appLogoImg, companyLogoImg] = await Promise.all([
    loadImageAsPngDataUrl(appLogoUrl),
    companyLogoUrl ? loadImageAsPngDataUrl(companyLogoUrl) : Promise.resolve(null),
  ]);

  const generatedAt = formatNowEs();

  // =========================================================================
  // 1. TOP APPLICATION HEADER (Small App Logo + Small Two-Tone App Name)
  // =========================================================================
  const appBarHeight = 13;
  doc.setFillColor(248, 250, 252); // slate-50
  doc.rect(0, 0, pageWidth, appBarHeight, 'F');
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.setLineWidth(0.3);
  doc.line(0, appBarHeight, pageWidth, appBarHeight);

  let appTextX = marginX;
  if (appLogoImg) {
    const logoH = 7;
    const logoW = Math.min(18, (appLogoImg.width / appLogoImg.height) * logoH);
    const logoY = (appBarHeight - logoH) / 2;
    doc.addImage(appLogoImg.dataUrl, 'PNG', marginX, logoY, logoW, logoH);
    appTextX = marginX + logoW + 2.4;
  }

  // Draw small application name (two-tone MINE + TRACE when matching MINETRACE)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const appTextY = appBarHeight / 2 + 1.1;
  if (appName.toUpperCase() === 'MINETRACE') {
    doc.setTextColor(0, 119, 200); // Logo cobalt blue (#0077C8)
    doc.text('MINE', appTextX, appTextY);
    const mineW = doc.getTextWidth('MINE');
    doc.setTextColor(217, 119, 6); // Logo amber/orange (#D97706)
    doc.text('TRACE', appTextX + mineW, appTextY);
    const traceW = doc.getTextWidth('TRACE');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(` · ${DEFAULT_APP_VERSION}`, appTextX + mineW + traceW, appTextY);
  } else {
    doc.setTextColor(15, 23, 42);
    doc.text(appName, appTextX, appTextY);
  }

  // Right side of app bar: emission metadata
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139); // slate-500
  doc.text(`Informe ERP · Emitido el ${generatedAt}`, pageWidth - marginX, appTextY, {
    align: 'right',
  });

  // =========================================================================
  // 2. COMPANY BRAND SECTION BELOW HEADER (Larger Company Logo + Company Name)
  // =========================================================================
  let cursorY = appBarHeight + 5;
  const companyBlockH = 20;

  let companyTextX = marginX;
  if (companyLogoImg) {
    const maxLogoH = 17;
    const maxLogoW = 38;
    const ratio = companyLogoImg.width / companyLogoImg.height;
    let drawH = maxLogoH;
    let drawW = drawH * ratio;
    if (drawW > maxLogoW) {
      drawW = maxLogoW;
      drawH = drawW / ratio;
    }
    const drawY = cursorY + (companyBlockH - drawH) / 2;
    doc.addImage(companyLogoImg.dataUrl, 'PNG', marginX, drawY, drawW, drawH);
    companyTextX = marginX + drawW + 5;
  } else {
    // Larger corporate emblem fallback when no custom company image has been uploaded yet
    const boxSize = 16;
    const boxY = cursorY + (companyBlockH - boxSize) / 2;
    doc.setFillColor(15, 23, 42); // slate-900
    doc.roundedRect(marginX, boxY, boxSize, boxSize, 2.2, 2.2, 'F');
    doc.setDrawColor(217, 119, 6); // amber-600 subtle top accent line inside crest
    doc.setLineWidth(0.7);
    doc.line(marginX + 2, boxY + 2, marginX + boxSize - 2, boxY + 2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(255, 255, 255);
    doc.text(
      getCompanyInitials(companyName),
      marginX + boxSize / 2,
      boxY + boxSize / 2 + 2,
      { align: 'center' },
    );
    companyTextX = marginX + boxSize + 5;
  }

  // Prominent Company Name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  doc.setTextColor(15, 23, 42); // slate-900
  const maxCompanyTextW = pageWidth - marginX - companyTextX;
  const companyNameLines = doc.splitTextToSize(companyName, maxCompanyTextW);
  doc.text(companyNameLines[0] || companyName, companyTextX, cursorY + 7.5);

  // Company details line(s)
  const metaLine1 = [companyCif ? `CIF: ${companyCif}` : '', companyAddress]
    .filter(Boolean)
    .join('  ·  ');
  const metaLine2 = [companyPhone ? `Tel: ${companyPhone}` : '', companyEmail]
    .filter(Boolean)
    .join('  ·  ');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105); // slate-600
  if (metaLine1) {
    const wrapped1 = doc.splitTextToSize(metaLine1, maxCompanyTextW);
    doc.text(wrapped1[0], companyTextX, cursorY + 12.8);
  }
  if (metaLine2) {
    const wrapped2 = doc.splitTextToSize(metaLine2, maxCompanyTextW);
    doc.text(wrapped2[0], companyTextX, cursorY + 17);
  }

  cursorY += companyBlockH + 2.5;

  // Dual-tone divider beneath company block
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
  doc.setDrawColor(217, 119, 6); // amber accent segment
  doc.setLineWidth(0.9);
  doc.line(marginX, cursorY, marginX + 36, cursorY);

  cursorY += 6;

  // =========================================================================
  // 3. REPORT TITLE & ACTIVE FILTERS SUMMARY
  // =========================================================================
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(15, 23, 42);
  doc.text(req.title, marginX, cursorY);

  if (req.subtitle) {
    cursorY += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(req.subtitle, marginX, cursorY);
  }

  cursorY += 4;

  // Active filters box
  const activeFilters = req.filters.filter((f) => f.value && f.value.trim().length > 0);
  const filterSummaryText =
    activeFilters.length > 0
      ? activeFilters.map((f) => `${f.label}: ${f.value}`).join('   |   ')
      : 'Sin filtros específicos (listado completo de registros)';

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  const filterLines = doc.splitTextToSize(
    `Filtros aplicados: ${filterSummaryText}`,
    contentWidth - 6,
  );
  const filterBoxH = Math.max(7.5, filterLines.length * 3.8 + 3.5);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, cursorY, contentWidth, filterBoxH, 1.5, 1.5, 'FD');

  doc.setTextColor(51, 65, 85); // slate-700
  doc.text(filterLines, marginX + 3, cursorY + 4.8);

  cursorY += filterBoxH + 4;

  // =========================================================================
  // 4. OPTIONAL KPI SUMMARY STRIP (MATCHING FILTERED ROWS)
  // =========================================================================
  if (req.stats && req.stats.length > 0) {
    const statCount = Math.min(req.stats.length, 5);
    const gap = 3;
    const cardW = (contentWidth - gap * (statCount - 1)) / statCount;
    const cardH = 13;

    req.stats.slice(0, statCount).forEach((stat, idx) => {
      const sx = marginX + idx * (cardW + gap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.roundedRect(sx, cursorY, cardW, cardH, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(stat.label, sx + 3, cursorY + 4.8);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(stat.value, sx + 3, cursorY + 10.3);
    });

    cursorY += cardH + 4.5;
  }

  // =========================================================================
  // 5. PAGINATED DATA TABLE
  // =========================================================================
  const columnStyles: Record<number, { halign?: 'left' | 'right' | 'center'; cellWidth?: number }> = {};
  req.columns.forEach((col, i) => {
    columnStyles[i] = {
      halign: col.align ?? 'left',
      ...(col.width ? { cellWidth: col.width } : {}),
    };
  });

  const bodyRows =
    req.rows.length > 0
      ? req.rows
      : [
          [
            'No hay registros que coincidan con los filtros seleccionados.',
            ...Array(Math.max(0, req.columns.length - 1)).fill(''),
          ],
        ];

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX, bottom: 16, top: 18 },
    head: [req.columns.map((c) => c.header)],
    body: bodyRows,
    foot: req.totalsRow ? [req.totalsRow] : undefined,
    showFoot: req.totalsRow ? 'lastPage' : undefined,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: orientation === 'landscape' ? 7.8 : 8,
      cellPadding: 2.3,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [15, 23, 42], // slate-900
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: orientation === 'landscape' ? 7.8 : 8,
      halign: 'left',
    },
    footStyles: {
      fillColor: [241, 245, 249], // slate-100
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      lineColor: [148, 163, 184],
      lineWidth: 0.3,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles,
    didParseCell: (hookData) => {
      if (hookData.section === 'head' || hookData.section === 'foot') {
        const align = req.columns[hookData.column.index]?.align;
        if (align) hookData.cell.styles.halign = align;
      }
    },
    didDrawPage: (hookData) => {
      // On continuation pages (page > 1), draw a compact top header bar so every page keeps brand identity
      if (hookData.pageNumber > 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(0, 0, pageWidth, 11, 'F');
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.25);
        doc.line(0, 11, pageWidth, 11);

        let x = marginX;
        if (appLogoImg) {
          const lh = 5.5;
          const lw = Math.min(14, (appLogoImg.width / appLogoImg.height) * lh);
          doc.addImage(appLogoImg.dataUrl, 'PNG', marginX, 2.75, lw, lh);
          x = marginX + lw + 2;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        if (appName.toUpperCase() === 'MINETRACE') {
          doc.setTextColor(0, 119, 200);
          doc.text('MINE', x, 7);
          const mw = doc.getTextWidth('MINE');
          doc.setTextColor(217, 119, 6);
          doc.text('TRACE', x + mw, 7);
        } else {
          doc.setTextColor(15, 23, 42);
          doc.text(appName, x, 7);
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(71, 85, 105);
        doc.text(`${companyName}  ·  ${req.title}`, pageWidth - marginX, 7, {
          align: 'right',
        });
      }
    },
  });

  // =========================================================================
  // 6. PAGE FOOTERS ON ALL PAGES
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const footerY = pageHeight - 8;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, footerY - 3.5, pageWidth - marginX, footerY - 3.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${companyName}  ·  ${appName} · ${DEFAULT_APP_VERSION}`, marginX, footerY);
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - marginX, footerY, {
      align: 'right',
    });
  }

  doc.save(slugifyFileName(req.fileName));
}
