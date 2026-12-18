import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Plus, Printer } from 'lucide-react';
import { btnOutlineClass, btnPrimaryClass, btnTealClass, DynamicExtraFieldsList, FieldWrapper, inputClass, ModalDrawer } from '../components/UIPrimitives';
import { useSecurity } from '../context/SecurityContext';
import { ArrayCollectionKey } from '../hooks/useMortakizStore';
import { MortakizState } from '../types/mortakiz';
import { BISMILLAH, formatNum, getTodayInfo } from '../utils/dateAndId';
import { downloadPrintableHtml, escapeHtml, triggerWindowPrintSafely } from '../utils/exporters';

type QuickAddKind = 'school' | 'mosque' | 'facility' | 'project' | 'activity' | 'figure' | 'issue' | 'document';

export const VillageDossierModal: React.FC<{
  villageId: string | null;
  state: MortakizState;
  onClose: () => void;
  onAddLinkedRecord: <K extends ArrayCollectionKey>(
    collection: K,
    label: string,
    record: Omit<MortakizState[K][number], 'id' | 'createdAt' | 'updatedAt' | 'archived'>,
    title: string
  ) => void;
  onOpenProjectPrint?: (projectId: string) => void;
}> = ({ villageId, state, onClose, onAddLinkedRecord }) => {
  const { requestOwnerPermission } = useSecurity();
  const [quickKind, setQuickKind] = useState<QuickAddKind | null>(null);
  const [printPortalActive, setPrintPortalActive] = useState(false);
  const [f1, setF1] = useState('');
  const [f2, setF2] = useState('');
  const [f3, setF3] = useState('');
  const [f4, setF4] = useState('');
  const [extraFields, setExtraFields] = useState<string[]>([]);

  if (!villageId) return null;
  const village = state.villages.find((v) => v.id === villageId);
  if (!village) return null;

  const matchVillage = (item: { villageId?: string; village?: string }) =>
    item.villageId === village.id || (item.village && item.village.trim() === village.name.trim());

  const census = state.censusRecords.filter((c) => !c.archived && matchVillage(c));
  const schools = state.schools.filter((s) => !s.archived && matchVillage(s));
  const mosques = state.mosques.filter((m) => !m.archived && matchVillage(m));
  const facilities = state.facilities.filter((f) => !f.archived && matchVillage(f));
  const figures = state.figures.filter((f) => !f.archived && (matchVillage(f) || f.scope === 'uzlah'));
  const projects = state.projects.filter((p) => !p.archived && matchVillage(p));
  const tasks = state.tasks.filter((t) => !t.archived && matchVillage(t));
  const activities = state.dailyActivities.filter((a) => !a.archived && matchVillage(a));
  const visits = state.fieldVisits.filter((v) => !v.archived && matchVillage(v));
  const issues = state.reportsAndIssues.filter((i) => !i.archived && matchVillage(i));
  const docs = state.archive.filter((d) => !d.archived && (d.villageId === village.id || d.linkedTo === village.name));
  const villageOps = state.operationsLog.filter(
    (op) => op.recordId === village.id || (op.details && op.details.includes(village.name)) || op.recordTitle.includes(village.name)
  );
  const linkedStructuredReports = (state.structuredReports || []).filter(
    (rep) =>
      !rep.archived &&
      (rep.villageId === village.id ||
        rep.villageName === village.name ||
        rep.villageVisits.some((vv) => vv.visited && (vv.villageId === village.id || vv.villageName === village.name)) ||
        rep.stands.some((st) => st.villageId === village.id || st.villageName === village.name))
  );
  const villageStructuredVisits = linkedStructuredReports.flatMap((rep) =>
    rep.villageVisits
      .filter((vv) => vv.visited && (vv.villageId === village.id || vv.villageName === village.name))
      .map((vv) => ({ reportId: rep.id, reporterName: rep.reporterName, ...vv }))
  );
  const villageStands = linkedStructuredReports.flatMap((rep) =>
    rep.stands
      .filter((st) => st.villageId === village.id || st.villageName === village.name)
      .map((st) => ({ reportDate: rep.reportDate, ...st }))
  );

  const avgFamilySize = village.families > 0 ? (village.pop / village.families).toFixed(1) : '0';

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickKind || !f1.trim()) return;
    const t = getTodayInfo();
    const cleanedExtra = extraFields.map((s) => s.trim()).filter(Boolean);

    if (quickKind === 'school') {
      onAddLinkedRecord(
        'schools',
        'المدارس والتعليم',
        {
          name: f1.trim(),
          sectorType: 'حكومية',
          villageId: village.id,
          village: village.name,
          location: village.name,
          type: 'مختلطة',
          stage: f2.trim() || 'ابتدائية - إعدادية',
          principal: f3.trim() || 'مدير المدرسة',
          principalPhone: '',
          teachersCount: 0,
          studentsCount: Number(f4 || 0),
          classesCount: 0,
          coords: village.coords,
          buildingStatus: 'قيد التقييم',
          needs: '',
          notes: `أضيف مباشرة من بطاقة قرية ${village.name}`,
          extraFields: cleanedExtra,
        },
        f1.trim()
      );
    } else if (quickKind === 'mosque') {
      onAddLinkedRecord(
        'mosques',
        'المساجد والمراكز',
        {
          name: f1.trim(),
          villageId: village.id,
          village: village.name,
          location: f2.trim() || village.name,
          structuralStatus: 'جيد',
          capacity: Number(f4 || 0),
          caretaker: 'القائم على المسجد',
          khatib: f3.trim() || 'الخطيب',
          khatibPhone: '',
          coords: village.coords,
          activities: '',
          maintenance: '',
          needs: '',
          notes: '',
          extraFields: cleanedExtra,
        },
        f1.trim()
      );
    } else if (quickKind === 'facility') {
      onAddLinkedRecord(
        'facilities',
        'المرافق والخدمات',
        {
          name: f1.trim(),
          category: f2.trim() || 'مرفق عام',
          villageId: village.id,
          village: village.name,
          manager: f3.trim() || 'المسؤول',
          status: 'يعمل',
          benefitScope: village.name,
          coords: village.coords,
          needs: f4.trim(),
          notes: '',
          extraFields: cleanedExtra,
        },
        f1.trim()
      );
    } else if (quickKind === 'project') {
      onAddLinkedRecord(
        'projects',
        'المشاريع والأشغال',
        {
          name: f1.trim(),
          villageId: village.id,
          village: village.name,
          location: village.name,
          type: f2.trim() || 'خدمات',
          startDate: t.iso,
          endDate: '',
          cost: f3.trim() || 'تقديري',
          executor: f4.trim() || 'لجنة المبادرات',
          supervisor: state.central.managerName,
          progress: 0,
          status: 'مقترح',
          obstacles: '',
          needs: '',
          notes: '',
          extraFields: cleanedExtra,
        },
        f1.trim()
      );
    } else if (quickKind === 'activity') {
      onAddLinkedRecord(
        'dailyActivities',
        'الأنشطة والسجل اليومي',
        {
          date: t.iso,
          time: t.time,
          hijri: t.hijri,
          dayName: t.dayName,
          title: f1.trim(),
          type: f2.trim() || 'زيارة ميدانية',
          villageId: village.id,
          village: village.name,
          targetType: 'عام',
          targetName: '',
          works: f3.trim() || f1.trim(),
          results: f4.trim(),
          beneficiaries: 0,
          obstacles: '',
          notes: '',
          axis: 'محور المتابعة والتواصل',
          status: 'منفذ',
          extraFields: cleanedExtra,
        },
        f1.trim()
      );
    } else if (quickKind === 'figure') {
      onAddLinkedRecord(
        'figures',
        'الكفاءات والشخصيات',
        {
          category: f2.trim() || 'شخصيات اجتماعية وخدمات',
          name: f1.trim(),
          scope: 'village',
          villageId: village.id,
          village: village.name,
          phone: '',
          contactConsent: false,
          specialty: f3.trim(),
          experience: f4.trim(),
          notes: '',
          extraFields: cleanedExtra,
        },
        f1.trim()
      );
    } else if (quickKind === 'issue') {
      onAddLinkedRecord(
        'reportsAndIssues',
        'الطلبات والبلاغات',
        {
          recordNo: `BLG-${Math.floor(100 + Math.random() * 899)}`,
          date: t.iso,
          hijri: t.hijri,
          dayName: t.dayName,
          subject: f1.trim(),
          villageId: village.id,
          village: village.name,
          issueType: f2.trim() || 'خدمات',
          priority: 'عالية',
          description: f3.trim() || f1.trim(),
          actionTaken: f4.trim(),
          supervisor: state.central.managerName,
          status: 'جديد',
          closeDate: '',
          notes: '',
          extraFields: cleanedExtra,
        },
        f1.trim()
      );
    } else if (quickKind === 'document') {
      onAddLinkedRecord(
        'archive',
        'الأرشيف الشامل والوثائق',
        {
          title: f1.trim(),
          category: f2.trim() || 'القرى',
          linkedTo: village.name,
          villageId: village.id,
          date: t.iso,
          description: f3.trim(),
          keywords: village.name,
          confidentiality: 'إداري داخلي',
          fileName: f4.trim() || 'document.txt',
          fileData: '',
          extraFields: cleanedExtra,
        },
        f1.trim()
      );
    }

    setQuickKind(null);
    setF1('');
    setF2('');
    setF3('');
    setF4('');
    setExtraFields([]);
  };

  const todayIso = getTodayInfo().iso;
  const openTasks = tasks.filter((t) => t.status !== 'مكتملة');
  const overdueTasks = openTasks.filter((t) => t.dueDate && t.dueDate < todayIso);

  const handleDownloadVillageHtml = () => {
    requestOwnerPermission(`تصدير بطاقة قرية ${village.name} للطباعة (HTML)`, () => {
      const esc = escapeHtml;
      const body = `
        <table>
          <tr><th>القرية والرمز</th><td>${esc(village.name)} (${esc(village.code)})</td><th>العزلة / المديرية</th><td>${esc(village.uzlah || state.meta.uzlah)} · ${esc(village.district || state.meta.district)}</td></tr>
          <tr><th>السكان / الأسر</th><td>${formatNum(village.pop)} نسمة / ${formatNum(village.families)} أسرة (متوسط ${avgFamilySize})</td><th>الذكور / الإناث</th><td>${formatNum(village.males)} / ${formatNum(village.females)}</td></tr>
          <tr><th>المدارس / المساجد</th><td>${schools.length} مدرسة · ${mosques.length} مسجد</td><th>المرافق / المشاريع / المهام المفتوحة</th><td>${facilities.length} مرفق · ${projects.length} مشروع · ${openTasks.length} مهمة مفتوحة</td></tr>
        </table>
        <h3>المدارس (${schools.length})</h3>
        <p>${schools.map((s) => `${esc(s.name)} (${esc(s.stage)} - ${formatNum(s.studentsCount)} طالب)`).join(' | ') || 'لا توجد مدارس مسجلة'}</p>
        <h3>المساجد (${mosques.length})</h3>
        <p>${mosques.map((m) => `${esc(m.name)} (الخطيب: ${esc(m.khatib || '-')})`).join(' | ') || 'لا توجد مساجد مسجلة'}</p>
        <h3>المشاريع (${projects.length}) والمهام (${tasks.length})</h3>
        <ul>
          ${projects.map((p) => `<li>[مشروع] ${esc(p.name)} — ${esc(p.status)} (${p.progress}%)</li>`).join('')}
          ${tasks.map((t) => `<li>[مهمة] ${esc(t.title)} — ${esc(t.status)} (الاستحقاق: ${esc(t.dueDate)})</li>`).join('')}
        </ul>
        <h3>التقارير التفاعلية والأنشطة المرتبطة (${linkedStructuredReports.length + activities.length})</h3>
        <ul>
          ${linkedStructuredReports.map((rep) => `<li>[تقرير ${esc(rep.reportType)} ${esc(rep.reportDate)}] ${esc(rep.reporterName)} — ${esc(rep.linkedSummary)}</li>`).join('')}
          ${activities.slice(0, 10).map((a) => `<li>[نشاط ${esc(a.date)}] ${esc(a.title)}</li>`).join('')}
        </ul>
      `;
      downloadPrintableHtml(
        `بطاقة قرية ${village.name} (${village.code})`,
        `عزلة ${village.uzlah || state.meta.uzlah} · ${village.district || state.meta.district} · ${village.governorate || state.meta.governorate}`,
        body,
        `بطاقة_قرية_${village.name}_${todayIso}.html`
      );
    });
  };

  const handlePrintVillage = () => {
    requestOwnerPermission(`طباعة بطاقة قرية ${village.name}`, () => {
      setPrintPortalActive(true);
      triggerWindowPrintSafely({
        bodyClass: 'printing-mortakiz-portal',
        onCleanup: () => setPrintPortalActive(false),
        onUnsupported: handleDownloadVillageHtml,
      });
    });
  };

  return (
    <>
    <ModalDrawer
      open={true}
      wide
      title={`بطاقة القرية الموحدة — ${village.name} (${village.code})`}
      onClose={onClose}
    >
      <div className="space-y-5 print-only-area">
        {/* Header Metadata & Print Button */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
          <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
            <p className="text-sm font-bold text-[#0F2537] dark:text-white">
              قرية {village.name} · {village.uzlah || state.meta.uzlah} · {village.district || state.meta.district} · {village.governorate || state.meta.governorate}
            </p>
            <p>
              الموقع: {village.location} · الإحداثيات: <span className="font-mono" dir="ltr">{village.coords || 'غير محددة'}</span>
            </p>
            <p>
              تاريخ الإنشاء: {village.createdAt?.slice(0, 10) || '-'} · آخر تحديث: {village.updatedAt?.slice(0, 10) || '-'}
            </p>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" onClick={handlePrintVillage} className={btnOutlineClass}>
              <Printer className="h-4 w-4" />
              <span>طباعة بطاقة القرية</span>
            </button>
            <button type="button" onClick={handleDownloadVillageHtml} className={btnOutlineClass}>
              <Download className="h-4 w-4" />
              <span>HTML للطباعة</span>
            </button>
          </div>
        </div>

        {/* Population KPIs */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-xs text-slate-500">السكان التقديري</p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0F2537] dark:text-white">
              {formatNum(village.pop)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-xs text-slate-500">الأسر (متوسط الحجم)</p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0F2537] dark:text-white">
              {formatNum(village.families)} ({avgFamilySize})
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-xs text-slate-500">الذكور / الإناث</p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0F2537] dark:text-white">
              {formatNum(village.males)} / {formatNum(village.females)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-xs text-slate-500">المرافق والمشاريع</p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums text-teal-700 dark:text-teal-400">
              {facilities.length} / {projects.length}
            </p>
          </div>
        </div>

        {village.notes && (
          <p className="rounded-xl border border-slate-200 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-700 dark:text-slate-300">
            <strong>ملاحظات عامة:</strong> {village.notes}
          </p>
        )}

        {/* Direct Quick Add Buttons inside Village Card */}
        <div className="no-print rounded-xl border border-teal-200 bg-teal-50/40 p-3.5 dark:border-teal-800 dark:bg-teal-950/20">
          <p className="mb-2 text-xs font-bold text-[#0F2537] dark:text-white">
            إضافة سجل مرتبط بالقرية مباشرة دون مغادرة البطاقة:
          </p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['school', 'مدرسة'],
                ['mosque', 'مسجد'],
                ['facility', 'مرفق'],
                ['project', 'مشروع'],
                ['activity', 'نشاط'],
                ['figure', 'شخصية'],
                ['issue', 'طلب/بلاغ'],
                ['document', 'وثيقة'],
              ] as Array<[QuickAddKind, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setQuickKind(k);
                  setF1('');
                  setF2('');
                  setF3('');
                  setF4('');
                  setExtraFields([]);
                }}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-50 dark:border-teal-700 dark:bg-slate-800 dark:text-teal-300"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{lbl}</span>
              </button>
            ))}
          </div>

          {quickKind && (
            <form onSubmit={handleQuickSubmit} className="mt-3 space-y-3 border-t border-teal-200 pt-3 dark:border-teal-800">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <FieldWrapper label="الاسم / العنوان" required>
                  <input required value={f1} onChange={(e) => setF1(e.target.value)} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="التصنيف / المرحلة / النوع">
                  <input value={f2} onChange={(e) => setF2(e.target.value)} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="التفاصيل / المسؤول / الأعمال">
                  <input value={f3} onChange={(e) => setF3(e.target.value)} className={inputClass} />
                </FieldWrapper>
                <FieldWrapper label="النتائج / العدد / الاحتياج">
                  <input value={f4} onChange={(e) => setF4(e.target.value)} className={inputClass} />
                </FieldWrapper>
              </div>
              <DynamicExtraFieldsList values={extraFields} onChange={setExtraFields} />
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={btnTealClass}>
                  حفظ وربط بالقرية
                </button>
                <button
                  type="button"
                  onClick={() => setExtraFields((prev) => [...prev, ''])}
                  className={btnOutlineClass}
                >
                  + إضافة حقل
                </button>
                <button type="button" onClick={() => setQuickKind(null)} className={btnOutlineClass}>
                  إلغاء
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Linked Modules Summary Lists */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">
              المدارس والتعليم ({schools.length})
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              {schools.length === 0 ? (
                <li className="text-slate-400">لا توجد مدارس مسجلة</li>
              ) : (
                schools.map((s) => (
                  <li key={s.id}>
                    <strong>{s.name}</strong> · {s.stage} · {formatNum(s.studentsCount)} طالب
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">
              المساجد والمراكز ({mosques.length})
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              {mosques.length === 0 ? (
                <li className="text-slate-400">لا توجد مساجد مسجلة</li>
              ) : (
                mosques.map((m) => (
                  <li key={m.id}>
                    <strong>{m.name}</strong> · الخطيب: {m.khatib || '-'} · {m.structuralStatus || 'جيد'}
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">
              المرافق والخدمات ({facilities.length})
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              {facilities.length === 0 ? (
                <li className="text-slate-400">لا توجد مرافق مسجلة</li>
              ) : (
                facilities.map((f) => (
                  <li key={f.id}>
                    <strong>{f.name}</strong> · {f.category} · {f.status}
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">
              الشخصيات والكفاءات ({figures.length})
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              {figures.length === 0 ? (
                <li className="text-slate-400">لا توجد شخصيات مرتبطة</li>
              ) : (
                figures.map((fg) => (
                  <li key={fg.id}>
                    <strong>{fg.name}</strong> · {fg.category} · {fg.scope === 'uzlah' ? 'نطاق العزلة كاملة' : fg.village}
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">
              المشاريع ({projects.length}) والزيارات ({visits.length})
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              {projects.map((p) => (
                <li key={p.id}>
                  <strong>[مشروع] {p.name}</strong> · {p.status} · {p.progress}%
                </li>
              ))}
              {visits.map((v) => (
                <li key={v.id}>
                  <strong>[زيارة] {v.purpose}</strong> · {v.date} · {v.followUpStatus}
                </li>
              ))}
              {projects.length + visits.length === 0 && <li className="text-slate-400">لا توجد مشاريع أو زيارات</li>}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">
              الأنشطة اليومية ({activities.length}) والبلاغات ({issues.length})
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              {activities.slice(0, 5).map((a) => (
                <li key={a.id}>
                  <strong>[نشاط {a.date}]</strong> {a.title}
                </li>
              ))}
              {issues.slice(0, 5).map((i) => (
                <li key={i.id}>
                  <strong>[بلاغ {i.status}]</strong> {i.subject}
                </li>
              ))}
              {tasks.slice(0, 5).map((t) => (
                <li key={t.id}>
                  <strong>[مهمة {t.status}{t.dueDate && t.dueDate < todayIso && t.status !== 'مكتملة' ? ' - متأخرة' : ''}]</strong> {t.title}
                </li>
              ))}
              {activities.length + issues.length + tasks.length === 0 && <li className="text-slate-400">لا توجد أنشطة أو بلاغات أو مهام</li>}
            </ul>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-700">
          <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">
            سجلات التعداد ({census.length}) · المهام المفتوحة ({openTasks.length} / متأخرة {overdueTasks.length}) · الوثائق ({docs.length}) · سجل عمليات القرية ({villageOps.length})
          </h4>
          <p className="text-slate-600 dark:text-slate-400">
            التعدادات: {census.map((c) => `${c.periodLabel}: ${formatNum(c.totalPop)}`).join(' | ') || 'لا يوجد'} · الوثائق:{' '}
            {docs.map((d) => d.title).join('، ') || 'لا يوجد'}
          </p>
        </div>

        <div className="rounded-xl border border-teal-200 bg-teal-50/30 p-4 text-xs dark:border-teal-800 dark:bg-teal-950/20">
          <h4 className="mb-2 text-sm font-bold text-[#0F2537] dark:text-white">
            التقارير الذكية المرتبطة بالقرية ({linkedStructuredReports.length}) · الوقفات ({villageStands.length}) · زيارات التقارير ({villageStructuredVisits.length})
          </h4>
          {linkedStructuredReports.length === 0 ? (
            <p className="text-slate-500">لا توجد تقارير تفاعلية مرتبطة بهذه القرية بعد.</p>
          ) : (
            <ul className="space-y-1.5 text-slate-700 dark:text-slate-300">
              {villageStructuredVisits.slice(0, 6).map((vv, idx) => (
                <li key={`${vv.reportId}_${idx}`}>
                  <strong>[زيارة {vv.visitDate}]</strong> الأعمال: {vv.works || '-'} {vv.needs ? `· الاحتياجات: ${vv.needs}` : ''} {vv.metPeople ? `· المقابلات: ${vv.metPeople}` : ''}
                </li>
              ))}
              {villageStands.slice(0, 6).map((st) => (
                <li key={st.id}>
                  <strong>[وقفة {st.reportDate}]</strong> {st.title} ({st.locationName}) · الحضور: {formatNum(st.attendeesCount)} · القائم: {st.leaderName}
                </li>
              ))}
              {linkedStructuredReports.slice(0, 6).map((rep) => (
                <li key={rep.id}>
                  <strong>[تقرير {rep.reportType} — {rep.reportDate}]</strong> المعد: {rep.reporterName} · {rep.linkedSummary}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="no-print flex justify-end">
          <button type="button" onClick={onClose} className={btnPrimaryClass}>
            إغلاق بطاقة القرية
          </button>
        </div>
      </div>
    </ModalDrawer>
    {printPortalActive &&
      typeof document !== 'undefined' &&
      createPortal(
        <div id="mortakiz-print-portal" dir="rtl" className="hidden bg-white p-6 text-right text-slate-900 print:block">
          <div className="mb-4 border-b-2 border-[#0F2537] pb-3">
            <p className="text-xs font-bold text-teal-700">{BISMILLAH}</p>
            <h1 className="mt-1 text-lg font-bold text-[#0F2537]">
              بطاقة القرية الموحدة — {village.name} ({village.code})
            </h1>
            <p className="text-xs text-slate-600">
              عزلة {village.uzlah || state.meta.uzlah} · {village.district || state.meta.district} · {village.governorate || state.meta.governorate} · الموقع: {village.location}
            </p>
          </div>
          <div className="mb-4 grid grid-cols-4 gap-2 text-xs">
            <div className="rounded-lg border border-slate-300 p-2"><strong>السكان:</strong> {formatNum(village.pop)}</div>
            <div className="rounded-lg border border-slate-300 p-2"><strong>الأسر:</strong> {formatNum(village.families)}</div>
            <div className="rounded-lg border border-slate-300 p-2"><strong>المدارس/المساجد:</strong> {schools.length}/{mosques.length}</div>
            <div className="rounded-lg border border-slate-300 p-2"><strong>المهام المفتوحة:</strong> {openTasks.length} ({overdueTasks.length} متأخرة)</div>
          </div>
          <div className="space-y-3 text-xs">
            <div className="print-card-avoid-break rounded-lg border border-slate-300 p-3">
              <h4 className="mb-1 font-bold text-[#0F2537]">المدارس ({schools.length}) والمساجد ({mosques.length}) والمرافق ({facilities.length})</h4>
              <p>المدارس: {schools.map((s) => `${s.name} (${s.studentsCount})`).join('، ') || 'لا يوجد'}</p>
              <p>المساجد: {mosques.map((m) => `${m.name} (${m.khatib || '-'})`).join('، ') || 'لا يوجد'}</p>
              <p>المرافق: {facilities.map((f) => `${f.name} (${f.status})`).join('، ') || 'لا يوجد'}</p>
            </div>
            <div className="print-card-avoid-break rounded-lg border border-slate-300 p-3">
              <h4 className="mb-1 font-bold text-[#0F2537]">المشاريع ({projects.length}) والمهام ({tasks.length}) والبلاغات ({issues.length})</h4>
              <ul className="mr-4 list-disc space-y-0.5">
                {projects.map((p) => <li key={p.id}>[مشروع] {p.name} — {p.status} ({p.progress}%)</li>)}
                {tasks.map((t) => <li key={t.id}>[مهمة] {t.title} — {t.status} (استحقاق {t.dueDate})</li>)}
                {issues.map((i) => <li key={i.id}>[بلاغ] {i.subject} — {i.status}</li>)}
              </ul>
            </div>
            <div className="print-card-avoid-break rounded-lg border border-slate-300 p-3">
              <h4 className="mb-1 font-bold text-[#0F2537]">التقارير التفاعلية ({linkedStructuredReports.length}) والأنشطة ({activities.length})</h4>
              <ul className="mr-4 list-disc space-y-0.5">
                {linkedStructuredReports.map((rep) => (
                  <li key={rep.id}>[تقرير {rep.reportType} {rep.reportDate}] {rep.reporterName} · {rep.linkedSummary}</li>
                ))}
                {activities.slice(0, 12).map((a) => (
                  <li key={a.id}>[نشاط {a.date}] {a.title} — {a.works}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
