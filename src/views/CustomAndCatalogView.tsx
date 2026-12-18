import React, { useMemo, useState } from 'react';
import { Archive, Download, Edit3, Plus, RotateCcw } from 'lucide-react';
import {
  btnOutlineClass,
  btnTealClass,
  ConfirmDeleteButton,
  DynamicCustomFieldsInputs,
  DynamicExtraFieldsList,
  FieldWrapper,
  inputClass,
  PaginatedDataTable,
  SectionCard,
} from '../components/UIPrimitives';
import { useSecurity } from '../context/SecurityContext';
import { ArrayCollectionKey } from '../hooks/useMortakizStore';
import { CatalogItem, CustomSection, CustomSectionRecord, MortakizState } from '../types/mortakiz';
import { getTodayInfo, uid } from '../utils/dateAndId';
import { exportRowsToCsv } from '../utils/exporters';

export const CustomSectionView: React.FC<{
  section: CustomSection;
  state: MortakizState;
  onUpdateSections: (nextSections: CustomSection[]) => void;
  onMoveRecordToTrash?: (section: CustomSection, rec: CustomSectionRecord) => void;
  onOpenVillage: (villageId: string) => void;
  showToast: (msg: string) => void;
}> = ({ section, state, onUpdateSections, onMoveRecordToTrash, onOpenVillage, showToast }) => {
  const { requestOwnerPermission } = useSecurity();
  const today = getTodayInfo();
  const [editing, setEditing] = useState<CustomSectionRecord | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const sectionFields = useMemo(
    () =>
      state.customFields.filter(
        (cf) => cf.targetSection === section.id || cf.targetSection === `cs_${section.id}`
      ),
    [state.customFields, section.id]
  );

  const [form, setForm] = useState({
    title: '',
    villageId: '',
    date: today.iso,
    details: '',
    custom: {} as Record<string, string | number | boolean | string[]>,
    extraFields: [] as string[],
  });

  const resetForm = () => {
    setForm({
      title: '',
      villageId: '',
      date: today.iso,
      details: '',
      custom: {},
      extraFields: [],
    });
    setEditing(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    const villageObj = state.villages.find((v) => v.id === form.villageId);
    const now = new Date().toISOString();
    const cleanedExtra = form.extraFields.map((s) => s.trim()).filter(Boolean);

    const nextSections = state.customSections.map((cs) => {
      if (cs.id !== section.id) return cs;
      if (editing) {
        return {
          ...cs,
          records: cs.records.map((r) =>
            r.id === editing.id
              ? {
                  ...r,
                  title: form.title.trim(),
                  villageId: form.villageId || '',
                  village: villageObj?.name || 'العزلة عموماً',
                  date: form.date,
                  details: form.details.trim(),
                  custom: form.custom,
                  extraFields: cleanedExtra,
                  updatedAt: now,
                }
              : r
          ),
        };
      }
      const newRec: CustomSectionRecord = {
        id: uid('csr'),
        title: form.title.trim(),
        villageId: form.villageId || '',
        village: villageObj?.name || 'العزلة عموماً',
        date: form.date,
        details: form.details.trim(),
        custom: form.custom,
        extraFields: cleanedExtra,
        archived: false,
        createdAt: now,
        updatedAt: now,
      };
      return {
        ...cs,
        records: [newRec, ...cs.records],
      };
    });

    onUpdateSections(nextSections);
    showToast(editing ? `تم تحديث السجل في "${section.name}"` : `تمت إضافة السجل إلى "${section.name}"`);
    resetForm();
  };

  const toggleArchiveRecord = (rec: CustomSectionRecord) => {
    const nextSections = state.customSections.map((cs) => {
      if (cs.id !== section.id) return cs;
      return {
        ...cs,
        records: cs.records.map((r) => (r.id === rec.id ? { ...r, archived: !r.archived } : r)),
      };
    });
    onUpdateSections(nextSections);
    showToast(rec.archived ? 'تمت استعادة السجل من الأرشيف' : 'تمت أرشفة السجل');
  };

  const displayed = useMemo(
    () => section.records.filter((r) => (showArchived ? true : !r.archived)),
    [section.records, showArchived]
  );

  return (
    <div className="space-y-5">
      <SectionCard
        title={section.name}
        subtitle={section.desc || 'وحدة إدارية مخصصة قابلة للتوسيع بالحقول الديناميكية'}
        actions={
          <>
            <button type="button" onClick={() => setShowArchived((s) => !s)} className={btnOutlineClass}>
              <Archive className="h-4 w-4" />
              <span>{showArchived ? 'إخفاء المؤرشف' : 'عرض المؤرشف'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                requestOwnerPermission(`تصدير CSV: ${section.name}`, () =>
                  exportRowsToCsv(
                    ['العنوان', 'القرية', 'التاريخ', 'التفاصيل'],
                    displayed.map((r) => [r.title, r.village, r.date, r.details]),
                    `${section.name}.csv`
                  )
                )
              }
              className={btnOutlineClass}
            >
              <Download className="h-4 w-4" />
              <span>تصدير CSV</span>
            </button>
          </>
        }
      >
        <form onSubmit={handleSubmit} className="mb-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FieldWrapper label="عنوان السجل" required>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="عنوان البيان أو السجل..."
                className={inputClass}
              />
            </FieldWrapper>
            <FieldWrapper label="القرية / النطاق">
              <select
                value={form.villageId}
                onChange={(e) => setForm((f) => ({ ...f, villageId: e.target.value }))}
                className={inputClass}
              >
                <option value="">العزلة عموماً</option>
                {state.villages.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper label="التاريخ">
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                className={inputClass}
              />
            </FieldWrapper>
            <div className="sm:col-span-3">
              <FieldWrapper label="التفاصيل والبيانات">
                <textarea
                  rows={2}
                  value={form.details}
                  onChange={(e) => setForm((f) => ({ ...f, details: e.target.value }))}
                  placeholder="تفاصيل السجل..."
                  className={inputClass}
                />
              </FieldWrapper>
            </div>
          </div>

          <DynamicCustomFieldsInputs
            fields={sectionFields}
            values={form.custom}
            onChange={(fid, val) => setForm((f) => ({ ...f, custom: { ...f.custom, [fid]: val } }))}
          />

          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm((f) => ({ ...f, extraFields: next }))}
          />

          <div className="mt-4 flex flex-wrap gap-2">
            <button type="submit" className={btnTealClass}>
              <Plus className="h-4 w-4" />
              <span>{editing ? 'حفظ التعديلات' : 'حفظ السجل'}</span>
            </button>
            <button
              type="button"
              onClick={() => setForm((f) => ({ ...f, extraFields: [...f.extraFields, ''] }))}
              className={btnOutlineClass}
            >
              <span>+ إضافة حقل</span>
            </button>
            {editing && (
              <button type="button" onClick={resetForm} className={btnOutlineClass}>
                إلغاء التعديل
              </button>
            )}
          </div>
        </form>

        <PaginatedDataTable
          rows={displayed}
          searchExtractor={(r) => `${r.title} ${r.village} ${r.date} ${r.details} ${(r.extraFields || []).join(' ')}`}
          emptyTitle="لا توجد سجلات في هذه الوحدة بعد"
          exportConfig={{
            title: section.name,
            systemName: state.meta.systemName,
            headers: ['العنوان', 'القرية / النطاق', 'التاريخ', 'التفاصيل', 'الحقول الإضافية'],
            mapRow: (r) => [r.title, r.village || 'العزلة عموماً', r.date, r.details || '-', (r.extraFields || []).join(' · ')],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            {
              key: 'title',
              label: 'العنوان',
              sortValue: (r) => r.title,
              render: (r) => <span className="font-semibold text-[#0F2537] dark:text-white">{r.title}</span>,
            },
            {
              key: 'village',
              label: 'القرية / النطاق',
              sortValue: (r) => r.village,
              render: (r) =>
                r.villageId ? (
                  <button
                    type="button"
                    onClick={() => onOpenVillage(r.villageId!)}
                    className="font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    {r.village}
                  </button>
                ) : (
                  <span>{r.village || 'العزلة عموماً'}</span>
                ),
            },
            {
              key: 'date',
              label: 'التاريخ',
              sortValue: (r) => r.date,
              render: (r) => <span className="font-mono text-xs tabular-nums">{r.date}</span>,
            },
            {
              key: 'details',
              label: 'التفاصيل',
              render: (r) => (
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  <span>{r.details || '-'}</span>
                  {r.extraFields && r.extraFields.length > 0 && (
                    <p className="mt-1 text-[11px] text-teal-700 dark:text-teal-400">
                      حقول إضافية: {r.extraFields.join(' · ')}
                    </p>
                  )}
                </div>
              ),
            },
            {
              key: 'actions',
              label: 'إجراءات',
              render: (r) => (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(r);
                      setForm({
                        title: r.title,
                        villageId: r.villageId || '',
                        date: r.date,
                        details: r.details,
                        custom: r.custom || {},
                        extraFields: r.extraFields || [],
                      });
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>تعديل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleArchiveRecord(r)}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                  >
                    {r.archived ? <RotateCcw className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                    <span>{r.archived ? 'استعادة' : 'أرشفة'}</span>
                  </button>
                  {onMoveRecordToTrash && (
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onMoveRecordToTrash(section, r)}
                    />
                  )}
                </div>
              ),
            },
          ]}
        />
      </SectionCard>
    </div>
  );
};

