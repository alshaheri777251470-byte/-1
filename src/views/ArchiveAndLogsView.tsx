import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Eye,
  FileCheck,
  Printer,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  btnOutlineClass,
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
import { b64ToBytes } from '../storage/vaultStorage';
import { ArchiveDocument, BaseRecord, MortakizState } from '../types/mortakiz';
import { BISMILLAH, getTodayInfo } from '../utils/dateAndId';
import { downloadBlob, downloadPrintableHtml, escapeHtml, exportRowsToCsv, shareOrDownloadBinaryFile, triggerWindowPrintSafely } from '../utils/exporters';

const ALLOWED_MIME_PREFIXES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain', 'text/csv', 'application/msword', 'application/vnd.'];
const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2MB safe browser limit

interface GlobalArchiveRow extends BaseRecord {
  moduleKey: ArrayCollectionKey;
  moduleLabel: string;
  title: string;
  village: string;
  date: string;
  summary: string;
}

export const ArchiveAndLogsView: React.FC<{
  state: MortakizState;
  mode: 'archive' | 'opsLog';
  initialSubTab?: 'global' | 'docs' | 'trash';
  onAddDoc: (doc: Omit<ArchiveDocument, 'id' | 'createdAt' | 'updatedAt' | 'archived'>, title: string) => void;
  onRestoreAny: (col: ArrayCollectionKey, label: string, id: string, title: string) => void;
  onArchiveAny: (col: ArrayCollectionKey, label: string, id: string, title: string) => void;
  onMoveToTrash?: (col: ArrayCollectionKey, label: string, id: string, title: string) => void;
  onRestoreFromTrash?: (trashId: string) => void;
  onPermanentDeleteTrash?: (trashId: string, title: string) => void;
  onEmptyTrash?: () => void;
  onOpenVillage: (villageId: string) => void;
  showToast: (msg: string) => void;
}> = ({
  state,
  mode,
  initialSubTab = 'global',
  onAddDoc,
  onRestoreAny,
  onArchiveAny,
  onMoveToTrash,
  onRestoreFromTrash,
  onPermanentDeleteTrash,
  onEmptyTrash,
  onOpenVillage,
  showToast,
}) => {
  const today = getTodayInfo();
  const { requestOwnerPermission, unlockAttachmentBlob, blockUnauthorizedCopy, isOwnerApproved } = useSecurity();
  const [subTab, setSubTab] = useState<'global' | 'docs' | 'trash'>(initialSubTab);
  const [printPortalActive, setPrintPortalActive] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const [moduleFilter, setModuleFilter] = useState('all');
  const [villageFilter, setVillageFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'archived' | 'active'>('all');
  const deferredModule = useDeferredValue(moduleFilter);
  const deferredVillage = useDeferredValue(villageFilter);
  const deferredStatus = useDeferredValue(statusFilter);

  const [selectedRecord, setSelectedRecord] = useState<GlobalArchiveRow | null>(null);

  // On-demand attachment preview state
  const [previewDoc, setPreviewDoc] = useState<ArchiveDocument | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [docForm, setDocForm] = useState({
    title: '',
    category: 'الوثائق الإدارية',
    villageId: '',
    unitId: '',
    date: today.iso,
    description: '',
    keywords: '',
    confidentiality: 'إداري داخلي' as ArchiveDocument['confidentiality'],
    fileName: '',
    fileType: '',
    fileSize: 0,
    fileData: '',
    extraFields: [] as string[],
  });
  const [fileError, setFileError] = useState('');

  const draftMeta = useMemo(
    () => ({
      title: docForm.title,
      category: docForm.category,
      villageId: docForm.villageId,
      date: docForm.date,
      description: docForm.description,
      keywords: docForm.keywords,
      confidentiality: docForm.confidentiality,
      extraFields: docForm.extraFields,
    }),
    [
      docForm.title,
      docForm.category,
      docForm.villageId,
      docForm.date,
      docForm.description,
      docForm.keywords,
      docForm.confidentiality,
      docForm.extraFields,
    ]
  );

  const { clearDraft } = useDraftAutoSave('archive_doc_form', draftMeta, (saved) => {
    if (saved && (saved.title || saved.description)) {
      setDocForm((prev) => ({ ...prev, ...saved }));
    }
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isBlockedActiveType =
      file.type === 'image/svg+xml' ||
      file.type === 'text/html' ||
      /\.(svg|html|htm|xhtml|js|mjs)$/i.test(file.name);
    const validType =
      !isBlockedActiveType &&
      (ALLOWED_MIME_PREFIXES.some((p) => file.type.startsWith(p)) ||
        /\.(pdf|doc|docx|xls|xlsx|csv|txt|png|jpg|jpeg|webp|gif)$/i.test(file.name));
    if (!validType) {
      setFileError('نوع الملف غير مدعوم. الأنواع المسموحة: PDF، صور، Word، Excel، CSV، ونصوص.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setFileError('حجم الملف يتجاوز الحد الآمن (2 ميجابايت للتخزين المحلي). اختر ملفاً أصغر أو احفظ السجل كمرجع.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setDocForm((prev) => ({
        ...prev,
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        fileData: String(reader.result || ''),
      }));
    };
    reader.onerror = () => setFileError('تعذر قراءة الملف المرفق.');
    reader.readAsDataURL(file);
  };

  const handleDocSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docForm.title.trim()) return;
    const v = state.villages.find((x) => x.id === docForm.villageId);
    const cleanedExtra = docForm.extraFields.map((s) => s.trim()).filter(Boolean);
    onAddDoc(
      {
        ...docForm,
        title: docForm.title.trim(),
        linkedTo: v?.name || 'عزلة الشرنمة العليا',
        extraFields: cleanedExtra,
      },
      docForm.title.trim()
    );
    clearDraft();
    setDocForm({
      title: '',
      category: 'الوثائق الإدارية',
      villageId: '',
      unitId: '',
      date: today.iso,
      description: '',
      keywords: '',
      confidentiality: 'إداري داخلي',
      fileName: '',
      fileType: '',
      fileSize: 0,
      fileData: '',
      extraFields: [],
    });
  };

  // On-demand attachment opener (only fetches/decrypts from IndexedDB when explicitly clicked)
  const handleOpenOnDemand = async (doc: ArchiveDocument) => {
    setPreviewDoc(doc);
    setPreviewDataUrl(null);
    setPreviewLoading(true);
    const url = await unlockAttachmentBlob(doc.blobId, doc.fileData);
    setPreviewDataUrl(url);
    setPreviewLoading(false);
    if (!url) {
      showToast('لا توجد بيانات مرفقة قابلة للعرض لهذا السجل');
    }
  };

  const handleDownloadAttachment = (doc: ArchiveDocument) => {
    requestOwnerPermission(`تنزيل مرفق: ${doc.title}`, async () => {
      const url = await unlockAttachmentBlob(doc.blobId, doc.fileData);
      if (!url) {
        showToast('تعذر تحميل بيانات المرفق من الخزنة');
        return;
      }
      if (url.startsWith('data:')) {
        const commaIdx = url.indexOf(',');
        const header = commaIdx >= 0 ? url.slice(5, commaIdx) : '';
        const body = commaIdx >= 0 ? url.slice(commaIdx + 1) : '';
        const mimeType = header.split(';')[0] || doc.fileType || 'application/octet-stream';
        let blob: Blob;
        try {
          if (header.includes(';base64')) {
            const bytes = b64ToBytes(body);
            blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
          } else {
            blob = new Blob([decodeURIComponent(body)], { type: mimeType });
          }
        } catch {
          blob = new Blob([url], { type: mimeType });
        }
        await shareOrDownloadBinaryFile(
          blob,
          doc.fileName || `${doc.title}`,
          `مرفق: ${doc.title}`,
          'نسخة مرفق مستخرج بإذن صاحب التطبيق من أرشيف مرتكز.'
        );
      } else {
        downloadBlob(url, doc.fileName || `${doc.title}.txt`, doc.fileType || 'text/plain;charset=utf-8');
      }
      showToast(`تم تنزيل المرفق "${doc.fileName || doc.title}" بإذن صاحب التطبيق`);
    });
  };

  const globalRecords = useMemo<GlobalArchiveRow[]>(() => {
    const out: GlobalArchiveRow[] = [];
    const pushAll = <T extends BaseRecord>(
      col: ArrayCollectionKey,
      label: string,
      items: T[],
      mapFn: (item: T) => { title: string; village: string; date: string; summary: string }
    ) => {
      items.forEach((item) => {
        const mapped = mapFn(item);
        out.push({
          ...item,
          moduleKey: col,
          moduleLabel: label,
          ...mapped,
        });
      });
    };

    pushAll('villages', 'القرى والمحليات', state.villages, (v) => ({ title: v.name, village: v.name, date: (v.updatedAt || '').slice(0, 10), summary: v.location }));
    pushAll('censusRecords', 'السكان والتعداد', state.censusRecords, (c) => ({ title: c.periodLabel, village: c.village, date: c.censusDate, summary: `السكان: ${c.totalPop} · الأسر: ${c.families}` }));
    pushAll('residents', 'سجل الأسر', state.residents, (r) => ({ title: r.name, village: r.village, date: (r.updatedAt || '').slice(0, 10), summary: `الأفراد: ${r.familyCount}` }));
    pushAll('schools', 'المدارس والتعليم', state.schools, (s) => ({ title: s.name, village: s.village, date: (s.updatedAt || '').slice(0, 10), summary: s.stage }));
    pushAll('teachers', 'المعلمون', state.teachers, (t) => ({ title: t.name, village: t.schoolName, date: (t.updatedAt || '').slice(0, 10), summary: `${t.specialty} · ${t.qualification}` }));
    pushAll('educationPrograms', 'البرامج التعليمية', state.educationPrograms, (p) => ({ title: p.title, village: p.village, date: p.date, summary: `${p.subType} · ${p.status}` }));
    pushAll('mosques', 'المساجد والمراكز', state.mosques, (m) => ({ title: m.name, village: m.village, date: (m.updatedAt || '').slice(0, 10), summary: m.activities }));
    pushAll('facilities', 'المرافق والخدمات', state.facilities, (f) => ({ title: f.name, village: f.village, date: (f.updatedAt || '').slice(0, 10), summary: `${f.category} · ${f.status}` }));
    pushAll('figures', 'الكفاءات والشخصيات', state.figures, (f) => ({ title: f.name, village: f.village, date: (f.updatedAt || '').slice(0, 10), summary: `${f.category} · ${f.specialty}` }));
    pushAll('units', 'المكاتب والوحدات', state.units, (u) => ({ title: u.name, village: u.village, date: (u.updatedAt || '').slice(0, 10), summary: `${u.type} · ${u.status}` }));
    pushAll('projects', 'المشاريع والأشغال', state.projects, (p) => ({ title: p.name, village: p.village, date: p.startDate, summary: `${p.status} (${p.progress}%)` }));
    pushAll('tasks', 'المهام الإدارية', state.tasks, (t) => ({ title: t.title, village: t.village, date: t.dueDate, summary: `${t.status} · ${t.unitName}` }));
    pushAll('dailyActivities', 'الأنشطة اليومية', state.dailyActivities, (a) => ({ title: a.title, village: a.village, date: a.date, summary: a.works }));
    pushAll('courses', 'الدورات والتدريب', state.courses, (c) => ({ title: c.title, village: c.place || 'العزلة عموماً', date: c.date, summary: `${c.field} · ${c.participantsCount} مشارك` }));
    pushAll('councils', 'المجالس والجلسات', state.councils, (c) => ({ title: c.topic, village: c.village, date: c.date, summary: c.sessionType }));
    pushAll('fieldVisits', 'الزيارات والمتابعة', state.fieldVisits, (v) => ({ title: v.purpose, village: v.village, date: v.date, summary: v.targetEntity }));
    pushAll('meetings', 'الاجتماعات والمنتديات', state.meetings, (m) => ({ title: m.title, village: m.place || 'العزلة عموماً', date: m.date, summary: m.agenda }));
    pushAll('reportsAndIssues', 'الطلبات والبلاغات', state.reportsAndIssues, (i) => ({ title: i.subject, village: i.village, date: i.date, summary: `${i.status} · ${i.issueType}` }));
    pushAll('socialAffairs', 'الشؤون الاجتماعية', state.socialAffairs, (s) => ({ title: s.programName, village: s.village, date: s.date, summary: `${s.category} · ${s.status}` }));
    pushAll('safetyIncidents', 'السلامة والطوارئ', state.safetyIncidents, (s) => ({ title: s.description, village: s.village, date: s.date, summary: `${s.severity} · ${s.status}` }));
    pushAll('studies', 'الدراسات والاحتياجات', state.studies, (s) => ({ title: s.title, village: s.village, date: (s.updatedAt || '').slice(0, 10), summary: `${s.sector} · ${s.priority}` }));
    pushAll('catalogItems', 'الكتالوج والحوكمة', state.catalogItems, (c) => ({ title: c.title, village: 'العزلة عموماً', date: (c.updatedAt || '').slice(0, 10), summary: `${c.code} · ${c.category}` }));
    pushAll('archive', 'الوثائق والمرفقات', state.archive, (d) => ({ title: d.title, village: d.linkedTo, date: d.date, summary: d.description }));

    return out.filter((r) => {
      if (deferredModule !== 'all' && r.moduleKey !== deferredModule) return false;
      if (deferredVillage !== 'all' && r.village !== deferredVillage) return false;
      if (deferredStatus === 'archived' && !r.archived) return false;
      if (deferredStatus === 'active' && r.archived) return false;
      return true;
    });
  }, [state, deferredModule, deferredVillage, deferredStatus]);

  if (mode === 'opsLog') {
    return (
      <SectionCard
        title={`سجل العمليات والتحديثات الزمني (${state.operationsLog.length})`}
        subtitle="توثيق زمني لكل إضافة وتعديل وأرشفة واستعادة واستيراد وتصدير ونسخ احتياطي (دون تسجيل أي كلمات مرور أو أسرار)"
        actions={
          <button
            type="button"
            onClick={() =>
              requestOwnerPermission('تصدير سجل العمليات الزمني', () => {
                exportRowsToCsv(
                  ['التاريخ والوقت', 'العملية', 'الوحدة', 'السجل', 'النتيجة', 'التفاصيل'],
                  state.operationsLog.map((o) => [o.timestamp, o.action, o.moduleLabel, o.recordTitle, o.result, o.details || '']),
                  `سجل_العمليات_${today.iso}.csv`
                );
                showToast('تم تصدير سجل العمليات');
              })
            }
            className={btnOutlineClass}
          >
            <Download className="h-4 w-4" />
            <span>تصدير السجل</span>
          </button>
        }
      >
        <PaginatedDataTable
          rows={state.operationsLog}
          searchExtractor={(o) => `${o.action} ${o.moduleLabel} ${o.recordTitle} ${o.details || ''}`}
          exportConfig={{
            title: 'سجل العمليات والتحديثات',
            systemName: state.meta.systemName,
            headers: ['التاريخ والوقت', 'العملية', 'الوحدة', 'السجل', 'النتيجة', 'التفاصيل'],
            mapRow: (o) => [o.timestamp.slice(0, 19).replace('T', ' '), o.action, o.moduleLabel, o.recordTitle, o.result, o.details || ''],
            whatsappNumber: state.meta.whatsappNumber,
            onNotify: showToast,
          }}
          columns={[
            { key: 'time', label: 'التاريخ والوقت', sortValue: (o) => o.timestamp, render: (o) => <span className="font-mono text-xs tabular-nums">{o.timestamp.slice(0, 19).replace('T', ' ')}</span> },
            { key: 'action', label: 'نوع العملية', render: (o) => <strong>{o.action}</strong> },
            { key: 'mod', label: 'الوحدة', render: (o) => o.moduleLabel },
            { key: 'rec', label: 'السجل المرتبط', render: (o) => <div><span>{o.recordTitle}</span>{o.details && <p className="text-xs text-slate-500">{o.details}</p>}</div> },
            { key: 'res', label: 'النتيجة', render: (o) => <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">{o.result}</span> },
          ]}
        />
      </SectionCard>
    );
  }

  const trashItems = state.trashBin || [];

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap gap-2">
        <button type="button" onClick={() => setSubTab('global')} className={subTab === 'global' ? btnTealClass : btnOutlineClass}>
          الأرشيف الشامل الموحد ({globalRecords.length})
        </button>
        <button type="button" onClick={() => setSubTab('docs')} className={subTab === 'docs' ? btnTealClass : btnOutlineClass}>
          الوثائق والمرفقات ({state.archive.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('trash')}
          className={
            subTab === 'trash'
              ? 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white whitespace-nowrap'
              : btnOutlineClass
          }
        >
          <Trash2 className="h-4 w-4" />
          <span>سلة المحذوفات ({trashItems.length})</span>
        </button>
      </div>

      {subTab === 'global' && (
        <SectionCard
          title="الأرشيف الشامل لجميع سجلات النظام"
          subtitle="الأرشفة تحفظ السجل في قاعدة البيانات مع إمكانية البحث السريع والاستعادة؛ والحذف ينقل السجل لسلة المحذوفات بعد تأكيد مرتين"
          actions={
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  if (globalRecords.length === 0) {
                    showToast('لا توجد سجلات في الأرشيف المفلتر للطباعة.');
                    return;
                  }
                  requestOwnerPermission('طباعة الأرشيف الشامل', () => {
                    setPrintPortalActive(true);
                    triggerWindowPrintSafely({
                      bodyClass: 'printing-mortakiz-portal',
                      onCleanup: () => setPrintPortalActive(false),
                      onUnsupported: () => {
                        const rowsHtml = globalRecords
                          .slice(0, 200)
                          .map(
                            (r, idx) =>
                              `<tr><td>${idx + 1}</td><td>${escapeHtml(r.title)}</td><td>${escapeHtml(r.moduleLabel)}</td><td>${escapeHtml(r.village)}</td><td>${escapeHtml(r.date || '-')}</td><td>${r.archived ? 'مؤرشف' : 'نشط'}</td></tr>`
                          )
                          .join('');
                        downloadPrintableHtml(
                          `الأرشيف الشامل الموحد — ${state.meta.uzlah}`,
                          `إجمالي السجلات: ${globalRecords.length}`,
                          `<table><thead><tr><th>#</th><th>السجل</th><th>الوحدة</th><th>النطاق</th><th>التاريخ</th><th>الحالة</th></tr></thead><tbody>${rowsHtml}</tbody></table>`,
                          `أرشيف_مرتكز_${today.iso}.html`
                        );
                      },
                    });
                  });
                }}
                className={btnOutlineClass}
              >
                <Printer className="h-4 w-4" />
                <span>طباعة</span>
              </button>
              {printPortalActive &&
                typeof document !== 'undefined' &&
                createPortal(
                  <div id="mortakiz-print-portal" dir="rtl" className="hidden bg-white p-6 text-right text-slate-900 print:block">
                    <div className="mb-4 border-b-2 border-[#0F2537] pb-3">
                      <p className="text-xs font-bold text-teal-700">{BISMILLAH}</p>
                      <h1 className="text-lg font-bold text-[#0F2537]">الأرشيف الشامل الموحد — {state.meta.uzlah}</h1>
                      <p className="text-xs text-slate-600">{state.meta.systemName} · السجلات المعروضة: {globalRecords.length} · التاريخ: {today.iso}</p>
                    </div>
                    <table className="w-full border-collapse text-right text-xs">
                      <thead>
                        <tr className="bg-[#0F2537] text-white">
                          <th className="border border-slate-300 px-2 py-1.5">#</th>
                          <th className="border border-slate-300 px-2 py-1.5">السجل</th>
                          <th className="border border-slate-300 px-2 py-1.5">الوحدة</th>
                          <th className="border border-slate-300 px-2 py-1.5">القرية / النطاق</th>
                          <th className="border border-slate-300 px-2 py-1.5">التاريخ</th>
                          <th className="border border-slate-300 px-2 py-1.5">الحالة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {globalRecords.slice(0, 250).map((r, idx) => (
                          <tr key={`${r.moduleKey}_${r.id}`}>
                            <td className="border border-slate-300 px-2 py-1.5 font-mono">{idx + 1}</td>
                            <td className="border border-slate-300 px-2 py-1.5">{r.title}</td>
                            <td className="border border-slate-300 px-2 py-1.5">{r.moduleLabel}</td>
                            <td className="border border-slate-300 px-2 py-1.5">{r.village}</td>
                            <td className="border border-slate-300 px-2 py-1.5 font-mono">{r.date || '-'}</td>
                            <td className="border border-slate-300 px-2 py-1.5">{r.archived ? 'مؤرشف' : 'نشط'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>,
                  document.body
                )}
            </div>
          }
        >
          <div className="no-print mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FieldWrapper label="تصفية حسب الوحدة">
              <select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} className={inputClass}>
                <option value="all">جميع الوحدات</option>
                <option value="villages">القرى والمحليات</option>
                <option value="censusRecords">السكان والتعداد</option>
                <option value="residents">سجل الأسر</option>
                <option value="schools">المدارس والتعليم</option>
                <option value="teachers">المعلمون</option>
                <option value="educationPrograms">البرامج التعليمية</option>
                <option value="mosques">المساجد</option>
                <option value="facilities">المرافق والخدمات</option>
                <option value="figures">الشخصيات والكفاءات</option>
                <option value="units">المكاتب والوحدات</option>
                <option value="projects">المشاريع والأشغال</option>
                <option value="tasks">المهام الإدارية</option>
                <option value="dailyActivities">الأنشطة اليومية</option>
                <option value="courses">الدورات والتدريب</option>
                <option value="councils">المجالس والجلسات</option>
                <option value="fieldVisits">الزيارات والمتابعة</option>
                <option value="meetings">الاجتماعات والمنتديات</option>
                <option value="reportsAndIssues">الطلبات والبلاغات</option>
                <option value="socialAffairs">الشؤون الاجتماعية</option>
                <option value="safetyIncidents">السلامة والطوارئ</option>
                <option value="studies">الدراسات والاحتياجات</option>
                <option value="catalogItems">الكتالوج والحوكمة</option>
                <option value="archive">الوثائق والمرفقات</option>
              </select>
            </FieldWrapper>
            <FieldWrapper label="تصفية حسب القرية">
              <select value={villageFilter} onChange={(e) => setVillageFilter(e.target.value)} className={inputClass}>
                <option value="all">جميع القرى</option>
                {state.villages.map((v) => <option key={v.id} value={v.name}>{v.name}</option>)}
              </select>
            </FieldWrapper>
            <FieldWrapper label="حالة الأرشفة">
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | 'archived' | 'active')} className={inputClass}>
                <option value="all">الكل (النشط والمؤرشف)</option>
                <option value="archived">المؤرشف فقط</option>
                <option value="active">النشط فقط</option>
              </select>
            </FieldWrapper>
          </div>

          <PaginatedDataTable
            rows={globalRecords}
            searchExtractor={(r) => `${r.title} ${r.moduleLabel} ${r.village} ${r.summary}`}
            exportConfig={{
              title: 'الأرشيف الشامل الموحد',
              systemName: state.meta.systemName,
              headers: ['السجل', 'الوحدة', 'القرية / النطاق', 'التاريخ', 'الحالة', 'الملخص'],
              mapRow: (r) => [r.title, r.moduleLabel, r.village, r.date || '-', r.archived ? 'مؤرشف' : 'نشط', r.summary],
              whatsappNumber: state.meta.whatsappNumber,
              onNotify: showToast,
            }}
            columns={[
              { key: 'title', label: 'السجل والوحدة', render: (r) => <div><strong>{r.title}</strong><p className="text-xs text-slate-500">{r.moduleLabel} · {r.archived ? 'مؤرشف' : 'نشط'}</p></div> },
              { key: 'village', label: 'القرية / النطاق', render: (r) => r.village },
              { key: 'date', label: 'التاريخ', render: (r) => <span className="font-mono text-xs tabular-nums">{r.date || '-'}</span> },
              {
                key: 'actions',
                label: 'إجراءات',
                render: (r) => (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button type="button" onClick={() => setSelectedRecord(r)} className={btnOutlineClass}>التفاصيل</button>
                    {r.archived ? (
                      <button type="button" onClick={() => onRestoreAny(r.moduleKey, r.moduleLabel, r.id, r.title)} className={btnTealClass}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>استعادة</span>
                      </button>
                    ) : (
                      <button type="button" onClick={() => onArchiveAny(r.moduleKey, r.moduleLabel, r.id, r.title)} className={btnOutlineClass}>
                        أرشفة
                      </button>
                    )}
                    {onMoveToTrash && (
                      <ConfirmDeleteButton
                        label="نقل للسلة"
                        onConfirm={() => onMoveToTrash(r.moduleKey, r.moduleLabel, r.id, r.title)}
                      />
                    )}
                  </div>
                ),
              },
            ]}
          />
        </SectionCard>
      )}

      {subTab === 'docs' && (
        <>
          <SectionCard title="إضافة وثيقة ومرفق للأرشيف" subtitle="حفظ تلقائي للمسودة دون اتصال + تشفير المرفقات وفصلها لتسريع فتح التطبيق (تُفتح عند الطلب فقط)">
            {fileError && <p className="mb-3 rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{fileError}</p>}
            <form onSubmit={handleDocSubmit} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <FieldWrapper label="اسم الوثيقة" required><input required value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} className={inputClass} /></FieldWrapper>
                <FieldWrapper label="التصنيف"><select value={docForm.category} onChange={(e) => setDocForm({ ...docForm, category: e.target.value })} className={inputClass}><option>الوثائق الإدارية</option><option>القرى</option><option>المدارس</option><option>المساجد</option><option>المرافق</option><option>المشاريع</option><option>التقارير</option></select></FieldWrapper>
                <FieldWrapper label="القرية المرتبطة"><select value={docForm.villageId} onChange={(e) => setDocForm({ ...docForm, villageId: e.target.value })} className={inputClass}><option value="">العزلة عموماً</option>{state.villages.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></FieldWrapper>
                <FieldWrapper label="التاريخ"><input type="date" value={docForm.date} onChange={(e) => setDocForm({ ...docForm, date: e.target.value })} className={inputClass} /></FieldWrapper>
                <FieldWrapper label="كلمات البحث"><input value={docForm.keywords} onChange={(e) => setDocForm({ ...docForm, keywords: e.target.value })} className={inputClass} /></FieldWrapper>
                <FieldWrapper label="مستوى السرية والصلاحية"><select value={docForm.confidentiality} onChange={(e) => setDocForm({ ...docForm, confidentiality: e.target.value as ArchiveDocument['confidentiality'] })} className={inputClass}><option value="عام">عام</option><option value="إداري داخلي">إداري داخلي</option><option value="مقيد">مقيد للمسؤول فقط</option></select></FieldWrapper>
                <FieldWrapper label="إرفاق ملف (PDF / صورة / مستند)">
                  <label className={`${btnOutlineClass} cursor-pointer`}>
                    <Upload className="h-4 w-4" />
                    <span>{docForm.fileName || 'اختر ملفاً...'}</span>
                    <input type="file" className="hidden" onChange={handleFileChange} />
                  </label>
                </FieldWrapper>
              </div>
              <FieldWrapper label="وصف الوثيقة"><input value={docForm.description} onChange={(e) => setDocForm({ ...docForm, description: e.target.value })} className={inputClass} /></FieldWrapper>
              <DynamicExtraFieldsList
                values={docForm.extraFields}
                onChange={(next) => setDocForm({ ...docForm, extraFields: next })}
              />
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={btnTealClass}>
                  <FileCheck className="h-4 w-4" />
                  <span>حفظ الوثيقة في الأرشيف</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDocForm((prev) => ({ ...prev, extraFields: [...prev.extraFields, ''] }))}
                  className={btnOutlineClass}
                >
                  <span>+ إضافة حقل</span>
                </button>
              </div>
            </form>
          </SectionCard>

          <SectionCard title="سجل الوثائق والمرفقات (فتح عند الطلب لسرعة الأداء)">
            <PaginatedDataTable
              rows={state.archive}
              searchExtractor={(d) => `${d.title} ${d.category} ${d.linkedTo} ${d.keywords || ''} ${(d.extraFields || []).join(' ')}`}
              exportConfig={{
                title: 'سجل الوثائق والمرفقات',
                systemName: state.meta.systemName,
                headers: ['الوثيقة', 'التصنيف', 'الارتباط', 'التاريخ', 'السرية', 'المرفق'],
                mapRow: (d) => [d.title, d.category, d.linkedTo, d.date, d.confidentiality || 'إداري داخلي', d.fileName || 'بدون مرفق'],
                whatsappNumber: state.meta.whatsappNumber,
                onNotify: showToast,
              }}
              columns={[
                {
                  key: 'title',
                  label: 'الوثيقة',
                  render: (d: ArchiveDocument) => (
                    <div>
                      <strong>{d.title}</strong>
                      <p className="text-xs text-slate-500">{d.category} · {d.confidentiality || 'إداري داخلي'}</p>
                      {d.extraFields && d.extraFields.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">حقول إضافية: {d.extraFields.join(' · ')}</p>
                      )}
                    </div>
                  ),
                },
                { key: 'link', label: 'الارتباط والتاريخ', render: (d: ArchiveDocument) => <div className="text-xs"><p>{d.linkedTo}</p><p className="text-slate-500">{d.date}</p></div> },
                {
                  key: 'file',
                  label: 'المرفق (يُحمّل عند الطلب فقط)',
                  render: (d: ArchiveDocument) =>
                    d.blobId || d.fileData ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {d.fileName || 'مرفق'}
                          {d.fileSize ? ` (${Math.max(1, Math.round(d.fileSize / 1024))} KB)` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOpenOnDemand(d)}
                          className="inline-flex items-center gap-1 rounded-lg border border-teal-600/40 bg-teal-50/70 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-200"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>عرض عند الطلب</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadAttachment(d)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-600"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>تنزيل</span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-500">{d.fileName || 'بدون مرفق'}</span>
                    ),
                },
                {
                  key: 'act',
                  label: 'إجراء',
                  render: (d: ArchiveDocument) => (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {d.archived ? (
                        <button type="button" onClick={() => onRestoreAny('archive', 'الوثائق', d.id, d.title)} className={btnTealClass}>استعادة</button>
                      ) : (
                        <button type="button" onClick={() => onArchiveAny('archive', 'الوثائق', d.id, d.title)} className={btnOutlineClass}>أرشفة</button>
                      )}
                      {onMoveToTrash && (
                        <ConfirmDeleteButton
                          label="نقل للسلة"
                          onConfirm={() => onMoveToTrash('archive', 'الوثائق والمرفقات', d.id, d.title)}
                        />
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </SectionCard>
        </>
      )}

      {subTab === 'trash' && (
        <SectionCard
          title={`سلة المحذوفات الآمنة (${trashItems.length})`}
          subtitle="أي سجل يُحذف من أي قسم يُنقل هنا أولاً بعد تأكيدين، ويمكن استعادته بالكامل أو حذفه نهائياً بإذن صاحب التطبيق"
          actions={
            trashItems.length > 0 && onEmptyTrash ? (
              <ConfirmDeleteButton
                label="إفراغ السلة"
                permanent
                onConfirm={() =>
                  requestOwnerPermission(`إفراغ سلة المحذوفات نهائياً (${trashItems.length} سجل)`, () => {
                    onEmptyTrash();
                  })
                }
              />
            ) : undefined
          }
        >
          {trashItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500 dark:border-slate-700">
              سلة المحذوفات فارغة حالياً — جميع سجلاتك محفوظة في أقسامها.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {trashItems.map((item) => (
                <div key={item.id} className="fast-table-row flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
                  <div>
                    <p className="text-sm font-bold text-[#0F2537] dark:text-white">{item.recordTitle}</p>
                    <p className="mt-0.5 text-slate-500">
                      القسم: {item.moduleLabel} · تاريخ الحذف: <span className="font-mono">{item.deletedAt.slice(0, 16).replace('T', ' ')}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onRestoreFromTrash && (
                      <button
                        type="button"
                        onClick={() => onRestoreFromTrash(item.id)}
                        className={btnTealClass}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>استعادة للسجل الأصلي</span>
                      </button>
                    )}
                    {onPermanentDeleteTrash && (
                      <ConfirmDeleteButton
                        label="حذف نهائي"
                        permanent
                        onConfirm={() =>
                          requestOwnerPermission(`حذف نهائي من سلة المحذوفات: ${item.recordTitle}`, () => {
                            onPermanentDeleteTrash(item.id, item.recordTitle);
                          })
                        }
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {/* Record details modal */}
      <ModalDrawer open={Boolean(selectedRecord)} title="تفاصيل السجل المؤرشف وتاريخه" onClose={() => setSelectedRecord(null)}>
        {selectedRecord && (
          <div className="space-y-4 text-xs">
            <div>
              <h4 className="text-base font-bold text-[#0F2537] dark:text-white">{selectedRecord.title}</h4>
              <p className="text-slate-500">{selectedRecord.moduleLabel} · {selectedRecord.village} · {selectedRecord.archived ? 'مؤرشف' : 'نشط'}</p>
            </div>
            <p className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">{selectedRecord.summary || '-'}</p>
            {selectedRecord.history && selectedRecord.history.length > 0 && (
              <div>
                <h5 className="mb-2 font-bold">السجل التاريخي للتغييرات:</h5>
                <ul className="space-y-1.5 border-r-2 border-slate-200 pr-3 dark:border-slate-700">
                  {selectedRecord.history.map((h, i) => (
                    <li key={i}>
                      <strong>{h.action}</strong> ({h.at.slice(0, 16).replace('T', ' ')}): {h.summary}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {selectedRecord.moduleKey === 'villages' && (
              <button
                type="button"
                onClick={() => {
                  const id = selectedRecord.id;
                  setSelectedRecord(null);
                  onOpenVillage(id);
                }}
                className={btnTealClass}
              >
                فتح بطاقة القرية الكاملة
              </button>
            )}
          </div>
        )}
      </ModalDrawer>

      {/* On-Demand Encrypted Attachment Preview Modal */}
      <ModalDrawer
        open={Boolean(previewDoc)}
        wide
        title={`معاينة المرفق عند الطلب — ${previewDoc?.title || ''}`}
        onClose={() => {
          setPreviewDoc(null);
          setPreviewDataUrl(null);
        }}
      >
        {previewDoc && (
          <div
            className={`space-y-4 text-xs ${blockUnauthorizedCopy && !isOwnerApproved ? 'protected-copy-zone' : ''}`}
            onContextMenu={(e) => {
              if (blockUnauthorizedCopy && !isOwnerApproved) e.preventDefault();
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800">
              <div>
                <p className="font-bold text-[#0F2537] dark:text-white">{previewDoc.fileName || previewDoc.title}</p>
                <p className="text-slate-500">
                  السرية: {previewDoc.confidentiality || 'إداري داخلي'} · التاريخ: {previewDoc.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadAttachment(previewDoc)}
                className={btnTealClass}
              >
                <Download className="h-4 w-4" />
                <span>تنزيل الملف (بإذن صاحب التطبيق)</span>
              </button>
            </div>

            {previewLoading ? (
              <div className="rounded-xl border border-slate-200 py-12 text-center text-slate-500 dark:border-slate-700">
                جاري فك تشفير وتحميل المرفق عند الطلب...
              </div>
            ) : !previewDataUrl ? (
              <div className="rounded-xl border border-slate-200 py-10 text-center text-slate-500 dark:border-slate-700">
                لا تتوفر بيانات قابلة للعرض المباشر.
              </div>
            ) : (previewDoc.fileType?.startsWith('image/') || previewDataUrl.startsWith('data:image/')) &&
              previewDoc.fileType !== 'image/svg+xml' &&
              !previewDataUrl.startsWith('data:image/svg+xml') ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900/5 p-2 text-center dark:border-slate-700">
                <img
                  src={previewDataUrl}
                  alt={previewDoc.title}
                  draggable={false}
                  className="mx-auto max-h-[65vh] rounded-lg object-contain"
                />
              </div>
            ) : previewDoc.fileType === 'application/pdf' || previewDataUrl.startsWith('data:application/pdf') ? (
              <iframe
                title={previewDoc.title}
                referrerPolicy="no-referrer"
                src={previewDataUrl}
                className="h-[65vh] w-full rounded-xl border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <div className="max-h-[60vh] overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs whitespace-pre-wrap dark:border-slate-700 dark:bg-slate-800">
                {previewDataUrl.startsWith('data:')
                  ? 'ملف مستند جاهز للتنزيل بإذن صاحب التطبيق باستخدام الزر أعلاه.'
                  : previewDataUrl}
              </div>
            )}
          </div>
        )}
      </ModalDrawer>
    </div>
  );
};
