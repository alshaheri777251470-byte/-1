import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Download, FileSpreadsheet, MessageCircle, Printer, Share2 } from 'lucide-react';
import { useSecurity } from '../context/SecurityContext';
import { BISMILLAH, getTodayInfo } from '../utils/dateAndId';
import {
  downloadPrintableHtml,
  escapeHtml,
  exportRowsToCsv,
  exportRowsToExcelHtml,
  triggerWindowPrintSafely,
} from '../utils/exporters';

export interface ExportShareProps {
  title: string;
  subtitle?: string;
  systemName?: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  whatsappNumber?: string;
  onNotify?: (msg: string) => void;
  onLoggedExport?: (formatLabel: string) => void;
  buttonLabel?: string;
}

export const ExportShareMenu: React.FC<ExportShareProps> = ({
  title,
  subtitle = 'بيانات مفلترة حسب الاختيار الحالي',
  systemName = 'نظام مرتكز – للإدارة والمعلومات والأرشفة الشاملة',
  headers,
  rows,
  whatsappNumber = '',
  onNotify,
  onLoggedExport,
  buttonLabel = 'تصدير / مشاركة',
}) => {
  const { requestOwnerPermission } = useSecurity();
  const [open, setOpen] = useState(false);
  const [printMode, setPrintMode] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const today = getTodayInfo();

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleAfterPrint = () => {
      document.body.classList.remove('printing-export-sheet');
      setPrintMode(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('printing-export-sheet');
    };
  }, []);

  const buildShareText = () => {
    const lines = [
      `*${BISMILLAH}*`,
      `*${title}*`,
      `📌 ${systemName}`,
      `📅 ${today.dayName} ${today.hijri} (${today.iso})`,
      `📊 إجمالي السجلات المفلترة: ${rows.length}`,
      `────────────────────`,
    ];
    if (rows.length === 0) {
      lines.push('لا توجد بيانات مطابقة للفلتر الحالي.');
    } else {
      rows.slice(0, 25).forEach((row, idx) => {
        const summaryParts = headers
          .map((h, i) => (row[i] !== undefined && String(row[i]).trim() ? `${h}: ${row[i]}` : ''))
          .filter(Boolean)
          .join(' | ');
        lines.push(`${idx + 1}. ${summaryParts}`);
      });
      if (rows.length > 25) {
        lines.push(`... والمزيد (${rows.length - 25} سجل إضافي في ملف Excel / PDF)`);
      }
    }
    return lines.join('\n');
  };

  const safeFileBase = `${title.replace(/[\\/:*?"<>|]/g, '_')}_${today.iso}`;

  const handleExportExcel = () => {
    setOpen(false);
    requestOwnerPermission(`تصدير إلى Excel: ${title}`, () => {
      exportRowsToExcelHtml(title, headers, rows, `${safeFileBase}.xls`);
      onLoggedExport?.(`${title} (Excel - ${rows.length} سجل)`);
      onNotify?.(`تم تصدير ${rows.length} سجل مفلتر إلى Excel`);
    });
  };

  const handleExportCsv = () => {
    setOpen(false);
    requestOwnerPermission(`تصدير إلى CSV: ${title}`, () => {
      exportRowsToCsv(headers, rows, `${safeFileBase}.csv`);
      onLoggedExport?.(`${title} (CSV - ${rows.length} سجل)`);
      onNotify?.(`تم تصدير ${rows.length} سجل مفلتر إلى CSV`);
    });
  };

  const handleDownloadPrintableHtml = () => {
    setOpen(false);
    if (rows.length === 0) {
      onNotify?.('لا توجد سجلات مطابقة للفلتر الحالي لتصديرها للطباعة.');
      return;
    }
    requestOwnerPermission(`تصدير صفحة طباعة HTML: ${title}`, () => {
      const tableHtml = `<table><thead><tr><th>#</th>${headers
        .map((h) => `<th>${escapeHtml(h)}</th>`)
        .join('')}</tr></thead><tbody>${rows
        .map(
          (row, rIdx) =>
            `<tr><td>${rIdx + 1}</td>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
        )
        .join('')}</tbody></table>`;
      downloadPrintableHtml(title, `${systemName} · ${subtitle} · (${rows.length} سجل)`, tableHtml, `${safeFileBase}_print.html`);
      onLoggedExport?.(`${title} (HTML للطباعة - ${rows.length} سجل)`);
      onNotify?.('تم تنزيل صفحة طباعة HTML جاهزة لفتحها وطباعتها في أي متصفح أو آيفون');
    });
  };

  const handlePrintPdf = () => {
    setOpen(false);
    if (rows.length === 0) {
      onNotify?.('لا توجد سجلات مطابقة للفلتر الحالي للطباعة.');
      return;
    }
    requestOwnerPermission(`طباعة / تصدير PDF: ${title}`, () => {
      setPrintMode(true);
      triggerWindowPrintSafely({
        bodyClass: 'printing-export-sheet',
        onCleanup: () => setPrintMode(false),
        onUnsupported: () => {
          onNotify?.('المتصفح أو وضع التطبيق قيّد نافذة الطباعة المباشرة؛ جاري تنزيل ملف HTML جاهز للطباعة.');
          handleDownloadPrintableHtml();
        },
      });
      onLoggedExport?.(`${title} (PDF - ${rows.length} سجل)`);
    });
  };

  const whatsappUrl = (() => {
    const text = encodeURIComponent(buildShareText());
    const cleanPhone = (whatsappNumber || '').replace(/[^0-9]/g, '');
    return cleanPhone ? `https://wa.me/${cleanPhone}?text=${text}` : `https://api.whatsapp.com/send?text=${text}`;
  })();

  const handleWhatsappShare = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    setOpen(false);
    requestOwnerPermission(`مشاركة عبر واتساب: ${title}`, async () => {
      try {
        await navigator.clipboard.writeText(buildShareText());
      } catch {
        // Clipboard optional
      }
      onLoggedExport?.(`${title} (WhatsApp)`);
      onNotify?.('تم نسخ نص التقرير المفلتر وتجهيز الإرسال عبر واتساب');
      const a = document.createElement('a');
      a.href = whatsappUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    });
  };

  const handleSystemShare = () => {
    setOpen(false);
    requestOwnerPermission(`مشاركة ونسخ التقرير: ${title}`, async () => {
      const text = buildShareText();
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title, text });
          onLoggedExport?.(`${title} (مشاركة مباشرة)`);
          onNotify?.('تمت مشاركة التقرير المفلتر بنجاح');
          return;
        } catch {
          // User canceled or unsupported payload; fallback to clipboard
        }
      }
      try {
        await navigator.clipboard.writeText(text);
        onLoggedExport?.(`${title} (نسخ للمشاركة)`);
        onNotify?.('تم نسخ التقرير المفلتر للحافظة لمشاركته في أي تطبيق');
      } catch {
        exportRowsToCsv(headers, rows, `${safeFileBase}.csv`);
        onNotify?.('تم تنزيل التقرير كملف CSV للمشاركة');
      }
    });
  };

  return (
    <div className="no-print relative inline-block" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-teal-600 bg-teal-50/70 px-3.5 py-2 text-xs font-bold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-200 dark:hover:bg-teal-900/60 whitespace-nowrap"
      >
        <Share2 className="h-4 w-4" />
        <span>{buttonLabel}</span>
        <span className="rounded-md bg-teal-600/15 px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
          {rows.length}
        </span>
        <ChevronDown className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute left-0 z-50 mt-1.5 w-60 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-1.5 text-right shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="border-b border-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
            تصدير البيانات المفلترة ({rows.length} سجل)
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={handleExportExcel}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <span>تصدير إلى Excel (.xls)</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handleExportCsv}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Download className="h-4 w-4 text-teal-600" />
            <span>تصدير Excel CSV (.csv)</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handlePrintPdf}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Printer className="h-4 w-4 text-[#0F2537] dark:text-sky-400" />
            <span>طباعة / حفظ PDF مباشر</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handleDownloadPrintableHtml}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Download className="h-4 w-4 text-sky-600" />
            <span>ملف HTML للطباعة (بديل الجوال)</span>
          </button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            role="menuitem"
            onClick={handleWhatsappShare}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
          >
            <MessageCircle className="h-4 w-4" />
            <span>إرسال عبر واتساب (WhatsApp)</span>
          </a>
          <button
            type="button"
            role="menuitem"
            onClick={handleSystemShare}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Share2 className="h-4 w-4 text-amber-600" />
            <span>مشاركة عبر أي تطبيق</span>
          </button>
        </div>
      )}

      {printMode &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="mortakiz-print-sheet" dir="rtl" className="hidden bg-white p-6 text-right text-slate-900 print:block">
            <div className="mb-4 flex items-center justify-between border-b-2 border-[#0F2537] pb-4">
              <div className="flex items-center gap-3">
                <img src="/icon.svg" alt="شعار نظام مرتكز" className="h-12 w-12 rounded-xl border border-slate-200" />
                <div>
                  <p className="text-xs font-bold text-teal-700">{BISMILLAH}</p>
                  <h1 className="text-lg font-bold text-[#0F2537]">{systemName}</h1>
                  <p className="text-xs text-slate-600">{title} · {subtitle}</p>
                </div>
              </div>
              <div className="text-left text-xs text-slate-600">
                <p>التاريخ: {today.dayName} {today.hijri}</p>
                <p>الميلادي: {today.iso}</p>
                <p>السجلات المفلترة: {rows.length}</p>
              </div>
            </div>

            {rows.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">لا توجد سجلات مطابقة للفلتر الحالي.</p>
            ) : (
              <table className="w-full border-collapse text-right text-xs">
                <thead>
                  <tr className="bg-[#0F2537] text-white">
                    <th className="border border-slate-300 px-2.5 py-2">#</th>
                    {headers.map((h) => (
                      <th key={h} className="border border-slate-300 px-2.5 py-2 font-bold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, rIdx) => (
                    <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50' : ''}>
                      <td className="border border-slate-300 px-2.5 py-2 font-mono">{rIdx + 1}</td>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="border border-slate-300 px-2.5 py-2">
                          {String(cell ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
