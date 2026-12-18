import React, { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Award,
  BookOpen,
  Building2,
  CalendarCheck,
  CheckCircle2,
  CheckSquare,
  Compass,
  Database,
  Delete,
  Download,
  FileBarChart,
  Fingerprint,
  Folder,
  GraduationCap,
  Grid,
  Hammer,
  HandHeart,
  Handshake,
  HeartPulse,
  History,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Loader2,
  Lock,
  Map as MapIcon,
  MapPin,
  Menu,
  Network,
  RefreshCw,
  Ruler,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { btnOutlineClass, btnPrimaryClass, btnTealClass, inputClass } from './components/UIPrimitives';
import { SecurityProvider, useSecurity } from './context/SecurityContext';
import { createInitialState } from './data/initialState';
import { useMortakizStore } from './hooks/useMortakizStore';
import {
  getCorruptedRawBackups,
  getLocalBackups,
  readLightweightPrefs,
  saveAppVersionHistory,
  validateBackupFile,
  writeLightweightPrefs,
} from './storage/vaultStorage';
import { UnitConfig } from './types/mortakiz';
import { daysBetween, getTodayInfo, normalizeArabicSearch, uid } from './utils/dateAndId';
import { downloadBlob, shareOrDownloadBackupFile } from './utils/exporters';
import {
  applyPendingUpdateSafely,
  CURRENT_APP_VERSION,
  getPwaUpdateStatus,
  PwaUpdateStatus,
  subscribePwaUpdateStatus,
} from './utils/pwaUpdateManager';
import { clearAllUnsavedFlags, useUnsavedEditsStatus } from './utils/unsavedChangesTracker';
import { isNativeIos, triggerIosHaptic } from './native/mortakizNativeBridge';

// Lazy-loaded view modules for rapid initial boot on iPhone & low-end mobile devices
const DashboardView = lazy(() => import('./views/DashboardView').then((m) => ({ default: m.DashboardView })));
const UnitsCenterView = lazy(() => import('./views/UnitsCenterView').then((m) => ({ default: m.UnitsCenterView })));
const VillagesView = lazy(() => import('./views/CoreModulesViews').then((m) => ({ default: m.VillagesView })));
const CensusView = lazy(() => import('./views/CoreModulesViews').then((m) => ({ default: m.CensusView })));
const FiguresView = lazy(() => import('./views/CoreModulesViews').then((m) => ({ default: m.FiguresView })));
const SchoolsView = lazy(() => import('./views/CoreModulesViews').then((m) => ({ default: m.SchoolsView })));
const MosquesView = lazy(() => import('./views/CoreModulesViews').then((m) => ({ default: m.MosquesView })));
const FacilitiesView = lazy(() => import('./views/CoreModulesViews').then((m) => ({ default: m.FacilitiesView })));
const OfficesView = lazy(() => import('./views/CoreModulesViews').then((m) => ({ default: m.OfficesView })));
const TasksView = lazy(() => import('./views/CoreModulesViews').then((m) => ({ default: m.TasksView })));
const ProjectsView = lazy(() => import('./views/CoreModulesViews').then((m) => ({ default: m.ProjectsView })));
const DailyAndWhatsappView = lazy(() => import('./views/OperationsViews').then((m) => ({ default: m.DailyAndWhatsappView })));
const CoursesView = lazy(() => import('./views/OperationsViews').then((m) => ({ default: m.CoursesView })));
const CouncilsView = lazy(() => import('./views/OperationsViews').then((m) => ({ default: m.CouncilsView })));
const VisitsView = lazy(() => import('./views/OperationsViews').then((m) => ({ default: m.VisitsView })));
const MeetingsView = lazy(() => import('./views/OperationsViews').then((m) => ({ default: m.MeetingsView })));
const IssuesView = lazy(() => import('./views/OperationsViews').then((m) => ({ default: m.IssuesView })));
const SocialAffairsView = lazy(() => import('./views/OperationsViews').then((m) => ({ default: m.SocialAffairsView })));
const SafetyAndStudiesView = lazy(() => import('./views/OperationsViews').then((m) => ({ default: m.SafetyAndStudiesView })));
const ArchiveAndLogsView = lazy(() => import('./views/ArchiveAndLogsView').then((m) => ({ default: m.ArchiveAndLogsView })));
const MapsView = lazy(() => import('./views/MapsView').then((m) => ({ default: m.MapsView })));
const ReportsAndKPIsView = lazy(() => import('./views/ReportsAndKPIsView').then((m) => ({ default: m.ReportsAndKPIsView })));
const BuilderAndSettingsView = lazy(() => import('./views/BuilderAndSettingsView').then((m) => ({ default: m.BuilderAndSettingsView })));
const CatalogView = lazy(() => import('./views/CustomAndCatalogView').then((m) => ({ default: m.CatalogView })));
const CustomSectionView = lazy(() => import('./views/CustomAndCatalogView').then((m) => ({ default: m.CustomSectionView })));
const VillageDossierModal = lazy(() => import('./views/VillageDossierModal').then((m) => ({ default: m.VillageDossierModal })));

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  Grid,
  MapPin,
  Users,
  Award,
  GraduationCap,
  Building2,
  HeartPulse,
  Network,
  CheckSquare,
  Hammer,
  BookOpen,
  CalendarCheck,
  Landmark,
  Compass,
  Handshake,
  AlertCircle,
  HandHeart,
  ShieldAlert,
  Ruler,
  Archive,
  Map: MapIcon,
  FileBarChart,
  History,
  Sliders,
  Database,
  Folder,
};

const ViewLoadingFallback: React.FC = () => (
  <div className="flex min-h-[220px] items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
    جاري تحميل القسم بسرعة...
  </div>
);

type StoreType = ReturnType<typeof useMortakizStore>;

