import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { useSecurity } from '../context/SecurityContext';
import { CustomFieldDef } from '../types/mortakiz';
import { normalizeArabicSearch } from '../utils/dateAndId';
import { ExportShareMenu } from './ExportShareMenu';

export const SectionCard: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, actions, children, className = '' }) => (
  <section className={`min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 dark:border-slate-700 dark:bg-slate-900 ${className}`}>
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-bold text-[#0F2537] dark:text-white">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {children}
  </section>
);

export const FieldWrapper: React.FC<{
  label: string;
  required?: boolean;
  children: React.ReactNode;
}> = ({ label, required, children }) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
      {label}
      {required && <span className="mr-1 text-red-600">*</span>}
    </label>
    {children}
  </div>
);

export const inputClass =
  'min-h-[44px] w-full max-w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 dark:border-slate-600 dark:bg-slate-800 dark:text-white';

export const btnPrimaryClass =
  'inline-flex min-h-[44px] max-w-full items-center justify-center gap-2 rounded-xl bg-[#0F2537] px-4 py-2 text-center text-sm font-semibold text-white transition-colors hover:bg-[#173650] disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-700 sm:whitespace-nowrap touch-manipulation';

export const btnTealClass =
  'inline-flex min-h-[44px] max-w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-center text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:opacity-50 sm:whitespace-nowrap touch-manipulation';

export const btnOutlineClass =
  'inline-flex min-h-[44px] max-w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-center text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:whitespace-nowrap touch-manipulation';

export const btnDangerClass =
  'inline-flex min-h-[44px] max-w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-center text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300 sm:whitespace-nowrap touch-manipulation';