export const CatalogView: React.FC<{
  state: MortakizState;
  onAdd: <K extends ArrayCollectionKey>(
    col: K,
    label: string,
    record: Omit<MortakizState[K][number], 'id' | 'createdAt' | 'updatedAt' | 'archived'>,
    title: string
  ) => void;
  onUpdate: <K extends ArrayCollectionKey>(
    col: K,
    label: string,
    id: string,
    patch: Partial<MortakizState[K][number]>,
    title: string
  ) => void;
  onArchive: <K extends ArrayCollectionKey>(
    col: K,
    label: string,
    id: string,
    archived: boolean,
    title: string
  ) => void;
  onDelete?: <K extends ArrayCollectionKey>(col: K, label: string, id: string, title: string) => void;
  showToast?: (msg: string) => void;
}> = ({ state, onAdd, onUpdate, onArchive, onDelete, showToast }) => {
  const { requestOwnerPermission } = useSecurity();
  const [editing, setEditing] = useState<CatalogItem | null>(null);
  const [form, setForm] = useState({
    code: '',
    category: 'ترميز',
    title: '',
    spec: '',
    extraFields: [] as string[],
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    const cleanedExtra = form.extraFields.map((s) => s.trim()).filter(Boolean);
    const payload = {
      code: form.code,
      category: form.category,
      title: form.title,
      spec: form.spec,
      extraFields: cleanedExtra,
    };
    if (editing) {
      onUpdate('catalogItems', 'الكتالوج والحوكمة', editing.id, payload, form.title.trim());
      setEditing(null);
    } else {
      onAdd('catalogItems', 'الكتالوج والحوكمة', payload, form.title.trim());
    }
    setForm({ code: '', category: 'ترميز', title: '', spec: '', extraFields: [] });
  };

  return (
    <SectionCard
      title="الكتالوج الموحد ومعايير الحوكمة المؤسسية"
      subtitle="حفظ معايير الترميز وقواعد الحوكمة والضوابط التشغيلية للنظام"
      actions={
        <button
          type="button"
          onClick={() =>
            requestOwnerPermission('تصدير الكتالوج CSV', () =>
              exportRowsToCsv(
                ['الرمز', 'التصنيف', 'البند', 'المعيار'],
                state.catalogItems.filter((i) => !i.archived).map((i) => [i.code, i.category, i.title, i.spec]),
                'catalog_governance.csv'
              )
            )
          }
          className={btnOutlineClass}
        >
          <Download className="h-4 w-4" />
          <span>تصدير CSV</span>
        </button>
      }
    >
      <form onSubmit={handleSubmit} className="mb-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <FieldWrapper label="الرمز المرجعي" required>
            <input
              type="text"
              required
              value={form.code}
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
              placeholder="مثال: CAT-04"
              className={inputClass}
            />
          </FieldWrapper>
          <FieldWrapper label="التصنيف">
            <select
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              className={inputClass}
            >
              <option value="ترميز">ترميز</option>
              <option value="حوكمة">حوكمة</option>
              <option value="جودة البيانات">جودة البيانات</option>
              <option value="أرشفة">أرشفة</option>
              <option value="أخرى">أخرى</option>
            </select>
          </FieldWrapper>
          <FieldWrapper label="اسم البند / المعيار" required>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="مثال: اعتماد ربط السجلات بمعرف القرية"
              className={inputClass}
            />
          </FieldWrapper>
          <FieldWrapper label="الوصف / الضابط" required>
            <input
              type="text"
              required
              value={form.spec}
              onChange={(e) => setForm((f) => ({ ...f, spec: e.target.value }))}
              placeholder="نص المعيار..."
              className={inputClass}
            />
          </FieldWrapper>
        </div>
        <DynamicExtraFieldsList
          values={form.extraFields}
          onChange={(next) => setForm((f) => ({ ...f, extraFields: next }))}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="submit" className={btnTealClass}>
            <Plus className="h-4 w-4" />
            <span>{editing ? 'تحديث البند' : 'إضافة بند للكتالوج'}</span>
          </button>
          <button
            type="button"
            onClick={() => setForm((f) => ({ ...f, extraFields: [...f.extraFields, ''] }))}
            className={btnOutlineClass}
          >
            <span>+ إضافة حقل</span>
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setForm({ code: '', category: 'ترميز', title: '', spec: '', extraFields: [] });
              }}
              className={btnOutlineClass}
            >
              إلغاء
            </button>
          )}
        </div>
      </form>

      <PaginatedDataTable
        rows={state.catalogItems.filter((c) => !c.archived)}
        searchExtractor={(c) => `${c.code} ${c.category} ${c.title} ${c.spec} ${(c.extraFields || []).join(' ')}`}
        exportConfig={{
          title: 'الكتالوج الموحد ومعايير الحوكمة',
          systemName: state.meta.systemName,
          headers: ['الرمز', 'التصنيف', 'البند', 'المعيار'],
          mapRow: (c) => [c.code, c.category, c.title, c.spec],
          whatsappNumber: state.meta.whatsappNumber,
          onNotify: showToast,
        }}
        columns={[
          {
            key: 'code',
            label: 'الرمز',
            sortValue: (c) => c.code,
            render: (c) => <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400">{c.code}</span>,
          },
          {
            key: 'category',
            label: 'التصنيف',
            sortValue: (c) => c.category,
            render: (c) => <span className="text-xs font-medium">{c.category}</span>,
          },
          {
            key: 'title',
            label: 'البند',
            sortValue: (c) => c.title,
            render: (c) => <span className="font-semibold text-[#0F2537] dark:text-white">{c.title}</span>,
          },
          {
            key: 'spec',
            label: 'المعيار والتفاصيل',
            render: (c) => (
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <span>{c.spec}</span>
                {c.extraFields && c.extraFields.length > 0 && (
                  <p className="mt-1 text-[11px] text-teal-700 dark:text-teal-400">
                    حقول إضافية: {c.extraFields.join(' · ')}
                  </p>
                )}
              </div>
            ),
          },
          {
            key: 'actions',
            label: 'إجراءات',
            render: (c) => (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(c);
                    setForm({ code: c.code, category: c.category, title: c.title, spec: c.spec, extraFields: c.extraFields || [] });
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>تعديل</span>
                </button>
                <button
                  type="button"
                  onClick={() => onArchive('catalogItems', 'الكتالوج والحوكمة', c.id, true, c.title)}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>أرشفة</span>
                </button>
                {onDelete && (
                  <ConfirmDeleteButton
                    label="نقل للسلة"
                    onConfirm={() => onDelete('catalogItems', 'الكتالوج والحوكمة', c.id, c.title)}
                  />
                )}
              </div>
            ),
          },
        ]}
      />
    </SectionCard>
  );
};
