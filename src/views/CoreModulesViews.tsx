import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FolderOpen,
  Plus,
  Printer,
  RotateCcw,
} from 'lucide-react';
import {
  btnDangerClass,
  btnOutlineClass,
  btnPrimaryClass,
  btnTealClass,
  ConfirmDeleteButton,
  DynamicCustomFieldsInputs,
  DynamicExtraFieldsList,
  FieldWrapper,
  inputClass,
  ModalDrawer,
  PaginatedDataTable,
  SectionCard,
} from '../components/UIPrimitives';
import { useSecurity } from '../context/SecurityContext';
import { useDraftAutoSave } from '../hooks/useDraftAutoSave';
import { ArrayCollectionKey } from '../hooks/useMortakizStore';
import {
  AdminTask,
  AdminUnit,
  CensusRecord,
  EducationProgram,
  Facility,
  Figure,
  MortakizState,
  Mosque,
  Project,
  Resident,
  School,
  Teacher,
  Village,
} from '../types/mortakiz';
import { BISMILLAH, formatNum, getTodayInfo, uid } from '../utils/dateAndId';
import { downloadPrintableHtml, escapeHtml, exportRowsToCsv, triggerWindowPrintSafely } from '../utils/exporters';

interface SharedModuleProps {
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
  onDelete: <K extends ArrayCollectionKey>(col: K, label: string, id: string, title: string) => void;
  onOpenVillage: (villageId: string) => void;
  showToast?: (msg: string) => void;
}

/* ==========================================================================
   1. إدارة القرى والمحليات
   ========================================================================== */
