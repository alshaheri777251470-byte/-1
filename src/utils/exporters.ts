import { isNativeIos } from '../native/mortakizNativeBridge';
import { saveBackupToIosSandbox, shareIosSandboxFile } from '../storage/iosFileStorage';
import { MortakizState } from '../types/mortakiz';
import { BISMILLAH, getTodayInfo } from './dateAndId';

export function sanitizeExportFilename(filename: string, fallback = 'export.bin'): string {
  const cleaned = String(filename || '')
    .replace(/\.{2,}/g, '_')
    .replace(/[\x00-\x1f\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || fallback).slice(0, 180);
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (!str) return '';
  const trimmedStart = str.replace(/^ +/, '');
  const firstChar = trimmedStart.charAt(0);
  // Neutralize formula injection (=, @, tab, CR, or formula-like +/- that is not a plain signed number)
  const isPlainSignedNumber = /^[+-]\d+(?:\.\d+)?$/.test(trimmedStart.trim());
  const isFormulaStart =
    firstChar === '=' ||
    firstChar === '@' ||
    firstChar === '\t' ||
    firstChar === '\r' ||
    ((firstChar === '+' || firstChar === '-') && !isPlainSignedNumber);
  return isFormulaStart ? `'${str}` : str;
}

export function downloadRawBlob(blob: Blob, filename: string): void {
  const safeFilename = sanitizeExportFilename(filename);
  if (isNativeIos()) {
    saveBackupToIosSandbox(safeFilename, blob)
      .then((res) => {
        if (res.ok && res.relativePath) {
          return shareIosSandboxFile(res.relativePath);
        }
        return false;
      })
      .catch(() => {});
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBlob(content: string, filename: string, mimeType: string): void {
  downloadRawBlob(new Blob([content], { type: mimeType }), filename);
}

export async function shareOrDownloadBinaryFile(
  blob: Blob,
  filename: string,
  title = 'نسخة احتياطية - نظام مرتكز',
  text = 'نسخة احتياطية كاملة وموثقة من بيانات نظام مرتكز.'
): Promise<{ method: 'share' | 'download' | 'cancelled' }> {
  const safeFilename = sanitizeExportFilename(filename);
  if (isNativeIos()) {
    const saved = await saveBackupToIosSandbox(safeFilename, blob);
    if (saved.ok && saved.relativePath) {
      const shared = await shareIosSandboxFile(saved.relativePath);
      return { method: shared ? 'share' : 'download' };
    }
  }

  const mimeType = blob.type || 'application/octet-stream';
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
    try {
      const file = new File([blob], safeFilename, { type: mimeType });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title,
          text,
        });
        return { method: 'share' };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { method: 'cancelled' };
      }
    }
  }
  downloadRawBlob(blob, safeFilename);
  return { method: 'download' };
}

export async function shareOrDownloadBackupFile(
  content: string,
  filename: string,
  title = 'نسخة احتياطية - نظام مرتكز',
  text = 'نسخة احتياطية كاملة وموثقة من بيانات نظام مرتكز.'
): Promise<{ method: 'share' | 'download' | 'cancelled' }> {
  const mimeType = 'application/json;charset=utf-8';
  return shareOrDownloadBinaryFile(new Blob([content], { type: mimeType }), filename, title, text);
}

