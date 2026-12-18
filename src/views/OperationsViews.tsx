import React, { useMemo, useState } from 'react';
import { Copy, ExternalLink, Monitor, Plus } from 'lucide-react';
import {
  btnOutlineClass,
  btnPrimaryClass,
  btnTealClass,
  ConfirmDeleteButton,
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
  CouncilSession,
  DailyActivity,
  FieldVisit,
  Meeting,
  MortakizState,
  SafetyIncident,
  ServiceIssue,
  SocialAffairsRecord,
  TrainingCourse,
} from '../types/mortakiz';
import { BISMILLAH, formatNum, getTodayInfo } from '../utils/dateAndId';
import { buildWhatsappSummary } from '../utils/exporters';

interface OpsProps {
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
  onOpenVillage: (villageId: string) => void;
  showToast: (msg: string) => void;
}

/* ==========================================================================
   11. الأنشطة والسجل اليومي + مولد تقرير واتساب
   ========================================================================== */
export const DailyAndWhatsappView: React.FC<
  OpsProps & {
    onAddDailyWithRoute: (item: Omit<DailyActivity, 'id' | 'createdAt' | 'updatedAt' | 'archived'>) => void;
  }
> = ({ state, onAddDailyWithRoute, onUpdate, onArchive, onDelete, onOpenVillage, showToast }) => {
  const { requestOwnerPermission } = useSecurity();
  const today = getTodayInfo();
  const [subTab, setSubTab] = useState<'log' | 'whatsapp'>('log');
  const [waDate, setWaDate] = useState(today.iso);
  const [waText, setWaText] = useState(() => buildWhatsappSummary(state, today.iso));
  const [liveOpen, setLiveOpen] = useState(false);

  const [form, setForm] = useState({
    date: today.iso,
    time: today.time,
    hijri: today.hijri,
    dayName: today.dayName,
    axis: 'المحور التربوي والتعليمي',
    title: '',
    type: 'زيارة ميدانية',
    villageId: state.villages[0]?.id || '',
    location: '',
    organizer: '',
    targetType: 'عام',
    targetName: '',
    beneficiaries: 0,
    works: '',
    results: '',
    obstacles: '',
    notes: '',
    status: 'منفذ' as DailyActivity['status'],
    extraFields: [] as string[],
  });

  const { clearDraft: clearDailyDraft } = useDraftAutoSave('draft_daily_form', form, (saved) =>
    setForm((p) => ({ ...p, ...saved }))
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.works.trim()) return;
    const v = state.villages.find((x) => x.id === form.villageId);
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    onAddDailyWithRoute({
      ...form,
      village: v?.name || 'العزلة عموماً',
      beneficiaries: Number(form.beneficiaries || 0),
      extraFields: cleanedExtra,
    });
    setForm({ ...form, title: '', location: '', organizer: '', targetName: '', beneficiaries: 0, works: '', results: '', obstacles: '', notes: '', extraFields: [] });
    clearDailyDraft();
  };

  const handleCopyWa = () => {
    requestOwnerPermission('نسخ ملخص التقرير اليومي', async () => {
      try {
        await navigator.clipboard.writeText(waText);
        showToast('تم نسخ ملخص التقرير للحافظة بنجاح');
      } catch {
        showToast('يرجى نسخ النص المحدد يدوياً');
      }
    });
  };

  const handleSendWa = () => {
    requestOwnerPermission('إرسال وتصدير تقرير واتساب اليومي', async () => {
      try {
        await navigator.clipboard.writeText(waText);
      } catch {
        // ignore clipboard fallback
      }
      const txt = encodeURIComponent(waText);
      const phone = (state.meta.whatsappNumber || '').replace(/[^0-9]/g, '');
      const url = phone ? `https://wa.me/${phone}?text=${txt}` : `https://api.whatsapp.com/send?text=${txt}`;
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('تم تجهيز التقرير للإرسال عبر واتساب');
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setSubTab('log')} className={subTab === 'log' ? btnPrimaryClass : btnOutlineClass}>
          السجل اليومي للأنشطة ({state.dailyActivities.filter((a) => !a.archived).length})
        </button>
        <button
          type="button"
          onClick={() => {
            setWaText(buildWhatsappSummary(state, waDate));
            setSubTab('whatsapp');
          }}
          className={subTab === 'whatsapp' ? btnPrimaryClass : btnOutlineClass}
        >
          تقرير واتساب المنسق والعرض المباشر
        </button>
      </div>

      {subTab === 'log' ? (
        <>
          <SectionCard
            title="تسجيل نشاط يومي (مع الترحيل التلقائي)"
            subtitle="يُرحَّل النشاط تلقائياً إلى بطاقة القرية والجهة المرتبطة (مدرسة / مسجد / مرفق / مشروع) وإلى الأرشيف"
          >
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <FieldWrapper label="التاريخ" required>
                  <input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="الوقت">
                  <input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="التاريخ الهجري">
                  <input value={form.hijri} onChange={(e) => setForm({ ...form, hijri: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="حالة التنفيذ">
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as DailyActivity['status'] })} className={inputClass}>
                    <option>مخطط</option><option>قيد التنفيذ</option><option>منفذ</option><option>مكتمل</option><option>مؤجل</option><option>ملغى</option>
                  </select>
                </FieldWrapper>
                <FieldWrapper label="عنوان النشاط" required>
                  <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="التصنيف">
                  <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={inputClass}>
                    <option>زيارة ميدانية</option><option>إذاعة مدرسية</option><option>حلقة / ندوة</option>
                    <option>أمسية / فعالية</option><option>وقفة</option><option>اجتماع / تواصل</option><option>متابعة مشروع / مرفق</option>
                  </select>
                </FieldWrapper>
                <FieldWrapper label="القرية">
                  <select value={form.villageId} onChange={(e) => setForm({ ...form, villageId: e.target.value })} className={inputClass}>
                    <option value="">العزلة عموماً</option>
                    {state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </FieldWrapper>
                <FieldWrapper label="المحور">
                  <select value={form.axis} onChange={(e) => setForm({ ...form, axis: e.target.value })} className={inputClass}>
                    <option>المحور التربوي والتعليمي</option><option>المحور الثقافي والمجتمعي</option>
                    <option>محور الخدمات والمشاريع</option><option>محور المتابعة والتواصل</option>
                  </select>
                </FieldWrapper>
                <FieldWrapper label="الجهة المرتبطة (للترحيل التلقائي)">
                  <select value={form.targetType} onChange={(e) => setForm({ ...form, targetType: e.target.value })} className={inputClass}>
                    <option value="عام">عام / القرية</option><option value="مدرسة">مدرسة</option>
                    <option value="مسجد">مسجد</option><option value="مرفق">مرفق</option><option value="مشروع">مشروع</option>
                  </select>
                </FieldWrapper>
                <FieldWrapper label="اسم المدرسة / المسجد / المرفق">
                  <input value={form.targetName} onChange={(e) => setForm({ ...form, targetName: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="الجهة المنظمة">
                  <input value={form.organizer} onChange={(e) => setForm({ ...form, organizer: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="الأعداد الإجمالية / المستفيدون">
                  <input type="number" min={0} value={form.beneficiaries} onChange={(e) => setForm({ ...form, beneficiaries: Number(e.target.value) })} className={inputClass} />
                </FieldWrapper>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FieldWrapper label="وصف النشاط والأعمال المنفذة" required>
                  <textarea rows={2} required value={form.works} onChange={(e) => setForm({ ...form, works: e.target.value })} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="النتائج والملاحظات">
                  <textarea rows={2} value={form.results} onChange={(e) => setForm({ ...form, results: e.target.value })} className={inputClass} />
                </FieldWrapper>
              </div>
              <DynamicExtraFieldsList
                values={form.extraFields}
                onChange={(next) => setForm({ ...form, extraFields: next })}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" className={btnTealClass}>
                  <Plus className="h-4 w-4" />
                  <span>حفظ وترحيل النشاط تلقائياً</span>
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

          <SectionCard title="سجل الأنشطة اليومية">
            <PaginatedDataTable
              rows={state.dailyActivities.filter((a) => !a.archived)}
              searchExtractor={(a) => `${a.title} ${a.village} ${a.type} ${a.works} ${(a.extraFields || []).join(' ')}`}
              exportConfig={{
                title: 'سجل الأنشطة اليومية',
                systemName: state.meta.systemName,
                headers: ['التاريخ', 'النشاط', 'النوع', 'القرية', 'الجهة', 'الأعمال', 'النتائج', 'الحالة'],
                mapRow: (a) => [a.date, a.title, a.type, a.village, a.targetName || a.targetType, a.works, a.results, a.status || 'منفذ'],
                whatsappNumber: state.meta.whatsappNumber,
                onNotify: showToast,
              }}
              columns={[
                { key: 'date', label: 'التاريخ والوقت', sortValue: (a) => a.date, render: (a: DailyActivity) => <div className="font-mono text-xs tabular-nums"><p>{a.date} {a.time || ''}</p><p className="text-slate-500">{a.dayName}</p></div> },
                { key: 'title', label: 'النشاط والحالة', render: (a: DailyActivity) => <div><strong>{a.title}</strong><p className="text-xs text-slate-500">{a.type} · {a.status || 'منفذ'}</p>{a.extraFields && a.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {a.extraFields.join(' · ')}</p>}</div> },
                { key: 'village', label: 'القرية والجهة', render: (a: DailyActivity) => <div className="text-xs"><button type="button" onClick={() => a.villageId && onOpenVillage(a.villageId)} className="font-semibold text-teal-700 hover:underline dark:text-teal-400">{a.village}</button><p className="text-slate-500">{a.targetName || a.targetType}</p></div> },
                { key: 'works', label: 'الأعمال والنتائج', render: (a: DailyActivity) => <div className="text-xs"><p>{a.works}</p><p className="text-slate-500">{a.results}</p></div> },
                {
                  key: 'actions',
                  label: 'إجراءات',
                  render: (a: DailyActivity) => (
                    <div className="flex flex-wrap gap-1.5">
                      <select
                        value={a.status || 'منفذ'}
                        onChange={(e) => onUpdate('dailyActivities', 'الأنشطة اليومية', a.id, { status: e.target.value as DailyActivity['status'] }, a.title)}
                        className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-600 dark:bg-slate-800"
                      >
                        <option>مخطط</option><option>قيد التنفيذ</option><option>منفذ</option><option>مكتمل</option><option>مؤجل</option><option>ملغى</option>
                      </select>
                      <button type="button" onClick={() => onArchive('dailyActivities', 'الأنشطة اليومية', a.id, true, a.title)} className={btnOutlineClass}>أرشفة</button>
                      {onDelete && (
                        <ConfirmDeleteButton
                          label="نقل للسلة"
                          onConfirm={() => onDelete('dailyActivities', 'الأنشطة اليومية', a.id, a.title)}
                        />
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </SectionCard>
        </>
      ) : (
        <SectionCard title="توليد ملخص منسق للمشاركة عبر WhatsApp">
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <FieldWrapper label="تاريخ التقرير">
              <input
                type="date"
                value={waDate}
                onChange={(e) => {
                  setWaDate(e.target.value);
                  setWaText(buildWhatsappSummary(state, e.target.value));
                }}
                className={inputClass}
              />
            </FieldWrapper>
            <button type="button" onClick={handleCopyWa} className={btnPrimaryClass}>
              <Copy className="h-4 w-4" />
              <span>نسخ التقرير</span>
            </button>
            <button type="button" onClick={handleSendWa} className={btnTealClass}>
              <ExternalLink className="h-4 w-4" />
              <span>إرسال عبر واتساب</span>
            </button>
            <button type="button" onClick={() => setLiveOpen(true)} className={btnOutlineClass}>
              <Monitor className="h-4 w-4" />
              <span>وضع العرض المباشر</span>
            </button>
          </div>
          <textarea
            rows={12}
            value={waText}
            onChange={(e) => setWaText(e.target.value)}
            className="w-full rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-sm leading-relaxed text-slate-900 dark:border-emerald-800 dark:bg-emerald-950/20 dark:text-slate-100"
          />
          <ModalDrawer open={liveOpen} title="العرض المباشر للتقرير" onClose={() => setLiveOpen(false)}>
            <div className="rounded-2xl bg-[#0F2537] p-6 text-white">
              <p className="mb-2 text-xs font-bold text-amber-300">{BISMILLAH}</p>
              <pre className="whitespace-pre-wrap font-sans text-sm leading-loose">{waText}</pre>
            </div>
          </ModalDrawer>
        </SectionCard>
      )}
    </div>
  );
};

/* ==========================================================================
   10. الدورات والبرامج التدريبية
   ========================================================================== */
export const CoursesView: React.FC<OpsProps> = ({ state, onAdd, onArchive, onDelete, showToast }) => {
  const today = getTodayInfo();
  const [dateError, setDateError] = useState('');
  const [form, setForm] = useState({
    title: '', field: '', place: '', date: today.iso, endDate: today.iso, organizer: '',
    participantsCount: 0, participantsList: '', description: '', results: '', evaluation: '', reportNotes: '',
    extraFields: [] as string[],
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    if (form.date && form.endDate && form.endDate < form.date) {
      setDateError('تاريخ النهاية لا يمكن أن يكون أقدم من تاريخ البداية.');
      return;
    }
    setDateError('');
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    onAdd('courses', 'الدورات والتدريب', { ...form, participantsCount: Number(form.participantsCount || 0), extraFields: cleanedExtra }, form.title.trim());
    setForm({ ...form, title: '', field: '', place: '', organizer: '', participantsCount: 0, participantsList: '', description: '', results: '', evaluation: '', extraFields: [] });
  };

  return (
    <div className="space-y-5">
      <SectionCard title="إضافة دورة أو برنامج تدريبي">
        <form onSubmit={handleSubmit} className="space-y-3">
          {dateError && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
              {dateError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="اسم الدورة" required><input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="المجال"><input value={form.field} onChange={(e) => setForm({ ...form, field: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="مكان التنفيذ"><input value={form.place} onChange={(e) => setForm({ ...form, place: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الجهة المنظمة"><input value={form.organizer} onChange={(e) => setForm({ ...form, organizer: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="تاريخ البداية"><input type="date" value={form.date} onChange={(e) => { setDateError(''); setForm({ ...form, date: e.target.value }); }} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="تاريخ النهاية"><input type="date" value={form.endDate} onChange={(e) => { setDateError(''); setForm({ ...form, endDate: e.target.value }); }} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="العدد الإجمالي للمشاركين"><input type="number" min={0} value={form.participantsCount} onChange={(e) => setForm({ ...form, participantsCount: Number(e.target.value) })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="التقييم"><input value={form.evaluation} onChange={(e) => setForm({ ...form, evaluation: e.target.value })} placeholder="ممتاز / 90%" className={inputClass} /></FieldWrapper>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldWrapper label="وصف البرنامج"><textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="النتائج والملاحظات"><textarea rows={2} value={form.results} onChange={(e) => setForm({ ...form, results: e.target.value })} className={inputClass} /></FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>حفظ الدورة التدريبية</button>
            <button type="button" onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>
      <SectionCard title={`سجل الدورات والبرامج (${state.courses.filter((c) => !c.archived).length})`}>
        <PaginatedDataTable
          rows={state.courses.filter((c) => !c.archived)}
          searchExtractor={(c) => `${c.title} ${c.field} ${c.organizer} ${(c.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل الدورات والبرامج التدريبية',
            systemName: state.meta.systemName,
            headers: ['الدورة', 'المجال', 'المنظم', 'البداية', 'النهاية', 'المكان', 'المشاركون', 'التقييم'],
            mapRow: (c) => [c.title, c.field || '-', c.organizer || '-', c.date, c.endDate || c.date, c.place || '-', c.participantsCount, c.evaluation || '-'],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'title', label: 'الدورة والمجال', render: (c: TrainingCourse) => <div><strong>{c.title}</strong><p className="text-xs text-slate-500">{c.field} · {c.organizer}</p>{c.extraFields && c.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {c.extraFields.join(' · ')}</p>}</div> },
            { key: 'dates', label: 'الفترة والمكان', render: (c: TrainingCourse) => <span className="text-xs">{c.date} إلى {c.endDate || c.date} · {c.place}</span> },
            { key: 'part', label: 'المشاركون والتقييم', render: (c: TrainingCourse) => <span className="font-mono text-xs tabular-nums">{c.participantsCount} مشارك · {c.evaluation || '-'}</span> },
            {
              key: 'act',
              label: 'إجراء',
              render: (c: TrainingCourse) => (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => onArchive('courses', 'الدورات والتدريب', c.id, true, c.title)} className={btnOutlineClass}>أرشفة</button>
                  {onDelete && (
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onDelete('courses', 'الدورات والتدريب', c.id, c.title)}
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

/* ==========================================================================
   12. المجالس والجلسات
   ========================================================================== */
export const CouncilsView: React.FC<OpsProps> = ({ state, onAdd, onArchive, onDelete, showToast }) => {
  const today = getTodayInfo();
  const [form, setForm] = useState({
    sessionType: 'مجلس أعيان وعقال', date: today.iso, location: '', villageId: state.villages[0]?.id || '',
    organizer: '', topic: '', attendanceCount: 0, results: '', recommendations: '', resultingTasks: '', notes: '',
    extraFields: [] as string[],
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.topic.trim()) return;
    const v = state.villages.find((x) => x.id === form.villageId);
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    onAdd('councils', 'المجالس والجلسات', { ...form, village: v?.name || 'العزلة عموماً', attendanceCount: Number(form.attendanceCount || 0), extraFields: cleanedExtra }, form.topic.trim());
    setForm({ ...form, topic: '', location: '', organizer: '', attendanceCount: 0, results: '', recommendations: '', resultingTasks: '', notes: '', extraFields: [] });
  };

  return (
    <div className="space-y-5">
      <SectionCard title="توثيق مجلس أو جلسة لقاء عام">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="نوع اللقاء"><input value={form.sessionType} onChange={(e) => setForm({ ...form, sessionType: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="التاريخ"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الموقع"><input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الجهة المنظمة"><input value={form.organizer} onChange={(e) => setForm({ ...form, organizer: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="موضوع اللقاء" required><input required value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="عدد الحضور الإجمالي"><input type="number" min={0} value={form.attendanceCount} onChange={(e) => setForm({ ...form, attendanceCount: Number(e.target.value) })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="أبرز النتائج"><input value={form.results} onChange={(e) => setForm({ ...form, results: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="التوصيات والمهام الناتجة"><input value={form.recommendations} onChange={(e) => setForm({ ...form, recommendations: e.target.value })} className={inputClass} /></FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>حفظ الجلسة</button>
            <button type="button" onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>
      <SectionCard title={`سجل المجالس والجلسات (${state.councils.filter((c) => !c.archived).length})`}>
        <PaginatedDataTable
          rows={state.councils.filter((c) => !c.archived)}
          searchExtractor={(c) => `${c.sessionType} ${c.topic} ${c.location} ${(c.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل المجالس والجلسات',
            systemName: state.meta.systemName,
            headers: ['الموضوع', 'النوع', 'التاريخ', 'الموقع', 'الحضور', 'النتائج', 'التوصيات'],
            mapRow: (c) => [c.topic, c.sessionType, c.date, c.location, c.attendanceCount, c.results, c.recommendations],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'topic', label: 'الموضوع والنوع', render: (c: CouncilSession) => <div><strong>{c.topic}</strong><p className="text-xs text-slate-500">{c.sessionType} · {c.date}</p>{c.extraFields && c.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {c.extraFields.join(' · ')}</p>}</div> },
            { key: 'att', label: 'الحضور والموقع', render: (c: CouncilSession) => <span className="font-mono text-xs tabular-nums">{c.attendanceCount} حاضر · {c.location}</span> },
            { key: 'res', label: 'النتائج والتوصيات', render: (c: CouncilSession) => <div className="text-xs"><p>{c.results}</p><p className="text-slate-500">{c.recommendations}</p></div> },
            {
              key: 'act',
              label: 'إجراء',
              render: (c: CouncilSession) => (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => onArchive('councils', 'المجالس والجلسات', c.id, true, c.topic)} className={btnOutlineClass}>أرشفة</button>
                  {onDelete && (
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onDelete('councils', 'المجالس والجلسات', c.id, c.topic)}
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

/* ==========================================================================
   13. الزيارات والمتابعة
   ========================================================================== */
export const VisitsView: React.FC<OpsProps> = ({ state, onAdd, onArchive, onDelete, onOpenVillage, showToast }) => {
  const today = getTodayInfo();
  const [form, setForm] = useState({
    date: today.iso, place: '', villageId: state.villages[0]?.id || '', targetEntity: '', purpose: '',
    notes: '', needs: '', recommendations: '', requiredActions: '',
    followUpStatus: 'مفتوحة' as FieldVisit['followUpStatus'], nextFollowUpDate: today.iso,
    extraFields: [] as string[],
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.purpose.trim()) return;
    const v = state.villages.find((x) => x.id === form.villageId);
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    onAdd('fieldVisits', 'الزيارات والمتابعة', { ...form, village: v?.name || 'العزلة عموماً', extraFields: cleanedExtra }, form.purpose.trim());
    setForm({ ...form, place: '', targetEntity: '', purpose: '', notes: '', needs: '', recommendations: '', requiredActions: '', extraFields: [] });
  };

  return (
    <div className="space-y-5">
      <SectionCard title="توثيق زيارة ميدانية ومتابعة">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="تاريخ الزيارة"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="القرية"><select value={form.villageId} onChange={(e) => setForm({ ...form, villageId: e.target.value })} className={inputClass}>{state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></FieldWrapper>
            <FieldWrapper label="المكان والجهة / المرفق"><input value={form.targetEntity} onChange={(e) => setForm({ ...form, targetEntity: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الغرض من الزيارة" required><input required value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الاحتياجات المرصودة"><input value={form.needs} onChange={(e) => setForm({ ...form, needs: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="التوصيات والإجراءات المطلوبة"><input value={form.requiredActions} onChange={(e) => setForm({ ...form, requiredActions: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="حالة المتابعة"><select value={form.followUpStatus} onChange={(e) => setForm({ ...form, followUpStatus: e.target.value as FieldVisit['followUpStatus'] })} className={inputClass}><option>مفتوحة</option><option>قيد المتابعة</option><option>مكتملة</option><option>متأخرة</option></select></FieldWrapper>
            <FieldWrapper label="تاريخ المتابعة القادمة"><input type="date" value={form.nextFollowUpDate} onChange={(e) => setForm({ ...form, nextFollowUpDate: e.target.value })} className={inputClass} /></FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>حفظ الزيارة الميدانية</button>
            <button type="button" onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>
      <SectionCard title={`سجل الزيارات الميدانية (${state.fieldVisits.filter((v) => !v.archived).length})`}>
        <PaginatedDataTable
          rows={state.fieldVisits.filter((v) => !v.archived)}
          searchExtractor={(v) => `${v.purpose} ${v.targetEntity} ${v.village} ${(v.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل الزيارات الميدانية والمتابعة',
            systemName: state.meta.systemName,
            headers: ['الغرض', 'الجهة', 'القرية', 'التاريخ', 'حالة المتابعة', 'المتابعة القادمة'],
            mapRow: (v) => [v.purpose, v.targetEntity, v.village, v.date, v.followUpStatus, v.nextFollowUpDate],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'purpose', label: 'الغرض والجهة', render: (v: FieldVisit) => <div><strong>{v.purpose}</strong><p className="text-xs text-slate-500">{v.targetEntity} · {v.date}</p>{v.extraFields && v.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {v.extraFields.join(' · ')}</p>}</div> },
            { key: 'village', label: 'القرية', render: (v: FieldVisit) => <button type="button" onClick={() => v.villageId && onOpenVillage(v.villageId)} className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400">{v.village}</button> },
            { key: 'status', label: 'المتابعة القادمة', render: (v: FieldVisit) => <span className="text-xs">{v.followUpStatus} · {v.nextFollowUpDate}</span> },
            {
              key: 'act',
              label: 'إجراء',
              render: (v: FieldVisit) => (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => onArchive('fieldVisits', 'الزيارات والمتابعة', v.id, true, v.purpose)} className={btnOutlineClass}>أرشفة</button>
                  {onDelete && (
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onDelete('fieldVisits', 'الزيارات والمتابعة', v.id, v.purpose)}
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

/* ==========================================================================
   14. الاجتماعات والمنتديات
   ========================================================================== */
export const MeetingsView: React.FC<OpsProps> = ({ state, onAdd, onArchive, onDelete, showToast }) => {
  const today = getTodayInfo();
  const [form, setForm] = useState({
    title: '', date: today.iso, villageId: '', place: '', organizer: '', agenda: '', discussionSummary: '',
    decisions: '', recommendations: '', resultingTasks: '', results: '',
    extraFields: [] as string[],
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    const v = state.villages.find((x) => x.id === form.villageId);
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    onAdd(
      'meetings',
      'الاجتماعات والمنتديات',
      { ...form, village: v?.name || 'العزلة عموماً', extraFields: cleanedExtra },
      form.title.trim()
    );
    setForm({ ...form, title: '', villageId: '', place: '', organizer: '', agenda: '', discussionSummary: '', decisions: '', recommendations: '', resultingTasks: '', results: '', extraFields: [] });
  };

  return (
    <div className="space-y-5">
      <SectionCard title="إضافة اجتماع أو منتدى">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="موضوع الاجتماع" required><input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="التاريخ"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="القرية (اختياري)">
              <select value={form.villageId} onChange={(e) => setForm({ ...form, villageId: e.target.value })} className={inputClass}>
                <option value="">العزلة عموماً</option>
                {state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </FieldWrapper>
            <FieldWrapper label="المكان"><input value={form.place} onChange={(e) => setForm({ ...form, place: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الجهة المنظمة"><input value={form.organizer} onChange={(e) => setForm({ ...form, organizer: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="جدول الأعمال"><input value={form.agenda} onChange={(e) => setForm({ ...form, agenda: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="ملخص المناقشات"><input value={form.discussionSummary} onChange={(e) => setForm({ ...form, discussionSummary: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="القرارات والتوصيات"><input value={form.decisions} onChange={(e) => setForm({ ...form, decisions: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="المهام الناتجة"><input value={form.resultingTasks} onChange={(e) => setForm({ ...form, resultingTasks: e.target.value })} className={inputClass} /></FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>حفظ الاجتماع</button>
            <button type="button" onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>
      <SectionCard title={`سجل الاجتماعات والمنتديات (${state.meetings.filter((m) => !m.archived).length})`}>
        <PaginatedDataTable
          rows={state.meetings.filter((m) => !m.archived)}
          searchExtractor={(m) => `${m.title} ${m.village || ''} ${m.agenda} ${m.decisions} ${(m.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل الاجتماعات والمنتديات',
            systemName: state.meta.systemName,
            headers: ['الاجتماع', 'التاريخ', 'القرية', 'المكان', 'جدول الأعمال', 'القرارات', 'المهام الناتجة'],
            mapRow: (m) => [m.title, m.date, m.village || 'العزلة عموماً', m.place || '-', m.agenda || '-', m.decisions || '-', m.resultingTasks || '-'],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'title', label: 'الاجتماع', render: (m: Meeting) => <div><strong>{m.title}</strong><p className="text-xs text-slate-500">{m.date} · {m.village || 'العزلة عموماً'} · {m.place}</p>{m.extraFields && m.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {m.extraFields.join(' · ')}</p>}</div> },
            { key: 'agenda', label: 'جدول الأعمال والملخص', render: (m: Meeting) => <div className="text-xs"><p>{m.agenda}</p><p className="text-slate-500">{m.discussionSummary}</p></div> },
            { key: 'dec', label: 'القرارات والمهام', render: (m: Meeting) => <div className="text-xs"><p>{m.decisions}</p><p className="text-slate-500">{m.resultingTasks}</p></div> },
            {
              key: 'act',
              label: 'إجراء',
              render: (m: Meeting) => (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => onArchive('meetings', 'الاجتماعات والمنتديات', m.id, true, m.title)} className={btnOutlineClass}>أرشفة</button>
                  {onDelete && (
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onDelete('meetings', 'الاجتماعات والمنتديات', m.id, m.title)}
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

/* ==========================================================================
   15. الاستبيانات والطلبات الخدمية والبلاغات
   ========================================================================== */
export const IssuesView: React.FC<OpsProps> = ({ state, onAdd, onUpdate, onArchive, onDelete, onOpenVillage, showToast }) => {
  const today = getTodayInfo();
  const [form, setForm] = useState({
    recordNo: `BLG-${Math.floor(100 + Math.random() * 899)}`,
    date: today.iso,
    villageId: state.villages[0]?.id || '',
    issueType: 'طرق وخدمات',
    priority: 'عالية' as ServiceIssue['priority'],
    subject: '',
    description: '',
    actionTaken: '',
    supervisor: state.central.managerName,
    status: 'جديد',
    closeDate: '',
    notes: '',
    extraFields: [] as string[],
  });

  const { clearDraft: clearIssueDraft } = useDraftAutoSave('draft_issue_form', form, (saved) =>
    setForm((p) => ({ ...p, ...saved }))
  );

  const activeIssues = state.reportsAndIssues.filter((i) => !i.archived);
  const completedCount = activeIssues.filter((i) => i.status === 'مكتمل').length;
  const overdueCount = activeIssues.filter((i) => i.status === 'مؤجل' || (i.status !== 'مكتمل' && i.date < today.iso)).length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.subject.trim()) return;
    const v = state.villages.find((x) => x.id === form.villageId);
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    onAdd(
      'reportsAndIssues',
      'الطلبات والبلاغات',
      {
        ...form,
        bismillah: BISMILLAH,
        hijri: today.hijri,
        dayName: today.dayName,
        village: v?.name || 'العزلة عموماً',
        extraFields: cleanedExtra,
      },
      form.subject.trim()
    );
    setForm({ ...form, recordNo: `BLG-${Math.floor(100 + Math.random() * 899)}`, subject: '', description: '', actionTaken: '', notes: '', extraFields: [] });
    clearIssueDraft();
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <p className="text-xs text-slate-500">الطلبات المستلمة</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{activeIssues.length}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/30">
          <p className="text-xs text-emerald-800 dark:text-emerald-300">الطلبات المنجزة</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-900 dark:text-emerald-100">{completedCount}</p>
        </div>
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
          <p className="text-xs text-amber-800 dark:text-amber-300">المتأخرة عن المعالجة</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-900 dark:text-amber-100">{overdueCount}</p>
        </div>
      </div>

      <SectionCard title="تسجيل طلب خدمي أو بلاغ">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="نوع الطلب / المشكلة"><input value={form.issueType} onChange={(e) => setForm({ ...form, issueType: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="تاريخ تقديمه"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="القرية"><select value={form.villageId} onChange={(e) => setForm({ ...form, villageId: e.target.value })} className={inputClass}><option value="">العزلة عموماً</option>{state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></FieldWrapper>
            <FieldWrapper label="درجة الأولوية"><select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as ServiceIssue['priority'] })} className={inputClass}><option>عاجلة</option><option>عالية</option><option>متوسطة</option><option>منخفضة</option></select></FieldWrapper>
            <FieldWrapper label="عنوان الطلب / البلاغ" required><input required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الجهة المختصة / المسؤول"><input value={form.supervisor} onChange={(e) => setForm({ ...form, supervisor: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="حالة الطلب"><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputClass}><option>جديد</option><option>قيد المعالجة</option><option>مكتمل</option><option>مؤجل</option></select></FieldWrapper>
            <FieldWrapper label="تاريخ الإغلاق"><input type="date" value={form.closeDate} onChange={(e) => setForm({ ...form, closeDate: e.target.value })} className={inputClass} /></FieldWrapper>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldWrapper label="وصف الاحتياج"><textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الإجراء المتخذ"><textarea rows={2} value={form.actionTaken} onChange={(e) => setForm({ ...form, actionTaken: e.target.value })} className={inputClass} /></FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>حفظ الطلب / البلاغ</button>
            <button type="button" onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>

      <SectionCard title="سجل الطلبات والبلاغات">
        <PaginatedDataTable
          rows={activeIssues}
          searchExtractor={(i) => `${i.recordNo} ${i.subject} ${i.village} ${i.status} ${(i.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل الطلبات والبلاغات',
            systemName: state.meta.systemName,
            headers: ['الرقم', 'الموضوع', 'القرية', 'التاريخ', 'الأولوية', 'الحالة', 'الإجراء المتخذ'],
            mapRow: (i) => [i.recordNo, i.subject, i.village, i.date, i.priority || 'متوسطة', i.status, i.actionTaken || '-'],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'sub', label: 'الطلب / البلاغ', render: (i: ServiceIssue) => <div><strong>{i.subject}</strong><p className="text-xs text-slate-500">{i.recordNo} · {i.date} · {i.priority || 'متوسطة'}</p>{i.extraFields && i.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {i.extraFields.join(' · ')}</p>}</div> },
            { key: 'v', label: 'القرية', render: (i: ServiceIssue) => <button type="button" onClick={() => i.villageId && onOpenVillage(i.villageId)} className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400">{i.village}</button> },
            { key: 'st', label: 'الحالة والإجراء', render: (i: ServiceIssue) => <div className="text-xs"><strong>{i.status}</strong><p className="text-slate-500">{i.actionTaken || '-'}</p></div> },
            {
              key: 'act',
              label: 'تحديث / أرشفة',
              render: (i: ServiceIssue) => (
                <div className="flex gap-1.5">
                  <select
                    value={i.status}
                    onChange={(e) => onUpdate('reportsAndIssues', 'الطلبات والبلاغات', i.id, { status: e.target.value, closeDate: e.target.value === 'مكتمل' ? today.iso : i.closeDate }, i.subject)}
                    className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-600 dark:bg-slate-800"
                  >
                    <option>جديد</option><option>قيد المعالجة</option><option>مكتمل</option><option>مؤجل</option>
                  </select>
                  <button type="button" onClick={() => onArchive('reportsAndIssues', 'الطلبات والبلاغات', i.id, true, i.subject)} className={btnOutlineClass}>أرشفة</button>
                  {onDelete && (
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onDelete('reportsAndIssues', 'الطلبات والبلاغات', i.id, i.subject)}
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

/* ==========================================================================
   16. الشؤون الاجتماعية (توثيق خدمي مع حماية خصوصية الأفراد)
   ========================================================================== */
export const SocialAffairsView: React.FC<OpsProps> = ({ state, onAdd, onArchive, onDelete, showToast }) => {
  const today = getTodayInfo();
  const [form, setForm] = useState({
    programName: '', category: 'تكافل مجتمعي', villageId: '', targetGroup: '',
    beneficiariesCount: 0, date: today.iso, status: 'قيد التنفيذ', supportDetails: '', notes: '',
    extraFields: [] as string[],
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.programName.trim()) return;
    const v = state.villages.find((x) => x.id === form.villageId);
    const cleanedExtra = form.extraFields.map((x) => x.trim()).filter(Boolean);
    onAdd('socialAffairs', 'الشؤون الاجتماعية', { ...form, village: v?.name || 'العزلة عموماً', beneficiariesCount: Number(form.beneficiariesCount || 0), extraFields: cleanedExtra }, form.programName.trim());
    setForm({ ...form, programName: '', targetGroup: '', beneficiariesCount: 0, supportDetails: '', notes: '', extraFields: [] });
  };

  return (
    <div className="space-y-5">
      <SectionCard
        title="الشؤون الاجتماعية والخدمات المجتمعية"
        subtitle="تُوثق البرامج والاحتياجات بصورة خدمية وإحصائية مجمعة لحماية خصوصية الأفراد وتقليل البيانات الشخصية"
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="اسم البرنامج / المبادرة الاجتماعية" required><input required value={form.programName} onChange={(e) => setForm({ ...form, programName: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="التصنيف"><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputClass}><option>تكافل مجتمعي</option><option>رعاية صحية وإنسانية</option><option>دعم تعليمي</option><option>إصلاح ذات البين</option></select></FieldWrapper>
            <FieldWrapper label="النطاق / القرية"><select value={form.villageId} onChange={(e) => setForm({ ...form, villageId: e.target.value })} className={inputClass}><option value="">العزلة عموماً</option>{state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></FieldWrapper>
            <FieldWrapper label="عدد المستفيدين الإجمالي"><input type="number" min={0} value={form.beneficiariesCount} onChange={(e) => setForm({ ...form, beneficiariesCount: Number(e.target.value) })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الفئة المستفيدة (وصف مجمع)"><input value={form.targetGroup} onChange={(e) => setForm({ ...form, targetGroup: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="تفاصيل الخدمة المقدمة"><input value={form.supportDetails} onChange={(e) => setForm({ ...form, supportDetails: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الحالة"><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputClass}><option>قيد التنفيذ</option><option>مخطط</option><option>مكتمل</option></select></FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={form.extraFields}
            onChange={(next) => setForm({ ...form, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>حفظ البرنامج الاجتماعي</button>
            <button type="button" onClick={() => setForm({ ...form, extraFields: [...form.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>

      <SectionCard title={`البرامج والخدمات الاجتماعية (${state.socialAffairs.filter((s) => !s.archived).length})`}>
        <PaginatedDataTable
          rows={state.socialAffairs.filter((s) => !s.archived)}
          searchExtractor={(s) => `${s.programName} ${s.category} ${s.village} ${(s.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل الشؤون الاجتماعية',
            systemName: state.meta.systemName,
            headers: ['البرنامج', 'التصنيف', 'النطاق', 'المستفيدون', 'التفاصيل', 'الحالة'],
            mapRow: (s) => [s.programName, s.category, s.village, s.beneficiariesCount, s.supportDetails, s.status],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'name', label: 'البرنامج', render: (s: SocialAffairsRecord) => <div><strong>{s.programName}</strong><p className="text-xs text-slate-500">{s.category} · {s.village}</p>{s.extraFields && s.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {s.extraFields.join(' · ')}</p>}</div> },
            { key: 'count', label: 'المستفيدون', render: (s: SocialAffairsRecord) => <span className="font-mono text-xs tabular-nums">{formatNum(s.beneficiariesCount)} أسرة/مستفيد</span> },
            { key: 'details', label: 'الخدمة والحالة', render: (s: SocialAffairsRecord) => <div className="text-xs"><p>{s.supportDetails}</p><p className="text-slate-500">{s.status}</p></div> },
            {
              key: 'act',
              label: 'إجراء',
              render: (s: SocialAffairsRecord) => (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => onArchive('socialAffairs', 'الشؤون الاجتماعية', s.id, true, s.programName)} className={btnOutlineClass}>أرشفة</button>
                  {onDelete && (
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onDelete('socialAffairs', 'الشؤون الاجتماعية', s.id, s.programName)}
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

/* ==========================================================================
   السلامة والطوارئ + الدراسات والاحتياجات
   ========================================================================== */
export const SafetyAndStudiesView: React.FC<
  OpsProps & {
    mode: 'safety' | 'studies';
    onAddSafety: (inc: Omit<SafetyIncident, 'id' | 'createdAt' | 'updatedAt' | 'archived'>, escalate: boolean) => void;
  }
> = ({ mode, state, onAdd, onArchive, onDelete, onAddSafety, showToast }) => {
  const today = getTodayInfo();
  const [safForm, setSafForm] = useState({
    date: today.iso, villageId: state.villages[0]?.id || '', category: 'سلامة طرق وسيول',
    severity: 'متوسطة', description: '', action: '', status: 'تحت المتابعة', escalate: false,
    extraFields: [] as string[],
  });
  const [stdForm, setStdForm] = useState({
    title: '', villageId: '', sector: 'مياه وخدمات', priority: 'عاجلة', estimatedCost: '', status: 'قيد الدراسة', summary: '',
    extraFields: [] as string[],
  });

  if (mode === 'safety') {
    return (
      <div className="space-y-5">
        <SectionCard title="وحدة السلامة الميدانية والطوارئ">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!safForm.description.trim()) return;
              const v = state.villages.find((x) => x.id === safForm.villageId);
              const { escalate, extraFields, ...rest } = safForm;
              const cleanedExtra = extraFields.map((x) => x.trim()).filter(Boolean);
              onAddSafety({ ...rest, village: v?.name || 'العزلة عموماً', extraFields: cleanedExtra }, escalate);
              setSafForm({ ...safForm, description: '', action: '', escalate: false, extraFields: [] });
            }}
            className="space-y-3"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <FieldWrapper label="التاريخ"><input type="date" value={safForm.date} onChange={(e) => setSafForm({ ...safForm, date: e.target.value })} className={inputClass} /></FieldWrapper>
              <FieldWrapper label="القرية"><select value={safForm.villageId} onChange={(e) => setSafForm({ ...safForm, villageId: e.target.value })} className={inputClass}>{state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></FieldWrapper>
              <FieldWrapper label="التصنيف"><input value={safForm.category} onChange={(e) => setSafForm({ ...safForm, category: e.target.value })} className={inputClass} /></FieldWrapper>
              <FieldWrapper label="الخطورة"><select value={safForm.severity} onChange={(e) => setSafForm({ ...safForm, severity: e.target.value })} className={inputClass}><option>منخفضة</option><option>متوسطة</option><option>عالية</option><option>عاجلة</option></select></FieldWrapper>
              <FieldWrapper label="وصف الحالة" required><input required value={safForm.description} onChange={(e) => setSafForm({ ...safForm, description: e.target.value })} className={inputClass} /></FieldWrapper>
              <FieldWrapper label="إجراء الاستجابة"><input value={safForm.action} onChange={(e) => setSafForm({ ...safForm, action: e.target.value })} className={inputClass} /></FieldWrapper>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={safForm.escalate} onChange={(e) => setSafForm({ ...safForm, escalate: e.target.checked })} />
              <span>ترحيل تلقائي إلى سجل الطلبات والبلاغات</span>
            </label>
            <DynamicExtraFieldsList
              values={safForm.extraFields}
              onChange={(next) => setSafForm({ ...safForm, extraFields: next })}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className={btnTealClass}>تسجيل حالة سلامة</button>
              <button type="button" onClick={() => setSafForm({ ...safForm, extraFields: [...safForm.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
            </div>
          </form>
        </SectionCard>
        <SectionCard title="سجل السلامة والطوارئ">
          <PaginatedDataTable
            rows={state.safetyIncidents.filter((s) => !s.archived)}
            searchExtractor={(s) => `${s.description} ${s.village} ${s.category} ${(s.extraFields || []).join(' ')}`}
            exportConfig={{
              title: 'سجل السلامة والطوارئ',
              systemName: state.meta.systemName,
              headers: ['الوصف', 'التصنيف', 'القرية', 'التاريخ', 'الخطورة', 'الحالة', 'الاستجابة'],
              mapRow: (s) => [s.description, s.category, s.village, s.date, s.severity, s.status, s.action],
              whatsappNumber: state.meta.whatsappNumber,
              onNotify: showToast,
            }}
            columns={[
              { key: 'desc', label: 'التنبيه والقرية', render: (s: SafetyIncident) => <div><strong>{s.description}</strong><p className="text-xs text-slate-500">{s.village} · {s.date}</p>{s.extraFields && s.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {s.extraFields.join(' · ')}</p>}</div> },
              { key: 'sev', label: 'الخطورة والحالة', render: (s: SafetyIncident) => <span className="text-xs">{s.severity} · {s.status}</span> },
              {
                key: 'act',
                label: 'إجراء',
                render: (s: SafetyIncident) => (
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => onArchive('safetyIncidents', 'السلامة والطوارئ', s.id, true, s.description)} className={btnOutlineClass}>أرشفة</button>
                    {onDelete && (
                      <ConfirmDeleteButton
                        label="نقل للسلة"
                        onConfirm={() => onDelete('safetyIncidents', 'السلامة والطوارئ', s.id, s.description)}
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
  }

  return (
    <div className="space-y-5">
      <SectionCard title="الدراسات والاحتياجات التنموية">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!stdForm.title.trim()) return;
            const v = state.villages.find((x) => x.id === stdForm.villageId);
            const cleanedExtra = stdForm.extraFields.map((x) => x.trim()).filter(Boolean);
            onAdd('studies', 'الدراسات والاحتياجات', { ...stdForm, village: v?.name || 'العزلة عموماً', extraFields: cleanedExtra }, stdForm.title.trim());
            setStdForm({ ...stdForm, title: '', estimatedCost: '', summary: '', extraFields: [] });
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FieldWrapper label="عنوان الدراسة / الاحتياج" required><input required value={stdForm.title} onChange={(e) => setStdForm({ ...stdForm, title: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="القرية"><select value={stdForm.villageId} onChange={(e) => setStdForm({ ...stdForm, villageId: e.target.value })} className={inputClass}><option value="">العزلة عموماً</option>{state.villages.filter((v) => !v.archived).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></FieldWrapper>
            <FieldWrapper label="القطاع"><input value={stdForm.sector} onChange={(e) => setStdForm({ ...stdForm, sector: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="الأولوية"><select value={stdForm.priority} onChange={(e) => setStdForm({ ...stdForm, priority: e.target.value })} className={inputClass}><option>عاجلة</option><option>عالية</option><option>متوسطة</option></select></FieldWrapper>
            <FieldWrapper label="التكلفة التقديرية"><input value={stdForm.estimatedCost} onChange={(e) => setStdForm({ ...stdForm, estimatedCost: e.target.value })} className={inputClass} /></FieldWrapper>
            <FieldWrapper label="ملخص الدراسة"><input value={stdForm.summary} onChange={(e) => setStdForm({ ...stdForm, summary: e.target.value })} className={inputClass} /></FieldWrapper>
          </div>
          <DynamicExtraFieldsList
            values={stdForm.extraFields}
            onChange={(next) => setStdForm({ ...stdForm, extraFields: next })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={btnTealClass}>حفظ الدراسة</button>
            <button type="button" onClick={() => setStdForm({ ...stdForm, extraFields: [...stdForm.extraFields, ''] })} className={btnOutlineClass}>+ إضافة حقل</button>
          </div>
        </form>
      </SectionCard>
      <SectionCard title="سجل الدراسات والاحتياجات">
        <PaginatedDataTable
          rows={state.studies.filter((s) => !s.archived)}
          searchExtractor={(s) => `${s.title} ${s.village} ${s.sector} ${(s.extraFields || []).join(' ')}`}
          exportConfig={{
            title: 'سجل الدراسات والاحتياجات التنموية',
            systemName: state.meta.systemName,
            headers: ['الدراسة', 'القرية', 'القطاع', 'الأولوية', 'التكلفة التقديرية', 'الحالة'],
            mapRow: (s) => [s.title, s.village, s.sector, s.priority, s.estimatedCost || '-', s.status],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'title', label: 'الدراسة', render: (s) => <div><strong>{s.title}</strong><p className="text-xs text-slate-500">{s.village} · {s.sector}</p>{s.extraFields && s.extraFields.length > 0 && <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {s.extraFields.join(' · ')}</p>}</div> },
            { key: 'cost', label: 'التكلفة والأولوية', render: (s) => <span className="text-xs">{s.priority} · {s.estimatedCost || '-'}</span> },
            {
              key: 'act',
              label: 'إجراء',
              render: (s) => (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => onArchive('studies', 'الدراسات والاحتياجات', s.id, true, s.title)} className={btnOutlineClass}>أرشفة</button>
                  {onDelete && (
                    <ConfirmDeleteButton
                      label="نقل للسلة"
                      onConfirm={() => onDelete('studies', 'الدراسات والاحتياجات', s.id, s.title)}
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
