import React, { useMemo, useState } from 'react';
import { Check, Sparkles, UserCheck } from 'lucide-react';
import { findSimilarCanonicalMatch } from '../utils/smartReportMemory';
import { inputClass } from './UIPrimitives';

interface SmartNameInputProps {
  value: string;
  onChange: (next: string) => void;
  canonicalNames: string[];
  aliases?: Record<string, string>;
  onRegisterAlias?: (variant: string, target: string) => void;
  placeholder?: string;
  required?: boolean;
  autoFilledHint?: boolean;
  missingWarning?: string;
  className?: string;
}

export const SmartNameInput: React.FC<SmartNameInputProps> = ({
  value,
  onChange,
  canonicalNames,
  aliases = {},
  onRegisterAlias,
  placeholder,
  required,
  autoFilledHint,
  missingWarning,
  className,
}) => {
  const [focused, setFocused] = useState(false);

  const matchInfo = useMemo(
    () => findSimilarCanonicalMatch(value, canonicalNames, aliases),
    [value, canonicalNames, aliases]
  );

  const effectiveCandidate = matchInfo.exactAliasTarget || matchInfo.duplicateCandidate;

  return (
    <div className="relative space-y-1">
      <div className="relative">
        <input
          type="text"
          required={required}
          value={value}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 180)}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder || 'اكتب أول حرف للاختيار من المسجلين...'}
          className={className || inputClass}
        />
        {autoFilledHint && value.trim() && (
          <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 dark:text-teal-400">
            <Sparkles className="h-3 w-3" />
            <span>معبأ تلقائياً من السجل — عدّله إذا تغير فقط</span>
          </span>
        )}
        {missingWarning && !value.trim() && (
          <p className="mt-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            {missingWarning}
          </p>
        )}
      </div>

      {focused && matchInfo.suggestions.length > 0 && (
        <div className="absolute right-0 left-0 z-30 max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {matchInfo.suggestions.map((name) => (
            <button
              key={name}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(name);
                setFocused(false);
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-right text-xs hover:bg-teal-50 dark:hover:bg-slate-800"
            >
              <span className="font-semibold text-[#0F2537] dark:text-white">{name}</span>
              {value.trim() === name && <Check className="h-3.5 w-3.5 text-teal-600" />}
            </button>
          ))}
        </div>
      )}

      {effectiveCandidate && effectiveCandidate !== value.trim() && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          <span>
            منع التكرار: يوجد اسم مسجل مقارب «<strong>{effectiveCandidate}</strong>»
          </span>
          <button
            type="button"
            onClick={() => {
              const prev = value.trim();
              if (prev && onRegisterAlias) onRegisterAlias(prev, effectiveCandidate);
              onChange(effectiveCandidate);
            }}
            className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2 py-1 font-bold text-white hover:bg-amber-700"
          >
            <UserCheck className="h-3 w-3" />
            <span>توحيد الاسم</span>
          </button>
        </div>
      )}
    </div>
  );
};