export function exportRowsToCsv(headers: string[], rows: Array<Array<string | number>>, filename: string): void {
  const all = [headers, ...rows];
  const csv =
    '\uFEFF' +
    all
      .map((r) => r.map((c) => `"${sanitizeCsvCell(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
  downloadBlob(csv, filename, 'text/csv;charset=utf-8;');
}

// Security fix: escape HTML special characters in exported documents
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function exportRowsToExcelHtml(title: string, headers: string[], rows: Array<Array<string | number>>, filename: string): void {
  const html = `
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" dir="rtl" lang="ar">
<head><meta charset="UTF-8"><style>table{border-collapse:collapse;font-family:Tahoma,Arial;}th,td{border:1px solid #cbd5e1;padding:6px 10px;text-align:right;}th{background:#0F2537;color:#ffffff;font-weight:bold;}</style></head>
<body>
<h3>${escapeHtml(title)}</h3>
<table>
<thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>
</table>
</body>
</html>`;
  downloadBlob('\uFEFF' + html, filename, 'application/vnd.ms-excel;charset=utf-8;');
}

export function exportReportToWord(title: string, subtitle: string, htmlBody: string, filename: string): void {
  const docHtml = `
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" dir="rtl" lang="ar">
<head><meta charset="UTF-8"><style>
body{font-family:"IBM Plex Sans Arabic",Tahoma,Arial,sans-serif;direction:rtl;line-height:1.7;color:#0f172a;}
h1,h2,h3{color:#0F2537;}
table{width:100%;border-collapse:collapse;margin:12px 0;}
th,td{border:1px solid #cbd5e1;padding:8px;text-align:right;font-size:12pt;}
th{background:#e2e8f0;color:#0F2537;}
</style></head>
<body>
<p style="text-align:center;font-weight:bold;color:#0F2537;">${escapeHtml(BISMILLAH)}</p>
<h2>${escapeHtml(title)}</h2>
<p style="color:#475569;">${escapeHtml(subtitle)}</p>
<hr/>
${htmlBody}
</body>
</html>`;
  downloadBlob('\uFEFF' + docHtml, filename, 'application/msword;charset=utf-8;');
}

export function buildWhatsappSummary(state: MortakizState, targetDate?: string): string {
  const t = getTodayInfo();
  const dateStr = targetDate || t.iso;
  const acts = state.dailyActivities.filter((a) => !a.archived && a.date === dateStr);
  const list = acts.length ? acts : state.dailyActivities.filter((a) => !a.archived).slice(0, 5);
  const lines = [
    `*${BISMILLAH}*`,
    `*التقرير اليومي الموحد — ${state.meta.uzlah}*`,
    `📍 ${state.meta.district} – ${state.meta.governorate}`,
    `📅 ${t.dayName} ${t.hijri} | ${dateStr}`,
    `────────────────────`,
  ];
  if (!list.length) {
    lines.push('لا توجد أنشطة مسجلة لهذا التاريخ.');
  } else {
    list.forEach((a, idx) => {
      lines.push(`*${idx + 1}. ${a.title}* (${a.type})`);
      lines.push(`   • النطاق: ${a.village}${a.targetName ? ` (${a.targetName})` : ''}`);
      lines.push(`   • الأعمال: ${a.works}`);
      if (a.results) lines.push(`   • النتائج: ${a.results}`);
      if (a.beneficiaries) lines.push(`   • المستفيدون: ${a.beneficiaries}`);
    });
  }
  lines.push(`────────────────────`);
  lines.push(`✍️ رفع: ${state.central.managerName}`);
  return lines.join('\n');
}

export function parseCsvText(text: string): { headers: string[]; rows: string[][] } {
  const clean = text.replace(/^\uFEFF/, '');
  const parsedRows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(cell.trim());
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) {
        parsedRows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) {
      parsedRows.push(row);
    }
  }

  if (!parsedRows.length) return { headers: [], rows: [] };
  const [headers, ...rows] = parsedRows;
  return { headers, rows };
}

export function parseCoordinates(coords: string): { lat: number; lng: number } | null {
  if (!coords) return null;
  const parts = coords.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
  if (parts[0] < -90 || parts[0] > 90 || parts[1] < -180 || parts[1] > 180) return null;
  return { lat: parts[0], lng: parts[1] };
}

export function buildPrintableHtmlDocument(title: string, subtitle: string, htmlBody: string): string {
  const t = getTodayInfo();
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: "IBM Plex Sans Arabic", Tahoma, Arial, sans-serif; direction: rtl; background: #fff; color: #0f172a; margin: 0; padding: 20px; line-height: 1.65; }
    .header { border-bottom: 2px solid #0F2537; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .bismillah { color: #0d9488; font-weight: 700; font-size: 13px; margin: 0 0 4px; }
    h1 { color: #0F2537; font-size: 20px; margin: 0 0 4px; }
    h3 { color: #0F2537; font-size: 15px; margin: 16px 0 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; break-after: avoid; }
    .sub { color: #475569; font-size: 12px; margin: 0; }
    .meta { font-size: 12px; color: #475569; text-align: left; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0 16px; font-size: 12px; page-break-inside: auto; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right; vertical-align: top; }
    th { background: #0F2537; color: #fff; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    .toolbar { margin-bottom: 16px; display: flex; gap: 8px; }
    .print-btn { background: #0F2537; color: #fff; border: 0; border-radius: 8px; padding: 8px 16px; cursor: pointer; font-weight: 700; }
    @media print { .toolbar { display: none !important; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <button type="button" class="print-btn" onclick="window.print()">طباعة / حفظ كملف PDF</button>
  </div>
  <div class="header">
    <div>
      <p class="bismillah">${escapeHtml(BISMILLAH)}</p>
      <h1>${escapeHtml(title)}</h1>
      <p class="sub">${escapeHtml(subtitle)}</p>
    </div>
    <div class="meta">
      <div>${escapeHtml(t.dayName)} ${escapeHtml(t.hijri)}</div>
      <div>${escapeHtml(t.iso)}</div>
    </div>
  </div>
  ${htmlBody}
</body>
</html>`;
}

export function downloadPrintableHtml(title: string, subtitle: string, htmlBody: string, filename: string): void {
  const safeName = filename.endsWith('.html') ? filename : `${filename}.html`;
  downloadBlob(buildPrintableHtmlDocument(title, subtitle, htmlBody), safeName, 'text/html;charset=utf-8;');
}

export function triggerWindowPrintSafely(options: {
  bodyClass?: string;
  onBeforePrint?: () => void;
  onCleanup?: () => void;
  onUnsupported?: () => void;
}): void {
  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    options.onCleanup?.();
    options.onUnsupported?.();
    return;
  }

  let cleaned = false;
  const startTime = Date.now();
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (options.bodyClass) {
      document.body.classList.remove(options.bodyClass);
    }
    window.removeEventListener('afterprint', cleanup);
    document.removeEventListener('visibilitychange', onVisChange);
    options.onCleanup?.();
  };

  const onVisChange = () => {
    if (document.visibilityState === 'visible' && Date.now() - startTime > 800) {
      setTimeout(cleanup, 300);
    }
  };

  if (options.bodyClass) {
    document.body.classList.add(options.bodyClass);
  }
  options.onBeforePrint?.();
  window.addEventListener('afterprint', cleanup);
  document.addEventListener('visibilitychange', onVisChange);

  // Generous 30s safety fallback in case afterprint does not fire on iOS PWA / embedded webviews
  setTimeout(cleanup, 30000);

  requestAnimationFrame(() => {
    setTimeout(() => {
      try {
        window.print();
      } catch {
        cleanup();
        options.onUnsupported?.();
      }
    }, 80);
  });
}