export interface TableColumn<T> {
  key: string;
  label: string;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

export interface TableExportConfig<T> {
  title: string;
  subtitle?: string;
  systemName?: string;
  headers: string[];
  mapRow: (row: T) => Array<string | number>;
  whatsappNumber?: string;
  onNotify?: (msg: string) => void;
  onLoggedExport?: (formatLabel: string) => void;
}

export function PaginatedDataTable<T extends { id: string }>({
  rows,
  columns,
  searchExtractor,
  emptyTitle = 'لا توجد سجلات مطابقة',
  emptyAction,
  pageSize = 10,
  exportConfig,
}: {
  rows: T[];
  columns: TableColumn<T>[];
  searchExtractor: (row: T) => string;
  emptyTitle?: string;
  emptyAction?: React.ReactNode;
  pageSize?: number;
  exportConfig?: TableExportConfig<T>;
}) {
  const { blockUnauthorizedCopy, isOwnerApproved } = useSecurity();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [sortKey, setSortKey] = useState<string>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const indexedRows = useMemo(
    () =>
      rows.map((r) => ({
        row: r,
        searchNorm: normalizeArabicSearch(searchExtractor(r)),
      })),
    [rows, searchExtractor]
  );

  const filtered = useMemo(() => {
    const q = normalizeArabicSearch(deferredQuery);
    let list = q ? indexedRows.filter((item) => item.searchNorm.includes(q)).map((i) => i.row) : rows;
    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col && col.sortValue) {
        const getVal = col.sortValue;
        list = [...list].sort((a, b) => {
          const av = getVal(a);
          const bv = getVal(b);
          const cmp =
            typeof av === 'number' && typeof bv === 'number'
              ? av - bv
              : String(av).localeCompare(String(bv), 'ar');
          return sortDir === 'asc' ? cmp : -cmp;
        });
      }
    }
    return list;
  }, [indexedRows, rows, deferredQuery, sortKey, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  return (
    <div className="min-w-0 max-w-full space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-0 w-full flex-1 sm:w-auto sm:min-w-[220px] sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="تصفية سريعة في الجدول..."
            className="min-h-[44px] w-full max-w-full rounded-xl border border-slate-300 bg-white pr-9 pl-3 text-base text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-white"
          />
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <div className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
            إجمالي المطابق: {filtered.length} سجل
          </div>
          {exportConfig && (
            <ExportShareMenu
              title={exportConfig.title}
              subtitle={exportConfig.subtitle}
              systemName={exportConfig.systemName}
              headers={exportConfig.headers}
              rows={filtered.map(exportConfig.mapRow)}
              whatsappNumber={exportConfig.whatsappNumber}
              onNotify={exportConfig.onNotify}
              onLoggedExport={exportConfig.onLoggedExport}
            />
          )}
        </div>
      </div>

      {pageRows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center dark:border-slate-700">
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{emptyTitle}</p>
          {emptyAction && <div className="mt-3">{emptyAction}</div>}
        </div>
      ) : (
        <div className="table-scroll-container rounded-xl border border-slate-200 dark:border-slate-700">
          <table className={`w-full border-collapse text-right text-sm ${blockUnauthorizedCopy && !isOwnerApproved ? 'protected-copy-zone' : ''}`}>
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80">
                {columns.map((col) => (
                  <th key={col.key} className="whitespace-nowrap px-3.5 py-3 text-xs font-bold text-[#0F2537] dark:text-slate-200">
                    {col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className="inline-flex items-center gap-1 hover:text-teal-600 dark:hover:text-teal-400"
                      >
                        <span>{col.label}</span>
                        {sortKey === col.key &&
                          (sortDir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />)}
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {pageRows.map((row) => (
                <tr key={row.id} className="fast-table-row hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  {columns.map((col) => (
                    <td key={col.key} className="px-3.5 py-3 align-top text-slate-800 dark:text-slate-200">
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-1 text-xs">
          <span className="tabular-nums text-slate-500 dark:text-slate-400">
            صفحة {safePage} من {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200"
            >
              <ChevronRight className="h-4 w-4" />
              <span>السابق</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200"
            >
              <span>التالي</span>
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export const DynamicCustomFieldsInputs: React.FC<{
  fields: CustomFieldDef[];
  values: Record<string, string | number | boolean | string[]>;
  onChange: (fieldId: string, val: string | number | boolean | string[]) => void;
}> = ({ fields, values, onChange }) => {
  const visible = fields.filter((f) => f.visible);
  if (visible.length === 0) return null;

  return (
    <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-800">
      {visible.map((cf) => {
        const val = values[cf.id] ?? cf.defaultValue ?? '';
        const opts = (cf.options || '')
          .split(/[،,]/)
          .map((s) => s.trim())
          .filter(Boolean);

        if (cf.type === 'textarea') {
          return (
            <FieldWrapper key={cf.id} label={cf.label} required={cf.required}>
              <textarea
                rows={2}
                required={cf.required}
                value={String(val)}
                onChange={(e) => onChange(cf.id, e.target.value)}
                className={inputClass}
              />
            </FieldWrapper>
          );
        }
        if (cf.type === 'select') {
          return (
            <FieldWrapper key={cf.id} label={cf.label} required={cf.required}>
              <select
                required={cf.required}
                value={String(val)}
                onChange={(e) => onChange(cf.id, e.target.value)}
                className={inputClass}
              >
                <option value="">اختر...</option>
                {opts.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </FieldWrapper>
          );
        }
        if (cf.type === 'multiselect') {
          const selectedArr = Array.isArray(val) ? val : String(val).split(/[،,]/).map((s) => s.trim()).filter(Boolean);
          return (
            <FieldWrapper key={cf.id} label={cf.label} required={cf.required}>
              <div className="flex flex-wrap gap-2 rounded-xl border border-slate-300 p-2.5 dark:border-slate-600">
                {opts.map((o) => {
                  const checked = selectedArr.includes(o);
                  return (
                    <label key={o} className="inline-flex cursor-pointer items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked ? selectedArr.filter((x) => x !== o) : [...selectedArr, o];
                          onChange(cf.id, next);
                        }}
                      />
                      <span>{o}</span>
                    </label>
                  );
                })}
              </div>
            </FieldWrapper>
          );
        }
        if (cf.type === 'boolean') {
          return (
            <FieldWrapper key={cf.id} label={cf.label} required={cf.required}>
              <select
                value={val === true || val === 'نعم' ? 'نعم' : 'لا'}
                onChange={(e) => onChange(cf.id, e.target.value)}
                className={inputClass}
              >
                <option value="نعم">نعم</option>
                <option value="لا">لا</option>
              </select>
            </FieldWrapper>
          );
        }
        if (cf.type === 'auto') {
          return (
            <FieldWrapper key={cf.id} label={`${cf.label} (تلقائي)`}>
              <input
                type="text"
                readOnly
                value={String(val || `AUTO-${Date.now().toString(36).toUpperCase()}`)}
                className={`${inputClass} bg-slate-50 dark:bg-slate-800/50`}
              />
            </FieldWrapper>
          );
        }
        if (cf.type === 'file') {
          return (
            <FieldWrapper key={cf.id} label={cf.label} required={cf.required}>
              <input
                type="file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onChange(cf.id, f.name);
                }}
                className={inputClass}
              />
              {val && <span className="text-xs text-slate-500">الملف: {String(val)}</span>}
            </FieldWrapper>
          );
        }

        const inputType =
          cf.type === 'number' || cf.type === 'percent' || cf.type === 'currency'
            ? 'number'
            : cf.type === 'date'
              ? 'date'
              : cf.type === 'time'
                ? 'time'
                : 'text';

        return (
          <FieldWrapper
            key={cf.id}
            label={`${cf.label}${cf.type === 'percent' ? ' (%)' : cf.type === 'currency' ? ' (مبلغ)' : cf.type === 'coords' ? ' (إحداثيات)' : ''}`}
            required={cf.required}
          >
            <input
              type={inputType}
              required={cf.required}
              min={cf.type === 'percent' ? 0 : undefined}
              max={cf.type === 'percent' ? 100 : undefined}
              placeholder={cf.type === 'coords' ? '14.080, 44.475' : undefined}
              value={String(val)}
              onChange={(e) => onChange(cf.id, e.target.value)}
              className={inputClass}
            />
          </FieldWrapper>
        );
      })}
    </div>
  );
};

export const ModalDrawer: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}> = ({ open, title, onClose, children, wide = false }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`h-[100dvh] max-h-[100dvh] w-full max-w-full overflow-y-auto overscroll-y-contain bg-white px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:px-5 dark:bg-slate-900 ${wide ? 'sm:max-w-3xl' : 'sm:max-w-xl'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
          <h3 className="min-w-0 flex-1 text-base font-bold text-[#0F2537] dark:text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

// Reusable mandatory double-step delete confirmation before moving to Trash Bin (or permanent delete)
export const ConfirmDeleteButton: React.FC<{
  onConfirm: () => void;
  label?: string;
  firstConfirmLabel?: string;
  confirmLabel?: string;
  permanent?: boolean;
  className?: string;
}> = ({
  onConfirm,
  label = 'حذف',
  firstConfirmLabel,
  confirmLabel,
  permanent = false,
  className = 'rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300',
}) => {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const step1Label = firstConfirmLabel || (permanent ? 'تأكيد أول: حذف نهائي؟' : 'تأكيد أول: نقل للسلة؟');
  const step2Label = confirmLabel || (permanent ? 'تأكيد ثانٍ: مسح للأبد' : 'تأكيد ثانٍ: نقل للسلة');

  if (step === 1) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setStep(2)}
          className="rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-amber-700"
        >
          {step1Label}
        </button>
        <button
          type="button"
          onClick={() => setStep(0)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
        >
          إلغاء
        </button>
      </span>
    );
  }

  if (step === 2) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setStep(0);
            onConfirm();
          }}
          className="rounded-lg bg-red-700 px-2.5 py-1 text-xs font-bold text-white hover:bg-red-800"
        >
          {step2Label}
        </button>
        <button
          type="button"
          onClick={() => setStep(0)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
        >
          تراجع
        </button>
      </span>
    );
  }

  return (
    <button type="button" onClick={() => setStep(1)} className={className}>
      {label}
    </button>
  );
};

export const DynamicExtraFieldsList: React.FC<{
  values: string[];
  onChange: (next: string[]) => void;
}> = ({ values, onChange }) => {
  if (values.length === 0) return null;
  return (
    <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
      {values.map((val, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <input
            type="text"
            value={val}
            onChange={(e) => {
              const next = [...values];
              next[idx] = e.target.value;
              onChange(next);
            }}
            placeholder="اكتب اسم أو رقم أو أي شيء"
            className={inputClass}
          />
          <button
            type="button"
            onClick={() => onChange(values.filter((_, i) => i !== idx))}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-red-950/40 dark:hover:text-red-400"
            title="حذف هذا الحقل"
            aria-label="حذف هذا الحقل"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