const AppInner: React.FC<{ store: StoreType }> = ({ store }) => {
  const { state, mode, health, toastMsg, showToast } = store;
  const { isOwnerApproved, blockUnauthorizedCopy, requestOwnerPermission, revokeApproval } = useSecurity();
  const { hasUnsavedEdits, pendingFlushCount } = useUnsavedEditsStatus();

  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [archiveInitialSubTab, setArchiveInitialSubTab] = useState<'global' | 'docs' | 'trash'>('global');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openVillageId, setOpenVillageId] = useState<string | null>(null);
  const [globalQuery, setGlobalQuery] = useState('');
  const deferredGlobalQuery = useDeferredValue(globalQuery);
  const [builderPreselectUnit, setBuilderPreselectUnit] = useState<string>('villages');
  const [pinAttempt, setPinAttempt] = useState('');
  const [pinError, setPinError] = useState('');
  const [usePinKeypad, setUsePinKeypad] = useState<boolean>(() => Boolean(readLightweightPrefs().pinKeypadPreferred));
  const [bioUnlockBusy, setBioUnlockBusy] = useState(false);
  const [setupPass, setSetupPass] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupError, setSetupError] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [pwaStatus, setPwaStatus] = useState<PwaUpdateStatus>(() => getPwaUpdateStatus());
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [pendingNavTarget, setPendingNavTarget] = useState<{
    key: string;
    archiveSub?: 'global' | 'docs' | 'trash';
  } | null>(null);

  const today = getTodayInfo();

  useEffect(() => {
    return subscribePwaUpdateStatus(setPwaStatus);
  }, []);

  // Record running app version in IndexedDB v4 history once ready
  useEffect(() => {
    if (mode !== 'ready' || !state) return;
    saveAppVersionHistory({
      version: CURRENT_APP_VERSION,
      installedAt: new Date().toISOString(),
      note: `تشغيل محلي — ${state.villages.length} قرية`,
    }).catch(() => {});
  }, [mode, state]);

  // Warn browser before closing tab/window if saves are still pending or edits are unsaved
  useEffect(() => {
    const isBusy =
      hasUnsavedEdits || store.saveStatus === 'saving' || store.pendingWritesCount > 0;
    if (!isBusy) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedEdits, store.saveStatus, store.pendingWritesCount]);

  // Apply theme class to document element
  useEffect(() => {
    const theme = state?.meta.theme;
    if (theme === 'dark-emerald') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [state?.meta.theme]);

  // Global copy/cut guard unless explicitly authorized by app owner
  useEffect(() => {
    if (mode !== 'ready' || !blockUnauthorizedCopy || isOwnerApproved) return;
    const handleCopyOrCut = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          Boolean(target.closest('[data-allow-copy="true"]')))
      ) {
        return;
      }
      e.preventDefault();
      showToast('النسخ مقيد — يلزم إذن صاحب التطبيق أولاً');
      requestOwnerPermission('السماح بالنسخ من السجلات (5 دقائق)', () => {
        showToast('تم تفعيل إذن النسخ والتصدير لمدة 5 دقائق');
      });
    };
    document.addEventListener('copy', handleCopyOrCut);
    document.addEventListener('cut', handleCopyOrCut);
    return () => {
      document.removeEventListener('copy', handleCopyOrCut);
      document.removeEventListener('cut', handleCopyOrCut);
    };
  }, [mode, blockUnauthorizedCopy, isOwnerApproved, requestOwnerPermission, showToast]);

  // Global deferred search results across all modules
  const searchResults = useMemo(() => {
    if (!state) return [];
    const q = normalizeArabicSearch(deferredGlobalQuery);
    if (q.length < 2) return [];

    const results: Array<{
      id: string;
      title: string;
      subtitle: string;
      tabKey: string;
      villageId?: string;
    }> = [];

    state.villages
      .filter((v) => !v.archived && normalizeArabicSearch(`${v.name} ${v.code} ${v.location}`).includes(q))
      .forEach((v) =>
        results.push({
          id: `v_${v.id}`,
          title: `قرية ${v.name}`,
          subtitle: `القرى والمحليات · ${v.pop} نسمة`,
          tabKey: 'villages',
          villageId: v.id,
        })
      );

    state.censusRecords
      .filter((c) => !c.archived && normalizeArabicSearch(`${c.periodLabel} ${c.village} ${c.notes}`).includes(q))
      .forEach((c) =>
        results.push({
          id: `cen_${c.id}`,
          title: c.periodLabel,
          subtitle: `السكان والتعداد · ${c.village}`,
          tabKey: 'census',
        })
      );

    state.residents
      .filter((r) => !r.archived && normalizeArabicSearch(`${r.name} ${r.village} ${r.job} ${r.notes}`).includes(q))
      .forEach((r) =>
        results.push({
          id: `res_${r.id}`,
          title: r.name,
          subtitle: `سجل الأسر · ${r.village || 'العزلة'} (${r.familyCount} أفراد)`,
          tabKey: 'census',
        })
      );

    state.schools
      .filter((s) => !s.archived && normalizeArabicSearch(`${s.name} ${s.village} ${s.principal}`).includes(q))
      .forEach((s) =>
        results.push({
          id: `s_${s.id}`,
          title: s.name,
          subtitle: `المدارس · ${s.village}`,
          tabKey: 'schools',
        })
      );

    state.teachers
      .filter((t) => !t.archived && normalizeArabicSearch(`${t.name} ${t.schoolName} ${t.specialty}`).includes(q))
      .forEach((t) =>
        results.push({
          id: `tch_${t.id}`,
          title: t.name,
          subtitle: `المعلمون · ${t.schoolName}`,
          tabKey: 'schools',
        })
      );

    state.educationPrograms
      .filter((p) => !p.archived && normalizeArabicSearch(`${p.title} ${p.subType} ${p.village}`).includes(q))
      .forEach((p) =>
        results.push({
          id: `edp_${p.id}`,
          title: p.title,
          subtitle: `البرامج التعليمية · ${p.village}`,
          tabKey: 'schools',
        })
      );

    state.mosques
      .filter((m) => !m.archived && normalizeArabicSearch(`${m.name} ${m.village} ${m.khatib}`).includes(q))
      .forEach((m) =>
        results.push({
          id: `m_${m.id}`,
          title: m.name,
          subtitle: `المساجد · ${m.village}`,
          tabKey: 'mosques',
        })
      );

    state.facilities
      .filter((f) => !f.archived && normalizeArabicSearch(`${f.name} ${f.category} ${f.village}`).includes(q))
      .forEach((f) =>
        results.push({
          id: `f_${f.id}`,
          title: f.name,
          subtitle: `المرافق · ${f.village}`,
          tabKey: 'facilities',
        })
      );

    state.figures
      .filter((f) => !f.archived && normalizeArabicSearch(`${f.name} ${f.category} ${f.specialty} ${f.village}`).includes(q))
      .forEach((f) =>
        results.push({
          id: `fig_${f.id}`,
          title: f.name,
          subtitle: `الشخصيات والكفاءات · ${f.village}`,
          tabKey: 'figures',
        })
      );

    state.projects
      .filter((p) => !p.archived && normalizeArabicSearch(`${p.name} ${p.type} ${p.village}`).includes(q))
      .forEach((p) =>
        results.push({
          id: `p_${p.id}`,
          title: p.name,
          subtitle: `المشاريع · ${p.village} · ${p.progress}%`,
          tabKey: 'projects',
        })
      );

    state.dailyActivities
      .filter((a) => !a.archived && normalizeArabicSearch(`${a.title} ${a.works} ${a.village}`).includes(q))
      .forEach((a) =>
        results.push({
          id: `a_${a.id}`,
          title: a.title,
          subtitle: `الأنشطة اليومية · ${a.date} · ${a.village}`,
          tabKey: 'daily',
        })
      );

    state.tasks
      .filter((t) => !t.archived && normalizeArabicSearch(`${t.title} ${t.unitName} ${t.village}`).includes(q))
      .forEach((t) =>
        results.push({
          id: `t_${t.id}`,
          title: t.title,
          subtitle: `المهام · ${t.status}`,
          tabKey: 'tasks',
        })
      );

    state.reportsAndIssues
      .filter((i) => !i.archived && normalizeArabicSearch(`${i.subject} ${i.recordNo} ${i.village}`).includes(q))
      .forEach((i) =>
        results.push({
          id: `i_${i.id}`,
          title: `${i.recordNo} — ${i.subject}`,
          subtitle: `الطلبات والبلاغات · ${i.status}`,
          tabKey: 'issues',
        })
      );

    state.socialAffairs
      .filter((s) => !s.archived && normalizeArabicSearch(`${s.programName} ${s.category} ${s.village}`).includes(q))
      .forEach((s) =>
        results.push({
          id: `soc_${s.id}`,
          title: s.programName,
          subtitle: `الشؤون الاجتماعية · ${s.village}`,
          tabKey: 'socialAffairs',
        })
      );

    state.safetyIncidents
      .filter((s) => !s.archived && normalizeArabicSearch(`${s.description} ${s.category} ${s.village}`).includes(q))
      .forEach((s) =>
        results.push({
          id: `saf_${s.id}`,
          title: s.description,
          subtitle: `السلامة والطوارئ · ${s.village}`,
          tabKey: 'safety',
        })
      );

    state.archive
      .filter((d) => !d.archived && normalizeArabicSearch(`${d.title} ${d.linkedTo} ${d.keywords || ''}`).includes(q))
      .forEach((d) =>
        results.push({
          id: `d_${d.id}`,
          title: d.title,
          subtitle: `الأرشيف والوثائق · ${d.date}`,
          tabKey: 'archive',
        })
      );

    state.courses
      .filter((c) => !c.archived && normalizeArabicSearch(`${c.title} ${c.field} ${c.organizer} ${(c.extraFields || []).join(' ')}`).includes(q))
      .forEach((c) =>
        results.push({
          id: `crs_${c.id}`,
          title: c.title,
          subtitle: `الدورات والتدريب · ${c.date}`,
          tabKey: 'courses',
        })
      );

    state.councils
      .filter((c) => !c.archived && normalizeArabicSearch(`${c.topic} ${c.sessionType} ${c.location} ${(c.extraFields || []).join(' ')}`).includes(q))
      .forEach((c) =>
        results.push({
          id: `ccl_${c.id}`,
          title: c.topic,
          subtitle: `المجالس والجلسات · ${c.date}`,
          tabKey: 'councils',
        })
      );

    state.fieldVisits
      .filter((v) => !v.archived && normalizeArabicSearch(`${v.purpose} ${v.targetEntity} ${v.village} ${(v.extraFields || []).join(' ')}`).includes(q))
      .forEach((v) =>
        results.push({
          id: `vis_${v.id}`,
          title: v.purpose,
          subtitle: `الزيارات والمتابعة · ${v.village}`,
          tabKey: 'visits',
        })
      );

    state.meetings
      .filter((m) => !m.archived && normalizeArabicSearch(`${m.title} ${m.agenda} ${m.decisions} ${(m.extraFields || []).join(' ')}`).includes(q))
      .forEach((m) =>
        results.push({
          id: `mtg_${m.id}`,
          title: m.title,
          subtitle: `الاجتماعات والمنتديات · ${m.date}`,
          tabKey: 'meetings',
        })
      );

    state.studies
      .filter((s) => !s.archived && normalizeArabicSearch(`${s.title} ${s.sector} ${s.village} ${(s.extraFields || []).join(' ')}`).includes(q))
      .forEach((s) =>
        results.push({
          id: `std_${s.id}`,
          title: s.title,
          subtitle: `الدراسات والاحتياجات · ${s.village}`,
          tabKey: 'studies',
        })
      );

    state.catalogItems
      .filter((c) => !c.archived && normalizeArabicSearch(`${c.code} ${c.title} ${c.spec} ${(c.extraFields || []).join(' ')}`).includes(q))
      .forEach((c) =>
        results.push({
          id: `cat_${c.id}`,
          title: `${c.code} — ${c.title}`,
          subtitle: `الكتالوج والحوكمة · ${c.category}`,
          tabKey: 'catalog',
        })
      );

    state.customSections.forEach((cs) => {
      (cs.records || [])
        .filter((r) => !r.archived && normalizeArabicSearch(`${r.title} ${r.village} ${r.details} ${(r.extraFields || []).join(' ')}`).includes(q))
        .forEach((r) =>
          results.push({
            id: `cs_${cs.id}_${r.id}`,
            title: r.title,
            subtitle: `${cs.name} · ${r.village || 'العزلة عموماً'}`,
            tabKey: `cs_${cs.id}`,
          })
        );
    });

    (state.structuredReports || [])
      .filter((r) => !r.archived && normalizeArabicSearch(`${r.reportDate} ${r.reportType} ${r.villageName} ${r.reporterName} ${r.linkedSummary} ${r.summaryNotes}`).includes(q))
      .forEach((r) =>
        results.push({
          id: `srep_${r.id}`,
          title: `تقرير ${r.reportType} (${r.reportDate})`,
          subtitle: `التقارير الذكية · ${r.villageName} · ${r.reporterName}`,
          tabKey: 'reports',
        })
      );

    return results.slice(0, 18);
  }, [deferredGlobalQuery, state]);

  // ------------------------------------------------------------------
  // 1. Corrupted Storage Recovery Mode
  // ------------------------------------------------------------------
  if (mode === 'corrupted') {
    const rawCorrupt = getCorruptedRawBackups();
    const localBaks = getLocalBackups().filter((b) => Boolean(b.snapshot));

    return (
      <div className="min-h-[100dvh] bg-slate-100 p-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] text-right sm:p-8 dark:bg-slate-950">
        <div className="mx-auto max-w-2xl rounded-2xl border border-red-300 bg-white p-5 shadow-lg sm:p-6 dark:border-red-900 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-1 h-7 w-7 shrink-0 text-red-600" />
            <div>
              <h1 className="text-lg font-bold text-red-700 dark:text-red-400">
                حماية البيانات: تم إيقاف الحفظ التلقائي مؤقتاً
              </h1>
              <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {health.lastError}
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4 border-t border-slate-200 pt-4 dark:border-slate-700">
            {rawCorrupt.length > 0 && (
              <div>
                <h2 className="text-sm font-bold text-[#0F2537] dark:text-white">
                  1. تنزيل النسخة الخام المحتجزة (لم يتم مسحها)
                </h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  {rawCorrupt.map((c, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => downloadBlob(c.raw, `corrupt_${c.key}.json`, 'text/plain;charset=utf-8')}
                      className={btnOutlineClass}
                    >
                      <Download className="h-4 w-4" />
                      <span>تنزيل {c.key}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {localBaks.length > 0 && (
              <div>
                <h2 className="text-sm font-bold text-[#0F2537] dark:text-white">
                  2. الاستعادة من آخر نسخة أمان محلية سليمة
                </h2>
                <div className="mt-2 space-y-2">
                  {localBaks.slice(0, 4).map((b) => (
                    <div key={b.id} className="flex items-center justify-between rounded-xl border p-3 text-xs">
                      <span>
                        {b.reason} ({b.createdAt}) · {b.totalRecords} سجل
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (b.snapshot) store.recoverFromCorruption(b.snapshot);
                        }}
                        className={btnTealClass}
                      >
                        استعادة الآن
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <h2 className="text-sm font-bold text-[#0F2537] dark:text-white">
                3. استيراد ملف نسخة احتياطية JSON سليم
              </h2>
              <label className={`${btnPrimaryClass} mt-2 cursor-pointer`}>
                <Upload className="h-4 w-4" />
                <span>اختيار ملف JSON للاستعادة</span>
                <input
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    setRecoveryError('');
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = async () => {
                      const check = await validateBackupFile(String(reader.result || ''));
                      if (!check.valid || !check.snapshot) {
                        setRecoveryError(check.error || 'الملف غير صالح للاستعادة');
                        return;
                      }
                      store.recoverFromCorruption(check.snapshot.state);
                    };
                    reader.readAsText(f);
                  }}
                />
              </label>
              {recoveryError && <p className="mt-2 text-xs font-semibold text-red-600">{recoveryError}</p>}
            </div>

            <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
              <button
                type="button"
                onClick={() => store.recoverFromCorruption(createInitialState())}
                className={btnOutlineClass}
              >
                بدء قاعدة بيانات جديدة نظيفة (تبقى النسخة الخام المحتجزة محفوظة)
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 1b. IndexedDB Boot Reconciliation Guard (prevents setup flash)
  // ------------------------------------------------------------------
  if (store.bootChecking) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#0F2537] p-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-white p-6 text-center shadow-2xl dark:bg-slate-900">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-teal-600" />
          <p className="mt-3 text-sm font-bold text-[#0F2537] dark:text-white">
            جاري فحص قاعدة البيانات المحلية...
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {isNativeIos()
              ? 'يتم التحقق من SQLite و Apple Keychain داخل مساحة التطبيق الخاصة'
              : 'يتم التحقق من IndexedDB والخزنة المشفرة قبل الفتح'}
          </p>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 2. Mandatory First-Run Owner Password Setup (Preserves all old data)
  // ------------------------------------------------------------------
  if (mode === 'setup') {
    const existingVillagesCount = state?.villages.length ?? 14;
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#0F2537] p-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSetupError('');
            if (setupPass.trim().length < 6) {
              setSetupError('يرجى اختيار كلمة مرور قوية من 6 أحرف/أرقام على الأقل.');
              return;
            }
            if (setupPass.trim() !== setupConfirm.trim()) {
              setSetupError('كلمتا المرور غير متطابقتين.');
              return;
            }
            setSetupBusy(true);
            const res = await store.setupInitialPassword(setupPass);
            setSetupBusy(false);
            if (!res.ok) {
              setSetupError(res.error || 'تعذر إعداد الحماية المشفرة');
            } else {
              setSetupPass('');
              setSetupConfirm('');
            }
          }}
          className="w-full max-w-md rounded-2xl border border-slate-700 bg-white p-6 text-right shadow-2xl dark:bg-slate-900"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-base font-bold text-[#0F2537] dark:text-white">
                تفعيل حماية وتشفير نظام مرتكز
              </h1>
              <p className="text-xs text-slate-500">
                حماية إلزامية بكلمة مرور صاحب التطبيق (PBKDF2 + AES-GCM 256-bit)
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs leading-relaxed text-teal-950 dark:border-teal-800 dark:bg-teal-950/30 dark:text-teal-200">
            جميع بياناتك وسجلاتك السابقة ({existingVillagesCount} قرية وكافة الوحدات والأرشيف) محفوظة كاملة ولن يُحذف أي سجل؛ سيتم تشفيرها فور تعيين كلمة المرور.
          </div>

          <div className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                كلمة مرور صاحب التطبيق (6 خانات فأكثر)
              </label>
              <input
                type="password"
                required
                autoFocus
                minLength={6}
                value={setupPass}
                onChange={(e) => setSetupPass(e.target.value)}
                placeholder="أدخل كلمة مرور قوية..."
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                تأكيد كلمة المرور
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={setupConfirm}
                onChange={(e) => setSetupConfirm(e.target.value)}
                placeholder="أعد إدخال كلمة المرور..."
                className={inputClass}
              />
            </div>
            {setupError && <p className="text-xs font-semibold text-red-600">{setupError}</p>}
          </div>

          <button type="submit" disabled={setupBusy} className={`${btnTealClass} mt-5 w-full`}>
            <KeyRound className="h-4 w-4" />
            <span>{setupBusy ? 'جاري التشفير والحفظ...' : 'حفظ كلمة المرور وتشفير البيانات والدخول'}</span>
          </button>
        </form>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 3. Encrypted Vault Lock Screen (Password + PIN Keypad + Biometric)
  // ------------------------------------------------------------------
  if (mode === 'locked' || !state) {
    const toggleKeypadMode = () => {
      const next = !usePinKeypad;
      setUsePinKeypad(next);
      writeLightweightPrefs({ pinKeypadPreferred: next });
    };

    const handleBiometricLogin = async () => {
      setPinError('');
      setBioUnlockBusy(true);
      try {
        const res = await store.unlockWithBiometric();
        if (!res.ok) {
          setPinError(res.error || 'تعذر التحقق بالبصمة الحيوية');
        } else {
          setPinAttempt('');
        }
      } finally {
        setBioUnlockBusy(false);
      }
    };

    const submitUnlockAttempt = async (attemptValue: string) => {
      setPinError('');
      const res = await store.unlockVault(attemptValue);
      if (!res.ok) {
        setPinError(res.error || 'كلمة المرور غير صحيحة');
      } else {
        setPinAttempt('');
      }
    };

    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#0F2537] p-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await submitUnlockAttempt(pinAttempt);
          }}
          className="w-full max-w-md rounded-2xl border border-slate-700 bg-white p-6 text-right shadow-2xl dark:bg-slate-900"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0F2537] text-amber-400">
                <Lock className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-base font-bold text-[#0F2537] dark:text-white">
                  نظام مرتكز – الخزنة المشفرة
                </h1>
                <p className="text-xs text-slate-500">
                  {isNativeIos()
                    ? 'بياناتك معزولة داخل SQLite و Keychain على جهازك'
                    : 'بياناتك محلية بالكامل على جهازك'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={toggleKeypadMode}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {usePinKeypad ? 'لوحة حروف' : 'لوحة أرقام PIN'}
            </button>
          </div>

          {store.biometricStatus.enrolled && (
            <div className="mt-4">
              <button
                type="button"
                disabled={bioUnlockBusy}
                onClick={handleBiometricLogin}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-teal-500 bg-teal-50 px-4 py-2.5 text-xs font-bold text-teal-900 transition hover:bg-teal-100 dark:border-teal-700 dark:bg-teal-950/50 dark:text-teal-200"
              >
                <Fingerprint className="h-5 w-5 text-teal-600" />
                <span>{bioUnlockBusy ? 'جاري التحقق الحيوي...' : 'فتح ببصمة الوجه / الإصبع (Face ID / Touch ID)'}</span>
              </button>
            </div>
          )}

          {!usePinKeypad ? (
            <div className="mt-4">
              <input
                type="password"
                required
                autoFocus
                value={pinAttempt}
                onChange={(e) => setPinAttempt(e.target.value)}
                placeholder="كلمة مرور أو رمز PIN الخزنة..."
                className={inputClass}
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-700 dark:bg-slate-800">
                {pinAttempt.length === 0 ? (
                  <span className="text-xs text-slate-400">أدخل رمز PIN الرقمي...</span>
                ) : (
                  Array.from({ length: Math.min(12, pinAttempt.length) }).map((_, i) => (
                    <span key={i} className="h-3 w-3 rounded-full bg-teal-600" />
                  ))
                )}
              </div>
              <div className="grid grid-cols-3 gap-2" dir="ltr">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => setPinAttempt((p) => (p.length < 16 ? p + digit : p))}
                    className="min-h-[48px] rounded-xl border border-slate-200 bg-slate-50 font-mono text-lg font-bold text-[#0F2537] active:bg-teal-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPinAttempt('')}
                  className="min-h-[48px] rounded-xl border border-slate-200 bg-slate-100 text-xs font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  مسح
                </button>
                <button
                  type="button"
                  onClick={() => setPinAttempt((p) => (p.length < 16 ? `${p}0` : p))}
                  className="min-h-[48px] rounded-xl border border-slate-200 bg-slate-50 font-mono text-lg font-bold text-[#0F2537] active:bg-teal-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => setPinAttempt((p) => p.slice(0, -1))}
                  className="flex min-h-[48px] items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  aria-label="حذف رقم"
                >
                  <Delete className="h-5 w-5" />
                </button>
              </div>
            </div>
          )}

          {pinError && <p className="mt-2.5 text-xs font-semibold text-red-600">{pinError}</p>}

          <button type="submit" disabled={!pinAttempt.trim()} className={`${btnTealClass} mt-4 w-full`}>
            فتح النظام وفك التشفير
          </button>
        </form>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 4. Ready State Navigation & Shell
  // ------------------------------------------------------------------
  const isRoyalGreen = state.meta.theme === 'royal-green';
  const brandBg = isRoyalGreen ? 'bg-[#0B3B2E]' : 'bg-[#0F2537]';
  const trashCount = state.trashBin?.length || 0;

  const visibleNavUnits = [...state.unitConfigs]
    .sort((a, b) => a.order - b.order)
    .filter((u) => u.visible);

  const commitNavigateNow = (key: string, archiveSub?: 'global' | 'docs' | 'trash') => {
    clearAllUnsavedFlags();
    triggerIosHaptic('light');
    if (key === 'archive') {
      setArchiveInitialSubTab(archiveSub || 'global');
    }
    setActiveTab(key);
    setMobileMenuOpen(false);
    setGlobalQuery('');
    setPendingNavTarget(null);
  };

  const navigateTo = (key: string, archiveSub?: 'global' | 'docs' | 'trash') => {
    if (hasUnsavedEdits && activeTab !== key) {
      setMobileMenuOpen(false);
      setPendingNavTarget({ key, archiveSub });
      return;
    }
    commitNavigateNow(key, archiveSub);
  };

  const handleQuickFullBackupExport = () => {
    requestOwnerPermission('تصدير ومشاركة نسخة احتياطية كاملة مشفرة المرفقات', async () => {
      const snap = await store.exportFullBackupPayload();
      if (!snap) {
        showToast('تعذر تجهيز النسخة الاحتياطية الكاملة');
        return;
      }
      const filename = `mortakiz_full_backup_${today.iso}.json`;
      const outcome = await shareOrDownloadBackupFile(
        JSON.stringify(snap, null, 2),
        filename,
        'نسخة احتياطية كاملة - نظام مرتكز',
        `نسخة احتياطية موثقة لنظام مرتكز بتاريخ ${today.iso}`
      );
      if (outcome.method === 'cancelled') return;
      store.markBackupExported();
      store.commitState((prev) => prev, {
        action: 'تصدير',
        moduleKey: 'dataCenter',
        moduleLabel: 'النسخ الاحتياطي الكامل',
        recordId: 'full_backup',
        recordTitle: filename,
        result: 'نجاح',
      });
      showToast(
        outcome.method === 'share'
          ? 'تم فتح نافذة الحفظ والمشاركة (احفظها في تطبيق الملفات للنسخ الدائم)'
          : 'تم تصدير النسخة الاحتياطية الكاملة (شاملة جميع السجلات والمرفقات)'
      );
    });
  };

  // Smart non-intrusive backup reminder logic
  const shouldShowBackupReminder = (() => {
    const changes = state.meta.changesSinceLastBackup || 0;
    const lastExp = state.meta.lastBackupExportedAt;
    const daysSinceExp = lastExp ? daysBetween(lastExp.slice(0, 10), today.iso) : 99;
    const dismissedAt = state.meta.backupReminderDismissedAt;
    const hoursSinceDismissed = dismissedAt
      ? (Date.now() - new Date(dismissedAt).getTime()) / (1000 * 60 * 60)
      : 999;
    if (hoursSinceDismissed < 24) return false;
    return changes >= 5 || (Boolean(lastExp) && daysSinceExp >= 3);
  })();

  const handleOpenFieldsForUnit = (unitKey: string) => {
    setBuilderPreselectUnit(unitKey);
    navigateTo('builder');
  };

  const handleCreateCustomSection = (name: string, desc: string, icon: string, extraFields?: string[]) => {
    const newSec = {
      id: uid('cs'),
      name,
      desc,
      icon,
      order: state.customSections.length + 1,
      visible: true,
      extraFields: extraFields && extraFields.length > 0 ? extraFields : [],
      records: [],
    };
    store.commitState(
      (prev) => ({
        ...prev,
        customSections: [...prev.customSections, newSec],
      }),
      {
        action: 'إضافة',
        moduleKey: 'customSections',
        moduleLabel: 'منشئ الوحدات',
        recordId: newSec.id,
        recordTitle: name,
        result: 'نجاح',
      }
    );
    showToast(`تم إنشاء وحدة "${name}" وفتحها`);
    navigateTo(`cs_${newSec.id}`);
  };

  const handleUpdateUnitConfigs = (configs: UnitConfig[]) => {
    store.commitState((prev) => ({ ...prev, unitConfigs: configs }));
  };

  const activeNavTitle = (() => {
    if (activeTab === 'catalog') return 'الكتالوج والحوكمة المؤسسية';
    if (activeTab.startsWith('cs_')) {
      const id = activeTab.slice(3);
      return state.customSections.find((c) => c.id === id)?.name || 'وحدة مخصصة';
    }
    const found = state.unitConfigs.find((u) => u.key === activeTab);
    return (found && (state.meta.tabLabels[found.key] || found.label)) || state.meta.systemName;
  })();

  const renderNavItems = () => (
    <div className="space-y-1">
      {visibleNavUnits.map((u) => {
        const Icon = ICON_MAP[u.icon] || Folder;
        const active = activeTab === u.key;
        const label = state.meta.tabLabels[u.key] || u.label;
        return (
          <button
            key={u.key}
            type="button"
            onClick={() => navigateTo(u.key)}
            className={`flex min-h-[42px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-right text-xs font-semibold transition-colors ${
              active
                ? 'bg-teal-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        );
      })}

      {/* Trash Bin direct link */}
      <button
        type="button"
        onClick={() => navigateTo('archive', 'trash')}
        className={`flex min-h-[42px] w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-right text-xs font-semibold transition-colors ${
          activeTab === 'archive' && archiveInitialSubTab === 'trash'
            ? 'bg-red-700 text-white'
            : 'text-amber-200 hover:bg-white/10'
        }`}
      >
        <span className="flex items-center gap-2.5 truncate">
          <Trash2 className="h-4 w-4 shrink-0" />
          <span>سلة المحذوفات</span>
        </span>
        {trashCount > 0 && (
          <span className="rounded-md bg-white/20 px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
            {trashCount}
          </span>
        )}
      </button>

      {/* Legacy Catalog link preserved */}
      <button
        type="button"
        onClick={() => navigateTo('catalog')}
        className={`flex min-h-[42px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-right text-xs font-semibold transition-colors ${
          activeTab === 'catalog' ? 'bg-teal-600 text-white' : 'text-slate-200 hover:bg-white/10'
        }`}
      >
        <BookOpen className="h-4 w-4 shrink-0" />
        <span className="truncate">الكتالوج والحوكمة</span>
      </button>

      {/* Dynamic Custom Sections */}
      {state.customSections
        .filter((cs) => cs.visible ?? true)
        .map((cs) => {
          const key = `cs_${cs.id}`;
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => navigateTo(key)}
              className={`flex min-h-[42px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-right text-xs font-semibold transition-colors ${
                active ? 'bg-teal-600 text-white' : 'text-amber-200 hover:bg-white/10'
              }`}
            >
              <Folder className="h-4 w-4 shrink-0" />
              <span className="truncate">{cs.name}</span>
            </button>
          );
        })}
    </div>
  );

  const renderMainContent = () => {
    if (activeTab === 'dashboard') {
      return (
        <DashboardView
          state={state}
          onNavigate={navigateTo}
          onOpenVillage={(vid) => setOpenVillageId(vid)}
          onQuickAction={(action) => {
            const map: Record<string, string> = {
              village: 'villages',
              school: 'schools',
              figure: 'figures',
              activity: 'daily',
              project: 'projects',
              report: 'reports',
            };
            navigateTo(map[action] || 'dashboard');
          }}
        />
      );
    }

    if (activeTab === 'unitsCenter') {
      return (
        <UnitsCenterView
          state={state}
          onOpenUnit={navigateTo}
          onOpenFieldsForUnit={handleOpenFieldsForUnit}
          onCreateCustomSection={handleCreateCustomSection}
          onUpdateUnitConfigs={handleUpdateUnitConfigs}
        />
      );
    }

    const coreSharedProps = {
      state,
      onAdd: store.addRecord,
      onUpdate: store.updateRecord,
      onArchive: store.archiveRecord,
      onDelete: store.deleteRecord,
      onOpenVillage: (vid: string) => setOpenVillageId(vid),
      showToast,
    };

    if (activeTab === 'villages') return <VillagesView {...coreSharedProps} />;
    if (activeTab === 'census') return <CensusView {...coreSharedProps} />;
    if (activeTab === 'figures') return <FiguresView {...coreSharedProps} />;
    if (activeTab === 'schools') return <SchoolsView {...coreSharedProps} />;
    if (activeTab === 'mosques') return <MosquesView {...coreSharedProps} />;
    if (activeTab === 'facilities') return <FacilitiesView {...coreSharedProps} />;

    if (activeTab === 'offices') {
      return (
        <OfficesView
          {...coreSharedProps}
          onSaveCentral={(patch) => {
            store.commitState(
              (prev) => ({
                ...prev,
                meta: patch.uzlahName ? { ...prev.meta, uzlah: patch.uzlahName } : prev.meta,
                central: { ...prev.central, ...patch },
              }),
              {
                action: 'تعديل',
                moduleKey: 'central',
                moduleLabel: 'الإدارة المركزية',
                recordId: 'central',
                recordTitle: 'بيانات الإدارة المركزية',
                result: 'نجاح',
              }
            );
            showToast('تم حفظ بيانات الإدارة المركزية');
          }}
          onAddOrgItem={(kind, item) => {
            const titleVal = typeof item.title === 'string' ? item.title : typeof item.name === 'string' ? item.name : typeof item.role === 'string' ? item.role : 'بند هيكلي';
            store.commitState(
              (prev) => ({
                ...prev,
                central: {
                  ...prev.central,
                  [kind]: [{ id: uid(kind.slice(0, 3)), ...item }, ...prev.central[kind]],
                },
              }),
              {
                action: 'إضافة',
                moduleKey: 'central',
                moduleLabel: 'الهيكل واللجان',
                recordId: kind,
                recordTitle: titleVal,
                result: 'نجاح',
              }
            );
            showToast('تمت الإضافة بنجاح');
          }}
          onDeleteOrgItem={(kind, id) => {
            store.moveOrgItemToTrash(kind, id);
          }}
        />
      );
    }

    if (activeTab === 'tasks') return <TasksView {...coreSharedProps} />;
    if (activeTab === 'projects') return <ProjectsView {...coreSharedProps} />;

    const opsSharedProps = {
      state,
      onAdd: store.addRecord,
      onUpdate: store.updateRecord,
      onArchive: store.archiveRecord,
      onDelete: store.deleteRecord,
      onOpenVillage: (vid: string) => setOpenVillageId(vid),
      showToast,
    };

    if (activeTab === 'daily') {
      return (
        <DailyAndWhatsappView
          {...opsSharedProps}
          onAddDailyWithRoute={store.addDailyActivityWithAutoRoute}
        />
      );
    }
    if (activeTab === 'courses') return <CoursesView {...opsSharedProps} />;
    if (activeTab === 'councils') return <CouncilsView {...opsSharedProps} />;
    if (activeTab === 'visits') return <VisitsView {...opsSharedProps} />;
    if (activeTab === 'meetings') return <MeetingsView {...opsSharedProps} />;
    if (activeTab === 'issues') return <IssuesView {...opsSharedProps} />;
    if (activeTab === 'socialAffairs') return <SocialAffairsView {...opsSharedProps} />;
    if (activeTab === 'safety') {
      return <SafetyAndStudiesView {...opsSharedProps} mode="safety" onAddSafety={store.addSafetyIncident} />;
    }
    if (activeTab === 'studies') {
      return <SafetyAndStudiesView {...opsSharedProps} mode="studies" onAddSafety={store.addSafetyIncident} />;
    }

    if (activeTab === 'archive' || activeTab === 'opsLog') {
      return (
        <ArchiveAndLogsView
          state={state}
          mode={activeTab === 'opsLog' ? 'opsLog' : 'archive'}
          initialSubTab={archiveInitialSubTab}
          onAddDoc={(doc, title) => store.addRecord('archive', 'الأرشيف والوثائق', doc, title)}
          onRestoreAny={(col, label, id, title) => store.archiveRecord(col, label, id, false, title)}
          onArchiveAny={(col, label, id, title) => store.archiveRecord(col, label, id, true, title)}
          onMoveToTrash={(col, label, id, title) => store.deleteRecord(col, label, id, title)}
          onRestoreFromTrash={store.restoreFromTrash}
          onPermanentDeleteTrash={store.permanentlyDeleteFromTrash}
          onEmptyTrash={store.emptyTrash}
          onOpenVillage={(vid) => setOpenVillageId(vid)}
          showToast={showToast}
        />
      );
    }

    if (activeTab === 'maps') {
      return (
        <MapsView
          state={state}
          onUpdateVillageCoords={(vid, coords, extraFields) => {
            const v = state.villages.find((x) => x.id === vid);
            if (!v) return;
            store.updateRecord(
              'villages',
              'الخرائط والإحداثيات',
              vid,
              extraFields !== undefined ? { coords, extraFields } : { coords },
              v.name
            );
          }}
          onOpenVillage={(vid) => setOpenVillageId(vid)}
          showToast={showToast}
        />
      );
    }

    if (activeTab === 'reports') {
      return (
        <ReportsAndKPIsView
          state={state}
          showToast={showToast}
          onSaveStructuredReport={store.saveStructuredReport}
          onUpdateStructuredReport={store.updateStructuredReport}
          onUpdateReportMemory={store.updateReportMemory}
          onOpenVillage={(vid) => setOpenVillageId(vid)}
          onArchiveStructured={(id, archived, title) =>
            store.archiveRecord('structuredReports', 'التقارير الذكية', id, archived, title)
          }
          onDeleteStructured={(id, title) =>
            store.deleteRecord('structuredReports', 'التقارير الذكية', id, title)
          }
          onLogExport={(label) => {
            store.commitState((prev) => prev, {
              action: 'تصدير',
              moduleKey: 'reports',
              moduleLabel: 'التقارير ومؤشرات الأداء',
              recordId: 'rep_exp',
              recordTitle: label,
              result: 'نجاح',
            });
          }}
        />
      );
    }

    if (activeTab === 'catalog') {
      return (
        <CatalogView
          state={state}
          onAdd={store.addRecord}
          onUpdate={store.updateRecord}
          onArchive={store.archiveRecord}
          onDelete={store.deleteRecord}
          showToast={showToast}
        />
      );
    }

    if (activeTab === 'builder' || activeTab === 'dataCenter') {
      return (
        <BuilderAndSettingsView
          state={state}
          health={health}
          initialSubTab={activeTab === 'dataCenter' ? 'backup' : 'builder'}
          preselectedUnitKey={builderPreselectUnit}
          onCommitState={(updater, logTitle) =>
            store.commitState(
              updater,
              logTitle
                ? {
                    action: 'تعديل',
                    moduleKey: activeTab,
                    moduleLabel: 'مركز البيانات والتخصيص',
                    recordId: 'sys',
                    recordTitle: logTitle,
                    result: 'نجاح',
                  }
                : undefined
            )
          }
          onChangeOwnerPin={store.changeOwnerPin}
          onVerifyPassword={store.verifyStoredPassword}
          onDisablePin={store.disableEncryptionLock}
          onLockVault={store.lockVault}
          onExportFullBackup={store.exportFullBackupPayload}
          onCreateEncryptedBackup={store.createEncryptedLocalBackup}
          onMoveCustomFieldToTrash={store.moveCustomFieldToTrash}
          onOpenVillage={(vid) => setOpenVillageId(vid)}
          onOpenUnit={navigateTo}
          onRefreshHealth={store.refreshHealth}
          onRequestPersistentStorage={store.requestPersistentStorageNow}
          onMarkBackupExported={store.markBackupExported}
          onMarkZipBackupExported={store.markZipBackupExported}
          biometricStatus={store.biometricStatus}
          onEnrollBiometric={store.enrollBiometric}
          onDisableBiometric={store.disableBiometric}
          saveStatus={store.saveStatus}
          hasUnsavedEdits={hasUnsavedEdits}
          showToast={showToast}
        />
      );
    }

    if (activeTab.startsWith('cs_')) {
      const secId = activeTab.slice(3);
      const section = state.customSections.find((s) => s.id === secId);
      if (section) {
        return (
          <CustomSectionView
            section={section}
            state={state}
            onUpdateSections={(nextSections) =>
              store.commitState((prev) => ({ ...prev, customSections: nextSections }), {
                action: 'تعديل',
                moduleKey: activeTab,
                moduleLabel: section.name,
                recordId: section.id,
                recordTitle: `تحديث سجلات ${section.name}`,
                result: 'نجاح',
              })
            }
            onMoveRecordToTrash={store.moveCustomSectionRecordToTrash}
            onOpenVillage={(vid) => setOpenVillageId(vid)}
            showToast={showToast}
          />
        );
      }
    }

    return null;
  };

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F4F7F9] text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="flex min-h-[100dvh] w-full max-w-full">
        {/* Desktop Right Sidebar */}
        <aside className={`no-print sticky top-0 hidden h-[100dvh] w-64 shrink-0 flex-col border-l border-slate-800 ${brandBg} text-white lg:flex`}>
          <div className="border-b border-white/10 p-4">
            <div className="flex items-center gap-2.5">
              <img src="/icon.svg" alt="شعار نظام مرتكز" className="h-9 w-9 rounded-lg" />
              <div>
                <h2 className="text-sm font-bold leading-tight text-white">نظام مرتكز</h2>
                <p className="text-[11px] text-amber-300">{state.meta.uzlah}</p>
              </div>
            </div>
          </div>
          <nav className="flex-1 overflow-y-auto p-3">{renderNavItems()}</nav>
          <div className="border-t border-white/10 p-3 text-[11px] text-slate-300">
            <p className="font-semibold">{state.meta.district} · {state.meta.governorate}</p>
            <p className="mt-0.5 text-slate-400">
              {isNativeIos()
                ? `🔒 SQLite + Apple Keychain (${state.meta.autoLockMinutes ?? 5} د)`
                : `🔒 IndexedDB + خزنة مشفرة (${state.meta.autoLockMinutes ?? 5} د)`}
            </p>
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div
            className="no-print fixed inset-0 z-50 flex bg-slate-950/60 backdrop-blur-xs lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <aside
              className={`flex h-[100dvh] max-h-[100dvh] w-72 max-w-[85vw] flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] ${brandBg} text-white shadow-2xl`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-white/10 p-4">
                <div className="flex items-center gap-2.5">
                  <img src="/icon.svg" alt="شعار مرتكز" className="h-8 w-8 rounded-lg" />
                  <div>
                    <h2 className="text-sm font-bold">نظام مرتكز</h2>
                    <p className="text-[11px] text-amber-300">{state.meta.uzlah}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-white hover:bg-white/10"
                  aria-label="إغلاق القائمة"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto p-3">{renderNavItems()}</nav>
            </aside>
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex min-w-0 max-w-full flex-1 flex-col">
          {/* Top Bar */}
          <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 px-3 pt-[calc(0.625rem+env(safe-area-inset-top))] pb-2.5 backdrop-blur-xs sm:px-6 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden dark:border-slate-700 dark:text-slate-200"
                  aria-label="فتح القائمة"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <div className="min-w-0">
                  <h1 className="truncate text-sm font-bold text-[#0F2537] sm:text-base dark:text-white">
                    {activeNavTitle}
                  </h1>
                  <p className="hidden text-[11px] text-slate-500 sm:block dark:text-slate-400">
                    {state.meta.systemName} · {today.dayName} {today.hijri}
                  </p>
                </div>
              </div>

              {/* Global Search + Backup + Trash + PWA Install + Lock */}
              <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5 sm:gap-2">
                <div className="relative min-w-0 w-full flex-1 sm:w-auto sm:min-w-[180px] sm:max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={globalQuery}
                    onChange={(e) => setGlobalQuery(e.target.value)}
                    placeholder="بحث سريع: قرية، مدرسة، مشروع..."
                    className="min-h-[44px] w-full max-w-full rounded-xl border border-slate-300 bg-slate-50 pr-9 pl-3 text-base text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {searchResults.length > 0 && (
                    <div className="absolute top-full right-0 left-0 z-50 mt-1 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                      {searchResults.map((res) => (
                        <button
                          key={res.id}
                          type="button"
                          onClick={() => {
                            if (res.villageId) {
                              setOpenVillageId(res.villageId);
                              setGlobalQuery('');
                            } else {
                              navigateTo(res.tabKey);
                            }
                          }}
                          className="flex w-full flex-col rounded-lg px-3 py-2 text-right text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <span className="font-bold text-[#0F2537] dark:text-white">{res.title}</span>
                          <span className="text-[11px] text-slate-500">{res.subtitle}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {isOwnerApproved && (
                  <button
                    type="button"
                    onClick={revokeApproval}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                    title="إلغاء إذن التصدير والنسخ المؤقت"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span className="hidden sm:inline">إذن نشط (إلغاء)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleQuickFullBackupExport}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-teal-600/40 bg-teal-50/70 px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-200"
                  title="تصدير نسخة احتياطية كاملة"
                >
                  <Download className="h-4 w-4" />
                  <span className="hidden md:inline">نسخة احتياطية</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('archive', 'trash')}
                  className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-2.5 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  title="سلة المحذوفات"
                  aria-label="سلة المحذوفات"
                >
                  <Trash2 className="h-4 w-4" />
                  {trashCount > 0 && (
                    <span className="mr-1 rounded-md bg-red-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                      {trashCount}
                    </span>
                  )}
                </button>

                <PWAInstallButton />

                {/* Subtle Local Save Status Pill */}
                <span
                  className={`hidden items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold sm:inline-flex ${
                    store.saveStatus === 'saving' || pendingFlushCount > 0
                      ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                      : store.saveStatus === 'error'
                        ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
                        : 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                  }`}
                  title="حالة الحفظ المحلي التلقائي"
                >
                  {store.saveStatus === 'saving' || pendingFlushCount > 0 ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>جاري الحفظ...</span>
                    </>
                  ) : store.saveStatus === 'error' ? (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>تنبيه بالحفظ</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>محفوظ محلياً</span>
                    </>
                  )}
                </span>

                <button
                  type="button"
                  onClick={store.lockVault}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  title="قفل الشاشة فوراً"
                  aria-label="قفل الشاشة"
                >
                  <Lock className="h-4 w-4" />
                </button>
              </div>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="min-w-0 max-w-full flex-1 px-3 py-4 pb-[calc(5.75rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:pb-8">
            {pwaStatus.updateAvailable && !isNativeIos() && (
              <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-300 bg-teal-50/90 px-4 py-3 text-xs text-teal-950 shadow-xs dark:border-teal-700 dark:bg-teal-950/50 dark:text-teal-100">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-300" />
                  <div className="min-w-0">
                    <p className="font-bold">
                      تحديث جديد لنظام مرتكز جاهز للتثبيت (الإصدار الحالي v{CURRENT_APP_VERSION})
                    </p>
                    <p className="mt-0.5 text-[11px] opacity-90">
                      {store.saveStatus === 'saving' || store.pendingWritesCount > 0 || hasUnsavedEdits
                        ? 'تم تأجيل التطبيق التلقائي لأنك تحرر أو تحفظ بيانات الآن — سيبقى محفوظاً بأمان.'
                        : 'تبقى جميع بياناتك وملفاتك في IndexedDB و OPFS آمنة ولن تُحذف عند التحديث.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={applyingUpdate}
                  onClick={async () => {
                    setApplyingUpdate(true);
                    const outcome = await applyPendingUpdateSafely({
                      isSaving: store.saveStatus === 'saving' || store.pendingWritesCount > 0,
                      hasUnsavedEdits,
                      onBeforeApply: async () => {
                        await store.createEncryptedLocalBackup('نسخة أمان تلقائية قبل تحديث التطبيق');
                      },
                    });
                    setApplyingUpdate(false);
                    if (!outcome.applied && outcome.blockedReason) {
                      showToast(outcome.blockedReason);
                    }
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 font-bold text-white hover:bg-teal-800"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${applyingUpdate ? 'animate-spin' : ''}`} />
                  <span>{applyingUpdate ? 'جاري التحضير...' : 'تحديث آمن الآن'}</span>
                </button>
              </div>
            )}

            {shouldShowBackupReminder && (
              <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 shadow-xs dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <Database className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
                  <div className="min-w-0">
                    <p className="font-bold">
                      تذكير ذكي بالنسخ الاحتياطي ({state.meta.changesSinceLastBackup || 0} تعديلات جديدة)
                    </p>
                    <p className="mt-0.5 text-[11px] opacity-90">
                      حفاظاً على بياناتك في الآيفون، يُنصح بحفظ نسخة احتياطية كاملة في تطبيق «الملفات» بضغطة واحدة.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleQuickFullBackupExport}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 font-bold text-white hover:bg-teal-800"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>حفظ / مشاركة نسخة الآن</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('dataCenter')}
                    className="inline-flex min-h-[40px] items-center rounded-xl border border-amber-400 bg-white px-3 py-1.5 font-semibold text-amber-950 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-100"
                  >
                    مركز النسخ
                  </button>
                  <button
                    type="button"
                    onClick={store.dismissBackupReminder}
                    className="inline-flex min-h-[40px] items-center rounded-xl px-2.5 py-1.5 font-semibold text-amber-800 hover:bg-amber-100 dark:text-amber-200"
                  >
                    لاحقاً
                  </button>
                </div>
              </div>
            )}

            <Suspense fallback={<ViewLoadingFallback />}>
              {renderMainContent()}
            </Suspense>
          </main>
        </div>
      </div>

      {/* Mobile Compact Bottom Quick Bar (iPhone-friendly) */}
      <nav className="no-print fixed right-0 bottom-0 left-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 px-2 pt-1.5 pb-[calc(0.45rem+env(safe-area-inset-bottom))] backdrop-blur-xs lg:hidden dark:border-slate-800 dark:bg-slate-900/95">
        {[
          { key: 'dashboard', label: 'القيادة', icon: LayoutDashboard },
          { key: 'villages', label: 'القرى', icon: MapPin },
          { key: 'daily', label: 'اليومي', icon: CalendarCheck },
          { key: 'unitsCenter', label: 'الوحدات', icon: Grid },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigateTo(item.key)}
              className={`flex min-h-[44px] min-w-[60px] flex-col items-center justify-center rounded-xl px-2 py-1 text-[11px] font-semibold ${
                active ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="mt-0.5">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex min-h-[44px] min-w-[60px] flex-col items-center justify-center rounded-xl px-2 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
        >
          <Menu className="h-4 w-4" />
          <span className="mt-0.5">المزيد</span>
        </button>
      </nav>

      {/* Unified Village Dossier Modal */}
      {openVillageId && (
        <Suspense fallback={null}>
          <VillageDossierModal
            villageId={openVillageId}
            state={state}
            onClose={() => setOpenVillageId(null)}
            onAddLinkedRecord={store.addRecord}
          />
        </Suspense>
      )}

      {/* Unsaved Edits Navigation Guard Modal */}
      {pendingNavTarget && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setPendingNavTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-amber-300 bg-white p-5 text-right shadow-2xl dark:border-amber-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-[#0F2537] dark:text-white">
              تعديل أو مسودة قيد التحرير
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              يوجد نموذج أو تقرير مفتوح لم يُعتمد إرساله النهائي بعد (تم حفظ المسودة تلقائياً في قاعدة البيانات). هل تريد الانتقال الآن أم البقاء لإكمال الحفظ؟
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingNavTarget(null)}
                className={btnTealClass}
              >
                البقاء وإكمال التعديل
              </button>
              <button
                type="button"
                onClick={() => commitNavigateNow(pendingNavTarget.key, pendingNavTarget.archiveSub)}
                className={btnOutlineClass}
              >
                متابعة الانتقال
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Offline Status Pill */}
      <OfflineIndicator />

      {/* Action Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 z-50 max-w-[calc(100vw-1.5rem)] rounded-xl bg-[#0F2537] px-4 py-3 text-xs font-semibold text-white shadow-xl lg:bottom-6 dark:bg-teal-700"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
};

export default function App() {
  const store = useMortakizStore();
  return (
    <SecurityProvider
      activeKey={store.activeKey}
      requireOwnerApprovalForExport={store.state?.meta.requireOwnerApprovalForExport ?? true}
      blockUnauthorizedCopy={store.state?.meta.blockUnauthorizedCopy ?? true}
      onVerifyPassword={store.verifyStoredPassword}
      onNotify={store.showToast}
    >
      <AppInner store={store} />
    </SecurityProvider>
  );
}
