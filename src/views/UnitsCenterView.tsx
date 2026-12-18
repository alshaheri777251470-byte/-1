import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, FolderOpen, Plus, Search, Sliders } from 'lucide-react';
import { btnOutlineClass, btnPrimaryClass, btnTealClass, DynamicExtraFieldsList, FieldWrapper, inputClass, ModalDrawer, SectionCard } from '../components/UIPrimitives';
import { countRecordsByModule } from '../storage/vaultStorage';
import { MortakizState, UnitConfig } from '../types/mortakiz';
import { normalizeArabicSearch, uid } from '../utils/dateAndId';

export const UnitsCenterView: React.FC<{
  state: MortakizState;
  onOpenUnit: (unitKey: string) => void;
  onOpenFieldsForUnit: (unitKey: string) => void;
  onCreateCustomSection: (name: string, desc: string, icon: string, extraFields?: string[]) => void;
  onUpdateUnitConfigs: (configs: UnitConfig[]) => void;
}> = ({ state, onOpenUnit, onOpenFieldsForUnit, onCreateCustomSection, onUpdateUnitConfigs }) => {
  const [query, setQuery] = useState('');
  const [showHidden, setShowHidden] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newIcon, setNewIcon] = useState('Folder');
  const [newExtraFields, setNewExtraFields] = useState<string[]>([]);

  const counts = useMemo(() => countRecordsByModule(state), [state]);

  const getCountForKey = (key: string): number => {
    const map: Record<string, number> = {
      villages: counts.villages,
      census: counts.censusRecords + counts.residents,
      figures: counts.figures,
      schools: counts.schools + counts.teachers + counts.educationPrograms,
      mosques: counts.mosques,
      facilities: counts.facilities,
      offices: counts.units + state.central.committees.length,
      tasks: counts.tasks,
      projects: counts.projects,
      courses: counts.courses,
      daily: counts.dailyActivities,
      councils: counts.councils,
      visits: counts.fieldVisits,
      meetings: counts.meetings,
      issues: counts.reportsAndIssues,
      socialAffairs: counts.socialAffairs,
      safety: counts.safetyIncidents,
      studies: counts.studies,
      archive: counts.archive,
      maps: counts.villages,
      opsLog: state.operationsLog.length,
    };
    return map[key] ?? 0;
  };

  const sortedConfigs = useMemo(() => {
    const q = normalizeArabicSearch(query);
    return [...state.unitConfigs]
      .sort((a, b) => a.order - b.order)
      .filter((u) => (showHidden ? true : u.visible))
      .filter((u) => !q || normalizeArabicSearch(`${u.label} ${u.description}`).includes(q));
  }, [state.unitConfigs, query, showHidden]);

  const moveUnit = (key: string, dir: -1 | 1) => {
    const sorted = [...state.unitConfigs].sort((a, b) => a.order - b.order);
    const idx = sorted.findIndex((u) => u.key === key);
    if (idx < 0) return;
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= sorted.length) return;
    const copy = [...sorted];
    const tmp = copy[idx];
    copy[idx] = copy[swapIdx];
    copy[swapIdx] = tmp;
    const reindexed = copy.map((u, i) => ({ ...u, order: i + 1 }));
    onUpdateUnitConfigs(reindexed);
  };

  const toggleVisible = (key: string) => {
    const next = state.unitConfigs.map((u) => (u.key === key ? { ...u, visible: !u.visible } : u));
    onUpdateUnitConfigs(next);
  };

  const handleCreateUnit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const cleanedExtra = newExtraFields.map((s) => s.trim()).filter(Boolean);
    onCreateCustomSection(newName.trim(), newDesc.trim(), newIcon, cleanedExtra);
    setNewName('');
    setNewDesc('');
    setNewExtraFields([]);
    setCreateOpen(false);
  };

  return (
    <div className="space-y-5">
      <SectionCard
        title="مركز الوحدات الإدارية والمعلوماتية"
        subtitle="بحث وتخصيص وترتيب وإظهار أو إخفاء الوحدات دون حذف أي بيانات، مع إنشاء وحدات جديدة"
        actions={
          <>
            <button type="button" onClick={() => setShowHidden((s) => !s)} className={btnOutlineClass}>
              {showHidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              <span>{showHidden ? 'إخفاء الوحدات المخفية' : 'عرض المخفية'}</span>
            </button>
            <button type="button" onClick={() => setCreateOpen(true)} className={btnTealClass}>
              <Plus className="h-4 w-4" />
              <span>إنشاء وحدة جديدة</span>
            </button>
          </>
        }
      >
        <div className="mb-4 flex items-center gap-3">
          <div className="relative flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث عن وحدة إدارية أو قطاع..."
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pr-9 pl-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <span className="text-xs font-medium tabular-nums text-slate-500">
            {sortedConfigs.length} وحدة
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sortedConfigs.map((u) => {
            const count = getCountForKey(u.key);
            return (
              <div
                key={u.key}
                className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                  u.visible
                    ? 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
                    : 'border-dashed border-slate-300 bg-slate-50 opacity-75 dark:border-slate-700 dark:bg-slate-800/40'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#0F2537] dark:text-white">{u.label}</h3>
                    <span className="font-mono text-xs font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                      {count} سجل
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {u.description}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenUnit(u.key)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F2537] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#173650] dark:bg-teal-600"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>فتح الوحدة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenFieldsForUnit(u.key)}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200"
                      title="إدارة حقول الوحدة"
                    >
                      <Sliders className="h-3.5 w-3.5" />
                      <span>الحقول</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveUnit(u.key, -1)}
                      className="flex min-h-[40px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                      title="تقديم للأعلى"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveUnit(u.key, 1)}
                      className="flex min-h-[40px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                      title="تأخير للأسفل"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleVisible(u.key)}
                      className="flex min-h-[40px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                      title={u.visible ? 'إخفاء من الشريط الجانبي دون حذف البيانات' : 'إظهار في الشريط الجانبي'}
                    >
                      {u.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 text-amber-600" />}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Custom Created Units */}
        {state.customSections.length > 0 && (
          <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-700">
            <h3 className="mb-3 text-sm font-bold text-[#0F2537] dark:text-white">
              الوحدات المخصصة المضافة ({state.customSections.length})
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {state.customSections.map((cs) => (
                <div
                  key={cs.id}
                  className="flex flex-col justify-between rounded-xl border border-teal-200 bg-teal-50/30 p-4 dark:border-teal-800 dark:bg-teal-950/20"
                >
                  <div>
                    <div className="flex items-start justify-between">
                      <h4 className="text-sm font-bold text-[#0F2537] dark:text-white">{cs.name}</h4>
                      <span className="font-mono text-xs tabular-nums text-teal-700 dark:text-teal-400">
                        {cs.records.length} سجل
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{cs.desc || 'وحدة مخصصة'}</p>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenUnit(`cs_${cs.id}`)}
                      className={btnPrimaryClass}
                    >
                      فتح الوحدة
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </SectionCard>

      <ModalDrawer open={createOpen} title="إنشاء وحدة إدارية جديدة" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateUnit} className="space-y-4">
          <FieldWrapper label="اسم الوحدة الجديدة" required>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="مثال: الأوقاف والزكاة / المبادرات الشبابية"
              className={inputClass}
            />
          </FieldWrapper>
          <FieldWrapper label="وصف مختصر لاختصاص الوحدة">
            <textarea
              rows={3}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="توضيح مهام الوحدة ونطاق بياناتها..."
              className={inputClass}
            />
          </FieldWrapper>
          <FieldWrapper label="الرمز التعريفي">
            <select value={newIcon} onChange={(e) => setNewIcon(e.target.value)} className={inputClass}>
              <option value="Folder">مجلد إداري</option>
              <option value="Briefcase">وحدة عمل</option>
              <option value="Layers">قطاع تخصصي</option>
              <option value="FileText">سجل وثائق</option>
            </select>
          </FieldWrapper>
          <DynamicExtraFieldsList values={newExtraFields} onChange={setNewExtraFields} />
          <div className="flex flex-wrap gap-2 pt-2">
            <button type="submit" className={btnTealClass}>
              إنشاء الوحدة
            </button>
            <button
              type="button"
              onClick={() => setNewExtraFields((prev) => [...prev, ''])}
              className={btnOutlineClass}
            >
              + إضافة حقل
            </button>
            <button type="button" onClick={() => setCreateOpen(false)} className={btnOutlineClass}>
              إلغاء
            </button>
          </div>
          <p className="text-xs text-slate-500">
            بعد الإنشاء يمكنك إضافة حقول مخصصة وربطها بالوحدات الأخرى من شاشة إدارة الأقسام والحقول.
          </p>
        </form>
      </ModalDrawer>
    </div>
  );
};
