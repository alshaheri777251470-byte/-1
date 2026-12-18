import React, { useDeferredValue, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  CalendarDays,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  GitCompareArrows,
  Layers,
  Pencil,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import { ExportShareMenu } from '../components/ExportShareMenu';
import { StructuredReportSummary } from '../components/StructuredReportSummary';
import { btnOutlineClass, btnPrimaryClass, btnTealClass, ConfirmDeleteButton, FieldWrapper, inputClass, ModalDrawer, PaginatedDataTable, SectionCard } from '../components/UIPrimitives';
import { useSecurity } from '../context/SecurityContext';
import { MortakizState, ReportSmartMemory, StructuredReport } from '../types/mortakiz';
import { BISMILLAH, daysBetween, formatNum, getTodayInfo, normalizeArabicSearch } from '../utils/dateAndId';
import {
  buildWhatsappSummary,
  downloadBlob,
  downloadPrintableHtml,
  escapeHtml,
  exportReportToWord,
  exportRowsToCsv,
  exportRowsToExcelHtml,
  triggerWindowPrintSafely,
} from '../utils/exporters';
import {
  compareStructuredReports,
  compareUzlahPeriods,
  computeUzlahExecutiveBrief,
  getAvailableUzlahs,
  normalizeUzlahName,
  resolveEntityUzlah,
} from '../utils/smartReportMemory';
import { GuidedReportWizard } from './GuidedReportWizard';

const REPORT_KINDS = [
  { id: 'daily', label: 'التقرير اليومي' },
  { id: 'weekly', label: 'التقرير الأسبوعي' },
  { id: 'monthly', label: 'التقرير الشهري' },
  { id: 'annual', label: 'التقرير السنوي' },
  { id: 'unit', label: 'تقرير حسب الوحدة' },
  { id: 'village', label: 'تقرير قرية محددة' },
  { id: 'projects', label: 'تقرير المشاريع' },
  { id: 'activities', label: 'تقرير الأنشطة' },
  { id: 'tasks', label: 'تقرير المهام' },
  { id: 'requests', label: 'تقرير الطلبات والبلاغات' },
  { id: 'achievement', label: 'تقرير الإنجاز والمؤشرات' },
  { id: 'comprehensive', label: 'التقرير الإداري الشامل (الـ 12)' },
];

interface UnifiedReportEntry {
  id: string;
  sectionKey: string;
  sectionLabel: string;
  title: string;
  village: string;
  uzlah: string;
  date: string;
  sortStamp: string;
  status: string;
  details: string;
  searchBlob: string;
}

function shiftIsoDate(baseIso: string, deltaDays: number): string {
  const base = new Date(`${baseIso}T12:00:00`);
  if (Number.isNaN(base.getTime())) return baseIso;
  base.setDate(base.getDate() + deltaDays);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const ReportsAndKPIsView: React.FC<{
  state: MortakizState;
  showToast: (msg: string) => void;
  onLogExport: (label: string) => void;
  onSaveStructuredReport?: (payload: {
    report: Omit<StructuredReport, 'id' | 'createdAt' | 'updatedAt' | 'archived'>;
    schoolBackfills?: Array<{ id: string; principal?: string; studentsCount?: number }>;
    mosqueBackfills?: Array<{ id: string; khatib?: string; caretaker?: string }>;
    nextMemory: ReportSmartMemory;
  }) => StructuredReport;
  onUpdateStructuredReport?: (
    reportId: string,
    payload: {
      report: Omit<StructuredReport, 'id' | 'createdAt' | 'updatedAt' | 'archived'>;
      schoolBackfills?: Array<{ id: string; principal?: string; studentsCount?: number }>;
      mosqueBackfills?: Array<{ id: string; khatib?: string; caretaker?: string }>;
      nextMemory: ReportSmartMemory;
    }
  ) => StructuredReport;
  onUpdateReportMemory?: (updater: (prev: ReportSmartMemory) => ReportSmartMemory, logLabel?: string) => void;
  onOpenVillage?: (villageId: string) => void;
  onArchiveStructured?: (id: string, archived: boolean, title: string) => void;
  onDeleteStructured?: (id: string, title: string) => void;
}> = ({
  state,
  showToast,
  onLogExport,
  onSaveStructuredReport,
  onUpdateStructuredReport,
  onUpdateReportMemory,
  onOpenVillage,
  onArchiveStructured,
  onDeleteStructured,
}) => {
  const today = getTodayInfo();
  const { requestOwnerPermission } = useSecurity();
  const availableUzlahs = useMemo(() => getAvailableUzlahs(state), [state]);
  const [subTab, setSubTab] = useState<
    'dailyUnified' | 'wizard' | 'structuredSearch' | 'comparison' | 'reports' | 'kpis'
  >('dailyUnified');

  // Edit & Search & View state for Structured Q&A Reports
  const [editingStructured, setEditingStructured] = useState<StructuredReport | null>(null);
  const [sUzlahFilter, setSUzlahFilter] = useState('all');
  const [sDateFilter, setSDateFilter] = useState('');
  const [sVillageFilter, setSVillageFilter] = useState('all');
  const [sSchoolFilter, setSSchoolFilter] = useState('all');
  const [sMosqueFilter, setSMosqueFilter] = useState('all');
  const [sActivityFilter, setSActivityFilter] = useState('all');
  const [sQuery, setSQuery] = useState('');
  const deferredSQuery = useDeferredValue(sQuery);
  const [viewingStructured, setViewingStructured] = useState<StructuredReport | null>(null);

  // Uzlah Comparison Tab State
  const [compMode, setCompMode] = useState<'reports' | 'periods'>('reports');
  const [compUzlah, setCompUzlah] = useState(() => normalizeUzlahName(state.meta.uzlah));
  const [compFirstId, setCompFirstId] = useState('');
  const [compSecondId, setCompSecondId] = useState('');
  const [p1From, setP1From] = useState(() => shiftIsoDate(today.iso, -14));
  const [p1To, setP1To] = useState(() => shiftIsoDate(today.iso, -8));
  const [p2From, setP2From] = useState(() => shiftIsoDate(today.iso, -7));
  const [p2To, setP2To] = useState(today.iso);
  const [comparisonPrintPortal, setComparisonPrintPortal] = useState(false);

  // Unified Daily Report screen filters
  const [periodFilter, setPeriodFilter] = useState<'today' | 'week' | 'month' | 'all'>('all');
  const [unifiedUzlah, setUnifiedUzlah] = useState<string>('all');
  const [unifiedSection, setUnifiedSection] = useState<string>('all');
  const [unifiedVillage, setUnifiedVillage] = useState<string>('all');
  const [unifiedStatus, setUnifiedStatus] = useState<string>('all');
  const [unifiedQuery, setUnifiedQuery] = useState<string>('');
  const deferredUnifiedQuery = useDeferredValue(unifiedQuery);
  const [unifiedFrom, setUnifiedFrom] = useState<string>('');
  const [unifiedTo, setUnifiedTo] = useState<string>('');

  // Legacy Detailed Reports & KPIs state (fully preserved)
  const [reportKind, setReportKind] = useState('daily');
  const [repUzlahFilter, setRepUzlahFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [villageFilter, setVillageFilter] = useState('all');
  const [unitFilter, setUnitFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [quickPrintPortal, setQuickPrintPortal] = useState(false);
  const [kpiDays, setKpiDays] = useState<7 | 30 | 90 | 365>(30);
  const [kpiUzlahFilter, setKpiUzlahFilter] = useState('all');

  // Aggregate all active records from every built-in and custom section in real time
  const { unifiedEntries, sectionOptions } = useMemo(() => {
    const list: UnifiedReportEntry[] = [];
    const options: Array<{ key: string; label: string; count: number }> = [];

    const registerSection = <T extends { id: string; archived?: boolean; createdAt?: string; updatedAt?: string; extraFields?: string[] }>(
      sectionKey: string,
      sectionLabel: string,
      items: T[],
      mapper: (item: T) => { title: string; village?: string; uzlah?: string; date?: string; status?: string; details?: string }
    ) => {
      const active = items.filter((i) => !i.archived);
      options.push({ key: sectionKey, label: sectionLabel, count: active.length });
      active.forEach((item) => {
        const m = mapper(item);
        const fallbackDate = (item.updatedAt || item.createdAt || today.iso).slice(0, 10);
        const date = (m.date || fallbackDate || today.iso).slice(0, 10);
        const extra = item.extraFields && item.extraFields.length > 0 ? ` | حقول إضافية: ${item.extraFields.join('، ')}` : '';
        const details = `${m.details || '-'}${extra}`;
        const village = m.village || 'العزلة عموماً';
        const uzlah = m.uzlah || resolveEntityUzlah(state, { village });
        const status = m.status || 'نشط';
        list.push({
          id: `${sectionKey}_${item.id}`,
          sectionKey,
          sectionLabel,
          title: m.title,
          village,
          uzlah,
          date,
          sortStamp: item.updatedAt || item.createdAt || date,
          status,
          details,
          searchBlob: `${sectionLabel} ${m.title} ${village} ${uzlah} ${date} ${status} ${details}`,
        });
      });
    };

    registerSection('dailyActivities', 'الأنشطة اليومية', state.dailyActivities, (a) => ({
      title: a.title,
      village: a.village,
      date: a.date,
      status: a.status || 'منفذ',
      details: `${a.type} — ${a.works}${a.results ? ` (${a.results})` : ''}`,
    }));
    registerSection('villages', 'القرى والمحليات', state.villages, (v) => ({
      title: `${v.name} (${v.code})`,
      village: v.name,
      uzlah: v.uzlah || state.meta.uzlah,
      status: 'نشط',
      details: `${v.uzlah || state.meta.uzlah} · ${v.location} · السكان: ${formatNum(v.pop)} · الأسر: ${formatNum(v.families)}`,
    }));
    registerSection('censusRecords', 'السكان والتعداد', state.censusRecords, (c) => ({
      title: c.periodLabel,
      village: c.village,
      date: c.censusDate,
      status: 'مكتمل',
      details: `السكان: ${formatNum(c.totalPop)} · الأسر: ${formatNum(c.families)}`,
    }));
    registerSection('residents', 'سجل الأسر', state.residents, (r) => ({
      title: r.name,
      village: r.village,
      status: 'نشط',
      details: `الأفراد: ${r.familyCount} · ${r.job || r.role || ''}`,
    }));
    registerSection('figures', 'الكفاءات والشخصيات', state.figures, (f) => ({
      title: f.name,
      village: f.village,
      status: 'نشط',
      details: `${f.category} · ${f.specialty}`,
    }));
    registerSection('schools', 'المدارس والتعليم', state.schools, (s) => ({
      title: s.name,
      village: s.village,
      status: s.buildingStatus || 'جيد',
      details: `${s.stage} · ${s.studentsCount} طالب · ${s.teachersCount} معلم`,
    }));
    registerSection('teachers', 'المعلمون', state.teachers, (t) => ({
      title: t.name,
      village: t.schoolName,
      status: t.jobStatus || 'أساسي',
      details: `${t.specialty} · ${t.qualification}`,
    }));
    registerSection('educationPrograms', 'البرامج التعليمية', state.educationPrograms, (p) => ({
      title: p.title,
      village: p.village,
      date: p.date,
      status: p.status || 'نشط',
      details: `${p.subType} · المستفيدون: ${p.beneficiariesCount}`,
    }));
    registerSection('mosques', 'المساجد والمراكز', state.mosques, (m) => ({
      title: m.name,
      village: m.village,
      status: m.structuralStatus || 'جيد',
      details: `${m.khatib || ''} · ${m.activities || m.needs}`,
    }));
    registerSection('facilities', 'المرافق والخدمات', state.facilities, (f) => ({
      title: f.name,
      village: f.village,
      status: f.status || 'يعمل',
      details: `${f.category} · ${f.needs || f.maintenanceWorks || ''}`,
    }));
    registerSection('units', 'المكاتب والفروع واللجان', state.units, (u) => ({
      title: u.name,
      village: u.village,
      status: u.status || 'نشط',
      details: `${u.type} · التزام ${u.compliance}%`,
    }));
    registerSection('tasks', 'المهام الإدارية', state.tasks, (t) => ({
      title: t.title,
      village: t.village,
      date: t.dueDate || t.assignedDate,
      status: `${t.status}`,
      details: `${t.unitName} · إنجاز ${t.progress}% · أولوية ${t.priority}`,
    }));
    registerSection('projects', 'المشاريع والأشغال', state.projects, (p) => ({
      title: p.name,
      village: p.village,
      date: p.startDate,
      status: p.status,
      details: `${p.type} · إنجاز ${p.progress}% · ${p.executor}`,
    }));
    registerSection('courses', 'الدورات والتدريب', state.courses, (c) => ({
      title: c.title,
      village: c.place || 'العزلة عموماً',
      date: c.date,
      status: c.evaluation || 'منفذ',
      details: `${c.field} · ${c.participantsCount} مشارك`,
    }));
    registerSection('councils', 'المجالس والجلسات', state.councils, (c) => ({
      title: c.topic,
      village: c.village,
      date: c.date,
      status: 'منفذ',
      details: `${c.sessionType} · حضور ${c.attendanceCount} · ${c.results}`,
    }));
    registerSection('fieldVisits', 'الزيارات والمتابعة', state.fieldVisits, (v) => ({
      title: v.purpose,
      village: v.village,
      date: v.date,
      status: v.followUpStatus || 'مفتوحة',
      details: `${v.targetEntity} · ${v.requiredActions || v.needs}`,
    }));
    registerSection('meetings', 'الاجتماعات والمنتديات', state.meetings, (m) => ({
      title: m.title,
      village: m.place || 'العزلة عموماً',
      date: m.date,
      status: 'منفذ',
      details: `${m.agenda} · ${m.decisions}`,
    }));
    registerSection('reportsAndIssues', 'الطلبات والبلاغات', state.reportsAndIssues, (i) => ({
      title: `${i.recordNo} — ${i.subject}`,
      village: i.village,
      date: i.date,
      status: i.status,
      details: `${i.issueType} · ${i.actionTaken || i.description}`,
    }));
    registerSection('socialAffairs', 'الشؤون الاجتماعية', state.socialAffairs, (s) => ({
      title: s.programName,
      village: s.village,
      date: s.date,
      status: s.status || 'قيد التنفيذ',
      details: `${s.category} · المستفيدون: ${s.beneficiariesCount}`,
    }));
    registerSection('safetyIncidents', 'السلامة والطوارئ', state.safetyIncidents, (s) => ({
      title: s.description,
      village: s.village,
      date: s.date,
      status: s.status || 'تحت المتابعة',
      details: `${s.category} · خطورة ${s.severity} · ${s.action}`,
    }));
    registerSection('studies', 'الدراسات والاحتياجات', state.studies, (s) => ({
      title: s.title,
      village: s.village,
      status: s.status || 'قيد الدراسة',
      details: `${s.sector} · ${s.priority} · ${s.estimatedCost || ''}`,
    }));
    registerSection('catalogItems', 'الكتالوج والحوكمة', state.catalogItems, (c) => ({
      title: `${c.code} — ${c.title}`,
      village: 'العزلة عموماً',
      status: 'معتمد',
      details: `${c.category} · ${c.spec}`,
    }));
    registerSection('archive', 'الوثائق والمرفقات', state.archive, (d) => ({
      title: d.title,
      village: d.linkedTo,
      date: d.date,
      status: d.confidentiality || 'إداري داخلي',
      details: `${d.category} · ${d.description || d.fileName || ''}`,
    }));

    // Include every dynamic custom section created by the user
    state.customSections.forEach((cs) => {
      registerSection(`cs_${cs.id}`, cs.name, cs.records || [], (r) => ({
        title: r.title,
        village: r.village || 'العزلة عموماً',
        date: r.date,
        status: 'نشط',
        details: r.details || '-',
      }));
    });

    list.sort((a, b) => b.sortStamp.localeCompare(a.sortStamp));
    return { unifiedEntries: list, sectionOptions: options };
  }, [state, today.iso]);

  const statusChoices = useMemo(() => {
    const set = new Set<string>();
    unifiedEntries.forEach((e) => {
      if (e.status) set.add(e.status);
    });
    return Array.from(set);
  }, [unifiedEntries]);

  const unifiedDateInverted = Boolean(unifiedFrom && unifiedTo && unifiedFrom > unifiedTo);
  const effUnifiedFrom = unifiedDateInverted ? unifiedTo : unifiedFrom;
  const effUnifiedTo = unifiedDateInverted ? unifiedFrom : unifiedTo;

  const filteredUnified = useMemo(() => {
    const q = normalizeArabicSearch(deferredUnifiedQuery);
    const uzNorm = unifiedUzlah !== 'all' ? normalizeArabicSearch(unifiedUzlah) : '';
    return unifiedEntries.filter((entry) => {
      if (uzNorm && normalizeArabicSearch(entry.uzlah) !== uzNorm) return false;
      if (unifiedSection !== 'all' && entry.sectionKey !== unifiedSection) return false;
      if (unifiedVillage !== 'all' && entry.village !== unifiedVillage) return false;
      if (unifiedStatus !== 'all' && entry.status !== unifiedStatus) return false;
      if (effUnifiedFrom && entry.date < effUnifiedFrom) return false;
      if (effUnifiedTo && entry.date > effUnifiedTo) return false;

      if (!effUnifiedFrom && !effUnifiedTo && periodFilter !== 'all') {
        const diff = daysBetween(entry.date, today.iso);
        if (periodFilter === 'today' && entry.date !== today.iso) return false;
        if (periodFilter === 'week' && (diff < 0 || diff > 7)) return false;
        if (periodFilter === 'month' && (diff < 0 || diff > 30)) return false;
      }

      if (q && !normalizeArabicSearch(entry.searchBlob).includes(q)) return false;
      return true;
    });
  }, [
    unifiedEntries,
    unifiedUzlah,
    unifiedSection,
    unifiedVillage,
    unifiedStatus,
    deferredUnifiedQuery,
    effUnifiedFrom,
    effUnifiedTo,
    periodFilter,
    today.iso,
  ]);

  const todaySummaryCount = useMemo(
    () => unifiedEntries.filter((e) => e.date === today.iso).length,
    [unifiedEntries, today.iso]
  );

  const activeSectionsCount = useMemo(
    () => sectionOptions.filter((s) => s.count > 0).length,
    [sectionOptions]
  );

  const sectionChartRows = useMemo(() => {
    const map = new Map<string, number>();
    filteredUnified.forEach((e) => {
      map.set(e.sectionLabel, (map.get(e.sectionLabel) || 0) + 1);
    });
    const arr = Array.from(map.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
    const max = arr[0]?.count || 1;
    return arr.map((item) => ({ ...item, pct: Math.round((item.count / max) * 100) }));
  }, [filteredUnified]);

  const statusChartRows = useMemo(() => {
    const map = new Map<string, number>();
    filteredUnified.forEach((e) => {
      map.set(e.status || 'نشط', (map.get(e.status || 'نشط') || 0) + 1);
    });
    const total = filteredUnified.length || 1;
    return Array.from(map.entries())
      .map(([label, count]) => ({ label, count, sharePct: Math.round((count / total) * 100) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [filteredUnified]);

  const repDateInverted = Boolean(fromDate && toDate && fromDate > toDate);
  const effFromDate = repDateInverted ? toDate : fromDate;
  const effToDate = repDateInverted ? fromDate : toDate;

  // Legacy filter computation (with Uzlah & consistent project/task date filtering)
  const filteredData = useMemo(() => {
    const isWindowedKind = reportKind === 'daily' || reportKind === 'weekly' || reportKind === 'monthly' || reportKind === 'annual';
    const hasDateConstraint = Boolean(effFromDate || effToDate || isWindowedKind);
    const matchDate = (d?: string) => {
      if (!d) return !hasDateConstraint;
      if (effFromDate && d < effFromDate) return false;
      if (effToDate && d > effToDate) return false;
      if (!effFromDate && !effToDate) {
        if (reportKind === 'daily') return d === today.iso;
        if (reportKind === 'weekly') return daysBetween(d, today.iso) <= 7 && daysBetween(d, today.iso) >= 0;
        if (reportKind === 'monthly') return daysBetween(d, today.iso) <= 30 && daysBetween(d, today.iso) >= 0;
        if (reportKind === 'annual') return d.startsWith(today.iso.slice(0, 4));
      }
      return true;
    };
    const matchUzlah = (entity: { uzlah?: string; villageId?: string; village?: string }) => {
      if (repUzlahFilter === 'all') return true;
      return normalizeArabicSearch(resolveEntityUzlah(state, entity)) === normalizeArabicSearch(repUzlahFilter);
    };
    const matchVillage = (vId?: string, vName?: string) => {
      if (villageFilter === 'all') return true;
      const vObj = state.villages.find((x) => x.id === villageFilter);
      return vId === villageFilter || (vObj && vName === vObj.name);
    };
    const matchStatus = (st?: string) => (statusFilter === 'all' ? true : st === statusFilter);

    const activities = state.dailyActivities.filter(
      (a) => !a.archived && matchUzlah(a) && matchDate(a.date) && matchVillage(a.villageId, a.village) && matchStatus(a.status || 'منفذ')
    );
    const projects = state.projects.filter(
      (p) =>
        !p.archived &&
        matchUzlah(p) &&
        (!effFromDate && !effToDate ? true : matchDate(p.startDate)) &&
        matchVillage(p.villageId, p.village) &&
        matchStatus(p.status)
    );
    const tasks = state.tasks.filter(
      (t) =>
        !t.archived &&
        matchUzlah(t) &&
        (!effFromDate && !effToDate ? true : matchDate(t.dueDate || t.assignedDate)) &&
        matchVillage(t.villageId, t.village) &&
        (unitFilter === 'all' || t.unitId === unitFilter || t.unitName === unitFilter) &&
        matchStatus(t.status)
    );
    const issues = state.reportsAndIssues.filter(
      (i) => !i.archived && matchUzlah(i) && matchDate(i.date) && matchVillage(i.villageId, i.village) && matchStatus(i.status)
    );
    const schools = state.schools.filter((s) => !s.archived && matchUzlah(s) && matchVillage(s.villageId, s.village));
    const mosques = state.mosques.filter((m) => !m.archived && matchUzlah(m) && matchVillage(m.villageId, m.village));
    const facilities = state.facilities.filter((f) => !f.archived && matchUzlah(f) && matchVillage(f.villageId, f.village));

    return { activities, projects, tasks, issues, schools, mosques, facilities };
  }, [state, reportKind, repUzlahFilter, effFromDate, effToDate, villageFilter, unitFilter, statusFilter, today.iso]);

  const exportMatrix = useMemo(() => {
    const headers = ['الوحدة', 'العنوان / البيان', 'القرية', 'التاريخ', 'الحالة', 'التفاصيل'];
    const rows: Array<Array<string | number>> = [];

    if (reportKind === 'projects') {
      filteredData.projects.forEach((p) => rows.push(['المشاريع', p.name, p.village, p.startDate, `${p.status} (${p.progress}%)`, p.needs || p.executor]));
    } else if (reportKind === 'tasks') {
      filteredData.tasks.forEach((t) => rows.push(['المهام', t.title, t.village, t.dueDate, `${t.status} (${t.progress}%)`, t.unitName]));
    } else if (reportKind === 'requests') {
      filteredData.issues.forEach((i) => rows.push(['الطلبات والبلاغات', i.subject, i.village, i.date, i.status, i.actionTaken || i.description]));
    } else if (reportKind === 'village') {
      filteredData.schools.forEach((s) => rows.push(['مدرسة', s.name, s.village, '-', s.buildingStatus, `${s.studentsCount} طالب`]));
      filteredData.mosques.forEach((m) => rows.push(['مسجد', m.name, m.village, '-', m.structuralStatus || 'جيد', m.activities]));
      filteredData.facilities.forEach((f) => rows.push(['مرفق', f.name, f.village, '-', f.status, f.needs]));
      filteredData.projects.forEach((p) => rows.push(['مشروع', p.name, p.village, p.startDate, `${p.status} (${p.progress}%)`, p.executor]));
      filteredData.activities.forEach((a) => rows.push(['نشاط', a.title, a.village, a.date, a.status || 'منفذ', a.works]));
    } else {
      filteredData.activities.forEach((a) => rows.push(['نشاط يومي', a.title, a.village, a.date, a.status || 'منفذ', `${a.works} — ${a.results}`]));
      if (reportKind === 'comprehensive' || reportKind === 'achievement') {
        filteredData.projects.forEach((p) => rows.push(['مشروع', p.name, p.village, p.startDate, `${p.status} (${p.progress}%)`, p.executor]));
        filteredData.tasks.forEach((t) => rows.push(['مهمة', t.title, t.village, t.dueDate, `${t.status} (${t.progress}%)`, t.unitName]));
        filteredData.issues.forEach((i) => rows.push(['بلاغ', i.subject, i.village, i.date, i.status, i.actionTaken]));
      }
    }
    return { headers, rows };
  }, [reportKind, filteredData]);

  const currentKindLabel = REPORT_KINDS.find((k) => k.id === reportKind)?.label || 'التقرير';

  const handleCopyWhatsapp = () => {
    requestOwnerPermission(`نسخ التقرير لـ WhatsApp: ${currentKindLabel}`, async () => {
      const summary =
        exportMatrix.rows.length > 0
          ? `*${BISMILLAH}*\n*${currentKindLabel} — ${state.meta.uzlah}*\n📅 ${today.dayName} ${today.hijri} (${today.iso})\n────────────────────\n` +
            exportMatrix.rows.slice(0, 15).map((r, idx) => `*${idx + 1}. [${r[0]}] ${r[1]}*\n   • النطاق: ${r[2]} · الحالة: ${r[4]}\n   • البيان: ${r[5]}`).join('\n')
          : buildWhatsappSummary(state, today.iso);
      try {
        await navigator.clipboard.writeText(summary);
        showToast('تم نسخ الملخص المنسق للمشاركة عبر WhatsApp');
        onLogExport(`${currentKindLabel} (WhatsApp)`);
      } catch {
        showToast('تعذر النسخ التلقائي');
      }
    });
  };

  // Real KPIs Computation with Uzlah scoping, clear formulas, data sources, and completeness flags
  const kpiRows = useMemo(() => {
    const inPeriod = (dateStr?: string) => {
      if (!dateStr) return false;
      const diff = daysBetween(dateStr, today.iso);
      return diff >= 0 && diff <= kpiDays;
    };
    const kpiUzNorm = kpiUzlahFilter === 'all' ? '' : normalizeArabicSearch(kpiUzlahFilter);
    const inKpiUzlah = (entity: { uzlah?: string; villageId?: string; village?: string }) => {
      if (!kpiUzNorm) return true;
      return normalizeArabicSearch(resolveEntityUzlah(state, entity)) === kpiUzNorm;
    };

    const tasks = state.tasks.filter((t) => !t.archived && inKpiUzlah(t));
    const doneTasks = tasks.filter((t) => t.status === 'مكتملة');
    const tasksWithDates = tasks.filter((t) => Boolean(t.dueDate));
    const taskRate = tasks.length > 0 ? Math.round((doneTasks.length / tasks.length) * 100) : null;

    const projects = state.projects.filter((p) => !p.archived && inKpiUzlah(p));
    const avgProj = projects.length > 0 ? Math.round(projects.reduce((s, p) => s + Number(p.progress || 0), 0) / projects.length) : null;

    const periodActs = state.dailyActivities.filter((a) => !a.archived && inKpiUzlah(a) && inPeriod(a.date));
    const executedActs = periodActs.filter((a) => a.status === 'منفذ' || a.status === 'مكتمل' || !a.status);

    const issues = state.reportsAndIssues.filter((i) => !i.archived && inKpiUzlah(i));
    const solvedIssues = issues.filter((i) => i.status === 'مكتمل');
    const overdueIssues = issues.filter((i) => i.status === 'مؤجل' || (i.status !== 'مكتمل' && i.date < today.iso));
    const closedWithDates = solvedIssues.filter((i) => Boolean(i.date) && Boolean(i.closeDate));
    const avgResolveDays =
      closedWithDates.length > 0
        ? (closedWithDates.reduce((s, i) => s + Math.max(0, daysBetween(i.date, i.closeDate)), 0) / closedWithDates.length).toFixed(1)
        : null;

    const villages = state.villages.filter((v) => !v.archived && inKpiUzlah(v));
    const completeVillages = villages.filter((v) => v.name && v.location && v.coords && v.pop > 0 && v.families > 0);
    const completenessPct = villages.length > 0 ? Math.round((completeVillages.length / villages.length) * 100) : null;

    const units = state.units.filter((u) => !u.archived && inKpiUzlah(u));
    const avgUnitCompliance = units.length > 0 ? Math.round(units.reduce((s, u) => s + Number(u.compliance || 0), 0) / units.length) : null;

    return [
      {
        name: 'نسبة إنجاز المهام',
        value: taskRate !== null ? `${taskRate}%` : 'غير متوفر',
        source: `جدول المهام (${tasks.length} مهمة)`,
        formula: '(عدد المهام المكتملة ÷ إجمالي المهام) × 100',
        completeness: tasksWithDates.length === tasks.length ? 'مكتمل' : `ناقص: ${tasks.length - tasksWithDates.length} مهمة بدون تاريخ استحقاق`,
      },
      {
        name: 'متوسط نسبة إنجاز المشاريع',
        value: avgProj !== null ? `${avgProj}%` : 'غير متوفر',
        source: `جدول المشاريع (${projects.length} مشروع)`,
        formula: 'مجموع نسب الإنجاز ÷ عدد المشاريع النشطة',
        completeness: projects.every((p) => p.endDate) ? 'مكتمل' : 'بعض المشاريع بدون تاريخ انتهاء متوقع',
      },
      {
        name: `عدد الأنشطة المنفذة (آخر ${kpiDays} يوم)`,
        value: `${executedActs.length} من ${periodActs.length}`,
        source: 'السجل اليومي للأنشطة',
        formula: 'حصر الأنشطة ذات الحالة منفذ أو مكتمل خلال الفترة',
        completeness: 'مكتمل',
      },
      {
        name: 'الطلبات المعالجة مقابل المتأخرة',
        value: `${solvedIssues.length} معالج / ${overdueIssues.length} متأخر`,
        source: `الطلبات والبلاغات (${issues.length} سجل)`,
        formula: 'فرز الطلبات حسب الحالة وتاريخ التقديم',
        completeness: issues.length > 0 ? 'مكتمل' : 'لا توجد طلبات مسجلة',
      },
      {
        name: 'متوسط زمن معالجة الطلبات',
        value: avgResolveDays !== null ? `${avgResolveDays} يوم` : 'بيانات غير مكتملة',
        source: `الطلبات المغلقة (${closedWithDates.length} من ${solvedIssues.length})`,
        formula: 'متوسط (تاريخ الإغلاق - تاريخ التقديم) للطلبات المكتملة',
        completeness: closedWithDates.length > 0 ? 'مكتمل للطلبات المغلقة' : 'تواريخ الإغلاق غير مسجلة بعد',
      },
      {
        name: 'نسبة اكتمال بيانات القرى',
        value: completenessPct !== null ? `${completenessPct}%` : 'غير متوفر',
        source: `دليل القرى (${villages.length} قرية)`,
        formula: '(القرى المكتملة بالإحداثيات والسكان والأسر ÷ الإجمالي) × 100',
        completeness: completeVillages.length === villages.length ? 'مكتمل' : `${villages.length - completeVillages.length} قرى بحاجة لاستكمال الحقول`,
      },
      {
        name: 'متوسط التزام الوحدات والفروع',
        value: avgUnitCompliance !== null ? `${avgUnitCompliance}%` : 'غير متوفر',
        source: `الوحدات الإدارية (${units.length} وحدة)`,
        formula: 'متوسط نسب التزام الوحدات المسجلة',
        completeness: units.length > 0 ? 'مكتمل' : 'لا توجد وحدات',
      },
    ];
  }, [state, kpiDays, kpiUzlahFilter, today.iso]);

  const activeUzlahBrief = useMemo(
    () => computeUzlahExecutiveBrief(state, kpiUzlahFilter === 'all' ? state.meta.uzlah : kpiUzlahFilter),
    [state, kpiUzlahFilter]
  );

  const unifiedExportRows = useMemo(
    () => filteredUnified.map((e) => [e.sectionLabel, e.title, `${e.village} (${e.uzlah})`, e.date, e.status, e.details]),
    [filteredUnified]
  );

  const activeStructuredReports = useMemo(
    () =>
      (state.structuredReports || [])
        .filter((r) => !r.archived)
        .sort((a, b) => (b.reportDate || '').localeCompare(a.reportDate || '')),
    [state.structuredReports]
  );

  const compReportsForUzlah = useMemo(() => {
    const norm = normalizeArabicSearch(compUzlah);
    return activeStructuredReports.filter(
      (r) => normalizeArabicSearch(r.uzlah || state.meta.uzlah) === norm
    );
  }, [activeStructuredReports, compUzlah, state.meta.uzlah]);

  const resolvedFirstReport =
    compReportsForUzlah.find((r) => r.id === compFirstId) || compReportsForUzlah[1] || compReportsForUzlah[0];
  const resolvedSecondReport =
    compReportsForUzlah.find((r) => r.id === compSecondId) || compReportsForUzlah[0] || compReportsForUzlah[1];

  const compBrief = useMemo(
    () => computeUzlahExecutiveBrief(state, compUzlah, resolvedSecondReport),
    [state, compUzlah, resolvedSecondReport]
  );

  const compPeriodInverted = Boolean((p1From && p1To && p1From > p1To) || (p2From && p2To && p2From > p2To));

  const comparisonResult = useMemo(() => {
    if (compMode === 'reports') {
      if (!resolvedFirstReport || !resolvedSecondReport) return null;
      return compareStructuredReports(resolvedFirstReport, resolvedSecondReport);
    }
    const [aFrom, aTo] = p1From && p1To && p1From > p1To ? [p1To, p1From] : [p1From, p1To];
    const [bFrom, bTo] = p2From && p2To && p2From > p2To ? [p2To, p2From] : [p2From, p2To];
    return compareUzlahPeriods(
      state,
      compUzlah,
      { from: aFrom, to: aTo, label: `الفترة الأولى (${aFrom || '...'} ← ${aTo || '...'})` },
      { from: bFrom, to: bTo, label: `الفترة الثانية (${bFrom || '...'} ← ${bTo || '...'})` }
    );
  }, [compMode, resolvedFirstReport, resolvedSecondReport, state, compUzlah, p1From, p1To, p2From, p2To]);

  const filteredStructuredReports = useMemo(() => {
    const q = normalizeArabicSearch(deferredSQuery);
    const uzNorm = sUzlahFilter !== 'all' ? normalizeArabicSearch(sUzlahFilter) : '';
    return activeStructuredReports.filter((rep) => {
      if (uzNorm && normalizeArabicSearch(rep.uzlah || state.meta.uzlah) !== uzNorm) return false;
      if (sDateFilter && rep.reportDate !== sDateFilter) return false;
      if (sVillageFilter !== 'all') {
        const visitedMatch = rep.villageVisits.some((vv) => vv.visited && vv.villageId === sVillageFilter);
        if (rep.villageId !== sVillageFilter && !visitedMatch) return false;
      }
      if (sSchoolFilter !== 'all') {
        const schMatch = rep.schoolReports.some(
          (sr) => sr.schoolId === sSchoolFilter && (sr.didBroadcast || sr.didStand || sr.hasOtherActivities)
        );
        const standMatch = rep.stands.some((st) => st.locationType === 'مدرسة' && st.locationId === sSchoolFilter);
        if (!schMatch && !standMatch) return false;
      }
      if (sMosqueFilter !== 'all') {
        const mqMatch = rep.mosqueReports.some(
          (mr) =>
            mr.mosqueId === sMosqueFilter &&
            (mr.hasKhatira || mr.hasQuranCircle || mr.didOfficialKhutbah || mr.didPostFridayStand)
        );
        const standMatch = rep.stands.some((st) => st.locationType === 'مسجد' && st.locationId === sMosqueFilter);
        if (!mqMatch && !standMatch) return false;
      }
      if (sActivityFilter !== 'all') {
        if (sActivityFilter === 'الوقفات' && rep.stands.length === 0) return false;
        if (sActivityFilter === 'إذاعة مدرسية' && !rep.schoolReports.some((s) => s.didBroadcast)) return false;
        if (sActivityFilter === 'خاطرة' && !rep.mosqueReports.some((m) => m.hasKhatira)) return false;
        if (sActivityFilter === 'حلقة قرآن' && !rep.mosqueReports.some((m) => m.hasQuranCircle)) return false;
        if (sActivityFilter === 'خطبة جمعة' && !rep.mosqueReports.some((m) => m.didOfficialKhutbah)) return false;
        if (sActivityFilter === 'زيارة قرية' && !rep.villageVisits.some((v) => v.visited)) return false;
        if (sActivityFilter === 'اجتماع' && rep.meetings.length === 0) return false;
        if (sActivityFilter === 'دورة' && rep.courses.length === 0) return false;
      }
      if (q) {
        const blob = normalizeArabicSearch(
          `${rep.uzlah} ${rep.reportDate} ${rep.reportType} ${rep.villageName} ${rep.reporterName} ${rep.linkedSummary} ${rep.summaryNotes} ${rep.stands.map((s) => `${s.title} ${s.locationName} ${s.leaderName}`).join(' ')} ${rep.schoolReports.filter((s) => s.didBroadcast || s.didStand || s.hasOtherActivities).map((s) => `${s.schoolName} ${s.broadcastTitle}`).join(' ')} ${rep.mosqueReports.filter((m) => m.hasKhatira || m.hasQuranCircle || m.didOfficialKhutbah).map((m) => `${m.mosqueName} ${m.khatiraTitle} ${m.khutbahTitle}`).join(' ')}`
        );
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  }, [
    activeStructuredReports,
    deferredSQuery,
    sUzlahFilter,
    sDateFilter,
    sVillageFilter,
    sSchoolFilter,
    sMosqueFilter,
    sActivityFilter,
    state.meta.uzlah,
  ]);

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('dailyUnified')}
          className={subTab === 'dailyUnified' ? btnPrimaryClass : btnOutlineClass}
        >
          <Layers className="h-4 w-4" />
          <span>التقارير اليومية الشاملة</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('wizard')}
          className={subTab === 'wizard' ? btnTealClass : btnOutlineClass}
        >
          <Sparkles className="h-4 w-4" />
          <span>{editingStructured ? 'تعديل تقرير ذكي' : 'إعداد تقرير ذكي (سؤال وجواب)'}</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('structuredSearch')}
          className={subTab === 'structuredSearch' ? btnPrimaryClass : btnOutlineClass}
        >
          <Search className="h-4 w-4" />
          <span>سجل التقارير المهيكلة ({activeStructuredReports.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('comparison')}
          className={subTab === 'comparison' ? btnPrimaryClass : btnOutlineClass}
        >
          <GitCompareArrows className="h-4 w-4" />
          <span>مقارنة العزلة وملخصها</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('reports')}
          className={subTab === 'reports' ? btnPrimaryClass : btnOutlineClass}
        >
          التقارير التفصيلية والـ 12
        </button>
        <button
          type="button"
          onClick={() => setSubTab('kpis')}
          className={subTab === 'kpis' ? btnPrimaryClass : btnOutlineClass}
        >
          مؤشرات الأداء والمعادلات
        </button>
      </div>

      {subTab === 'wizard' && onSaveStructuredReport && onUpdateReportMemory && (
        <GuidedReportWizard
          state={state}
          editingReport={editingStructured}
          onSaveStructuredReport={onSaveStructuredReport}
          onUpdateStructuredReport={onUpdateStructuredReport}
          onCancelEdit={() => {
            setEditingStructured(null);
            setSubTab('structuredSearch');
          }}
          onUpdateReportMemory={onUpdateReportMemory}
          onOpenVillage={onOpenVillage}
          onLogExport={onLogExport}
          showToast={showToast}
        />
      )}

      {subTab === 'structuredSearch' && (
        <SectionCard
          title={`سجل التقارير الذكية والبحث المتخصص (${filteredStructuredReports.length})`}
          subtitle="ابحث بالعزلة أو التاريخ أو القرية أو المدرسة أو المسجد، وعدّل أو اطبع ملخص أي تقرير"
          actions={
            <ExportShareMenu
              title="سجل التقارير التفاعلية المهيكلة"
              subtitle={`${sUzlahFilter === 'all' ? state.meta.uzlah : sUzlahFilter} · عدد التقارير: ${filteredStructuredReports.length}`}
              systemName={state.meta.systemName}
              headers={['العزلة', 'التاريخ', 'النوع', 'القرية', 'معد التقرير', 'الوقفات', 'المدارس', 'المساجد', 'الربط']}
              rows={filteredStructuredReports.map((r) => [
                r.uzlah || state.meta.uzlah,
                r.reportDate,
                r.reportType,
                r.villageName,
                r.reporterName,
                r.stands.length,
                r.schoolReports.filter((s) => s.didBroadcast || s.didStand || s.hasOtherActivities).length,
                r.mosqueReports.filter((m) => m.hasKhatira || m.hasQuranCircle || m.didOfficialKhutbah || m.didPostFridayStand).length,
                r.linkedSummary,
              ])}
              whatsappNumber={state.meta.whatsappNumber}
              onNotify={showToast}
              onLoggedExport={onLogExport}
            />
          }
        >
          <div className="no-print mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
            <FieldWrapper label="العزلة">
              <select value={sUzlahFilter} onChange={(e) => setSUzlahFilter(e.target.value)} className={inputClass}>
                <option value="all">جميع العُزل</option>
                {availableUzlahs.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper label="بحث نصي سريع">
              <input
                type="search"
                value={sQuery}
                onChange={(e) => setSQuery(e.target.value)}
                placeholder="عنوان، اسم، خطيب، ملاحظة..."
                className={inputClass}
              />
            </FieldWrapper>
            <FieldWrapper label="التاريخ">
              <input
                type="date"
                value={sDateFilter}
                onChange={(e) => setSDateFilter(e.target.value)}
                className={inputClass}
              />
            </FieldWrapper>
            <FieldWrapper label="القرية">
              <select value={sVillageFilter} onChange={(e) => setSVillageFilter(e.target.value)} className={inputClass}>
                <option value="all">جميع القرى</option>
                {state.villages.filter((v) => !v.archived).map((v) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper label="المدرسة">
              <select value={sSchoolFilter} onChange={(e) => setSSchoolFilter(e.target.value)} className={inputClass}>
                <option value="all">جميع المدارس</option>
                {state.schools.filter((s) => !s.archived).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper label="المسجد / الجامع">
              <select value={sMosqueFilter} onChange={(e) => setSMosqueFilter(e.target.value)} className={inputClass}>
                <option value="all">جميع المساجد</option>
                {state.mosques.filter((m) => !m.archived).map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </FieldWrapper>
            <FieldWrapper label="نوع النشاط">
              <select value={sActivityFilter} onChange={(e) => setSActivityFilter(e.target.value)} className={inputClass}>
                <option value="all">جميع الأنشطة</option>
                <option value="الوقفات">الوقفات</option>
                <option value="إذاعة مدرسية">إذاعة مدرسية</option>
                <option value="خاطرة">خاطرة</option>
                <option value="حلقة قرآن">حلقات القرآن</option>
                <option value="خطبة جمعة">خطبة الجمعة</option>
                <option value="زيارة قرية">زيارات القرى</option>
                <option value="اجتماع">الاجتماعات</option>
                <option value="دورة">الدورات</option>
              </select>
            </FieldWrapper>
          </div>

          <div className="no-print mb-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setSUzlahFilter('all');
                setSDateFilter('');
                setSVillageFilter('all');
                setSSchoolFilter('all');
                setSMosqueFilter('all');
                setSActivityFilter('all');
                setSQuery('');
              }}
              className={btnOutlineClass}
            >
              <RotateCcw className="h-4 w-4" />
              <span>مسح الفلاتر</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingStructured(null);
                setSubTab('wizard');
              }}
              className={btnTealClass}
            >
              <Sparkles className="h-4 w-4" />
              <span>إعداد تقرير ذكي جديد</span>
            </button>
          </div>

          <PaginatedDataTable
            rows={filteredStructuredReports}
            searchExtractor={(r) => `${r.uzlah} ${r.reportDate} ${r.reportType} ${r.villageName} ${r.reporterName} ${r.linkedSummary}`}
            emptyTitle="لا توجد تقارير مهيكلة محفوظة مطابقة بعد — ابدأ من تبويب «إعداد تقرير ذكي»"
            columns={[
              {
                key: 'date',
                label: 'التاريخ والنوع والعزلة',
                sortValue: (r) => r.reportDate,
                render: (r) => (
                  <div>
                    <p className="font-mono text-xs font-bold tabular-nums text-[#0F2537] dark:text-white">
                      {r.reportDate} ({r.dayName})
                    </p>
                    <p className="text-xs text-teal-700 dark:text-teal-400">
                      تقرير {r.reportType} · {r.reporterName}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {r.uzlah || state.meta.uzlah}
                      {typeof r.qualityScore === 'number' ? ` · جودة ${r.qualityScore}%` : ''}
                    </p>
                  </div>
                ),
              },
              {
                key: 'village',
                label: 'القرية والربط',
                render: (r) => (
                  <div className="text-xs">
                    {onOpenVillage && r.villageId ? (
                      <button type="button" onClick={() => onOpenVillage(r.villageId)} className="font-bold text-[#0F2537] hover:underline dark:text-white">
                        {r.villageName}
                      </button>
                    ) : (
                      <strong>{r.villageName}</strong>
                    )}
                    <p className="mt-0.5 text-slate-500">{r.linkedSummary}</p>
                  </div>
                ),
              },
              {
                key: 'counts',
                label: 'المخرجات',
                render: (r) => {
                  const sch = r.schoolReports.filter((s) => s.didBroadcast || s.didStand || s.hasOtherActivities).length;
                  const mos = r.mosqueReports.filter((m) => m.hasKhatira || m.hasQuranCircle || m.didOfficialKhutbah || m.didPostFridayStand).length;
                  const vis = r.villageVisits.filter((v) => v.visited).length;
                  return (
                    <span className="font-mono text-xs tabular-nums">
                      وقفات: {r.stands.length} · مدارس: {sch} · مساجد: {mos} · قرى: {vis}
                    </span>
                  );
                },
              },
              {
                key: 'actions',
                label: 'إجراءات',
                render: (r) => (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setViewingStructured(r)}
                      className={btnTealClass}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>عرض وطباعة</span>
                    </button>
                    {onUpdateStructuredReport && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingStructured(r);
                          setSubTab('wizard');
                        }}
                        className={btnOutlineClass}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>تعديل</span>
                      </button>
                    )}
                    {onArchiveStructured && (
                      <button
                        type="button"
                        onClick={() => onArchiveStructured(r.id, true, `تقرير ${r.reportType} (${r.reportDate})`)}
                        className={btnOutlineClass}
                      >
                        أرشفة
                      </button>
                    )}
                    {onDeleteStructured && (
                      <ConfirmDeleteButton
                        label="نقل للسلة"
                        onConfirm={() => onDeleteStructured(r.id, `تقرير ${r.reportType} (${r.reportDate})`)}
                      />
                    )}
                  </div>
                ),
              },
            ]}
          />

          <ModalDrawer
            open={Boolean(viewingStructured)}
            wide
            title={
              viewingStructured
                ? `ملخص تقرير ${viewingStructured.reportType} (${viewingStructured.uzlah || state.meta.uzlah}) — ${viewingStructured.reportDate}`
                : 'ملخص التقرير'
            }
            onClose={() => setViewingStructured(null)}
          >
            {viewingStructured && (
              <StructuredReportSummary
                report={viewingStructured}
                state={state}
                systemName={state.meta.systemName}
                onOpenVillage={onOpenVillage}
                onLogExport={onLogExport}
                showToast={showToast}
              />
            )}
          </ModalDrawer>
        </SectionCard>
      )}

      {subTab === 'comparison' && (
        <div className="space-y-5">
          {/* Executive Uzlah Snapshot */}
          <SectionCard
            title={`الملخص التنفيذي السريع للعزلة — ${compBrief.uzlah}`}
            subtitle="تغطية القرى والمدارس والمساجد والاحتياجات العاجلة والمهام المتأخرة"
            actions={
              <select
                value={compUzlah}
                onChange={(e) => {
                  setCompUzlah(e.target.value);
                  setCompFirstId('');
                  setCompSecondId('');
                }}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold dark:border-slate-600 dark:bg-slate-800"
              >
                {availableUzlahs.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            }
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 dark:border-teal-800 dark:bg-teal-950/30">
                <p className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">تغطية القرى</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#0F2537] dark:text-white">
                  {compBrief.coveredVillagesCount} / {compBrief.totalVillages} ({compBrief.coveragePct}%)
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">المدارس / المساجد</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#0F2537] dark:text-white">
                  {compBrief.activeSchoolsInReport}/{compBrief.totalSchools} · {compBrief.activeMosquesInReport}/{compBrief.totalMosques}
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-800 dark:bg-amber-950/30">
                <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">بلاغات مفتوحة</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-950 dark:text-amber-100">
                  {compBrief.openIssuesInUzlah.length}
                </p>
              </div>
              <div className="rounded-xl border border-red-200 bg-red-50/70 p-3 dark:border-red-900 dark:bg-red-950/30">
                <p className="text-[11px] font-semibold text-red-800 dark:text-red-300">مهام مفتوحة / متأخرة</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums text-red-900 dark:text-red-100">
                  {compBrief.openTasksCount} ({compBrief.overdueTasksCount} متأخرة)
                </p>
              </div>
            </div>

            {compBrief.uncoveredVillageNames.length > 0 && (
              <p className="mt-3 text-xs text-amber-800 dark:text-amber-300">
                <strong>القرى غير المغطاة في التقرير المحدد:</strong> {compBrief.uncoveredVillageNames.join('، ')}
              </p>
            )}
          </SectionCard>

          {/* Comparison Controls */}
          <SectionCard
            title="مقارنة سريعة للعزلة (تقريرين أو فترتين)"
            subtitle="قارن بين آخر تقريرين لنفس العزلة أو بين فترتين زمنيتين لرصد الإنجازات والمتأخرات والمستجدات"
            actions={
              <div className="no-print flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setCompMode('reports')}
                  className={compMode === 'reports' ? btnTealClass : btnOutlineClass}
                >
                  مقارنة تقريرين
                </button>
                <button
                  type="button"
                  onClick={() => setCompMode('periods')}
                  className={compMode === 'periods' ? btnTealClass : btnOutlineClass}
                >
                  مقارنة فترتين زمنيتين
                </button>
              </div>
            }
          >
            {compMode === 'reports' ? (
              <div className="space-y-4">
                {compReportsForUzlah.length < 2 ? (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    يوجد حالياً ({compReportsForUzlah.length}) تقرير محفوظ لـ «{compUzlah}» — يتطلب مقارنة تقريرين وجود تقريرين على الأقل في هذه العزلة، أو استخدم «مقارنة فترتين زمنيتين».
                  </p>
                ) : (
                  <>
                    <div className="no-print grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <FieldWrapper label="التقرير الأول (الأساس الأقدم)">
                        <select
                          value={resolvedFirstReport?.id || ''}
                          onChange={(e) => setCompFirstId(e.target.value)}
                          className={inputClass}
                        >
                          {compReportsForUzlah.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.reportDate} · {r.reportType} · {r.reporterName}
                            </option>
                          ))}
                        </select>
                      </FieldWrapper>
                      <FieldWrapper label="التقرير الثاني (الأحدث للمقارنة)">
                        <select
                          value={resolvedSecondReport?.id || ''}
                          onChange={(e) => setCompSecondId(e.target.value)}
                          className={inputClass}
                        >
                          {compReportsForUzlah.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.reportDate} · {r.reportType} · {r.reporterName}
                            </option>
                          ))}
                        </select>
                      </FieldWrapper>
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => {
                            if (compReportsForUzlah.length >= 2) {
                              setCompSecondId(compReportsForUzlah[0].id);
                              setCompFirstId(compReportsForUzlah[1].id);
                            }
                          }}
                          className={btnOutlineClass}
                        >
                          تحديد آخر تقريرين تلقائياً
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="no-print space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <FieldWrapper label="الفترة الأولى — من">
                    <input type="date" value={p1From} onChange={(e) => setP1From(e.target.value)} className={inputClass} />
                  </FieldWrapper>
                  <FieldWrapper label="الفترة الأولى — إلى">
                    <input type="date" value={p1To} onChange={(e) => setP1To(e.target.value)} className={inputClass} />
                  </FieldWrapper>
                  <FieldWrapper label="الفترة الثانية — من">
                    <input type="date" value={p2From} onChange={(e) => setP2From(e.target.value)} className={inputClass} />
                  </FieldWrapper>
                  <FieldWrapper label="الفترة الثانية — إلى">
                    <input type="date" value={p2To} onChange={(e) => setP2To(e.target.value)} className={inputClass} />
                  </FieldWrapper>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setP1From(shiftIsoDate(today.iso, -14));
                      setP1To(shiftIsoDate(today.iso, -8));
                      setP2From(shiftIsoDate(today.iso, -7));
                      setP2To(today.iso);
                    }}
                    className={btnOutlineClass}
                  >
                    آخر 7 أيام مقابل الأسبوع السابق
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setP1From(shiftIsoDate(today.iso, -60));
                      setP1To(shiftIsoDate(today.iso, -31));
                      setP2From(shiftIsoDate(today.iso, -30));
                      setP2To(today.iso);
                    }}
                    className={btnOutlineClass}
                  >
                    آخر 30 يوماً مقابل الشهر السابق
                  </button>
                </div>
                {compPeriodInverted && (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    ملاحظة: تاريخ البداية أحدث من تاريخ النهاية — تم تصحيح الترتيب تلقائياً أثناء المقارنة.
                  </p>
                )}
              </div>
            )}

            {comparisonResult && (
              <div className="mt-5 space-y-4">
                <div className="no-print flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      requestOwnerPermission(`طباعة مقارنة العزلة: ${comparisonResult.uzlah}`, () => {
                        triggerWindowPrintSafely({
                          bodyClass: 'printing-mortakiz-portal',
                          onBeforePrint: () => setComparisonPrintPortal(true),
                          onCleanup: () => setComparisonPrintPortal(false),
                          onUnsupported: () => {
                            const html = `<table><thead><tr><th>المؤشر</th><th>الأول</th><th>الثاني</th><th>الفارق</th></tr></thead><tbody>${comparisonResult.metrics
                              .map((m) => `<tr><td>${escapeHtml(m.label)}</td><td>${m.firstValue}</td><td>${m.secondValue}</td><td>${m.delta >= 0 ? `+${m.delta}` : m.delta}</td></tr>`)
                              .join('')}</tbody></table>`;
                            downloadPrintableHtml(
                              `مقارنة العزلة — ${comparisonResult.uzlah}`,
                              `${comparisonResult.firstLabel} مقابل ${comparisonResult.secondLabel}`,
                              html,
                              `مقارنة_${comparisonResult.uzlah}_${today.iso}.html`
                            );
                            showToast('تعذرت الطباعة المباشرة — تم تنزيل ملف HTML للطباعة');
                          },
                        });
                        onLogExport(`طباعة مقارنة العزلة (${comparisonResult.uzlah})`);
                      });
                    }}
                    className={btnPrimaryClass}
                  >
                    <Printer className="h-4 w-4" />
                    <span>طباعة المقارنة A4</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      requestOwnerPermission(`تصدير Word لمقارنة العزلة: ${comparisonResult.uzlah}`, () => {
                        const html = `<table><thead><tr><th>المؤشر</th><th>${escapeHtml(comparisonResult.firstLabel)}</th><th>${escapeHtml(comparisonResult.secondLabel)}</th><th>الفارق</th></tr></thead><tbody>${comparisonResult.metrics
                          .map((m) => `<tr><td>${escapeHtml(m.label)}</td><td>${m.firstValue}</td><td>${m.secondValue}</td><td>${m.delta >= 0 ? `+${m.delta}` : m.delta}</td></tr>`)
                          .join('')}</tbody></table><h3>ما تم إنجازه</h3><ul>${comparisonResult.completedItems.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul><h3>المتأخر وقيد المتابعة</h3><ul>${comparisonResult.delayedItems.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul><h3>المستجدات</h3><ul>${comparisonResult.newDevelopments.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`;
                        exportReportToWord(
                          `مقارنة العزلة — ${comparisonResult.uzlah}`,
                          `${comparisonResult.firstLabel} ⇄ ${comparisonResult.secondLabel}`,
                          html,
                          `مقارنة_${comparisonResult.uzlah}_${today.iso}.doc`
                        );
                        onLogExport(`تصدير Word مقارنة العزلة (${comparisonResult.uzlah})`);
                        showToast('تم تصدير مقارنة العزلة إلى Word');
                      });
                    }}
                    className={btnTealClass}
                  >
                    <FileText className="h-4 w-4" />
                    <span>تصدير Word</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      requestOwnerPermission(`نسخ مقارنة العزلة لواتساب: ${comparisonResult.uzlah}`, async () => {
                        const lines = [
                          `*${BISMILLAH}*`,
                          `*مقارنة العزلة: ${comparisonResult.uzlah}*`,
                          `• الأول: ${comparisonResult.firstLabel}`,
                          `• الثاني: ${comparisonResult.secondLabel}`,
                          '────────────────────',
                          ...comparisonResult.metrics.map(
                            (m) => `• ${m.label}: ${m.firstValue} ← ${m.secondValue} (${m.delta >= 0 ? `+${m.delta}` : m.delta})`
                          ),
                          '',
                          '*أبرز الإنجازات:*',
                          ...comparisonResult.completedItems.slice(0, 4).map((x) => `- ${x}`),
                          '*المتأخرات:*',
                          ...comparisonResult.delayedItems.slice(0, 4).map((x) => `- ${x}`),
                        ].join('\n');
                        try {
                          await navigator.clipboard.writeText(lines);
                          showToast('تم نسخ ملخص المقارنة بنجاح');
                        } catch {
                          showToast('يرجى النسخ يدوياً');
                        }
                      });
                    }}
                    className={btnOutlineClass}
                  >
                    <Copy className="h-4 w-4" />
                    <span>نسخ لواتساب</span>
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                  <table className="w-full text-right text-xs sm:text-sm">
                    <thead className="bg-slate-50 dark:bg-slate-800">
                      <tr>
                        <th className="px-3 py-2.5">المؤشر</th>
                        <th className="px-3 py-2.5">{comparisonResult.firstLabel}</th>
                        <th className="px-3 py-2.5">{comparisonResult.secondLabel}</th>
                        <th className="px-3 py-2.5">الفارق</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {comparisonResult.metrics.map((m) => (
                        <tr key={m.label}>
                          <td className="px-3 py-2.5 font-bold text-[#0F2537] dark:text-white">{m.label}</td>
                          <td className="px-3 py-2.5 font-mono tabular-nums">{m.firstValue}</td>
                          <td className="px-3 py-2.5 font-mono font-bold tabular-nums">{m.secondValue}</td>
                          <td
                            className={`px-3 py-2.5 font-mono font-bold tabular-nums ${
                              m.delta > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : m.delta < 0
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-slate-500'
                            }`}
                          >
                            {m.delta > 0 ? `+${m.delta}` : m.delta}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 text-xs dark:border-emerald-800 dark:bg-emerald-950/20">
                    <h4 className="mb-2 font-bold text-emerald-900 dark:text-emerald-200">ما تم إنجازه وتحسن</h4>
                    <ul className="space-y-1.5 text-emerald-950 dark:text-emerald-100">
                      {comparisonResult.completedItems.map((it, idx) => (
                        <li key={idx}>• {it}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 text-xs dark:border-amber-800 dark:bg-amber-950/20">
                    <h4 className="mb-2 font-bold text-amber-900 dark:text-amber-200">المتأخر وقيد المتابعة</h4>
                    <ul className="space-y-1.5 text-amber-950 dark:text-amber-100">
                      {comparisonResult.delayedItems.map((it, idx) => (
                        <li key={idx}>• {it}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 text-xs dark:border-teal-800 dark:bg-teal-950/20">
                    <h4 className="mb-2 font-bold text-teal-900 dark:text-teal-200">المستجدات والتغطية الجديدة</h4>
                    <ul className="space-y-1.5 text-teal-950 dark:text-teal-100">
                      {comparisonResult.newDevelopments.map((it, idx) => (
                        <li key={idx}>• {it}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </SectionCard>

          {comparisonPrintPortal &&
            comparisonResult &&
            typeof document !== 'undefined' &&
            createPortal(
              <div id="mortakiz-print-portal" dir="rtl" className="p-4 text-slate-900">
                <div className="mb-3 border-b-2 border-slate-800 pb-2">
                  <p className="text-xs font-bold">{BISMILLAH}</p>
                  <h1 className="mt-1 text-xl font-bold">مقارنة العزلة — {comparisonResult.uzlah}</h1>
                  <p className="text-xs">
                    {comparisonResult.firstLabel} ⇄ {comparisonResult.secondLabel} · تاريخ الطباعة: {today.iso}
                  </p>
                </div>
                <table className="mb-4 w-full border-collapse border border-slate-300 text-right text-xs">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1.5">المؤشر</th>
                      <th className="border border-slate-300 px-2 py-1.5">الأول</th>
                      <th className="border border-slate-300 px-2 py-1.5">الثاني</th>
                      <th className="border border-slate-300 px-2 py-1.5">الفارق</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparisonResult.metrics.map((m) => (
                      <tr key={m.label}>
                        <td className="border border-slate-300 px-2 py-1.5 font-bold">{m.label}</td>
                        <td className="border border-slate-300 px-2 py-1.5">{m.firstValue}</td>
                        <td className="border border-slate-300 px-2 py-1.5 font-bold">{m.secondValue}</td>
                        <td className="border border-slate-300 px-2 py-1.5">{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <h3 className="mb-1 font-bold">ما تم إنجازه</h3>
                    {comparisonResult.completedItems.map((it, idx) => (
                      <p key={idx}>• {it}</p>
                    ))}
                  </div>
                  <div>
                    <h3 className="mb-1 font-bold">المتأخر وقيد المتابعة</h3>
                    {comparisonResult.delayedItems.map((it, idx) => (
                      <p key={idx}>• {it}</p>
                    ))}
                  </div>
                  <div>
                    <h3 className="mb-1 font-bold">المستجدات</h3>
                    {comparisonResult.newDevelopments.map((it, idx) => (
                      <p key={idx}>• {it}</p>
                    ))}
                  </div>
                </div>
              </div>,
              document.body
            )}
        </div>
      )}

      {subTab === 'dailyUnified' && (
        <div className="space-y-5">
          {/* Unified Live KPI Summary Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 dark:border-teal-800 dark:bg-teal-950/30">
              <div className="flex items-center justify-between text-xs font-semibold text-teal-800 dark:text-teal-300">
                <span>ملخص اليوم ({today.iso})</span>
                <CalendarDays className="h-4 w-4" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#0F2537] dark:text-white">
                {formatNum(todaySummaryCount)} إدخال
              </p>
              <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                السجلات المسجلة أو المحدّثة بتاريخ اليوم
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>إجمالي الإدخالات المطابقة</span>
                <BarChart3 className="h-4 w-4 text-teal-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#0F2537] dark:text-white">
                {formatNum(filteredUnified.length)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                من أصل {formatNum(unifiedEntries.length)} سجل نشط في كل الأقسام
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>إجمالي الأقسام النشطة</span>
                <Layers className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#0F2537] dark:text-white">
                {formatNum(activeSectionsCount)} / {formatNum(sectionOptions.length)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                يشمل الأقسام الأساسية والأقسام المخصصة
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">آخر نشاط مسجل</p>
              <p className="mt-2 truncate text-sm font-bold text-[#0F2537] dark:text-white">
                {filteredUnified[0]?.title || 'لا توجد إدخالات مطابقة'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {filteredUnified[0] ? `${filteredUnified[0].sectionLabel} · ${filteredUnified[0].date}` : '-'}
              </p>
            </div>
          </div>

          {/* Unified Filters & Export/Share */}
          <SectionCard
            title="التقارير اليومية الشاملة الموحّدة"
            subtitle="عرض تلقائي مباشر يجمع كل الأقسام والوحدات والبنود والأقسام المخصصة في شاشة واحدة مع تحديث فوري"
            actions={
              <ExportShareMenu
                title="التقرير اليومي الشامل"
                subtitle={`${unifiedUzlah === 'all' ? state.meta.uzlah : unifiedUzlah} · البيانات المفلترة`}
                systemName={state.meta.systemName}
                headers={['القسم', 'البيان / العنوان', 'القرية / العزلة', 'التاريخ', 'الحالة', 'التفاصيل']}
                rows={unifiedExportRows}
                whatsappNumber={state.meta.whatsappNumber}
                onNotify={showToast}
                onLoggedExport={onLogExport}
              />
            }
          >
            <div className="no-print mb-4 flex flex-wrap items-center gap-2">
              {[
                { id: 'today', label: 'اليوم' },
                { id: 'week', label: 'الأسبوع (7 أيام)' },
                { id: 'month', label: 'الشهر (30 يوماً)' },
                { id: 'all', label: 'الكل' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPeriodFilter(p.id as 'today' | 'week' | 'month' | 'all');
                    setUnifiedFrom('');
                    setUnifiedTo('');
                  }}
                  className={periodFilter === p.id && !unifiedFrom && !unifiedTo ? btnTealClass : btnOutlineClass}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setPeriodFilter('all');
                  setUnifiedUzlah('all');
                  setUnifiedSection('all');
                  setUnifiedVillage('all');
                  setUnifiedStatus('all');
                  setUnifiedQuery('');
                  setUnifiedFrom('');
                  setUnifiedTo('');
                }}
                className={btnOutlineClass}
              >
                <RotateCcw className="h-4 w-4" />
                <span>إعادة ضبط الفلاتر</span>
              </button>
            </div>

            {unifiedDateInverted && (
              <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                <span>تنبيه التاريخ: «من تاريخ» أحدث من «إلى تاريخ» — تم عكس النطاق تلقائياً أثناء الفلترة.</span>
                <button
                  type="button"
                  onClick={() => {
                    setUnifiedFrom(unifiedTo);
                    setUnifiedTo(unifiedFrom);
                  }}
                  className="font-bold underline"
                >
                  تصحيح الترتيب
                </button>
              </div>
            )}

            <div className="no-print mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
              <FieldWrapper label="العزلة">
                <select value={unifiedUzlah} onChange={(e) => setUnifiedUzlah(e.target.value)} className={inputClass}>
                  <option value="all">جميع العُزل</option>
                  {availableUzlahs.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper label="البحث الفوري في كل الأقسام">
                <input
                  type="search"
                  value={unifiedQuery}
                  onChange={(e) => setUnifiedQuery(e.target.value)}
                  placeholder="ابحث بالاسم، القرية، الحقول..."
                  className={inputClass}
                />
              </FieldWrapper>
              <FieldWrapper label="القسم">
                <select value={unifiedSection} onChange={(e) => setUnifiedSection(e.target.value)} className={inputClass}>
                  <option value="all">كل الأقسام ({unifiedEntries.length})</option>
                  {sectionOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label} ({opt.count})
                    </option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper label="القرية">
                <select value={unifiedVillage} onChange={(e) => setUnifiedVillage(e.target.value)} className={inputClass}>
                  <option value="all">كل القرى والنطاقات</option>
                  <option value="العزلة عموماً">العزلة عموماً</option>
                  {state.villages.filter((v) => !v.archived).map((v) => (
                    <option key={v.id} value={v.name}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper label="الحالة">
                <select value={unifiedStatus} onChange={(e) => setUnifiedStatus(e.target.value)} className={inputClass}>
                  <option value="all">جميع الحالات</option>
                  {statusChoices.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper label="من تاريخ">
                <input type="date" value={unifiedFrom} onChange={(e) => setUnifiedFrom(e.target.value)} className={inputClass} />
              </FieldWrapper>
              <FieldWrapper label="إلى تاريخ">
                <input type="date" value={unifiedTo} onChange={(e) => setUnifiedTo(e.target.value)} className={inputClass} />
              </FieldWrapper>
            </div>

            {/* Visual Charts + Latest Activities */}
            <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <h3 className="mb-3 text-xs font-bold text-[#0F2537] dark:text-white">
                  الرسم البياني: توزيع الإدخالات حسب الأقسام
                </h3>
                {sectionChartRows.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد بيانات للعرض ضمن الفلتر الحالي.</p>
                ) : (
                  <div className="space-y-2.5">
                    {sectionChartRows.map((bar) => (
                      <div key={bar.label} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="truncate font-medium">{bar.label}</span>
                          <span className="font-mono font-bold tabular-nums text-teal-700 dark:text-teal-400">
                            {formatNum(bar.count)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-teal-600 transition-all"
                            style={{ width: `${Math.max(4, bar.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <h3 className="mb-3 text-xs font-bold text-[#0F2537] dark:text-white">
                  توزيع الحالات والجاهزية
                </h3>
                {statusChartRows.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد بيانات للعرض ضمن الفلتر الحالي.</p>
                ) : (
                  <div className="space-y-2.5">
                    {statusChartRows.map((bar) => (
                      <div key={bar.label} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="truncate font-medium">{bar.label}</span>
                          <span className="font-mono font-bold tabular-nums text-[#0F2537] dark:text-slate-200">
                            {formatNum(bar.count)} ({bar.sharePct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-[#0F2537] transition-all dark:bg-amber-400"
                            style={{ width: `${Math.max(4, bar.sharePct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <h3 className="mb-3 text-xs font-bold text-[#0F2537] dark:text-white">
                  آخر النشاطات والإضافات عبر الأقسام
                </h3>
                {filteredUnified.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد نشاطات مطابقة.</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {filteredUnified.slice(0, 5).map((item) => (
                      <li key={item.id} className="border-b border-slate-100 pb-2 last:border-0 last:pb-0 dark:border-slate-800">
                        <p className="truncate font-semibold text-[#0F2537] dark:text-white">{item.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {item.sectionLabel} · {item.village} · {item.date}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <PaginatedDataTable
              rows={filteredUnified}
              pageSize={12}
              searchExtractor={(r) => r.searchBlob}
              emptyTitle="لا توجد سجلات مطابقة للفلاتر المختارة في التقرير اليومي الشامل"
              columns={[
                {
                  key: 'section',
                  label: 'القسم',
                  sortValue: (r) => r.sectionLabel,
                  render: (r) => (
                    <span className="inline-block rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold text-[#0F2537] dark:bg-slate-800 dark:text-teal-300">
                      {r.sectionLabel}
                    </span>
                  ),
                },
                {
                  key: 'title',
                  label: 'البيان / العنوان',
                  sortValue: (r) => r.title,
                  render: (r) => (
                    <div>
                      <strong className="text-[#0F2537] dark:text-white">{r.title}</strong>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{r.details}</p>
                    </div>
                  ),
                },
                {
                  key: 'village',
                  label: 'القرية / النطاق',
                  sortValue: (r) => r.village,
                  render: (r) => <span className="text-xs">{r.village}</span>,
                },
                {
                  key: 'date',
                  label: 'التاريخ',
                  sortValue: (r) => r.date,
                  render: (r) => <span className="font-mono text-xs tabular-nums">{r.date}</span>,
                },
                {
                  key: 'status',
                  label: 'الحالة',
                  sortValue: (r) => r.status,
                  render: (r) => <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">{r.status}</span>,
                },
              ]}
            />
          </SectionCard>
        </div>
      )}

      {subTab === 'reports' && (
        <>
          <SectionCard title="توليد التقارير الرسمية من البيانات الفعلية" subtitle="حدد العزلة ونوع التقرير والفترة الزمنية والقرية والوحدة والحالة ثم اطبع أو صدّر بالصيغة المطلوبة">
            {repDateInverted && (
              <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                <span>تنبيه التاريخ: «من تاريخ» أحدث من «إلى تاريخ» — تم عكس النطاق تلقائياً أثناء الفلترة.</span>
                <button
                  type="button"
                  onClick={() => {
                    setFromDate(toDate);
                    setToDate(fromDate);
                  }}
                  className="font-bold underline"
                >
                  تصحيح الترتيب
                </button>
              </div>
            )}

            <div className="no-print grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <FieldWrapper label="العزلة">
                <select value={repUzlahFilter} onChange={(e) => setRepUzlahFilter(e.target.value)} className={inputClass}>
                  <option value="all">جميع العُزل</option>
                  {availableUzlahs.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper label="نوع التقرير">
                <select value={reportKind} onChange={(e) => setReportKind(e.target.value)} className={inputClass}>
                  {REPORT_KINDS.map((k) => (
                    <option key={k.id} value={k.id}>{k.label}</option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper label="من تاريخ">
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputClass} />
              </FieldWrapper>
              <FieldWrapper label="إلى تاريخ">
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputClass} />
              </FieldWrapper>
              <FieldWrapper label="القرية">
                <select value={villageFilter} onChange={(e) => setVillageFilter(e.target.value)} className={inputClass}>
                  <option value="all">جميع القرى</option>
                  {state.villages.filter((v) => !v.archived).map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper label="الوحدة">
                <select value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)} className={inputClass}>
                  <option value="all">جميع الوحدات</option>
                  {state.units.filter((u) => !u.archived).map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper label="الحالة">
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass}>
                  <option value="all">جميع الحالات</option>
                  <option>جديد</option><option>قيد التنفيذ</option><option>قيد المعالجة</option><option>منفذ</option><option>مكتمل</option><option>مكتملة</option><option>متأخرة</option><option>مؤجل</option>
                </select>
              </FieldWrapper>
            </div>

            <div className="no-print mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <ExportShareMenu
                title={currentKindLabel}
                subtitle={`${repUzlahFilter === 'all' ? state.meta.uzlah : repUzlahFilter} · البيانات المفلترة`}
                systemName={state.meta.systemName}
                headers={exportMatrix.headers}
                rows={exportMatrix.rows}
                whatsappNumber={state.meta.whatsappNumber}
                onNotify={showToast}
                onLoggedExport={onLogExport}
              />
              <button
                type="button"
                onClick={() => {
                  if (exportMatrix.rows.length === 0) {
                    showToast('لا توجد سجلات مطابقة للطباعة ضمن الفلاتر الحالية');
                    return;
                  }
                  const activeUzlahName = repUzlahFilter === 'all' ? state.meta.uzlah : repUzlahFilter;
                  requestOwnerPermission(`طباعة التقرير: ${currentKindLabel}`, () => {
                    triggerWindowPrintSafely({
                      bodyClass: 'printing-mortakiz-portal',
                      onBeforePrint: () => setQuickPrintPortal(true),
                      onCleanup: () => setQuickPrintPortal(false),
                      onUnsupported: () => {
                        const tableHtml = `<table><thead><tr>${exportMatrix.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${exportMatrix.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
                        downloadPrintableHtml(
                          currentKindLabel,
                          `${activeUzlahName} · ${today.iso}`,
                          tableHtml,
                          `${currentKindLabel}_${today.iso}.html`
                        );
                        showToast('تعذرت الطباعة المباشرة — تم تنزيل ملف HTML جاهز للطباعة');
                      },
                    });
                    onLogExport(`${currentKindLabel} (طباعة/PDF)`);
                  });
                }}
                className={btnPrimaryClass}
              >
                <Printer className="h-4 w-4" />
                <span>طباعة A4</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (exportMatrix.rows.length === 0) {
                    showToast('لا توجد سجلات مطابقة لتصدير صفحة الطباعة');
                    return;
                  }
                  const activeUzlahName = repUzlahFilter === 'all' ? state.meta.uzlah : repUzlahFilter;
                  requestOwnerPermission(`تنزيل صفحة طباعة HTML: ${currentKindLabel}`, () => {
                    const tableHtml = `<table><thead><tr>${exportMatrix.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${exportMatrix.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
                    downloadPrintableHtml(
                      currentKindLabel,
                      `${activeUzlahName} · ${today.iso}`,
                      tableHtml,
                      `${currentKindLabel}_${today.iso}.html`
                    );
                    onLogExport(`${currentKindLabel} (HTML للطباعة)`);
                    showToast('تم تنزيل صفحة HTML جاهزة للطباعة والمشاركة');
                  });
                }}
                className={btnOutlineClass}
              >
                <FileText className="h-4 w-4" />
                <span>HTML للطباعة</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (exportMatrix.rows.length === 0) {
                    showToast('لا توجد سجلات مطابقة لتصدير Word');
                    return;
                  }
                  requestOwnerPermission(`تصدير Word: ${currentKindLabel}`, () => {
                    const activeUzlahName = repUzlahFilter === 'all' ? state.meta.uzlah : repUzlahFilter;
                    const htmlTable = `<table><thead><tr>${exportMatrix.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${exportMatrix.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
                    exportReportToWord(currentKindLabel, `${activeUzlahName} · ${today.iso}`, htmlTable, `${currentKindLabel}_${today.iso}.doc`);
                    onLogExport(`${currentKindLabel} (Word)`);
                    showToast('تم تصدير التقرير بصيغة Word');
                  });
                }}
                className={btnTealClass}
              >
                <FileText className="h-4 w-4" />
                <span>تصدير Word</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  requestOwnerPermission(`تصدير CSV: ${currentKindLabel}`, () => {
                    exportRowsToCsv(exportMatrix.headers, exportMatrix.rows, `${currentKindLabel}_${today.iso}.csv`);
                    onLogExport(`${currentKindLabel} (CSV)`);
                    showToast('تم تصدير التقرير بصيغة CSV');
                  })
                }
                className={btnOutlineClass}
              >
                <Download className="h-4 w-4" />
                <span>تصدير CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  requestOwnerPermission(`تصدير Excel: ${currentKindLabel}`, () => {
                    exportRowsToExcelHtml(currentKindLabel, exportMatrix.headers, exportMatrix.rows, `${currentKindLabel}_${today.iso}.xls`);
                    onLogExport(`${currentKindLabel} (Excel)`);
                    showToast('تم تصدير التقرير بصيغة Excel');
                  })
                }
                className={btnOutlineClass}
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>تصدير Excel</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  requestOwnerPermission(`تصدير JSON: ${currentKindLabel}`, () => {
                    downloadBlob(JSON.stringify({ report: currentKindLabel, uzlah: repUzlahFilter, generatedAt: new Date().toISOString(), rows: exportMatrix.rows }, null, 2), `${currentKindLabel}_${today.iso}.json`, 'application/json');
                    onLogExport(`${currentKindLabel} (JSON)`);
                    showToast('تم تصدير التقرير بصيغة JSON');
                  })
                }
                className={btnOutlineClass}
              >
                <span>تصدير JSON</span>
              </button>
              <button type="button" onClick={handleCopyWhatsapp} className={btnOutlineClass}>
                <Copy className="h-4 w-4" />
                <span>نسخ لـ WhatsApp</span>
              </button>
            </div>
          </SectionCard>

          {/* Printable Preview */}
          <div className="print-only-area rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
              <div>
                <p className="text-xs font-bold text-teal-700 dark:text-teal-400">{BISMILLAH}</p>
                <h3 className="mt-1 text-lg font-bold text-[#0F2537] dark:text-white">{currentKindLabel}</h3>
                <p className="text-xs text-slate-500">{repUzlahFilter === 'all' ? state.meta.uzlah : repUzlahFilter} · {state.meta.district} · {state.meta.governorate}</p>
              </div>
              <div className="text-left text-xs text-slate-600 dark:text-slate-300">
                <p>التاريخ: {today.dayName} {today.hijri} ({today.iso})</p>
                <p>السجلات المطابقة: {exportMatrix.rows.length}</p>
                <p>الاعتماد: {state.central.managerName}</p>
              </div>
            </div>

            {exportMatrix.rows.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">لا توجد سجلات مطابقة للفلاتر المحددة في هذا التقرير.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                      {exportMatrix.headers.map((h) => (
                        <th key={h} className="px-3 py-2.5 font-bold">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {exportMatrix.rows.map((row, idx) => (
                      <tr key={idx}>
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-3 py-2.5">{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {quickPrintPortal &&
            exportMatrix.rows.length > 0 &&
            typeof document !== 'undefined' &&
            createPortal(
              <div id="mortakiz-print-portal" dir="rtl" className="p-4 text-slate-900">
                <div className="mb-3 flex items-start justify-between border-b-2 border-slate-800 pb-2">
                  <div>
                    <p className="text-xs font-bold">{BISMILLAH}</p>
                    <h1 className="mt-1 text-xl font-bold">{currentKindLabel}</h1>
                    <p className="text-xs">
                      {repUzlahFilter === 'all' ? state.meta.uzlah : repUzlahFilter} · {state.meta.district} · {state.meta.governorate}
                    </p>
                  </div>
                  <div className="text-left text-xs">
                    <p>التاريخ: {today.dayName} {today.hijri} ({today.iso})</p>
                    <p>السجلات: {exportMatrix.rows.length}</p>
                    <p>الاعتماد: {state.central.managerName}</p>
                  </div>
                </div>
                <table className="w-full border-collapse border border-slate-300 text-right text-xs">
                  <thead>
                    <tr className="bg-slate-100">
                      {exportMatrix.headers.map((h) => (
                        <th key={h} className="border border-slate-300 px-2 py-1.5 font-bold">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {exportMatrix.rows.map((row, idx) => (
                      <tr key={idx}>
                        {row.map((cell, ci) => (
                          <td key={ci} className="border border-slate-300 px-2 py-1.5">{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>,
              document.body
            )}
        </>
      )}

      {subTab === 'kpis' && (
        <div className="space-y-4">
          <SectionCard
            title={`الملخص التنفيذي السريع — ${activeUzlahBrief.uzlah}`}
            subtitle={`ملخص مؤشرات العزلة: المهام المفتوحة (${activeUzlahBrief.openTasksCount}، متأخرة ${activeUzlahBrief.overdueTasksCount}) والبلاغات (${activeUzlahBrief.openIssuesInUzlah.length})`}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                <p className="text-slate-500">إجمالي قرى العزلة</p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums">{activeUzlahBrief.totalVillages}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                <p className="text-slate-500">المدارس / المساجد</p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums">{activeUzlahBrief.totalSchools} / {activeUzlahBrief.totalMosques}</p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/30">
                <p className="text-amber-800 dark:text-amber-300">بلاغات مفتوحة</p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums">{activeUzlahBrief.openIssuesInUzlah.length}</p>
              </div>
              <div className="rounded-xl border border-red-200 bg-red-50/60 p-3 text-xs dark:border-red-900 dark:bg-red-950/30">
                <p className="text-red-800 dark:text-red-300">مهام متأخرة</p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums">{activeUzlahBrief.overdueTasksCount}</p>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="مؤشرات الأداء الفعلية والشفافة"
            subtitle="جميع المؤشرات محسوبة مباشرة من السجلات الفعلية مع إمكانية التصفية حسب العزلة والفترة الزمنية"
            actions={
              <div className="flex flex-wrap gap-2">
                <select value={kpiUzlahFilter} onChange={(e) => setKpiUzlahFilter(e.target.value)} className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold dark:border-slate-600 dark:bg-slate-800">
                  <option value="all">جميع العُزل</option>
                  {availableUzlahs.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
                <select value={kpiDays} onChange={(e) => setKpiDays(Number(e.target.value) as 7 | 30 | 90 | 365)} className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold dark:border-slate-600 dark:bg-slate-800">
                  <option value={7}>آخر 7 أيام</option>
                  <option value={30}>آخر 30 يوماً</option>
                  <option value={90}>آخر 90 يوماً</option>
                  <option value={365}>آخر سنة</option>
                </select>
              </div>
            }
          >
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="w-full text-right text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800">
                  <tr>
                    <th className="px-4 py-3">المؤشر</th>
                    <th className="px-4 py-3">القيمة الفعلية</th>
                    <th className="px-4 py-3">مصدر البيانات</th>
                    <th className="px-4 py-3">طريقة الحساب</th>
                    <th className="px-4 py-3">حالة اكتمال البيانات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {kpiRows.map((k, idx) => (
                    <tr key={idx}>
                      <td className="px-4 py-3 font-bold text-[#0F2537] dark:text-white">{k.name}</td>
                      <td className="px-4 py-3 font-mono font-bold tabular-nums text-teal-700 dark:text-teal-400">{k.value}</td>
                      <td className="px-4 py-3 text-xs">{k.source}</td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{k.formula}</td>
                      <td className="px-4 py-3 text-xs">
                        <span className={k.completeness.startsWith('مكتمل') ? 'text-emerald-700 dark:text-emerald-400' : 'font-semibold text-amber-700 dark:text-amber-400'}>
                          {k.completeness}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
};
