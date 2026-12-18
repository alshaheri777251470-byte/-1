import React from 'react';
import { formatNum } from '../utils/dateAndId';

export interface BarDatum {
  label: string;
  value: number;
  color?: string;
  secondaryValue?: number;
}

export const HorizontalBarChart: React.FC<{
  title: string;
  subtitle?: string;
  data: BarDatum[];
  unitLabel?: string;
}> = ({ title, subtitle, data, unitLabel = '' }) => {
  const maxVal = Math.max(1, ...data.map((d) => d.value));

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <div className="mb-4 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        {subtitle && <span className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</span>}
      </div>
      {data.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-500">لا توجد بيانات كافية للعرض</p>
      ) : (
        <div className="space-y-3">
          {data.map((item, idx) => {
            const pct = Math.round((item.value / maxVal) * 100);
            return (
              <div key={idx} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">{item.label}</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatNum(item.value)} {unitLabel}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(item.value > 0 ? 4 : 0, pct)}%`,
                      backgroundColor: item.color || '#0D9488',
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const TrendBarChart: React.FC<{
  title: string;
  subtitle?: string;
  data: BarDatum[];
  accentColor?: string;
}> = ({ title, subtitle, data, accentColor = '#0D9488' }) => {
  const maxVal = Math.max(1, ...data.map((d) => d.value));

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <div className="mb-4 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        {subtitle && <span className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</span>}
      </div>
      {data.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-500">لا توجد بيانات كافية للعرض</p>
      ) : (
        <div className="flex h-44 items-end gap-2 pt-4">
          {data.map((d, i) => {
            const heightPct = Math.round((d.value / maxVal) * 100);
            return (
              <div key={i} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                  {formatNum(d.value)}
                </span>
                <div className="flex h-28 w-full items-end justify-center rounded-lg bg-slate-50 p-1 dark:bg-slate-800/60">
                  <div
                    className="w-full max-w-[34px] rounded-md transition-all duration-300"
                    style={{
                      height: `${Math.max(d.value > 0 ? 8 : 2, heightPct)}%`,
                      backgroundColor: d.color || accentColor,
                    }}
                    title={`${d.label}: ${d.value}`}
                  />
                </div>
                <span className="max-w-full truncate text-[11px] text-slate-600 dark:text-slate-400">
                  {d.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const DualComparisonChart: React.FC<{
  title: string;
  subtitle?: string;
  primaryLabel: string;
  secondaryLabel: string;
  data: Array<{ label: string; primary: number; secondary: number }>;
}> = ({ title, subtitle, primaryLabel, secondaryLabel, data }) => {
  const maxVal = Math.max(1, ...data.flatMap((d) => [d.primary, d.secondary]));

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#0F2537] dark:bg-teal-400" />
            {primaryLabel}
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#0D9488] dark:bg-amber-400" />
            {secondaryLabel}
          </span>
        </div>
      </div>

      <div className="space-y-3">
        {data.map((row, idx) => (
          <div key={idx} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">{row.label}</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {formatNum(row.primary)} / {formatNum(row.secondary)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-[#0F2537] dark:bg-teal-400"
                  style={{ width: `${Math.max(row.primary > 0 ? 5 : 0, Math.round((row.primary / maxVal) * 100))}%` }}
                />
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-[#0D9488] dark:bg-amber-400"
                  style={{ width: `${Math.max(row.secondary > 0 ? 5 : 0, Math.round((row.secondary / maxVal) * 100))}%` }}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