export const VillagesView: React.FC<SharedModuleProps> = ({
  state,
  onAdd,
  onUpdate,
  onArchive,
  onDelete,
  onOpenVillage,
  showToast,
}) => {
  const { requestOwnerPermission } = useSecurity();
  const [editing, setEditing] = useState<Village | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [form, setForm] = useState({
    code: '',
    name: '',
    uzlah: state.meta.uzlah,
    location: '',
    coords: '',
    pop: 0,
    families: 0,
    males: 0,
    females: 0,
    notes: '',
    extraFields: [] as string[],
  });
  const [customVals, setCustomVals] = useState<Record<string, string | number | boolean | string[]>>({});
  const [formError, setFormError] = useState('');

  const { clearDraft } = useDraftAutoSave(
    'draft_village_form',
    form,
    (saved) => setForm((p) => ({ ...p, ...saved })),
    !editing
  );

  const villageFields = useMemo(
    () => state.customFields.filter((f) => f.targetSection === 'villages'),
    [state.customFields]
  );

  const activeList = useMemo(
    () => state.villages.filter((v) => (showArchived ? Boolean(v.archived) : !v.archived)),
    [state.villages, showArchived]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!form.name.trim() || !form.location.trim()) {
      setFormError('اسم القرية والموقع الجغرافي حقول مطلوبة.');
      return;
    }
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    if (editing) {
      onUpdate('villages', 'القرى والمحليات', editing.id, { ...form, uzlah: form.uzlah.trim() || state.meta.uzlah, custom: customVals, extraFields: cleanedExtra }, form.name.trim());
      setEditing(null);
    } else {
      onAdd(
        'villages',
        'القرى والمحليات',
        {
          code: form.code.trim() || `V-${String(state.villages.length + 1).padStart(2, '0')}`,
          name: form.name.trim(),
          uzlah: form.uzlah.trim() || state.meta.uzlah,
          district: state.meta.district,
          governorate: state.meta.governorate,
          location: form.location.trim(),
          coords: form.coords.trim(),
          pop: Number(form.pop || 0),
          families: Number(form.families || 0),
          males: Number(form.males || 0),
          females: Number(form.females || 0),
          notes: form.notes.trim(),
          custom: customVals,
          extraFields: cleanedExtra,
        },
        form.name.trim()
      );
    }
    setForm({ code: '', name: '', uzlah: state.meta.uzlah, location: '', coords: '', pop: 0, families: 0, males: 0, females: 0, notes: '', extraFields: [] });
    setCustomVals({});
    clearDraft();
  };

  const startEdit = (v: Village) => {
    setEditing(v);
    setForm({
      code: v.code,
      name: v.name,
      uzlah: v.uzlah || state.meta.uzlah,
      location: v.location,
      coords: v.coords,
      pop: v.pop,
      families: v.families,
      males: v.males,
      females: v.females,
      notes: v.notes,
      extraFields: v.extraFields || [],
    });
    setCustomVals(v.custom || {});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-5">
      <SectionCard
        title={editing ? `تعديل بيانات قرية: ${editing.name}` : 'إضافة قرية أو محلة جديدة'}
        subtitle="كل قرية تمتلك معرفاً ثابتاً وبطاقة موحدة تربط السكان والمدارس والمساجد والمرافق والمشاريع"
        actions={
          editing && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setForm({ code: '', name: '', uzlah: state.meta.uzlah, location: '', coords: '', pop: 0, families: 0, males: 0, females: 0, notes: '', extraFields: [] });
              }}
              className={btnOutlineClass}
            >
              إلغاء التعديل
            </button>
          )
        }
      >
        {formError && <p className="mb-3 rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{formError}</p>}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="اسم القرية" required>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="العزلة" required>
              <input required value={form.uzlah} onChange={(e) => setForm({ ...form, uzlah: e.target.value })} placeholder={state.meta.uzlah} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الرمز">
              <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="V-15" className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الوصف الجغرافي والموقع" required>
              <input required value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الإحداثيات">
              <input value={form.coords} onChange={(e) => setForm({ ...form, coords: e.target.value })} placeholder="14.085, 44.480" className={inputClass} dir="ltr" />
            </FieldWrapper>
            <FieldWrapper label="عدد السكان التقديري">
              <input type="number" min={0} value={form.pop} onChange={(e) => setForm({ ...form, pop: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="عدد الأسر">
              <input type="number" min={0} value={form.families} onChange={(e) => setForm({ ...form, families: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الذكور">
              <input type="number" min={0} value={form.males} onChange={(e) => setForm({ ...form, males: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الإناث">
              <input type="number" min={0} value={form.females} onChange={(e) => setForm({ ...form, females: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
          </div>
          <FieldWrapper label="ملاحظات عامة">
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputClass} />
          </FieldWrapper>
          <DynamicCustomFieldsInputs
            fields={villageFields}
            values={customVals}
            onChange={(fid, val) => setCustomVals((p) => ({ ...p, [fid]: val }))}
          />
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>
              <Plus className="h-4 w-4" />
              <span>{editing ? 'حفظ تعديلات القرية' : 'حفظ القرية الجديدة'}</span>
            </button>
            <button
              type="button"
              onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })}
              className={btnOutlineClass}
            >
              + إضافة حقل
            </button>
          </div>
        </form>
      </SectionCard>

      <SectionCard
        title={`دليل قرى ${state.meta.uzlah} (${activeList.length})`}
        subtitle="اضغط على بطاقة القرية لعرض كافة السجلات المرتبطة بها وإضافة سجلات جديدة من داخل البطاقة"
        actions={
          <>
            <button type="button" onClick={() => setShowArchived((s) => !s)} className={btnOutlineClass}>
              <Archive className="h-4 w-4" />
              <span>{showArchived ? 'عرض السجلات النشطة' : 'عرض المؤرشفة'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                requestOwnerPermission('تصدير جدول القرى CSV', () =>
                  exportRowsToCsv(
                    ['الرمز', 'القرية', 'الموقع', 'الإحداثيات', 'السكان', 'الأسر', 'الذكور', 'الإناث'],
                    activeList.map((v) => [v.code, v.name, v.location, v.coords, v.pop, v.families, v.males, v.females]),
                    `قرى_العزلة_${getTodayInfo().iso}.csv`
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
        <PaginatedDataTable
          rows={activeList}
          searchExtractor={(v) => `${v.code} ${v.name} ${v.location} ${v.notes} ${(v.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل القرى والمحليات',
            systemName: state.meta.systemName,
            headers: ['الرمز', 'القرية', 'الموقع', 'الإحداثيات', 'السكان', 'الأسر', 'الذكور', 'الإناث'],
            mapRow: (v) => [v.code, v.name, v.location, v.coords, v.pop, v.families, v.males, v.females],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            {
              key: 'name',
              label: 'القرية والرمز',
              sortValue: (v) => v.name,
              render: (v) => (
                <div>
                  <button
                    type="button"
                    onClick={() => onOpenVillage(v.id)}
                    className="font-bold text-[#0F2537] underline-offset-2 hover:text-teal-700 hover:underline dark:text-white dark:hover:text-teal-400"
                  >
                    {v.name}
                  </button>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {v.code} · {v.location}
                  </p>
                  {v.extraFields && v.extraFields.length > 0 && (
                    <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                      حقول إضافية: {v.extraFields.join(' · ')}
                    </p>
                  )}
                </div>
              ),
            },
            {
              key: 'pop',
              label: 'السكان والأسر',
              sortValue: (v) => v.pop,
              render: (v) => {
                const avg = v.families > 0 ? (v.pop / v.families).toFixed(1) : '0';
                return (
                  <div className="font-mono text-xs tabular-nums">
                    <p className="font-semibold text-slate-900 dark:text-white">{formatNum(v.pop)} نسمة</p>
                    <p className="text-slate-500">{formatNum(v.families)} أسرة (متوسط {avg})</p>
                  </div>
                );
              },
            },
            {
              key: 'links',
              label: 'المرتبطات',
              render: (v) => {
                const sch = state.schools.filter((s) => !s.archived && (s.villageId === v.id || s.village === v.name)).length;
                const mos = state.mosques.filter((m) => !m.archived && (m.villageId === v.id || m.village === v.name)).length;
                const fac = state.facilities.filter((f) => !f.archived && (f.villageId === v.id || f.village === v.name)).length;
                return (
                  <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                    مدارس: {sch} · مساجد: {mos} · مرافق: {fac}
                  </span>
                );
              },
            },
            {
              key: 'actions',
              label: 'إجراءات',
              render: (v) => (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => onOpenVillage(v.id)} className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#0F2537] px-2.5 py-1 text-xs font-semibold text-white dark:bg-teal-600">
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>بطاقة القرية</span>
                  </button>
                  <button type="button" onClick={() => startEdit(v)} className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-600 dark:text-slate-200">
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>تعديل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onArchive('villages', 'القرى والمحليات', v.id, !v.archived, v.name)}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    {v.archived ? <RotateCcw className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                    <span>{v.archived ? 'استعادة' : 'أرشفة'}</span>
                  </button>
                  <ConfirmDeleteButton
                    label="نقل للسلة"
                    onConfirm={() => onDelete('villages', 'القرى والمحليات', v.id, v.name)}
                  />
                </div>
              ),
            },
          ]}
        />
      </SectionCard>
    </div>
  );
};

/* ==========================================================================
   2. السكان والأسر والتعداد السكاني (مع مقارنة الفترات)
   ========================================================================== */
export const CensusView: React.FC<SharedModuleProps> = ({ state, onAdd, onArchive, onDelete, onOpenVillage, showToast }) => {
  const [subTab, setSubTab] = useState<'census' | 'compare' | 'families'>('census');
  const today = getTodayInfo();

  const [cForm, setCForm] = useState({
    villageId: state.villages[0]?.id || '',
    censusDate: today.iso,
    periodLabel: `تعداد ${new Date().getFullYear()}`,
    totalPop: 0,
    males: 0,
    females: 0,
    families: 0,
    children: 0,
    ageGroupsSummary: '',
    enrolledEducation: 0,
    unenrolledEducation: 0,
    dataSource: '',
    methodology: 'حصر إحصائي مجمع دون بيانات شخصية حساسة',
    notes: '',
    extraFields: [] as string[],
  });

  const [rForm, setRForm] = useState({
    name: '',
    villageId: state.villages[0]?.id || '',
    familyCount: 1,
    job: '',
    qualification: '',
    role: 'بيان مجمع',
    skills: '',
    notes: '',
    extraFields: [] as string[],
  });

  const [compareVillageId, setCompareVillageId] = useState(state.villages[0]?.id || '');

  const handleAddCensus = (e: React.FormEvent) => {
    e.preventDefault();
    const v = state.villages.find((x) => x.id === cForm.villageId);
    const cleanedExtra = cForm.extraFields.map((x) => x.trim()).filter(Boolean);
    onAdd(
      'censusRecords',
      'السكان والتعداد',
      {
        ...cForm,
        village: v?.name || 'غير محدد',
        totalPop: Number(cForm.totalPop || 0),
        males: Number(cForm.males || 0),
        females: Number(cForm.females || 0),
        families: Number(cForm.families || 0),
        children: Number(cForm.children || 0),
        enrolledEducation: Number(cForm.enrolledEducation || 0),
        unenrolledEducation: Number(cForm.unenrolledEducation || 0),
        extraFields: cleanedExtra,
      },
      `${cForm.periodLabel} — ${v?.name || ''}`
    );
    setCForm({ ...cForm, notes: '', extraFields: [] });
  };

  const handleAddResident = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rForm.name.trim()) return;
    const v = state.villages.find((x) => x.id === rForm.villageId);
    const cleanedExtra = rForm.extraFields.map((x) => x.trim()).filter(Boolean);
    onAdd(
      'residents',
      'سجل الأسر المجمّع',
      {
        villageId: rForm.villageId,
        village: v?.name || '',
        name: rForm.name.trim(),
        familyCount: Number(rForm.familyCount || 1),
        job: rForm.job,
        phone: '',
        qualification: rForm.qualification,
        role: rForm.role,
        skills: rForm.skills,
        notes: rForm.notes,
        extraFields: cleanedExtra,
      },
      rForm.name.trim()
    );
    setRForm({ ...rForm, name: '', job: '', qualification: '', skills: '', notes: '', extraFields: [] });
  };

  const comparisonRows = useMemo(() => {
    return state.censusRecords
      .filter((c) => !c.archived && c.villageId === compareVillageId)
      .sort((a, b) => a.censusDate.localeCompare(b.censusDate));
  }, [state.censusRecords, compareVillageId]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setSubTab('census')} className={subTab === 'census' ? btnPrimaryClass : btnOutlineClass}>
          سجلات التعداد الإحصائي
        </button>
        <button type="button" onClick={() => setSubTab('compare')} className={subTab === 'compare' ? btnPrimaryClass : btnOutlineClass}>
          مقارنة التعداد بين الفترات
        </button>
        <button type="button" onClick={() => setSubTab('families')} className={subTab === 'families' ? btnPrimaryClass : btnOutlineClass}>
          سجل الأسر المحفوظ ({state.residents.filter((r) => !r.archived).length})
        </button>
      </div>

      {subTab === 'census' && (
        <>
          <SectionCard
            title="إضافة سجل تعداد سكاني إحصائي"
            subtitle="تُحفظ الإحصاءات المجمعة للقرى دون جمع بيانات شخصية غير ضرورية"
          >
            <form onSubmit={handleAddCensus} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <FieldWrapper label="القرية المرتبطة" required>
                  <select value={cForm.villageId} onChange={(e) => setCForm({ ...cForm, villageId: e.target.value })} className={inputClass}>
                    {state.villages.filter((v) => !v.archived).map((v) => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </select>
                </FieldWrapper>
                <FieldWrapper label="تاريخ التعداد" required>
                  <input type="date" required value={cForm.censusDate} onChange={(e) => setCForm({ ...cForm, censusDate: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="تسمية الفترة / السنة" required>
                  <input required value={cForm.periodLabel} onChange={(e) => setCForm({ ...cForm, periodLabel: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="إجمالي السكان" required>
                  <input type="number" min={0} required value={cForm.totalPop} onChange={(e) => setCForm({ ...cForm, totalPop: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="الذكور (للحاجة الإحصائية)">
                  <input type="number" min={0} value={cForm.males} onChange={(e) => setCForm({ ...cForm, males: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="الإناث (للحاجة الإحصائية)">
                  <input type="number" min={0} value={cForm.females} onChange={(e) => setCForm({ ...cForm, females: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="عدد الأسر">
                  <input type="number" min={0} value={cForm.families} onChange={(e) => setCForm({ ...cForm, families: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="عدد الأطفال">
                  <input type="number" min={0} value={cForm.children} onChange={(e) => setCForm({ ...cForm, children: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="الملتحقون بالتعليم">
                  <input type="number" min={0} value={cForm.enrolledEducation} onChange={(e) => setCForm({ ...cForm, enrolledEducation: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="غير الملتحقين بالتعليم">
                  <input type="number" min={0} value={cForm.unenrolledEducation} onChange={(e) => setCForm({ ...cForm, unenrolledEducation: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="الفئات العمرية المجمعة">
                  <input value={cForm.ageGroupsSummary} onChange={(e) => setCForm({ ...cForm, ageGroupsSummary: e.target.value })} placeholder="أطفال 35% · شباب 45% · كبار 20%" className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="مصدر البيانات ومنهجية الجمع">
                  <input value={cForm.dataSource} onChange={(e) => setCForm({ ...cForm, dataSource: e.target.value })} placeholder="لجان القرية / مسح ميداني" className={inputClass} />
                </FieldWrapper>
              </div>
              <FieldWrapper label="ملاحظات">
                <input value={cForm.notes} onChange={(e) => setCForm({ ...cForm, notes: e.target.value })} className={inputClass} />
              </FieldWrapper>
              <DynamicExtraFieldsList
                values={cForm.extraFields}
                onChange={(next) => setCForm({ ...cForm, extraFields: next })}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" className={btnTealClass}>
                  <Plus className="h-4 w-4" />
                  <span>حفظ سجل التعداد</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCForm({ ...cForm, extraFields: [...cForm.extraFields, ''] })}
                  className={btnOutlineClass}
                >
                  + إضافة حقل
                </button>
              </div>
            </form>
          </SectionCard>

          <SectionCard title={`سجلات التعداد المسجلة (${state.censusRecords.filter((c) => !c.archived).length})`}>
            <PaginatedDataTable
              rows={state.censusRecords.filter((c) => !c.archived)}
              searchExtractor={(c) => `${c.village} ${c.periodLabel} ${c.dataSource} ${(c.extraFields || []).join(' ')}`}
              exportConfig={{
                title: 'سجل التعداد السكاني',
                systemName: state.meta.systemName,
                headers: ['القرية', 'الفترة', 'التاريخ', 'السكان', 'الأسر', 'الذكور', 'الإناث', 'المصدر'],
                mapRow: (c) => [c.village, c.periodLabel, c.censusDate, c.totalPop, c.families, c.males, c.females, c.dataSource],
                whatsappNumber: state.meta.whatsappNumber,
                onNotify: showToast,
              }}
              columns={[
                {
                  key: 'village',
                  label: 'القرية والفترة',
                  sortValue: (c) => c.censusDate,
                  render: (c) => (
                    <div>
                      <button type="button" onClick={() => onOpenVillage(c.villageId)} className="font-bold text-[#0F2537] hover:underline dark:text-white">
                        {c.village}
                      </button>
                      <p className="text-xs text-slate-500">{c.periodLabel} · {c.censusDate}</p>
                      {c.extraFields && c.extraFields.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                          حقول إضافية: {c.extraFields.join(' · ')}
                        </p>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'pop',
                  label: 'السكان والأسر',
                  sortValue: (c) => c.totalPop,
                  render: (c) => (
                    <div className="font-mono text-xs tabular-nums">
                      <p className="font-semibold">{formatNum(c.totalPop)} نسمة · {formatNum(c.families)} أسرة</p>
                      <p className="text-slate-500">ذكور: {formatNum(c.males)} · إناث: {formatNum(c.females)} · أطفال: {formatNum(c.children)}</p>
                    </div>
                  ),
                },
                {
                  key: 'edu',
                  label: 'التعليم والمصدر',
                  render: (c) => (
                    <div className="text-xs">
                      <p>ملتحق بالتعليم: {formatNum(c.enrolledEducation)} · غير ملتحق: {formatNum(c.unenrolledEducation)}</p>
                      <p className="text-slate-500">{c.dataSource} · {c.methodology}</p>
                    </div>
                  ),
                },
                {
                  key: 'actions',
                  label: 'إجراء',
                  render: (c) => (
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => onArchive('censusRecords', 'السكان والتعداد', c.id, true, c.periodLabel)} className={btnOutlineClass}>
                        أرشفة
                      </button>
                      <ConfirmDeleteButton
                        label="نقل للسلة"
                        onConfirm={() => onDelete('censusRecords', 'السكان والتعداد', c.id, c.periodLabel)}
                      />
                    </div>
                  ),
                },
              ]}
            />
          </SectionCard>
        </>
      )}

      {subTab === 'compare' && (
        <SectionCard title="مقارنة التعداد بين السنوات والفترات" subtitle="احتساب معدلات التغير السكاني والتعليمي بين التعدادات المسجلة">
          <div className="mb-4 max-w-xs">
            <FieldWrapper label="اختر القرية للمقارنة">
              <select value={compareVillageId} onChange={(e) => setCompareVillageId(e.target.value)} className={inputClass}>
                {state.villages.filter((v) => !v.archived).map((v) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </FieldWrapper>
          </div>
          {comparisonRows.length < 2 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              يوجد حالياً {comparisonRows.length} سجل تعداد لهذه القرية. أضف سجلين على الأقل لتواريخ مختلفة لعرض مقارنة التغير السكاني.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800">
                  <tr>
                    <th className="px-4 py-3">الفترة والتاريخ</th>
                    <th className="px-4 py-3">إجمالي السكان</th>
                    <th className="px-4 py-3">الأسر</th>
                    <th className="px-4 py-3">الملتحقون بالتعليم</th>
                    <th className="px-4 py-3">معدل التغير السكاني</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {comparisonRows.map((row, idx) => {
                    const prev = idx > 0 ? comparisonRows[idx - 1] : null;
                    const diffPct = prev && prev.totalPop > 0 ? (((row.totalPop - prev.totalPop) / prev.totalPop) * 100).toFixed(1) : null;
                    return (
                      <tr key={row.id}>
                        <td className="px-4 py-3 font-semibold">{row.periodLabel} ({row.censusDate})</td>
                        <td className="px-4 py-3 font-mono tabular-nums">{formatNum(row.totalPop)}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">{formatNum(row.families)}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">{formatNum(row.enrolledEducation)}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">
                          {diffPct === null ? 'سجل أساس' : `${Number(diffPct) >= 0 ? '+' : ''}${diffPct}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {subTab === 'families' && (
        <SectionCard title="سجل الأسر المحفوظ (إحصائي مجمّع)">
          <form onSubmit={handleAddResident} className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FieldWrapper label="وصف السجل / الأسرة" required>
              <input required value={rForm.name} onChange={(e) => setRForm({ ...rForm, name: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="القرية">
              <select value={rForm.villageId} onChange={(e) => setRForm({ ...rForm, villageId: e.target.value })} className={inputClass}>
                {state.villages.filter((v) => !v.archived).map((v) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper label="عدد الأفراد">
              <input type="number" min={1} value={rForm.familyCount} onChange={(e) => setRForm({ ...rForm, familyCount: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
            <div className="sm:col-span-3">
              <DynamicExtraFieldsList
                values={rForm.extraFields}
                onChange={(next) => setRForm({ ...rForm, extraFields: next })}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
              <button type="submit" className={btnTealClass}>حفظ السجل</button>
              <button
                type="button"
                onClick={() => setRForm({ ...rForm, extraFields: [...rForm.extraFields, ''] })}
                className={btnOutlineClass}
              >
                + إضافة حقل
              </button>
            </div>
          </form>
          <PaginatedDataTable
            rows={state.residents.filter((r) => !r.archived)}
            searchExtractor={(r) => `${r.name} ${r.village} ${r.job} ${(r.extraFields || []).join(' ')}`}
            exportConfig={{
              title: 'سجل الأسر المحفوظ',
              systemName: state.meta.systemName,
              headers: ['البيان', 'القرية', 'عدد الأفراد', 'العمل / الصفة'],
              mapRow: (r) => [r.name, r.village, r.familyCount, r.job || r.role || '-'],
              whatsappNumber: state.meta.whatsappNumber,
              onNotify: showToast,
            }}
            columns={[
              {
                key: 'name',
                label: 'البيان',
                render: (r: Resident) => (
                  <div>
                    <strong>{r.name}</strong>
                    {r.extraFields && r.extraFields.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                        حقول إضافية: {r.extraFields.join(' · ')}
                      </p>
                    )}
                  </div>
                ),
              },
              { key: 'village', label: 'القرية', render: (r: Resident) => r.village },
              { key: 'count', label: 'الأفراد', render: (r: Resident) => <span className="font-mono tabular-nums">{r.familyCount}</span> },
              {
                key: 'actions',
                label: 'إجراء',
                render: (r: Resident) => (
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => onArchive('residents', 'السكان والأسر', r.id, true, r.name)} className={btnOutlineClass}>أرشفة</button>
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onDelete('residents', 'السكان والأسر', r.id, r.name)}
                    />
                  </div>
                ),
              },
            ]}
          />
        </SectionCard>
      )}
    </div>
  );
};

/* ==========================================================================
   3. الكفاءات والمؤهلات والشخصيات الاجتماعية (نطاقان + خصوصية التواصل)
   ========================================================================== */
export const FiguresView: React.FC<SharedModuleProps> = ({ state, onAdd, onUpdate, onArchive, onDelete, onOpenVillage, showToast }) => {
  const { requestOwnerPermission } = useSecurity();
  const [editing, setEditing] = useState<Figure | null>(null);
  const [revealContacts, setRevealContacts] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    category: 'مشايخ وعقال',
    name: '',
    scope: 'uzlah' as 'uzlah' | 'village',
    villageId: '',
    specialty: '',
    qualification: '',
    experience: '',
    contributions: '',
    phone: '',
    contactConsent: false,
    notes: '',
    extraFields: [] as string[],
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) {
      setError('اسم الشخصية مطلوب.');
      return;
    }
    if (form.scope === 'village' && !form.villageId) {
      setError('عند اختيار نطاق "قرية محددة" يصبح تحديد القرية إلزامياً.');
      return;
    }
    const v = form.scope === 'village' ? state.villages.find((x) => x.id === form.villageId) : null;
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    const payload = {
      category: form.category,
      name: form.name.trim(),
      scope: form.scope,
      villageId: form.scope === 'village' ? form.villageId : '',
      village: form.scope === 'village' ? (v?.name || '') : 'العزلة كاملة',
      specialty: form.specialty.trim(),
      qualification: form.qualification.trim(),
      experience: form.experience.trim(),
      contributions: form.contributions.trim(),
      phone: form.contactConsent ? form.phone.trim() : '',
      contactConsent: form.contactConsent,
      notes: form.notes.trim(),
      extraFields: cleanedExtra,
    };
    if (editing) {
      onUpdate('figures', 'الكفاءات والشخصيات', editing.id, payload, payload.name);
      setEditing(null);
    } else {
      onAdd('figures', 'الكفاءات والشخصيات', payload, payload.name);
    }
    setForm({
      category: 'مشايخ وعقال',
      name: '',
      scope: 'uzlah',
      villageId: '',
      specialty: '',
      qualification: '',
      experience: '',
      contributions: '',
      phone: '',
      contactConsent: false,
      notes: '',
      extraFields: [],
    });
  };

  return (
    <div className="space-y-5">
      <SectionCard
        title={editing ? `تعديل بيانات: ${editing.name}` : 'إضافة كفاءة مهنية أو شخصية اجتماعية'}
        subtitle="بيانات إدارية وخدمية خالية من أي تصنيفات شخصية غير مهنية، وتدعم نطاق العزلة كاملة أو قرية محددة"
      >
        {error && <p className="mb-3 rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{error}</p>}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="الاسم" required>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="المجال / الفئة">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputClass}>
                <option>مشايخ وعقال</option>
                <option>عدول</option>
                <option>خطباء وأئمة</option>
                <option>مدراء ومعلمون</option>
                <option>أطباء وعاملون صحيون</option>
                <option>مهندسون</option>
                <option>أصحاب مهن وحرف</option>
                <option>شخصيات اجتماعية وخدمات</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="نطاق الارتباط" required>
              <select
                value={form.scope}
                onChange={(e) =>
                  setForm({
                    ...form,
                    scope: e.target.value as 'uzlah' | 'village',
                    villageId: e.target.value === 'uzlah' ? '' : form.villageId || state.villages[0]?.id || '',
                  })
                }
                className={inputClass}
              >
                <option value="uzlah">العزلة كاملة</option>
                <option value="village">قرية محددة</option>
              </select>
            </FieldWrapper>
            {form.scope === 'village' && (
              <FieldWrapper label="القرية المحددة" required>
                <select required value={form.villageId} onChange={(e) => setForm({ ...form, villageId: e.target.value })} className={inputClass}>
                  <option value="">اختر القرية...</option>
                  {state.villages.filter((v) => !v.archived).map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </select>
              </FieldWrapper>
            )}
            <FieldWrapper label="التخصص أو مجال الخبرة">
              <input value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="المؤهل العلمي">
              <input value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الخبرات العملية">
              <input value={form.experience} onChange={(e) => setForm({ ...form, experience: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="المساهمات والإنجازات">
              <input value={form.contributions} onChange={(e) => setForm({ ...form, contributions: e.target.value })} className={inputClass} />
            </FieldWrapper>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <input type="checkbox" checked={form.contactConsent} onChange={(e) => setForm({ ...form, contactConsent: e.target.checked })} />
              <span>توجد موافقة من صاحب السجل لإضافة وسيلة تواصل إدارية</span>
            </label>
            {form.contactConsent && (
              <div className="w-full sm:w-64">
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="وسيلة التواصل المهنية"
                  className={inputClass}
                />
              </div>
            )}
          </div>
          <FieldWrapper label="ملاحظات مهنية">
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputClass} />
          </FieldWrapper>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>
              <Plus className="h-4 w-4" />
              <span>{editing ? 'حفظ التعديلات' : 'حفظ الكفاءة / الشخصية'}</span>
            </button>
            <button
              type="button"
              onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })}
              className={btnOutlineClass}
            >
              + إضافة حقل
            </button>
          </div>
        </form>
      </SectionCard>

      <SectionCard
        title={`سجل الكفاءات والشخصيات (${state.figures.filter((f) => !f.archived).length})`}
        actions={
          <button
            type="button"
            onClick={() => {
              if (revealContacts) {
                setRevealContacts(false);
              } else {
                requestOwnerPermission('إظهار أرقام التواصل المهنية', () => setRevealContacts(true));
              }
            }}
            className={btnOutlineClass}
          >
            {revealContacts ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            <span>{revealContacts ? 'إخفاء أرقام التواصل' : 'إظهار التواصل للمصرح لهم'}</span>
          </button>
        }
      >
        <PaginatedDataTable
          rows={state.figures.filter((f) => !f.archived)}
          searchExtractor={(f) => `${f.name} ${f.category} ${f.village} ${f.specialty} ${(f.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل الكفاءات والشخصيات',
            systemName: state.meta.systemName,
            headers: ['الاسم', 'الفئة', 'النطاق', 'التخصص', 'المؤهل', 'المساهمات'],
            mapRow: (f) => [f.name, f.category, f.village, f.specialty, f.qualification || '-', f.contributions || '-'],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            {
              key: 'name',
              label: 'الاسم والفئة',
              sortValue: (f) => f.name,
              render: (f) => (
                <div>
                  <p className="font-bold text-[#0F2537] dark:text-white">{f.name}</p>
                  <p className="text-xs text-slate-500">{f.category} · {f.qualification || '-'}</p>
                  {f.extraFields && f.extraFields.length > 0 && (
                    <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                      حقول إضافية: {f.extraFields.join(' · ')}
                    </p>
                  )}
                </div>
              ),
            },
            {
              key: 'scope',
              label: 'النطاق الجغرافي',
              render: (f) =>
                f.scope === 'uzlah' ? (
                  <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">العزلة كاملة</span>
                ) : (
                  <button type="button" onClick={() => f.villageId && onOpenVillage(f.villageId)} className="text-xs font-semibold text-[#0F2537] hover:underline dark:text-white">
                    قرية {f.village}
                  </button>
                ),
            },
            {
              key: 'exp',
              label: 'الخبرة والمساهمات',
              render: (f) => (
                <div className="text-xs">
                  <p>{f.specialty} · {f.experience}</p>
                  <p className="text-slate-500">{f.contributions}</p>
                </div>
              ),
            },
            {
              key: 'contact',
              label: 'التواصل',
              render: (f) => (
                <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                  {revealContacts && f.phone ? f.phone : f.phone ? 'محجوب (خصوصية)' : 'غير مسجل'}
                </span>
              ),
            },
            {
              key: 'actions',
              label: 'إجراءات',
              render: (f) => (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(f);
                      setForm({
                        category: f.category,
                        name: f.name,
                        scope: f.scope,
                        villageId: f.villageId || '',
                        specialty: f.specialty,
                        qualification: f.qualification || '',
                        experience: f.experience,
                        contributions: f.contributions || '',
                        phone: f.phone,
                        contactConsent: Boolean(f.contactConsent || f.phone),
                        notes: f.notes,
                        extraFields: f.extraFields || [],
                      });
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={btnOutlineClass}
                  >
                    تعديل
                  </button>
                  <button type="button" onClick={() => onArchive('figures', 'الكفاءات والشخصيات', f.id, true, f.name)} className={btnOutlineClass}>
                    أرشفة
                  </button>
                  <ConfirmDeleteButton
                    label="نقل للسلة"
                    onConfirm={() => onDelete('figures', 'الكفاءات والشخصيات', f.id, f.name)}
                  />
                </div>
              ),
            },
          ]}
        />
      </SectionCard>
    </div>
  );
};

/* ==========================================================================
   4. المدارس والتعليم (المدارس + المعلمون + محو الأمية وخريجو التعليم العالي)
   ========================================================================== */
export const SchoolsView: React.FC<SharedModuleProps> = ({ state, onAdd, onUpdate, onArchive, onDelete, onOpenVillage, showToast }) => {
  const [tab, setTab] = useState<'schools' | 'teachers' | 'programs' | 'stats'>('schools');
  const [editingSchool, setEditingSchool] = useState<School | null>(null);
  const [openSchoolId, setOpenSchoolId] = useState<string | null>(null);

  const [sForm, setSForm] = useState({
    name: '',
    sectorType: 'حكومية' as 'حكومية' | 'أهلية',
    villageId: state.villages[0]?.id || '',
    location: '',
    type: 'مختلطة',
    stage: 'ابتدائية - إعدادية',
    principal: '',
    principalPhone: '',
    teachersCount: 0,
    studentsCount: 0,
    classesCount: 0,
    buildingStatus: 'جيد',
    equipment: '',
    educationalProjects: '',
    needs: '',
    notes: '',
    extraFields: [] as string[],
  });

  const { clearDraft: clearSchoolDraft } = useDraftAutoSave(
    'draft_school_form',
    sForm,
    (saved) => setSForm((p) => ({ ...p, ...saved })),
    !editingSchool
  );

  const [tForm, setTForm] = useState({
    name: '',
    schoolId: state.schools[0]?.id || '',
    specialty: '',
    qualification: '',
    experienceYears: 1,
    jobStatus: 'أساسي',
    phone: '',
    notes: '',
    extraFields: [] as string[],
  });

  const [pForm, setPForm] = useState({
    subType: 'مركز محو أمية' as EducationProgram['subType'],
    title: '',
    villageId: state.villages[0]?.id || '',
    organizer: '',
    beneficiariesCount: 0,
    date: getTodayInfo().iso,
    status: 'نشط',
    notes: '',
    extraFields: [] as string[],
  });

  const handleSaveSchool = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sForm.name.trim()) return;
    const v = state.villages.find((x) => x.id === sForm.villageId);
    const cleanedExtra = sForm.extraFields.map((x) => x.trim()).filter(Boolean);
    const payload = {
      ...sForm,
      village: v?.name || '',
      coords: v?.coords || '',
      teachersCount: Number(sForm.teachersCount || 0),
      studentsCount: Number(sForm.studentsCount || 0),
      classesCount: Number(sForm.classesCount || 0),
      extraFields: cleanedExtra,
    };
    if (editingSchool) {
      onUpdate('schools', 'المدارس والتعليم', editingSchool.id, payload, payload.name);
      setEditingSchool(null);
    } else {
      onAdd('schools', 'المدارس والتعليم', payload, payload.name);
    }
    setSForm({ ...sForm, name: '', location: '', principal: '', principalPhone: '', equipment: '', educationalProjects: '', needs: '', notes: '', extraFields: [] });
    clearSchoolDraft();
  };

  const handleAddTeacher = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tForm.name.trim() || !tForm.schoolId) return;
    const sch = state.schools.find((s) => s.id === tForm.schoolId);
    const cleanedExtra = tForm.extraFields.map((x) => x.trim()).filter(Boolean);
    onAdd(
      'teachers',
      'المعلمون',
      {
        ...tForm,
        schoolName: sch?.name || '',
        villageId: sch?.villageId || '',
        experienceYears: Number(tForm.experienceYears || 0),
        extraFields: cleanedExtra,
      },
      tForm.name.trim()
    );
    setTForm({ ...tForm, name: '', specialty: '', qualification: '', phone: '', notes: '', extraFields: [] });
  };

  const handleAddEduProgram = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pForm.title.trim()) return;
    const v = state.villages.find((x) => x.id === pForm.villageId);
    const cleanedExtra = pForm.extraFields.map((x) => x.trim()).filter(Boolean);
    onAdd(
      'educationPrograms',
      'الوحدات التعليمية الإضافية',
      {
        ...pForm,
        village: v?.name || 'العزلة عموماً',
        beneficiariesCount: Number(pForm.beneficiariesCount || 0),
        extraFields: cleanedExtra,
      },
      pForm.title.trim()
    );
    setPForm({ ...pForm, title: '', organizer: '', beneficiariesCount: 0, notes: '', extraFields: [] });
  };

  const activeSchools = state.schools.filter((s) => !s.archived);
  const activeTeachers = state.teachers.filter((t) => !t.archived);
  const activePrograms = state.educationPrograms.filter((p) => !p.archived);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setTab('schools')} className={tab === 'schools' ? btnPrimaryClass : btnOutlineClass}>
          المدارس ({activeSchools.length})
        </button>
        <button type="button" onClick={() => setTab('teachers')} className={tab === 'teachers' ? btnPrimaryClass : btnOutlineClass}>
          المعلمون ({activeTeachers.length})
        </button>
        <button type="button" onClick={() => setTab('programs')} className={tab === 'programs' ? btnPrimaryClass : btnOutlineClass}>
          محو الأمية والخريجون والبرامج ({activePrograms.length})
        </button>
        <button type="button" onClick={() => setTab('stats')} className={tab === 'stats' ? btnPrimaryClass : btnOutlineClass}>
          الإحصاءات التعليمية
        </button>
      </div>

      {tab === 'schools' && (
        <>
          <SectionCard title={editingSchool ? `تعديل مدرسة: ${editingSchool.name}` : 'إضافة مدرسة حكومية أو أهلية'}>
            <form onSubmit={handleSaveSchool} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <FieldWrapper label="اسم المدرسة" required>
                  <input required value={sForm.name} onChange={(e) => setSForm({ ...sForm, name: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="النوع الإداري">
                  <select value={sForm.sectorType} onChange={(e) => setSForm({ ...sForm, sectorType: e.target.value as 'حكومية' | 'أهلية' })} className={inputClass}>
                    <option value="حكومية">حكومية</option>
                    <option value="أهلية">أهلية</option>
                  </select>
                </FieldWrapper>
                <FieldWrapper label="القرية" required>
                  <select value={sForm.villageId} onChange={(e) => setSForm({ ...sForm, villageId: e.target.value })} className={inputClass}>
                    {state.villages.filter((v) => !v.archived).map((v) => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </select>
                </FieldWrapper>
                <FieldWrapper label="المراحل التعليمية">
                  <select value={sForm.stage} onChange={(e) => setSForm({ ...sForm, stage: e.target.value })} className={inputClass}>
                    <option>ابتدائية - إعدادية - ثانوية</option>
                    <option>ابتدائية - إعدادية</option>
                    <option>ابتدائية</option>
                    <option>ثانوية</option>
                  </select>
                </FieldWrapper>
                <FieldWrapper label="عدد الفصول">
                  <input type="number" min={0} value={sForm.classesCount} onChange={(e) => setSForm({ ...sForm, classesCount: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="إجمالي الطلاب">
                  <input type="number" min={0} value={sForm.studentsCount} onChange={(e) => setSForm({ ...sForm, studentsCount: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="عدد المعلمين">
                  <input type="number" min={0} value={sForm.teachersCount} onChange={(e) => setSForm({ ...sForm, teachersCount: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="حالة المبنى">
                  <input value={sForm.buildingStatus} onChange={(e) => setSForm({ ...sForm, buildingStatus: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="المدير">
                  <input value={sForm.principal} onChange={(e) => setSForm({ ...sForm, principal: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="التجهيزات">
                  <input value={sForm.equipment} onChange={(e) => setSForm({ ...sForm, equipment: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="الاحتياجات">
                  <input value={sForm.needs} onChange={(e) => setSForm({ ...sForm, needs: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="المشاريع التعليمية">
                  <input value={sForm.educationalProjects} onChange={(e) => setSForm({ ...sForm, educationalProjects: e.target.value })} className={inputClass} />
                </FieldWrapper>
              </div>
              <FieldWrapper label="ملاحظات">
                <input value={sForm.notes} onChange={(e) => setSForm({ ...sForm, notes: e.target.value })} className={inputClass} />
              </FieldWrapper>
              <DynamicExtraFieldsList
                values={sForm.extraFields}
                onChange={(next) => setSForm({ ...sForm, extraFields: next })}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" className={btnTealClass}>
                  <Plus className="h-4 w-4" />
                  <span>{editingSchool ? 'حفظ تعديلات المدرسة' : 'حفظ المدرسة'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSForm({ ...sForm, extraFields: [...sForm.extraFields, ''] })}
                  className={btnOutlineClass}
                >
                  + إضافة حقل
                </button>
              </div>
            </form>
          </SectionCard>

          <SectionCard title={`سجل المدارس (${activeSchools.length})`}>
            <PaginatedDataTable
              rows={activeSchools}
              searchExtractor={(s) => `${s.name} ${s.village} ${s.stage} ${s.needs} ${(s.extraFields || []).join(' ')}`}
              exportConfig={{
                title: 'سجل المدارس والتعليم',
                systemName: state.meta.systemName,
                headers: ['المدرسة', 'القرية', 'المرحلة', 'الطلاب', 'المعلمون', 'الفصول', 'الاحتياجات'],
                mapRow: (s) => [s.name, s.village, s.stage, s.studentsCount, s.teachersCount, s.classesCount, s.needs || '-'],
                whatsappNumber: state.meta.whatsappNumber,
                onNotify: showToast,
              }}
              columns={[
                {
                  key: 'name',
                  label: 'المدرسة',
                  sortValue: (s) => s.name,
                  render: (s) => (
                    <div>
                      <button
                        type="button"
                        onClick={() => setOpenSchoolId(s.id)}
                        className="font-bold text-[#0F2537] underline-offset-2 hover:text-teal-700 hover:underline dark:text-white dark:hover:text-teal-400"
                      >
                        {s.name}
                      </button>
                      <p className="text-xs text-slate-500">{s.sectorType || 'حكومية'} · {s.stage}</p>
                      {s.extraFields && s.extraFields.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                          حقول إضافية: {s.extraFields.join(' · ')}
                        </p>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'village',
                  label: 'القرية',
                  render: (s) => (
                    <button type="button" onClick={() => s.villageId && onOpenVillage(s.villageId)} className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400">
                      {s.village}
                    </button>
                  ),
                },
                {
                  key: 'counts',
                  label: 'الطلاب / المعلمون / الفصول',
                  sortValue: (s) => s.studentsCount,
                  render: (s) => (
                    <span className="font-mono text-xs tabular-nums">
                      {formatNum(s.studentsCount)} طالب · {formatNum(s.teachersCount)} معلم · {formatNum(s.classesCount)} فصل
                    </span>
                  ),
                },
                {
                  key: 'status',
                  label: 'المبنى والاحتياجات',
                  render: (s) => (
                    <div className="text-xs">
                      <p>{s.buildingStatus}</p>
                      <p className="text-slate-500">{s.needs || '-'}</p>
                    </div>
                  ),
                },
                {
                  key: 'actions',
                  label: 'إجراءات',
                  render: (s) => (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setOpenSchoolId(s.id)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#0F2537] px-2.5 py-1 text-xs font-semibold text-white dark:bg-teal-600"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>ملف المدرسة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSchool(s);
                          setSForm({
                            name: s.name,
                            sectorType: s.sectorType || 'حكومية',
                            villageId: s.villageId || '',
                            location: s.location || '',
                            type: s.type,
                            stage: s.stage,
                            principal: s.principal,
                            principalPhone: s.principalPhone,
                            teachersCount: s.teachersCount,
                            studentsCount: s.studentsCount,
                            classesCount: s.classesCount,
                            buildingStatus: s.buildingStatus,
                            equipment: s.equipment || '',
                            educationalProjects: s.educationalProjects || '',
                            needs: s.needs,
                            notes: s.notes,
                            extraFields: s.extraFields || [],
                          });
                        }}
                        className={btnOutlineClass}
                      >
                        تعديل
                      </button>
                      <button type="button" onClick={() => onArchive('schools', 'المدارس والتعليم', s.id, true, s.name)} className={btnOutlineClass}>
                        أرشفة
                      </button>
                      <ConfirmDeleteButton
                        label="نقل للسلة"
                        onConfirm={() => onDelete('schools', 'المدارس والتعليم', s.id, s.name)}
                      />
                    </div>
                  ),
                },
              ]}
            />
          </SectionCard>
        </>
      )}

      {tab === 'teachers' && (
        <SectionCard title="بيانات المعلمين المرتبطين بالمدارس">
          <form onSubmit={handleAddTeacher} className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="اسم المعلم" required>
              <input required value={tForm.name} onChange={(e) => setTForm({ ...tForm, name: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="المدرسة المرتبطة" required>
              <select required value={tForm.schoolId} onChange={(e) => setTForm({ ...tForm, schoolId: e.target.value })} className={inputClass}>
                {activeSchools.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper label="التخصص">
              <input value={tForm.specialty} onChange={(e) => setTForm({ ...tForm, specialty: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="المؤهل العلمي">
              <input value={tForm.qualification} onChange={(e) => setTForm({ ...tForm, qualification: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="سنوات الخبرة">
              <input type="number" min={0} value={tForm.experienceYears} onChange={(e) => setTForm({ ...tForm, experienceYears: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الحالة الوظيفية">
              <select value={tForm.jobStatus} onChange={(e) => setTForm({ ...tForm, jobStatus: e.target.value })} className={inputClass}>
                <option>أساسي</option>
                <option>متعاقد</option>
                <option>متطوع</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="وسيلة التواصل المهنية">
              <input value={tForm.phone} onChange={(e) => setTForm({ ...tForm, phone: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="ملاحظات">
              <input value={tForm.notes} onChange={(e) => setTForm({ ...tForm, notes: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <div className="sm:col-span-2 lg:col-span-4">
              <DynamicExtraFieldsList
                values={tForm.extraFields}
                onChange={(next) => setTForm({ ...tForm, extraFields: next })}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
              <button type="submit" className={btnTealClass}>حفظ بيانات المعلم</button>
              <button
                type="button"
                onClick={() => setTForm({ ...tForm, extraFields: [...tForm.extraFields, ''] })}
                className={btnOutlineClass}
              >
                + إضافة حقل
              </button>
            </div>
          </form>

          <PaginatedDataTable
            rows={activeTeachers}
            searchExtractor={(t) => `${t.name} ${t.schoolName} ${t.specialty} ${(t.extraFields || []).join(' ')}`}
            exportConfig={{
              title: 'سجل المعلمين',
              systemName: state.meta.systemName,
              headers: ['المعلم', 'المدرسة', 'التخصص', 'المؤهل', 'سنوات الخبرة', 'الحالة'],
              mapRow: (t) => [t.name, t.schoolName, t.specialty, t.qualification, t.experienceYears, t.jobStatus],
              whatsappNumber: state.meta.whatsappNumber,
              onNotify: showToast,
            }}
            columns={[
              {
                key: 'name',
                label: 'المعلم',
                render: (t: Teacher) => (
                  <div>
                    <strong>{t.name}</strong>
                    {t.extraFields && t.extraFields.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                        حقول إضافية: {t.extraFields.join(' · ')}
                      </p>
                    )}
                  </div>
                ),
              },
              { key: 'school', label: 'المدرسة المرتبطة', render: (t: Teacher) => t.schoolName },
              { key: 'spec', label: 'التخصص والمؤهل', render: (t: Teacher) => `${t.specialty} · ${t.qualification}` },
              { key: 'exp', label: 'الخبرة والحالة', render: (t: Teacher) => `${t.experienceYears} سنوات · ${t.jobStatus}` },
              {
                key: 'act',
                label: 'إجراء',
                render: (t: Teacher) => (
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => onArchive('teachers', 'المعلمون', t.id, true, t.name)} className={btnOutlineClass}>أرشفة</button>
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onDelete('teachers', 'المعلمون', t.id, t.name)}
                    />
                  </div>
                ),
              },
            ]}
          />
        </SectionCard>
      )}

      {tab === 'programs' && (
        <SectionCard title="الوحدات التعليمية الإضافية (محو الأمية، الخريجون، البرامج)">
          <form onSubmit={handleAddEduProgram} className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="التصنيف">
              <select value={pForm.subType} onChange={(e) => setPForm({ ...pForm, subType: e.target.value as EducationProgram['subType'] })} className={inputClass}>
                <option value="مركز محو أمية">مركز محو أمية</option>
                <option value="نشاط محو أمية">نشاط محو أمية</option>
                <option value="خريج تعليم عالي">خريج تعليم عالي</option>
                <option value="برنامج تعليمي">برنامج تعليمي</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="العنوان / الاسم" required>
              <input required value={pForm.title} onChange={(e) => setPForm({ ...pForm, title: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="القرية">
              <select value={pForm.villageId} onChange={(e) => setPForm({ ...pForm, villageId: e.target.value })} className={inputClass}>
                {state.villages.filter((v) => !v.archived).map((v) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper label="العدد الإجمالي للمستفيدين / الخريجين">
              <input type="number" min={0} value={pForm.beneficiariesCount} onChange={(e) => setPForm({ ...pForm, beneficiariesCount: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الجهة المنظمة">
              <input value={pForm.organizer} onChange={(e) => setPForm({ ...pForm, organizer: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="ملاحظات">
              <input value={pForm.notes} onChange={(e) => setPForm({ ...pForm, notes: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <div className="sm:col-span-2 lg:col-span-4">
              <DynamicExtraFieldsList
                values={pForm.extraFields}
                onChange={(next) => setPForm({ ...pForm, extraFields: next })}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
              <button type="submit" className={btnTealClass}>إضافة البرنامج</button>
              <button
                type="button"
                onClick={() => setPForm({ ...pForm, extraFields: [...pForm.extraFields, ''] })}
                className={btnOutlineClass}
              >
                + إضافة حقل
              </button>
            </div>
          </form>

          <PaginatedDataTable
            rows={activePrograms}
            searchExtractor={(p) => `${p.subType} ${p.title} ${p.village} ${(p.extraFields || []).join(' ')}`}
            exportConfig={{
              title: 'البرامج التعليمية ومحو الأمية',
              systemName: state.meta.systemName,
              headers: ['النوع', 'العنوان', 'القرية', 'المستفيدون', 'المنظم'],
              mapRow: (p) => [p.subType, p.title, p.village, p.beneficiariesCount, p.organizer],
              whatsappNumber: state.meta.whatsappNumber,
              onNotify: showToast,
            }}
            columns={[
              { key: 'type', label: 'النوع', render: (p: EducationProgram) => p.subType },
              {
                key: 'title',
                label: 'العنوان',
                render: (p: EducationProgram) => (
                  <div>
                    <strong>{p.title}</strong>
                    {p.extraFields && p.extraFields.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                        حقول إضافية: {p.extraFields.join(' · ')}
                      </p>
                    )}
                  </div>
                ),
              },
              { key: 'village', label: 'القرية', render: (p: EducationProgram) => p.village },
              { key: 'count', label: 'المستفيدون', render: (p: EducationProgram) => <span className="font-mono tabular-nums">{formatNum(p.beneficiariesCount)}</span> },
              {
                key: 'act',
                label: 'إجراء',
                render: (p: EducationProgram) => (
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => onArchive('educationPrograms', 'البرامج التعليمية', p.id, true, p.title)} className={btnOutlineClass}>أرشفة</button>
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onDelete('educationPrograms', 'البرامج التعليمية', p.id, p.title)}
                    />
                  </div>
                ),
              },
            ]}
          />
        </SectionCard>
      )}

      {tab === 'stats' && (
        <SectionCard title="الإحصاءات التعليمية المجمعة">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <p className="text-xs text-slate-500">إجمالي الطلاب</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
                {formatNum(activeSchools.reduce((s, x) => s + Number(x.studentsCount || 0), 0))}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <p className="text-xs text-slate-500">إجمالي الفصول الدراسية</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
                {formatNum(activeSchools.reduce((s, x) => s + Number(x.classesCount || 0), 0))}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <p className="text-xs text-slate-500">المعلمون المسجلون</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{formatNum(activeTeachers.length)}</p>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <p className="text-xs text-slate-500">مراكز محو الأمية والبرامج</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{formatNum(activePrograms.length)}</p>
            </div>
          </div>
        </SectionCard>
      )}
      {openSchoolId && (() => {
        const sch = state.schools.find((x) => x.id === openSchoolId);
        if (!sch) return null;
        const schTeachers = activeTeachers.filter((t) => t.schoolId === sch.id);
        const schActivities = state.dailyActivities.filter(
          (a) => !a.archived && a.targetType === 'مدرسة' && (a.targetId === sch.id || a.targetName === sch.name)
        );
        const schStructured = (state.structuredReports || [])
          .filter((rep) => !rep.archived)
          .flatMap((rep) => {
            const matchSr = rep.schoolReports.find(
              (sr) => sr.schoolId === sch.id && (sr.didBroadcast || sr.didStand || sr.hasOtherActivities)
            );
            const matchStands = rep.stands.filter((st) => st.locationType === 'مدرسة' && st.locationId === sch.id);
            if (!matchSr && matchStands.length === 0) return [];
            return [{ rep, sr: matchSr, stands: matchStands }];
          });

        return (
          <ModalDrawer
            open={true}
            wide
            title={`ملف المدرسة الشامل — ${sch.name}`}
            onClose={() => setOpenSchoolId(null)}
          >
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
                <p className="text-sm font-bold text-[#0F2537] dark:text-white">
                  {sch.name} ({sch.sectorType || 'حكومية'} · {sch.stage})
                </p>
                <p className="mt-1 text-slate-600 dark:text-slate-300">
                  القرية: {sch.village} · المدير: {sch.principal || '-'} · الطلاب: {formatNum(sch.studentsCount)} · المعلمون: {formatNum(sch.teachersCount)} · الفصول: {formatNum(sch.classesCount)}
                </p>
                {sch.needs && <p className="mt-1 text-amber-800 dark:text-amber-300">الاحتياجات: {sch.needs}</p>}
              </div>

              <div className="rounded-xl border border-teal-200 bg-teal-50/30 p-4 dark:border-teal-800 dark:bg-teal-950/20">
                <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">
                  التقارير المرتبطة بالمدرسة (الإذاعات والوقفات والأنشطة: {schStructured.length})
                </h4>
                {schStructured.length === 0 ? (
                  <p className="text-slate-500">لا توجد تقارير تفاعلية مسجلة لهذه المدرسة بعد.</p>
                ) : (
                  <div className="space-y-2">
                    {schStructured.map(({ rep, sr, stands }) => (
                      <div key={rep.id} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                        <p className="font-bold text-[#0F2537] dark:text-white">
                          تقرير {rep.reportType} · {rep.reportDate} ({rep.dayName}) — معد التقرير: {rep.reporterName}
                        </p>
                        {sr?.didBroadcast && (
                          <p className="mt-1 text-slate-700 dark:text-slate-300">
                            • <strong>إذاعة:</strong> {sr.broadcastTitle} · الطلاب: {formatNum(sr.broadcastAttendees)} · القائم: {sr.broadcastLeader}
                          </p>
                        )}
                        {sr?.didStand && sr.stands.map((st) => (
                          <p key={st.id} className="mt-1 text-slate-700 dark:text-slate-300">
                            • <strong>وقفة مدرسية:</strong> {st.title} · الحضور: {formatNum(st.attendeesCount)} · القائم: {st.leaderName}
                          </p>
                        ))}
                        {sr?.hasOtherActivities && sr.otherActivities.map((act) => (
                          <p key={act.id} className="mt-1 text-slate-700 dark:text-slate-300">
                            • <strong>نشاط:</strong> {act.title} ({formatNum(act.count)}) · القائم: {act.leaderName}
                          </p>
                        ))}
                        {stands.map((st) => (
                          <p key={st.id} className="mt-1 text-slate-700 dark:text-slate-300">
                            • <strong>وقفة عامة في المدرسة:</strong> {st.title} · الحضور: {formatNum(st.attendeesCount)} · القائم: {st.leaderName}
                          </p>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">المعلمون المسجلون ({schTeachers.length})</h4>
                  <ul className="space-y-1 text-slate-700 dark:text-slate-300">
                    {schTeachers.length === 0 ? <li className="text-slate-400">لا يوجد معلمون مرتبطون</li> : schTeachers.map((t) => (
                      <li key={t.id}>• <strong>{t.name}</strong> · {t.specialty} ({t.jobStatus})</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">الأنشطة اليومية المرتبطة ({schActivities.length})</h4>
                  <ul className="space-y-1 text-slate-700 dark:text-slate-300">
                    {schActivities.length === 0 ? <li className="text-slate-400">لا توجد أنشطة مسجلة</li> : schActivities.slice(0, 8).map((a) => (
                      <li key={a.id}>• <strong>[{a.date}]</strong> {a.title} ({a.results})</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </ModalDrawer>
        );
      })()}
    </div>
  );
};

/* ==========================================================================
   5. المساجد والمراكز الدينية
   ========================================================================== */
export const MosquesView: React.FC<SharedModuleProps> = ({ state, onAdd, onUpdate, onArchive, onDelete, onOpenVillage, showToast }) => {
  const [editing, setEditing] = useState<Mosque | null>(null);
  const [openMosqueId, setOpenMosqueId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    villageId: state.villages[0]?.id || '',
    location: '',
    structuralStatus: 'جيد',
    capacity: 200,
    caretaker: '',
    khatib: '',
    khatibPhone: '',
    services: '',
    activities: '',
    maintenance: '',
    needs: '',
    notes: '',
    extraFields: [] as string[],
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const v = state.villages.find((x) => x.id === form.villageId);
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    const payload = { ...form, village: v?.name || '', coords: v?.coords || '', capacity: Number(form.capacity || 0), extraFields: cleanedExtra };
    if (editing) {
      onUpdate('mosques', 'المساجد والمراكز', editing.id, payload, payload.name);
      setEditing(null);
    } else {
      onAdd('mosques', 'المساجد والمراكز', payload, payload.name);
    }
    setForm({ ...form, name: '', location: '', caretaker: '', khatib: '', khatibPhone: '', services: '', activities: '', maintenance: '', needs: '', notes: '', extraFields: [] });
  };

  return (
    <div className="space-y-5">
      <SectionCard title={editing ? `تعديل مسجد: ${editing.name}` : 'إضافة مسجد أو مركز'}>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="اسم المسجد / المركز" required>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="القرية" required>
              <select value={form.villageId} onChange={(e) => setForm({ ...form, villageId: e.target.value })} className={inputClass}>
                {state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </FieldWrapper>
            <FieldWrapper label="الموقع">
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الحالة الإنشائية">
              <select value={form.structuralStatus} onChange={(e) => setForm({ ...form, structuralStatus: e.target.value })} className={inputClass}>
                <option>ممتاز</option><option>جيد</option><option>متوسط</option><option>يحتاج ترميم</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="الطاقة الاستيعابية التقديرية">
              <input type="number" min={0} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الخطيب / الإمام">
              <input value={form.khatib} onChange={(e) => setForm({ ...form, khatib: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="القائم على المسجد">
              <input value={form.caretaker} onChange={(e) => setForm({ ...form, caretaker: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الخدمات والمرافق">
              <input value={form.services} onChange={(e) => setForm({ ...form, services: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الاحتياجات">
              <input value={form.needs} onChange={(e) => setForm({ ...form, needs: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="أعمال الصيانة">
              <input value={form.maintenance} onChange={(e) => setForm({ ...form, maintenance: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الأنشطة والبرامج العامة">
              <input value={form.activities} onChange={(e) => setForm({ ...form, activities: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="ملاحظات">
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputClass} />
            </FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>{editing ? 'حفظ التعديلات' : 'حفظ المسجد'}</button>
            <button type="button" onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>

      <SectionCard title={`سجل المساجد والمراكز (${state.mosques.filter((m) => !m.archived).length})`}>
        <PaginatedDataTable
          rows={state.mosques.filter((m) => !m.archived)}
          searchExtractor={(m) => `${m.name} ${m.village} ${m.khatib} ${m.needs} ${(m.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل المساجد والمراكز',
            systemName: state.meta.systemName,
            headers: ['المسجد', 'القرية', 'الحالة الإنشائية', 'السعة', 'الخطيب', 'الاحتياجات'],
            mapRow: (m) => [m.name, m.village, m.structuralStatus || 'جيد', m.capacity || 0, m.khatib || '-', m.needs || '-'],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            {
              key: 'name',
              label: 'المسجد',
              render: (m: Mosque) => (
                <div>
                  <button
                    type="button"
                    onClick={() => setOpenMosqueId(m.id)}
                    className="font-bold text-[#0F2537] underline-offset-2 hover:text-teal-700 hover:underline dark:text-white dark:hover:text-teal-400"
                  >
                    {m.name}
                  </button>
                  <p className="text-xs text-slate-500">{m.structuralStatus} · سعة {m.capacity || 0}</p>
                  {m.extraFields && m.extraFields.length > 0 && (
                    <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {m.extraFields.join(' · ')}</p>
                  )}
                </div>
              ),
            },
            { key: 'village', label: 'القرية', render: (m: Mosque) => <button type="button" onClick={() => m.villageId && onOpenVillage(m.villageId)} className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400">{m.village}</button> },
            { key: 'khatib', label: 'الخطيب والقائم', render: (m: Mosque) => <div className="text-xs"><p>الخطيب: {m.khatib || '-'}</p><p className="text-slate-500">القائم: {m.caretaker || '-'}</p></div> },
            { key: 'needs', label: 'الصيانة والاحتياجات', render: (m: Mosque) => <div className="text-xs"><p>{m.needs || '-'}</p><p className="text-slate-500">{m.maintenance}</p></div> },
            {
              key: 'actions',
              label: 'إجراءات',
              render: (m: Mosque) => (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOpenMosqueId(m.id)}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#0F2537] px-2.5 py-1 text-xs font-semibold text-white dark:bg-teal-600"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>ملف الجامع</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(m);
                      setForm({
                        name: m.name, villageId: m.villageId || '', location: m.location, structuralStatus: m.structuralStatus || 'جيد',
                        capacity: m.capacity || 200, caretaker: m.caretaker, khatib: m.khatib, khatibPhone: m.khatibPhone,
                        services: m.services || '', activities: m.activities, maintenance: m.maintenance, needs: m.needs, notes: m.notes,
                        extraFields: m.extraFields || [],
                      });
                    }}
                    className={btnOutlineClass}
                  >تعديل</button>
                  <button type="button" onClick={() => onArchive('mosques', 'المساجد والمراكز', m.id, true, m.name)} className={btnOutlineClass}>أرشفة</button>
                  <ConfirmDeleteButton
                    label="نقل للسلة"
                    onConfirm={() => onDelete('mosques', 'المساجد والمراكز', m.id, m.name)}
                  />
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      {openMosqueId && (() => {
        const mq = state.mosques.find((x) => x.id === openMosqueId);
        if (!mq) return null;
        const mqActivities = state.dailyActivities.filter(
          (a) => !a.archived && a.targetType === 'مسجد' && (a.targetId === mq.id || a.targetName === mq.name)
        );
        const mqStructured = (state.structuredReports || [])
          .filter((rep) => !rep.archived)
          .flatMap((rep) => {
            const matchMr = rep.mosqueReports.find(
              (mr) =>
                mr.mosqueId === mq.id &&
                (mr.hasKhatira || mr.hasQuranCircle || mr.didOfficialKhutbah || mr.didPostFridayStand)
            );
            const matchStands = rep.stands.filter((st) => st.locationType === 'مسجد' && st.locationId === mq.id);
            if (!matchMr && matchStands.length === 0) return [];
            return [{ rep, mr: matchMr, stands: matchStands }];
          });

        return (
          <ModalDrawer
            open={true}
            wide
            title={`ملف الجامع الشامل — ${mq.name}`}
            onClose={() => setOpenMosqueId(null)}
          >
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
                <p className="text-sm font-bold text-[#0F2537] dark:text-white">
                  {mq.name} ({mq.structuralStatus || 'جيد'} · سعة {formatNum(mq.capacity || 0)})
                </p>
                <p className="mt-1 text-slate-600 dark:text-slate-300">
                  القرية: {mq.village} · الخطيب: {mq.khatib || '-'} · القائم: {mq.caretaker || '-'}
                </p>
                {mq.needs && <p className="mt-1 text-amber-800 dark:text-amber-300">الاحتياجات: {mq.needs}</p>}
              </div>

              <div className="rounded-xl border border-teal-200 bg-teal-50/30 p-4 dark:border-teal-800 dark:bg-teal-950/20">
                <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">
                  الخواطر وحلقات القرآن وخطب ووقفات الجمعة ({mqStructured.length} تقرير)
                </h4>
                {mqStructured.length === 0 ? (
                  <p className="text-slate-500">لا توجد تقارير تفاعلية مسجلة لهذا الجامع بعد.</p>
                ) : (
                  <div className="space-y-2">
                    {mqStructured.map(({ rep, mr, stands }) => (
                      <div key={rep.id} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                        <p className="font-bold text-[#0F2537] dark:text-white">
                          تقرير {rep.reportType} · {rep.reportDate} ({rep.dayName}) — المعد: {rep.reporterName}
                        </p>
                        {mr?.hasKhatira && (
                          <p className="mt-1 text-slate-700 dark:text-slate-300">
                            • <strong>خاطرة:</strong> {mr.khatiraTitle} · الحضور: {formatNum(mr.khatiraAttendees)} · القائم: {mr.khatiraLeader}
                          </p>
                        )}
                        {mr?.hasQuranCircle && mr.circles.map((c, idx) => (
                          <p key={c.id} className="mt-1 text-slate-700 dark:text-slate-300">
                            • <strong>حلقة قرآن {idx + 1}:</strong> المعلم {c.teacherName} · الطلاب: {formatNum(c.studentsCount)} · {c.levelAndNotes}
                          </p>
                        ))}
                        {mr?.didOfficialKhutbah && (
                          <p className="mt-1 text-slate-700 dark:text-slate-300">
                            • <strong>خطبة الجمعة:</strong> {mr.khutbahTitle} · الخطيب: {mr.khatibName} · الحضور: {formatNum(mr.khutbahAttendees)}
                          </p>
                        )}
                        {mr?.didPostFridayStand && (
                          <p className="mt-1 text-slate-700 dark:text-slate-300">
                            • <strong>وقفة بعد الجمعة:</strong> {mr.postStandTitle} · الحضور: {formatNum(mr.postStandAttendees)} · القائم: {mr.postStandLeader}
                          </p>
                        )}
                        {stands.map((st) => (
                          <p key={st.id} className="mt-1 text-slate-700 dark:text-slate-300">
                            • <strong>وقفة:</strong> {st.title} · الحضور: {formatNum(st.attendeesCount)} · القائم: {st.leaderName}
                          </p>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">الأنشطة اليومية المرتبطة ({mqActivities.length})</h4>
                <ul className="space-y-1 text-slate-700 dark:text-slate-300">
                  {mqActivities.length === 0 ? <li className="text-slate-400">لا توجد أنشطة مسجلة</li> : mqActivities.slice(0, 10).map((a) => (
                    <li key={a.id}>• <strong>[{a.date} - {a.type}]</strong> {a.title} ({a.results})</li>
                  ))}
                </ul>
              </div>
            </div>
          </ModalDrawer>
        );
      })()}
    </div>
  );
};

/* ==========================================================================
   6. المرافق والخدمات والصحة (CRUD كامل + أرشفة واستعادة)
   ========================================================================== */
export const FacilitiesView: React.FC<SharedModuleProps> = ({ state, onAdd, onUpdate, onArchive, onDelete, onOpenVillage, showToast }) => {
  const [editing, setEditing] = useState<Facility | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [form, setForm] = useState({
    name: '',
    category: 'وحدة صحية',
    villageId: state.villages[0]?.id || '',
    manager: '',
    status: 'يعمل',
    benefitScope: '',
    coords: '',
    needs: '',
    maintenanceWorks: '',
    notes: '',
    extraFields: [] as string[],
  });

  const activeList = state.facilities.filter((f) => (showArchived ? Boolean(f.archived) : !f.archived));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const v = state.villages.find((x) => x.id === form.villageId);
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    const payload = { ...form, village: v?.name || 'العزلة عموماً', coords: form.coords || v?.coords || '', extraFields: cleanedExtra };
    if (editing) {
      onUpdate('facilities', 'المرافق والخدمات', editing.id, payload, payload.name);
      setEditing(null);
    } else {
      onAdd('facilities', 'المرافق والخدمات', payload, payload.name);
    }
    setForm({ ...form, name: '', manager: '', benefitScope: '', coords: '', needs: '', maintenanceWorks: '', notes: '', extraFields: [] });
  };

  return (
    <div className="space-y-5">
      <SectionCard title={editing ? `تعديل مرفق: ${editing.name}` : 'إضافة مرفق صحي أو خدمي'}>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="اسم المرفق" required>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="التصنيف">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputClass}>
                <option>مرفق عام</option><option>وحدة صحية</option><option>مركز صحي</option><option>مصدر مياه</option>
                <option>شبكة كهرباء</option><option>طرق</option><option>اتصالات</option><option>خدمة أساسية</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="القرية">
              <select value={form.villageId} onChange={(e) => setForm({ ...form, villageId: e.target.value })} className={inputClass}>
                {state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </FieldWrapper>
            <FieldWrapper label="حالة المرفق">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputClass}>
                <option>يعمل</option><option>يعمل جزئياً</option><option>يحتاج صيانة</option><option>متوقف</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="نطاق الاستفادة">
              <input value={form.benefitScope} onChange={(e) => setForm({ ...form, benefitScope: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="المسؤول">
              <input value={form.manager} onChange={(e) => setForm({ ...form, manager: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الاحتياجات">
              <input value={form.needs} onChange={(e) => setForm({ ...form, needs: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="أعمال الصيانة والتطوير">
              <input value={form.maintenanceWorks} onChange={(e) => setForm({ ...form, maintenanceWorks: e.target.value })} className={inputClass} />
            </FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>{editing ? 'حفظ تعديلات المرفق' : 'إضافة المرفق'}</button>
            <button type="button" onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>

      <SectionCard
        title={`سجل المرافق والخدمات (${activeList.length})`}
        actions={
          <button type="button" onClick={() => setShowArchived((s) => !s)} className={btnOutlineClass}>
            {showArchived ? 'عرض المرافق النشطة' : 'عرض المؤرشفة'}
          </button>
        }
      >
        <PaginatedDataTable
          rows={activeList}
          searchExtractor={(f) => `${f.name} ${f.category} ${f.village} ${f.status} ${f.needs} ${(f.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل المرافق والخدمات',
            systemName: state.meta.systemName,
            headers: ['المرفق', 'التصنيف', 'القرية', 'الحالة', 'الاحتياجات'],
            mapRow: (f) => [f.name, f.category, f.village, f.status, f.needs || '-'],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'name', label: 'المرفق والتصنيف', render: (f: Facility) => <div><strong>{f.name}</strong><p className="text-xs text-slate-500">{f.category} · {f.benefitScope || f.village}</p>{f.extraFields && f.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {f.extraFields.join(' · ')}</p>}</div> },
            { key: 'village', label: 'القرية', render: (f: Facility) => <button type="button" onClick={() => f.villageId && onOpenVillage(f.villageId)} className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400">{f.village}</button> },
            { key: 'status', label: 'الحالة والصيانة', render: (f: Facility) => <div className="text-xs"><p className="font-semibold">{f.status}</p><p className="text-slate-500">{f.needs || '-'}</p></div> },
            {
              key: 'actions',
              label: 'إجراءات',
              render: (f: Facility) => (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(f);
                      setForm({
                        name: f.name, category: f.category, villageId: f.villageId || '', manager: f.manager,
                        status: f.status, benefitScope: f.benefitScope || '', coords: f.coords, needs: f.needs,
                        maintenanceWorks: f.maintenanceWorks || '', notes: f.notes,
                        extraFields: f.extraFields || [],
                      });
                    }}
                    className={btnOutlineClass}
                  >تعديل</button>
                  <button type="button" onClick={() => onArchive('facilities', 'المرافق والخدمات', f.id, !f.archived, f.name)} className={btnOutlineClass}>
                    {f.archived ? 'استعادة' : 'أرشفة'}
                  </button>
                  <ConfirmDeleteButton
                    label="نقل للسلة"
                    onConfirm={() => onDelete('facilities', 'المرافق والخدمات', f.id, f.name)}
                  />
                </div>
              ),
            },
          ]}
        />
      </SectionCard>
    </div>
  );
};

/* ==========================================================================
   7. المكاتب والفروع واللجان والإدارة المركزية (تسلسل إداري متعدد المستويات)
   ========================================================================== */
export const OfficesView: React.FC<
  SharedModuleProps & {
    onSaveCentral: (patch: Partial<MortakizState['central']> & { uzlahName?: string }) => void;
    onAddOrgItem: (kind: 'orgStructure' | 'committees' | 'decisions', item: Record<string, unknown>) => void;
    onDeleteOrgItem: (kind: 'orgStructure' | 'committees' | 'decisions', id: string) => void;
  }
> = ({ state, onAdd, onUpdate, onArchive, onDelete, onSaveCentral, onAddOrgItem, onDeleteOrgItem, showToast }) => {
  const [editing, setEditing] = useState<AdminUnit | null>(null);
  const [uForm, setUForm] = useState({
    name: '',
    type: 'مكتب',
    parentId: '',
    village: 'العزلة عموماً',
    head: '',
    staffCount: 1,
    compliance: 95,
    responsibilities: '',
    achievements: '',
    needs: '',
    tasks: '',
    status: 'نشط',
    extraFields: [] as string[],
  });

  const [cForm, setCForm] = useState({
    uzlahName: state.meta.uzlah,
    managerName: state.central.managerName,
    managerPhone: state.central.managerPhone,
    uzlahInfo: state.central.uzlahInfo,
    extraFields: state.central.extraFields || [],
  });

  const [roleForm, setRoleForm] = useState({
    role: '',
    holder: '',
    unit: '',
    tasks: '',
    status: 'نشط',
    extraFields: [] as string[],
  });

  const activeUnits = state.units.filter((u) => !u.archived);

  const handleSaveUnit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uForm.name.trim()) return;
    const cleanedExtra = uForm.extraFields.map((x) => x.trim()).filter(Boolean);
    const payload = { ...uForm, staffCount: Number(uForm.staffCount || 0), compliance: Number(uForm.compliance || 0), extraFields: cleanedExtra };
    if (editing) {
      onUpdate('units', 'المكاتب والفروع واللجان', editing.id, payload, payload.name);
      setEditing(null);
    } else {
      onAdd('units', 'المكاتب والفروع واللجان', payload, payload.name);
    }
    setUForm({ ...uForm, name: '', head: '', responsibilities: '', achievements: '', needs: '', tasks: '', extraFields: [] });
  };

  return (
    <div className="space-y-5">
      <SectionCard title={editing ? `تعديل وحدة: ${editing.name}` : 'إضافة مكتب أو فرع أو لجنة أو امتداد إداري'}>
        <form onSubmit={handleSaveUnit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="اسم المكتب / الفرع / اللجنة" required>
              <input required value={uForm.name} onChange={(e) => setUForm({ ...uForm, name: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="التصنيف">
              <select value={uForm.type} onChange={(e) => setUForm({ ...uForm, type: e.target.value })} className={inputClass}>
                <option>مكتب</option><option>فرع</option><option>لجنة</option><option>وحدة تابعة</option><option>امتداد إداري</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="يتبع إدارياً لـ (التسلسل الإداري)">
              <select value={uForm.parentId} onChange={(e) => setUForm({ ...uForm, parentId: e.target.value })} className={inputClass}>
                <option value="">الإدارة المركزية للعزلة (مستوى أول)</option>
                {activeUnits.filter((x) => x.id !== editing?.id).map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper label="نطاق العمل الجغرافي">
              <input value={uForm.village} onChange={(e) => setUForm({ ...uForm, village: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="المسؤول المكلف">
              <input value={uForm.head} onChange={(e) => setUForm({ ...uForm, head: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="عدد العاملين الإجمالي">
              <input type="number" min={0} value={uForm.staffCount} onChange={(e) => setUForm({ ...uForm, staffCount: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="نسبة الالتزام (%)">
              <input type="number" min={0} max={100} value={uForm.compliance} onChange={(e) => setUForm({ ...uForm, compliance: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الاختصاصات والمسؤوليات">
              <input value={uForm.responsibilities} onChange={(e) => setUForm({ ...uForm, responsibilities: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الإنجازات">
              <input value={uForm.achievements} onChange={(e) => setUForm({ ...uForm, achievements: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الاحتياجات">
              <input value={uForm.needs} onChange={(e) => setUForm({ ...uForm, needs: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="المهام">
              <input value={uForm.tasks} onChange={(e) => setUForm({ ...uForm, tasks: e.target.value })} className={inputClass} />
            </FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={uForm.extraFields}
            onChange={(next) => setUForm({ ...uForm, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>{editing ? 'حفظ التعديلات' : 'إضافة الوحدة الإدارية'}</button>
            <button type="button" onClick={() => setUForm({ ...uForm, extraFields: [...uForm.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>

      <SectionCard title={`المكاتب والفروع واللجان (${activeUnits.length})`}>
        <PaginatedDataTable
          rows={activeUnits}
          searchExtractor={(u) => `${u.name} ${u.type} ${u.village} ${u.head} ${(u.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'المكاتب والفروع واللجان',
            systemName: state.meta.systemName,
            headers: ['الوحدة', 'التصنيف', 'النطاق', 'المسؤول', 'الالتزام %'],
            mapRow: (u) => [u.name, u.type, u.village, u.head || '-', u.compliance],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            {
              key: 'name',
              label: 'الوحدة والتسلسل',
              render: (u: AdminUnit) => {
                const parent = activeUnits.find((p) => p.id === u.parentId);
                return (
                  <div>
                    <strong>{u.name}</strong>
                    <p className="text-xs text-slate-500">
                      {u.type} · يتبع: {parent ? parent.name : 'الإدارة المركزية للعزلة'}
                    </p>
                    {u.extraFields && u.extraFields.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                        حقول إضافية: {u.extraFields.join(' · ')}
                      </p>
                    )}
                  </div>
                );
              },
            },
            { key: 'scope', label: 'النطاق والمسؤول', render: (u: AdminUnit) => <div className="text-xs"><p>{u.village}</p><p className="text-slate-500">{u.head} ({u.staffCount || 0} عاملين)</p></div> },
            { key: 'comp', label: 'الالتزام', render: (u: AdminUnit) => <span className="font-mono text-xs font-bold tabular-nums">{u.compliance}%</span> },
            {
              key: 'actions',
              label: 'إجراءات',
              render: (u: AdminUnit) => (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(u);
                      setUForm({
                        name: u.name, type: u.type, parentId: u.parentId || '', village: u.village, head: u.head,
                        staffCount: u.staffCount || 1, compliance: u.compliance, responsibilities: u.responsibilities || '',
                        achievements: u.achievements || '', needs: u.needs || '', tasks: u.tasks, status: u.status,
                        extraFields: u.extraFields || [],
                      });
                    }}
                    className={btnOutlineClass}
                  >تعديل</button>
                  <button type="button" onClick={() => onArchive('units', 'المكاتب والفروع', u.id, true, u.name)} className={btnOutlineClass}>أرشفة</button>
                  <ConfirmDeleteButton
                    label="نقل للسلة"
                    onConfirm={() => onDelete('units', 'المكاتب والفروع', u.id, u.name)}
                  />
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      {/* Preserved Central Admin Section */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <SectionCard title="بيانات الإدارة المركزية للعزلة">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanedExtra = cForm.extraFields.map((x) => x.trim()).filter(Boolean);
              setCForm({ ...cForm, extraFields: cleanedExtra });
              onSaveCentral({ ...cForm, extraFields: cleanedExtra });
            }}
            className="space-y-3"
          >
            <FieldWrapper label="اسم العزلة">
              <input value={cForm.uzlahName} onChange={(e) => setCForm({ ...cForm, uzlahName: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="المسؤول الإداري الأول">
              <input value={cForm.managerName} onChange={(e) => setCForm({ ...cForm, managerName: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="نبذة العزلة">
              <textarea rows={2} value={cForm.uzlahInfo} onChange={(e) => setCForm({ ...cForm, uzlahInfo: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <DynamicExtraFieldsList
              values={cForm.extraFields}
              onChange={(next) => setCForm({ ...cForm, extraFields: next })}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className={btnPrimaryClass}>حفظ بيانات الإدارة المركزية</button>
              <button type="button" onClick={() => setCForm({ ...cForm, extraFields: [...cForm.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
            </div>
          </form>
        </SectionCard>

        <SectionCard title="الهيكل التنظيمي المعتمد">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!roleForm.role.trim()) return;
              const cleanedExtra = roleForm.extraFields.map((x) => x.trim()).filter(Boolean);
              onAddOrgItem('orgStructure', { id: uid('org'), ...roleForm, extraFields: cleanedExtra });
              setRoleForm({ role: '', holder: '', unit: '', tasks: '', status: 'نشط', extraFields: [] });
            }}
            className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2"
          >
            <input required placeholder="المسمى / الدور" value={roleForm.role} onChange={(e) => setRoleForm({ ...roleForm, role: e.target.value })} className={inputClass} />
            <input required placeholder="المكلف" value={roleForm.holder} onChange={(e) => setRoleForm({ ...roleForm, holder: e.target.value })} className={inputClass} />
            <input placeholder="الوحدة" value={roleForm.unit} onChange={(e) => setRoleForm({ ...roleForm, unit: e.target.value })} className={`${inputClass} sm:col-span-2`} />
            <div className="sm:col-span-2">
              <DynamicExtraFieldsList
                values={roleForm.extraFields}
                onChange={(next) => setRoleForm({ ...roleForm, extraFields: next })}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <button type="submit" className={btnTealClass}>إضافة للهيكل</button>
              <button type="button" onClick={() => setRoleForm({ ...roleForm, extraFields: [...roleForm.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
            </div>
          </form>
          <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
            {state.central.orgStructure.map((o) => (
              <div key={o.id} className="flex items-center justify-between py-2">
                <div>
                  <div><strong>{o.role}</strong> · {o.holder} · {o.unit}</div>
                  {o.extraFields && o.extraFields.length > 0 && (
                    <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                      حقول إضافية: {o.extraFields.join(' · ')}
                    </p>
                  )}
                </div>
                <ConfirmDeleteButton
                  label="نقل للسلة"
                  onConfirm={() => {
                    onDeleteOrgItem('orgStructure', o.id);
                    showToast?.(`تم نقل "${o.role}" إلى سلة المحذوفات`);
                  }}
                />
              </div>
            ))}
          </div>
        </SectionCard>
      </div>
    </div>
  );
};

/* ==========================================================================
   8. المهام الإدارية والخدمية (تنبيهات المتأخرة ومؤشرات الالتزام)
   ========================================================================== */
export const TasksView: React.FC<SharedModuleProps> = ({ state, onAdd, onUpdate, onArchive, onDelete, showToast }) => {
  const today = getTodayInfo();
  const [editing, setEditing] = useState<AdminTask | null>(null);
  const [form, setForm] = useState({
    title: '',
    description: '',
    unitName: state.units[0]?.name || 'الإدارة المركزية',
    villageId: '',
    assignedDate: today.iso,
    dueDate: today.iso,
    priority: 'عالية' as AdminTask['priority'],
    status: 'جديدة' as AdminTask['status'],
    progress: 0,
    result: '',
    notes: '',
    extraFields: [] as string[],
  });

  const activeTasks = state.tasks.filter((t) => !t.archived);
  const overdueList = activeTasks.filter(
    (t) => t.status === 'متأخرة' || (t.status !== 'مكتملة' && t.status !== 'ملغاة' && t.dueDate && t.dueDate < today.iso)
  );
  const onTimeDone = activeTasks.filter((t) => t.status === 'مكتملة').length;
  const adherenceRate = activeTasks.length ? Math.round(((activeTasks.length - overdueList.length) / activeTasks.length) * 100) : 100;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    const v = state.villages.find((x) => x.id === form.villageId);
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    const payload = { ...form, village: v?.name || 'العزلة كاملة', progress: Number(form.progress || 0), extraFields: cleanedExtra };
    if (editing) {
      onUpdate('tasks', 'المهام الإدارية', editing.id, payload, payload.title);
      setEditing(null);
    } else {
      onAdd('tasks', 'المهام الإدارية', payload, payload.title);
    }
    setForm({ ...form, title: '', description: '', progress: 0, result: '', notes: '', extraFields: [] });
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <p className="text-xs text-slate-500">مؤشر الالتزام بالمواعيد</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-400">{adherenceRate}%</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <p className="text-xs text-slate-500">المهام المكتملة</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0F2537] dark:text-white">{onTimeDone}</p>
        </div>
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
          <p className="text-xs text-amber-800 dark:text-amber-300">تنبيه المهام المتأخرة</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-900 dark:text-amber-100">{overdueList.length}</p>
        </div>
      </div>

      <SectionCard title={editing ? `تعديل مهمة: ${editing.title}` : 'إضافة مهمة إدارية أو خدمية'}>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="عنوان المهمة" required>
              <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الجهة / الوحدة المسؤولة">
              <input value={form.unitName} onChange={(e) => setForm({ ...form, unitName: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="القرية / النطاق">
              <select value={form.villageId} onChange={(e) => setForm({ ...form, villageId: e.target.value })} className={inputClass}>
                <option value="">العزلة كاملة</option>
                {state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </FieldWrapper>
            <FieldWrapper label="الأولوية">
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as AdminTask['priority'] })} className={inputClass}>
                <option>عاجلة</option><option>عالية</option><option>متوسطة</option><option>منخفضة</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="تاريخ التكليف">
              <input type="date" value={form.assignedDate} onChange={(e) => setForm({ ...form, assignedDate: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="تاريخ الاستحقاق">
              <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الحالة">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as AdminTask['status'] })} className={inputClass}>
                <option>جديدة</option><option>قيد التنفيذ</option><option>متوقفة</option><option>مكتملة</option><option>متأخرة</option><option>ملغاة</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="نسبة الإنجاز (%)">
              <input type="number" min={0} max={100} value={form.progress} onChange={(e) => setForm({ ...form, progress: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
          </div>
          <FieldWrapper label="وصف المهمة">
            <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputClass} />
          </FieldWrapper>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>{editing ? 'حفظ تعديل المهمة' : 'تكليف مهمة جديدة'}</button>
            <button type="button" onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>

      <SectionCard title={`سجل المهام (${activeTasks.length})`}>
        <PaginatedDataTable
          rows={activeTasks}
          searchExtractor={(t) => `${t.title} ${t.unitName} ${t.village} ${t.status} ${(t.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل المهام الإدارية',
            systemName: state.meta.systemName,
            headers: ['المهمة', 'الوحدة', 'القرية', 'الاستحقاق', 'الأولوية', 'الحالة', 'الإنجاز %'],
            mapRow: (t) => [t.title, t.unitName, t.village, t.dueDate, t.priority, t.status, t.progress],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'title', label: 'المهمة', render: (t: AdminTask) => <div><strong>{t.title}</strong><p className="text-xs text-slate-500">{t.unitName} · {t.village}</p>{t.extraFields && t.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {t.extraFields.join(' · ')}</p>}</div> },
            { key: 'dates', label: 'الاستحقاق والأولوية', render: (t: AdminTask) => <div className="font-mono text-xs tabular-nums"><p>استحقاق: {t.dueDate}</p><p className="text-slate-500">الأولوية: {t.priority}</p></div> },
            { key: 'status', label: 'الحالة والإنجاز', render: (t: AdminTask) => <span className="text-xs font-semibold">{t.status} ({t.progress}%)</span> },
            {
              key: 'actions',
              label: 'إجراءات',
              render: (t: AdminTask) => (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(t);
                      setForm({
                        title: t.title, description: t.description, unitName: t.unitName, villageId: t.villageId || '',
                        assignedDate: t.assignedDate, dueDate: t.dueDate, priority: t.priority, status: t.status,
                        progress: t.progress, result: t.result, notes: t.notes,
                        extraFields: t.extraFields || [],
                      });
                    }}
                    className={btnOutlineClass}
                  >تعديل</button>
                  <button type="button" onClick={() => onArchive('tasks', 'المهام الإدارية', t.id, true, t.title)} className={btnOutlineClass}>أرشفة</button>
                  <ConfirmDeleteButton
                    label="نقل للسلة"
                    onConfirm={() => onDelete('tasks', 'المهام الإدارية', t.id, t.title)}
                  />
                </div>
              ),
            },
          ]}
        />
      </SectionCard>
    </div>
  );
};

/* ==========================================================================
   9. المشاريع والأشغال (لوحة متابعة المفتوحة والمتأخرة والمنجزة + طباعة بطاقة المشروع)
   ========================================================================== */
export const ProjectsView: React.FC<SharedModuleProps> = ({ state, onAdd, onUpdate, onArchive, onDelete, onOpenVillage, showToast }) => {
  const { requestOwnerPermission } = useSecurity();
  const [editing, setEditing] = useState<Project | null>(null);
  const [printProject, setPrintProject] = useState<Project | null>(null);
  const [printProjectPortal, setPrintProjectPortal] = useState(false);
  const [filterStatus, setFilterStatus] = useState<'all' | 'open' | 'overdue' | 'done'>('all');
  const today = getTodayInfo();

  const [form, setForm] = useState({
    name: '',
    type: 'طرق',
    villageId: state.villages[0]?.id || '',
    location: '',
    executor: '',
    beneficiary: '',
    supervisor: state.central.managerName,
    description: '',
    startDate: today.iso,
    endDate: '',
    cost: '',
    fundingSource: '',
    progress: 0,
    status: 'قيد التنفيذ',
    phases: '',
    obstacles: '',
    needs: '',
    handoverNotes: '',
    notes: '',
    extraFields: [] as string[],
  });

  const { clearDraft: clearProjectDraft } = useDraftAutoSave(
    'draft_project_form',
    form,
    (saved) => setForm((p) => ({ ...p, ...saved })),
    !editing
  );

  const activeProjects = state.projects.filter((p) => !p.archived);
  const openProjects = activeProjects.filter((p) => p.status !== 'مكتمل');
  const overdueProjects = activeProjects.filter((p) => p.status !== 'مكتمل' && p.endDate && p.endDate < today.iso);
  const doneProjects = activeProjects.filter((p) => p.status === 'مكتمل');

  const visibleProjects = useMemo(() => {
    if (filterStatus === 'open') return openProjects;
    if (filterStatus === 'overdue') return overdueProjects;
    if (filterStatus === 'done') return doneProjects;
    return activeProjects;
  }, [filterStatus, activeProjects, openProjects, overdueProjects, doneProjects]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const v = state.villages.find((x) => x.id === form.villageId);
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    const payload = { ...form, village: v?.name || 'العزلة عموماً', progress: Number(form.progress || 0), extraFields: cleanedExtra };
    if (editing) {
      onUpdate('projects', 'المشاريع والأشغال', editing.id, payload, payload.name);
      setEditing(null);
    } else {
      onAdd('projects', 'المشاريع والأشغال', payload, payload.name);
    }
    setForm({ ...form, name: '', location: '', executor: '', beneficiary: '', description: '', cost: '', fundingSource: '', progress: 0, phases: '', obstacles: '', needs: '', handoverNotes: '', notes: '', extraFields: [] });
    clearProjectDraft();
  };

  return (
    <div className="space-y-5">
      {/* Follow-up Board */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <button type="button" onClick={() => setFilterStatus('all')} className="rounded-xl border border-slate-200 bg-white p-4 text-right hover:border-teal-500 dark:border-slate-700 dark:bg-slate-900">
          <p className="text-xs text-slate-500">إجمالي المشاريع</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{activeProjects.length}</p>
        </button>
        <button type="button" onClick={() => setFilterStatus('open')} className="rounded-xl border border-slate-200 bg-white p-4 text-right hover:border-teal-500 dark:border-slate-700 dark:bg-slate-900">
          <p className="text-xs text-slate-500">مشاريع مفتوحة</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-400">{openProjects.length}</p>
        </button>
        <button type="button" onClick={() => setFilterStatus('overdue')} className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-right dark:border-amber-800 dark:bg-amber-950/40">
          <p className="text-xs text-amber-800 dark:text-amber-300">مشاريع متأخرة</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-900 dark:text-amber-100">{overdueProjects.length}</p>
        </button>
        <button type="button" onClick={() => setFilterStatus('done')} className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-right dark:border-emerald-800 dark:bg-emerald-950/30">
          <p className="text-xs text-emerald-800 dark:text-emerald-300">مشاريع منجزة</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-900 dark:text-emerald-100">{doneProjects.length}</p>
        </button>
      </div>

      <SectionCard title={editing ? `تعديل مشروع: ${editing.name}` : 'إضافة مشروع تنموي أو أشغال'}>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="اسم المشروع" required>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="نوع المشروع">
              <input value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="القرية المستفيدة">
              <select value={form.villageId} onChange={(e) => setForm({ ...form, villageId: e.target.value })} className={inputClass}>
                {state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </FieldWrapper>
            <FieldWrapper label="الجهة المنفذة">
              <input value={form.executor} onChange={(e) => setForm({ ...form, executor: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="تاريخ البداية">
              <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="التاريخ المتوقع للانتهاء">
              <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="التكلفة ومصدر التمويل">
              <input value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="نسبة الإنجاز (%)">
              <input type="number" min={0} max={100} value={form.progress} onChange={(e) => setForm({ ...form, progress: Number(e.target.value) })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الحالة">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputClass}>
                <option>مقترح</option><option>قيد الدراسة</option><option>معتمد</option><option>قيد التنفيذ</option><option>متوقف</option><option>مكتمل</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="مراحل التنفيذ">
              <input value={form.phases} onChange={(e) => setForm({ ...form, phases: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="الاحتياجات والمعوقات">
              <input value={form.needs} onChange={(e) => setForm({ ...form, needs: e.target.value })} className={inputClass} />
            </FieldWrapper>
            <FieldWrapper label="محاضر الاستلام">
              <input value={form.handoverNotes} onChange={(e) => setForm({ ...form, handoverNotes: e.target.value })} className={inputClass} />
            </FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>{editing ? 'حفظ تعديلات المشروع' : 'إضافة المشروع'}</button>
            <button type="button" onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>

      <SectionCard title={`قائمة المشاريع (${visibleProjects.length})`}>
        <PaginatedDataTable
          rows={visibleProjects}
          searchExtractor={(p) => `${p.name} ${p.village} ${p.executor} ${p.status} ${(p.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'قائمة المشاريع والأشغال',
            systemName: state.meta.systemName,
            headers: ['المشروع', 'النوع', 'القرية', 'المنفذ', 'تاريخ البداية', 'الإنجاز %', 'الحالة'],
            mapRow: (p) => [p.name, p.type, p.village, p.executor || '-', p.startDate, p.progress, p.status],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'name', label: 'المشروع', sortValue: (p) => p.name, render: (p: Project) => <div><strong>{p.name}</strong><p className="text-xs text-slate-500">{p.type} · {p.executor}</p>{p.extraFields && p.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {p.extraFields.join(' · ')}</p>}</div> },
            { key: 'village', label: 'القرية', render: (p: Project) => <button type="button" onClick={() => p.villageId && onOpenVillage(p.villageId)} className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400">{p.village}</button> },
            { key: 'progress', label: 'الإنجاز والحالة', sortValue: (p) => p.progress, render: (p: Project) => <div className="font-mono text-xs tabular-nums"><strong>{p.progress}%</strong> · {p.status}</div> },
            {
              key: 'actions',
              label: 'إجراءات',
              render: (p: Project) => (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => setPrintProject(p)} className={btnOutlineClass}>
                    <Printer className="h-3.5 w-3.5" />
                    <span>بطاقة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(p);
                      setForm({
                        name: p.name, type: p.type, villageId: p.villageId || '', location: p.location || '',
                        executor: p.executor, beneficiary: p.beneficiary || '', supervisor: p.supervisor,
                        description: p.description || '', startDate: p.startDate, endDate: p.endDate,
                        cost: p.cost, fundingSource: p.fundingSource || '', progress: p.progress,
                        status: p.status, phases: p.phases || '', obstacles: p.obstacles, needs: p.needs,
                        handoverNotes: p.handoverNotes || '', notes: p.notes,
                        extraFields: p.extraFields || [],
                      });
                    }}
                    className={btnOutlineClass}
                  >تعديل</button>
                  <button type="button" onClick={() => onArchive('projects', 'المشاريع والأشغال', p.id, true, p.name)} className={btnOutlineClass}>أرشفة</button>
                  <ConfirmDeleteButton
                    label="نقل للسلة"
                    onConfirm={() => onDelete('projects', 'المشاريع والأشغال', p.id, p.name)}
                  />
                </div>
              ),
            },
          ]}
        />
      </SectionCard>

      <ModalDrawer open={Boolean(printProject)} title="بطاقة المشروع التفصيلية" onClose={() => setPrintProject(null)}>
        {printProject && (
          <div className="space-y-4 print-only-area">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-lg font-bold text-[#0F2537]">{printProject.name}</h3>
              <p className="text-xs text-slate-500">{printProject.village} · {printProject.type} · {printProject.status}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><strong>الجهة المنفذة:</strong> {printProject.executor || '-'}</div>
              <div><strong>نسبة الإنجاز:</strong> {printProject.progress}%</div>
              <div><strong>تاريخ البداية:</strong> {printProject.startDate || '-'}</div>
              <div><strong>الانتهاء المتوقع:</strong> {printProject.endDate || '-'}</div>
              <div><strong>التكلفة:</strong> {printProject.cost || '-'}</div>
              <div><strong>التمويل:</strong> {printProject.fundingSource || '-'}</div>
            </div>
            <p className="text-xs"><strong>مراحل التنفيذ:</strong> {printProject.phases || '-'}</p>
            <p className="text-xs"><strong>الاحتياجات والمعوقات:</strong> {printProject.needs || '-'} {printProject.obstacles}</p>
            <p className="text-xs"><strong>محاضر الاستلام:</strong> {printProject.handoverNotes || '-'}</p>
            {printProject.extraFields && printProject.extraFields.length > 0 && (
              <p className="text-xs"><strong>الحقول الإضافية:</strong> {printProject.extraFields.join(' · ')}</p>
            )}
            <div className="no-print flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  requestOwnerPermission(`طباعة بطاقة مشروع ${printProject.name}`, () => {
                    setPrintProjectPortal(true);
                    triggerWindowPrintSafely({
                      bodyClass: 'printing-mortakiz-portal',
                      onCleanup: () => setPrintProjectPortal(false),
                      onUnsupported: () => {
                        const esc = escapeHtml;
                        downloadPrintableHtml(
                          `بطاقة مشروع: ${printProject.name}`,
                          `${printProject.village} · ${printProject.type} · ${printProject.status}`,
                          `<table><tr><th>الجهة المنفذة</th><td>${esc(printProject.executor || '-')}</td><th>نسبة الإنجاز</th><td>${printProject.progress}%</td></tr><tr><th>تاريخ البداية</th><td>${esc(printProject.startDate || '-')}</td><th>الانتهاء المتوقع</th><td>${esc(printProject.endDate || '-')}</td></tr><tr><th>التكلفة</th><td>${esc(printProject.cost || '-')}</td><th>التمويل</th><td>${esc(printProject.fundingSource || '-')}</td></tr></table><p><strong>مراحل التنفيذ:</strong> ${esc(printProject.phases || '-')}</p><p><strong>الاحتياجات والمعوقات:</strong> ${esc(printProject.needs || '-')} ${esc(printProject.obstacles || '')}</p><p><strong>محاضر الاستلام:</strong> ${esc(printProject.handoverNotes || '-')}</p>`,
                          `مشروع_${printProject.name}_${today.iso}.html`
                        );
                        showToast?.('تم تنزيل صفحة طباعة HTML للمشروع جاهزة للطباعة أو الحفظ PDF');
                      },
                    });
                  })
                }
                className={btnPrimaryClass}
              >
                <Printer className="h-4 w-4" />
                <span>طباعة بطاقة المشروع</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  requestOwnerPermission(`تصدير بطاقة مشروع ${printProject.name} (HTML)`, () => {
                    const esc = escapeHtml;
                    downloadPrintableHtml(
                      `بطاقة مشروع: ${printProject.name}`,
                      `${printProject.village} · ${printProject.type} · ${printProject.status}`,
                      `<table><tr><th>الجهة المنفذة</th><td>${esc(printProject.executor || '-')}</td><th>نسبة الإنجاز</th><td>${printProject.progress}%</td></tr><tr><th>تاريخ البداية</th><td>${esc(printProject.startDate || '-')}</td><th>الانتهاء المتوقع</th><td>${esc(printProject.endDate || '-')}</td></tr><tr><th>التكلفة</th><td>${esc(printProject.cost || '-')}</td><th>التمويل</th><td>${esc(printProject.fundingSource || '-')}</td></tr></table><p><strong>مراحل التنفيذ:</strong> ${esc(printProject.phases || '-')}</p><p><strong>الاحتياجات والمعوقات:</strong> ${esc(printProject.needs || '-')} ${esc(printProject.obstacles || '')}</p><p><strong>محاضر الاستلام:</strong> ${esc(printProject.handoverNotes || '-')}</p>`,
                      `مشروع_${printProject.name}_${today.iso}.html`
                    );
                    showToast?.('تم تنزيل ملف HTML لبطاقة المشروع جاهز للطباعة');
                  })
                }
                className={btnOutlineClass}
              >
                <Download className="h-4 w-4" />
                <span>HTML للطباعة</span>
              </button>
            </div>
          </div>
        )}
      </ModalDrawer>
      {printProject &&
        printProjectPortal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="mortakiz-print-portal" dir="rtl" className="hidden bg-white p-6 text-right text-slate-900 print:block">
            <div className="mb-4 border-b-2 border-[#0F2537] pb-3">
              <p className="text-xs font-bold text-teal-700">{BISMILLAH}</p>
              <h1 className="text-lg font-bold text-[#0F2537]">بطاقة مشروع تفصيلية — {printProject.name}</h1>
              <p className="text-xs text-slate-600">{state.meta.uzlah} · {printProject.village} · {printProject.type} · {printProject.status}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><strong>الجهة المنفذة:</strong> {printProject.executor || '-'}</div>
              <div><strong>نسبة الإنجاز:</strong> {printProject.progress}%</div>
              <div><strong>تاريخ البداية:</strong> {printProject.startDate || '-'}</div>
              <div><strong>الانتهاء المتوقع:</strong> {printProject.endDate || '-'}</div>
              <div><strong>التكلفة:</strong> {printProject.cost || '-'}</div>
              <div><strong>التمويل:</strong> {printProject.fundingSource || '-'}</div>
            </div>
            <div className="mt-4 space-y-2 text-xs">
              <p><strong>مراحل التنفيذ:</strong> {printProject.phases || '-'}</p>
              <p><strong>الاحتياجات والمعوقات:</strong> {printProject.needs || '-'} {printProject.obstacles}</p>
              <p><strong>محاضر الاستلام:</strong> {printProject.handoverNotes || '-'}</p>
              {printProject.extraFields && printProject.extraFields.length > 0 && (
                <p><strong>الحقول الإضافية:</strong> {printProject.extraFields.join(' · ')}</p>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
