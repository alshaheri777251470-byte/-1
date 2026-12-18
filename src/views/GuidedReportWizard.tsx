import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FilePlus2,
  GraduationCap,
  Layers,
  LayoutTemplate,
  MapPin,
  Megaphone,
  Plus,
  RotateCcw,
  Save,
  SkipForward,
  Sparkles,
  Users,
} from 'lucide-react';
import { SmartNameInput } from '../components/SmartNameInput';
import { StructuredReportSummary } from '../components/StructuredReportSummary';
import { btnOutlineClass, btnPrimaryClass, btnTealClass, FieldWrapper, inputClass, SectionCard } from '../components/UIPrimitives';
import { useDraftAutoSave } from '../hooks/useDraftAutoSave';
import {
  MortakizState,
  ReportSmartMemory,
  StructuredCourseItem,
  StructuredMeetingItem,
  StructuredModuleTopicAnswer,
  StructuredMosqueReport,
  StructuredQuranCircleItem,
  StructuredReport,
  StructuredReportTemplatePreset,
  StructuredReportType,
  StructuredSchoolReport,
  StructuredStandItem,
  StructuredVillageVisitReport,
} from '../types/mortakiz';
import { formatNum, getTodayInfo, normalizeArabicSearch, uid } from '../utils/dateAndId';
import {
  buildAllOtherAppTopics,
  computeUzlahExecutiveBrief,
  emptyReportMemory,
  evaluateStructuredReportQuality,
  extractAllCanonicalNames,
  filterMosquesByUzlah,
  filterSchoolsByUzlah,
  filterVillagesByUzlah,
  getAutoFillForMosque,
  getAutoFillForSchool,
  getAutoFillForVillage,
  getAvailableUzlahs,
  getStructuredReportTemplates,
  isFridayIsoDate,
  isGenericPlaceholderName,
  normalizeUzlahName,
  SUGGESTED_NEW_REPORT_SECTIONS,
} from '../utils/smartReportMemory';

interface WizardDraft {
  step: number;
  reportDate: string;
  uzlah: string;
  villageId: string;
  reporterName: string;
  reportType: StructuredReportType;
  standsEnabled: boolean;
  standsCount: number;
  stands: StructuredStandItem[];
  schoolIndex: number;
  schoolReportsMap: Record<string, StructuredSchoolReport>;
  schoolBackfillsMap: Record<string, { principal?: string; studentsCount?: number }>;
  mosqueIndex: number;
  mosqueReportsMap: Record<string, StructuredMosqueReport>;
  mosqueBackfillsMap: Record<string, { khatib?: string; caretaker?: string }>;
  villageIndex: number;
  villageVisitsMap: Record<string, StructuredVillageVisitReport>;
  meetingsEnabled: boolean;
  meetingsCount: number;
  meetings: StructuredMeetingItem[];
  coursesEnabled: boolean;
  coursesCount: number;
  courses: StructuredCourseItem[];
  extraModulesMap: Record<string, StructuredModuleTopicAnswer>;
  summaryNotes: string;
  templateKey?: string;
}

const REPORT_TYPES: StructuredReportType[] = ['يومي', 'أسبوعي', 'شهري', 'نشاط', 'زيارة', 'طارئ'];

const WIZARD_STEPS = [
  { id: 1, title: 'بيانات التقرير', icon: CalendarDays },
  { id: 2, title: 'الوقفات', icon: Megaphone },
  { id: 3, title: 'المدارس', icon: GraduationCap },
  { id: 4, title: 'الجوامع والمساجد', icon: Building2 },
  { id: 5, title: 'القرى', icon: MapPin },
  { id: 6, title: 'الاجتماعات', icon: Users },
  { id: 7, title: 'الدورات', icon: Sparkles },
  { id: 8, title: 'باقي الأقسام والمقترحات', icon: Layers },
  { id: 9, title: 'الملخص والاعتماد', icon: CheckCircle2 },
];

function getDateLabels(isoDate: string) {
  const days = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const parsed = isoDate ? new Date(`${isoDate}T12:00:00`) : new Date();
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const dayName = days[safeDate.getDay()];
  let hijri = '';
  try {
    hijri = new Intl.DateTimeFormat('ar-SA-u-ca-islamic', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(safeDate);
  } catch {
    hijri = '';
  }
  return { dayName, hijri, isFriday: safeDate.getDay() === 5 };
}

async function readCompactImageAttachment(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!file.type.startsWith('image/') || dataUrl.length < 180000) {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxSide = 960;
        const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * ratio));
        canvas.height = Math.max(1, Math.round(img.height * ratio));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

function makeEmptyStand(defaultLeader = '', defaultVillageId = '', defaultVillageName = ''): StructuredStandItem {
  return {
    id: uid('st'),
    locationType: 'قرية',
    locationId: defaultVillageId,
    locationName: defaultVillageName,
    villageId: defaultVillageId,
    villageName: defaultVillageName,
    title: '',
    summary: '',
    attendeesCount: 0,
    leaderName: defaultLeader,
    notes: '',
  };
}

function makeEmptyMeeting(defaultDate: string, defaultPlace: string, defaultOrganizer: string, villageId: string, villageName: string): StructuredMeetingItem {
  return {
    id: uid('mtg'),
    date: defaultDate,
    place: defaultPlace,
    villageId,
    villageName,
    attendees: '',
    attendeesCount: 0,
    agenda: '',
    decisions: '',
    organizer: defaultOrganizer,
    notes: '',
  };
}

function makeEmptyCourse(defaultTrainer: string, villageId: string, villageName: string): StructuredCourseItem {
  return {
    id: uid('crs'),
    title: '',
    locationType: 'قرية',
    locationId: villageId,
    locationName: villageName,
    villageId,
    villageName,
    traineesCount: 0,
    trainerName: defaultTrainer,
    duration: '',
    notes: '',
  };
}

function createInitialDraft(state: MortakizState): WizardDraft {
  const today = getTodayInfo();
  const mem = state.reportMemory || emptyReportMemory();
  const defaultUzlah = normalizeUzlahName(mem.lastUzlahUsed || state.meta.uzlah, state.meta.uzlah);
  const uzlahVillages = filterVillagesByUzlah(state, defaultUzlah);
  const activeVillages = uzlahVillages.length > 0 ? uzlahVillages : state.villages.filter((v) => !v.archived);
  const firstVillage = activeVillages[0];
  const defaultReporter = mem.lastReporterName || state.central.managerName || '';

  return {
    step: 1,
    reportDate: today.iso,
    uzlah: firstVillage?.uzlah || defaultUzlah,
    villageId: firstVillage?.id || '',
    reporterName: defaultReporter,
    reportType: 'يومي',
    standsEnabled: false,
    standsCount: 1,
    stands: [],
    schoolIndex: 0,
    schoolReportsMap: {},
    schoolBackfillsMap: {},
    mosqueIndex: 0,
    mosqueReportsMap: {},
    mosqueBackfillsMap: {},
    villageIndex: 0,
    villageVisitsMap: {},
    meetingsEnabled: false,
    meetingsCount: 1,
    meetings: [],
    coursesEnabled: false,
    coursesCount: 1,
    courses: [],
    extraModulesMap: {},
    summaryNotes: '',
    templateKey: undefined,
  };
}

function buildDraftFromStructuredReport(report: StructuredReport, state: MortakizState): WizardDraft {
  const schoolReportsMap: Record<string, StructuredSchoolReport> = {};
  report.schoolReports.forEach((sr) => {
    schoolReportsMap[sr.schoolId] = sr;
  });
  const mosqueReportsMap: Record<string, StructuredMosqueReport> = {};
  report.mosqueReports.forEach((mr) => {
    mosqueReportsMap[mr.mosqueId] = mr;
  });
  const villageVisitsMap: Record<string, StructuredVillageVisitReport> = {};
  report.villageVisits.forEach((vv) => {
    villageVisitsMap[vv.villageId] = vv;
  });
  const extraModulesMap: Record<string, StructuredModuleTopicAnswer> = {};
  report.extraModules.forEach((em) => {
    extraModulesMap[em.moduleKey] = em;
  });

  return {
    step: 1,
    reportDate: report.reportDate,
    uzlah: normalizeUzlahName(report.uzlah, state.meta.uzlah),
    villageId: report.villageId || '',
    reporterName: report.reporterName,
    reportType: report.reportType,
    standsEnabled: report.standsEnabled,
    standsCount: Math.max(1, report.stands.length),
    stands: report.stands,
    schoolIndex: 0,
    schoolReportsMap,
    schoolBackfillsMap: {},
    mosqueIndex: 0,
    mosqueReportsMap,
    mosqueBackfillsMap: {},
    villageIndex: 0,
    villageVisitsMap,
    meetingsEnabled: report.meetingsEnabled,
    meetingsCount: Math.max(1, report.meetings.length),
    meetings: report.meetings,
    coursesEnabled: report.coursesEnabled,
    coursesCount: Math.max(1, report.courses.length),
    courses: report.courses,
    extraModulesMap,
    summaryNotes: report.summaryNotes || '',
    templateKey: report.templateKey,
  };
}

export const GuidedReportWizard: React.FC<{
  state: MortakizState;
  editingReport?: StructuredReport | null;
  onSaveStructuredReport: (payload: {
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
  onCancelEdit?: () => void;
  onUpdateReportMemory: (updater: (prev: ReportSmartMemory) => ReportSmartMemory, logLabel?: string) => void;
  onOpenVillage?: (villageId: string) => void;
  onLogExport?: (label: string) => void;
  showToast: (msg: string) => void;
}> = ({
  state,
  editingReport,
  onSaveStructuredReport,
  onUpdateStructuredReport,
  onCancelEdit,
  onUpdateReportMemory,
  onOpenVillage,
  onLogExport,
  showToast,
}) => {
  const [draft, setDraft] = useState<WizardDraft>(() =>
    editingReport ? buildDraftFromStructuredReport(editingReport, state) : createInitialDraft(state)
  );
  const [customUzlahInput, setCustomUzlahInput] = useState(false);
  const [localAliases, setLocalAliases] = useState<Record<string, string>>(
    () => state.reportMemory?.nameAliases || {}
  );
  const [savedReport, setSavedReport] = useState<StructuredReport | null>(null);

  useEffect(() => {
    if (editingReport) {
      setSavedReport(null);
      setDraft(buildDraftFromStructuredReport(editingReport, state));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingReport?.id]);

  const availableUzlahs = useMemo(() => getAvailableUzlahs(state), [state]);
  const effectiveUzlah = useMemo(
    () => normalizeUzlahName(draft.uzlah, state.meta.uzlah),
    [draft.uzlah, state.meta.uzlah]
  );
  const activeVillages = useMemo(() => filterVillagesByUzlah(state, effectiveUzlah), [state, effectiveUzlah]);
  const activeSchools = useMemo(() => filterSchoolsByUzlah(state, effectiveUzlah), [state, effectiveUzlah]);
  const activeMosques = useMemo(() => filterMosquesByUzlah(state, effectiveUzlah), [state, effectiveUzlah]);
  const allActiveVillages = useMemo(() => state.villages.filter((v) => !v.archived), [state.villages]);
  const canonicalNames = useMemo(() => extractAllCanonicalNames(state), [state]);
  const otherTopics = useMemo(() => buildAllOtherAppTopics(state, effectiveUzlah), [state, effectiveUzlah]);
  const templates = useMemo(() => getStructuredReportTemplates(state, effectiveUzlah), [state, effectiveUzlah]);

  const safeSchoolIdx = activeSchools.length > 0 ? Math.min(draft.schoolIndex, activeSchools.length - 1) : 0;
  const safeMosqueIdx = activeMosques.length > 0 ? Math.min(draft.mosqueIndex, activeMosques.length - 1) : 0;
  const safeVillageIdx = activeVillages.length > 0 ? Math.min(draft.villageIndex, activeVillages.length - 1) : 0;

  const draftKey = editingReport
    ? `draft_structured_edit_${editingReport.id}`
    : 'draft_structured_report_wizard_v1';

  const { clearDraft } = useDraftAutoSave(
    draftKey,
    draft,
    (restored) => {
      if (restored && typeof restored === 'object' && typeof restored.step === 'number') {
        setDraft((prev) => ({ ...prev, ...restored }));
      }
    },
    !savedReport
  );

  const memory = state.reportMemory || emptyReportMemory();
  const mergedAliases = useMemo(() => ({ ...memory.nameAliases, ...localAliases }), [memory.nameAliases, localAliases]);

  const registerAlias = (variant: string, target: string) => {
    const cleanVar = variant.trim().toLowerCase();
    if (!cleanVar || !target.trim()) return;
    setLocalAliases((p) => ({ ...p, [cleanVar]: target.trim() }));
    onUpdateReportMemory((prev) => ({
      ...prev,
      nameAliases: { ...prev.nameAliases, [cleanVar]: target.trim() },
      canonicalNames: Array.from(new Set([...(prev.canonicalNames || []), target.trim()])),
    }));
  };

  const selectedVillage = activeVillages.find((v) => v.id === draft.villageId) || activeVillages[0];
  const villageAutoFill = selectedVillage ? getAutoFillForVillage(state, selectedVillage) : null;
  const dateInfo = getDateLabels(draft.reportDate);
  const isFriday = isFridayIsoDate(draft.reportDate);

  const handleUzlahChange = (nextUzlahRaw: string) => {
    const clean = nextUzlahRaw.trim() || state.meta.uzlah;
    const nextVillages = filterVillagesByUzlah(state, clean);
    setDraft((d) => ({
      ...d,
      uzlah: nextUzlahRaw,
      villageId: nextVillages.some((v) => v.id === d.villageId) ? d.villageId : nextVillages[0]?.id || '',
      schoolIndex: 0,
      mosqueIndex: 0,
      villageIndex: 0,
    }));
  };

  const applyTemplatePreset = (tpl: StructuredReportTemplatePreset) => {
    const defLeader = memory.lastStandLeader || draft.reporterName || state.central.managerName;
    const defOrg = memory.lastMeetingOrganizer || draft.reporterName || state.central.managerName;
    const defTrainer = memory.lastCourseTrainer || draft.reporterName || state.central.managerName;
    const vName = selectedVillage?.name || effectiveUzlah;
    const vId = selectedVillage?.id || '';

    setDraft((d) => {
      const nextStands =
        tpl.enableStands && d.stands.length === 0
          ? [
              {
                ...makeEmptyStand(defLeader, vId, vName),
                title: tpl.defaultStandTitle || '',
                summary: tpl.defaultStandSummary || '',
              },
            ]
          : d.stands;

      const nextMeetings =
        tpl.enableMeetings && d.meetings.length === 0
          ? [
              {
                ...makeEmptyMeeting(d.reportDate, vName, defOrg, vId, vName),
                agenda: tpl.defaultMeetingAgenda || '',
              },
            ]
          : d.meetings;

      const nextCourses =
        tpl.enableCourses && d.courses.length === 0
          ? [
              {
                ...makeEmptyCourse(defTrainer, vId, vName),
                title: tpl.defaultCourseTitle || '',
              },
            ]
          : d.courses;

      const nextVisits = { ...d.villageVisitsMap };
      if (tpl.markPrimaryVillageVisited && selectedVillage) {
        const curVisit = nextVisits[selectedVillage.id] || {
          villageId: selectedVillage.id,
          villageName: selectedVillage.name,
          uzlah: selectedVillage.uzlah || effectiveUzlah,
          visited: true,
          visitDate: d.reportDate,
          works: '',
          metPeople: '',
          needs: '',
          notes: '',
        };
        nextVisits[selectedVillage.id] = {
          ...curVisit,
          visited: true,
          visitDate: curVisit.visitDate || d.reportDate,
          works: curVisit.works || tpl.defaultVisitWorks || '',
        };
      }

      const nextExtra = { ...d.extraModulesMap };
      (tpl.activateModuleKeys || []).forEach((mKey) => {
        const topic = otherTopics.find((t) => t.key === mKey);
        if (topic && !nextExtra[mKey]?.didConduct) {
          nextExtra[mKey] = {
            moduleKey: topic.key,
            moduleLabel: topic.label,
            didConduct: true,
            count: 1,
            entries: [
              {
                id: uid('emt'),
                targetId: topic.sampleTargets[0]?.id,
                targetName: topic.sampleTargets[0]?.name || '',
                villageId: vId,
                villageName: vName,
                where: topic.defaultWhere,
                how: '',
                leader: topic.sampleTargets[0]?.leader || memory.moduleLeaderMemory[topic.key] || d.reporterName,
                count: 1,
                notes: '',
              },
            ],
          };
        }
      });

      return {
        ...d,
        reportType: tpl.reportType,
        templateKey: tpl.key,
        standsEnabled: tpl.enableStands ? true : d.standsEnabled,
        standsCount: tpl.enableStands ? Math.max(1, nextStands.length) : d.standsCount,
        stands: nextStands,
        meetingsEnabled: tpl.enableMeetings ? true : d.meetingsEnabled,
        meetingsCount: tpl.enableMeetings ? Math.max(1, nextMeetings.length) : d.meetingsCount,
        meetings: nextMeetings,
        coursesEnabled: tpl.enableCourses ? true : d.coursesEnabled,
        coursesCount: tpl.enableCourses ? Math.max(1, nextCourses.length) : d.coursesCount,
        courses: nextCourses,
        villageVisitsMap: nextVisits,
        extraModulesMap: nextExtra,
        summaryNotes: d.summaryNotes.trim() ? d.summaryNotes : tpl.summaryNotesTemplate || d.summaryNotes,
      };
    });
    showToast(`تم تطبيق «${tpl.title}» وتجهيز الحقول المرتبطة بالعزلة`);
  };

  // Helpers for Current School Report
  const getSchoolReport = (schoolId: string): StructuredSchoolReport => {
    const existing = draft.schoolReportsMap[schoolId];
    if (existing) return existing;
    const school = activeSchools.find((s) => s.id === schoolId)!;
    const af = getAutoFillForSchool(state, school);
    return {
      schoolId: school.id,
      schoolName: af.schoolName,
      villageId: af.villageId,
      villageName: af.villageName,
      uzlah: af.uzlah,
      principalName: af.principalName,
      studentsCount: af.studentsCount,
      didBroadcast: false,
      broadcastTitle: '',
      broadcastAttendees: af.studentsCount || 0,
      broadcastLeader: af.broadcastLeader,
      broadcastNotes: '',
      didStand: false,
      standsCount: 1,
      stands: [],
      hasOtherActivities: false,
      otherActivities: [],
    };
  };

  const updateSchoolReport = (schoolId: string, updater: (prev: StructuredSchoolReport) => StructuredSchoolReport) => {
    setDraft((d) => {
      const curr =
        d.schoolReportsMap[schoolId] ||
        (() => {
          const school = activeSchools.find((s) => s.id === schoolId)!;
          const af = getAutoFillForSchool(state, school);
          return {
            schoolId: school.id,
            schoolName: af.schoolName,
            villageId: af.villageId,
            villageName: af.villageName,
            uzlah: af.uzlah,
            principalName: af.principalName,
            studentsCount: af.studentsCount,
            didBroadcast: false,
            broadcastTitle: '',
            broadcastAttendees: af.studentsCount || 0,
            broadcastLeader: af.broadcastLeader,
            broadcastNotes: '',
            didStand: false,
            standsCount: 1,
            stands: [],
            hasOtherActivities: false,
            otherActivities: [],
          } as StructuredSchoolReport;
        })();
      return {
        ...d,
        schoolReportsMap: {
          ...d.schoolReportsMap,
          [schoolId]: updater(curr),
        },
      };
    });
  };

  // Helpers for Current Mosque Report
  const getMosqueReport = (mosqueId: string): StructuredMosqueReport => {
    const existing = draft.mosqueReportsMap[mosqueId];
    if (existing) return existing;
    const mosque = activeMosques.find((m) => m.id === mosqueId)!;
    const af = getAutoFillForMosque(state, mosque);
    return {
      mosqueId: mosque.id,
      mosqueName: af.mosqueName,
      villageId: af.villageId,
      villageName: af.villageName,
      uzlah: af.uzlah,
      hasKhatira: false,
      khatiraTitle: '',
      khatiraAttendees: 0,
      khatiraLeader: af.khatiraLeader,
      hasQuranCircle: false,
      circlesCount: 1,
      circles: [],
      didOfficialKhutbah: false,
      khatibName: af.khatibName,
      khutbahTitle: '',
      khutbahAttendees: 0,
      didPostFridayStand: false,
      postStandTitle: '',
      postStandAttendees: 0,
      postStandLeader: af.postStandLeader,
    };
  };

  const updateMosqueReport = (mosqueId: string, updater: (prev: StructuredMosqueReport) => StructuredMosqueReport) => {
    setDraft((d) => {
      const curr =
        d.mosqueReportsMap[mosqueId] ||
        (() => {
          const mosque = activeMosques.find((m) => m.id === mosqueId)!;
          const af = getAutoFillForMosque(state, mosque);
          return {
            mosqueId: mosque.id,
            mosqueName: af.mosqueName,
            villageId: af.villageId,
            villageName: af.villageName,
            uzlah: af.uzlah,
            hasKhatira: false,
            khatiraTitle: '',
            khatiraAttendees: 0,
            khatiraLeader: af.khatiraLeader,
            hasQuranCircle: false,
            circlesCount: 1,
            circles: [],
            didOfficialKhutbah: false,
            khatibName: af.khatibName,
            khutbahTitle: '',
            khutbahAttendees: 0,
            didPostFridayStand: false,
            postStandTitle: '',
            postStandAttendees: 0,
            postStandLeader: af.postStandLeader,
          } as StructuredMosqueReport;
        })();
      return {
        ...d,
        mosqueReportsMap: {
          ...d.mosqueReportsMap,
          [mosqueId]: updater(curr),
        },
      };
    });
  };

  // Helpers for Current Village Visit
  const getVillageVisit = (villageId: string): StructuredVillageVisitReport => {
    const existing = draft.villageVisitsMap[villageId];
    if (existing) return existing;
    const v = activeVillages.find((x) => x.id === villageId)!;
    return {
      villageId: v.id,
      villageName: v.name,
      uzlah: v.uzlah || draft.uzlah,
      visited: false,
      visitDate: draft.reportDate,
      works: '',
      metPeople: '',
      needs: '',
      notes: '',
    };
  };

  const updateVillageVisit = (villageId: string, updater: (prev: StructuredVillageVisitReport) => StructuredVillageVisitReport) => {
    setDraft((d) => {
      const v = activeVillages.find((x) => x.id === villageId)!;
      const curr = d.villageVisitsMap[villageId] || {
        villageId: v.id,
        villageName: v.name,
        uzlah: v.uzlah || d.uzlah,
        visited: false,
        visitDate: d.reportDate,
        works: '',
        metPeople: '',
        needs: '',
        notes: '',
      };
      return {
        ...d,
        villageVisitsMap: {
          ...d.villageVisitsMap,
          [villageId]: updater(curr),
        },
      };
    });
  };

  // Sync counts for Stands, Meetings, Courses
  const setStandsEnabledAndCount = (enabled: boolean, countVal: number) => {
    const count = enabled ? Math.max(1, Math.min(20, countVal || 1)) : 0;
    const defLeader = memory.lastStandLeader || draft.reporterName;
    const vName = selectedVillage?.name || 'العزلة عموماً';
    const vId = selectedVillage?.id || '';
    setDraft((d) => {
      const next = [...d.stands];
      while (next.length < count) next.push(makeEmptyStand(defLeader, vId, vName));
      return {
        ...d,
        standsEnabled: enabled,
        standsCount: enabled ? count : 0,
        stands: enabled ? next.slice(0, count) : [],
      };
    });
  };

  const setMeetingsEnabledAndCount = (enabled: boolean, countVal: number) => {
    const count = enabled ? Math.max(1, Math.min(15, countVal || 1)) : 0;
    const defOrg = memory.lastMeetingOrganizer || draft.reporterName;
    const vName = selectedVillage?.name || 'ديوان العزلة';
    const vId = selectedVillage?.id || '';
    setDraft((d) => {
      const next = [...d.meetings];
      while (next.length < count) next.push(makeEmptyMeeting(d.reportDate, vName, defOrg, vId, vName));
      return {
        ...d,
        meetingsEnabled: enabled,
        meetingsCount: enabled ? count : 0,
        meetings: enabled ? next.slice(0, count) : [],
      };
    });
  };

  const setCoursesEnabledAndCount = (enabled: boolean, countVal: number) => {
    const count = enabled ? Math.max(1, Math.min(15, countVal || 1)) : 0;
    const defTrainer = memory.lastCourseTrainer || draft.reporterName;
    const vName = selectedVillage?.name || '';
    const vId = selectedVillage?.id || '';
    setDraft((d) => {
      const next = [...d.courses];
      while (next.length < count) next.push(makeEmptyCourse(defTrainer, vId, vName));
      return {
        ...d,
        coursesEnabled: enabled,
        coursesCount: enabled ? count : 0,
        courses: enabled ? next.slice(0, count) : [],
      };
    });
  };

  // Assemble the full StructuredReport payload for preview & save
  const assembledReport = useMemo(() => {
    const schoolReports: StructuredSchoolReport[] = activeSchools.map((s) =>
      draft.schoolReportsMap[s.id] ? draft.schoolReportsMap[s.id] : getSchoolReport(s.id)
    );
    const mosqueReports: StructuredMosqueReport[] = activeMosques.map((m) =>
      draft.mosqueReportsMap[m.id] ? draft.mosqueReportsMap[m.id] : getMosqueReport(m.id)
    );
    const villageVisits: StructuredVillageVisitReport[] = activeVillages.map((v) =>
      draft.villageVisitsMap[v.id] ? draft.villageVisitsMap[v.id] : getVillageVisit(v.id)
    );
    const extraModules: StructuredModuleTopicAnswer[] = Object.values(draft.extraModulesMap).filter(
      (em) => em.didConduct && em.entries.length > 0
    );

    const activeSchoolsCount = schoolReports.filter(
      (s) => s.didBroadcast || s.didStand || s.hasOtherActivities
    ).length;
    const activeMosquesCount = mosqueReports.filter(
      (m) => m.hasKhatira || m.hasQuranCircle || m.didOfficialKhutbah || m.didPostFridayStand
    ).length;
    const visitedCount = villageVisits.filter((vv) => vv.visited).length;

    const linkedSummaryParts: string[] = [];
    if (draft.stands.length > 0) linkedSummaryParts.push(`${draft.stands.length} وقفة`);
    if (activeSchoolsCount > 0) linkedSummaryParts.push(`${activeSchoolsCount} مدرسة`);
    if (activeMosquesCount > 0) linkedSummaryParts.push(`${activeMosquesCount} جامع`);
    if (visitedCount > 0) linkedSummaryParts.push(`${visitedCount} زيارة قرية`);
    if (draft.meetings.length > 0) linkedSummaryParts.push(`${draft.meetings.length} اجتماع`);
    if (draft.courses.length > 0) linkedSummaryParts.push(`${draft.courses.length} دورة`);
    if (extraModules.length > 0) linkedSummaryParts.push(`${extraModules.length} أقسام أخرى`);

    const report: Omit<StructuredReport, 'id' | 'createdAt' | 'updatedAt' | 'archived'> = {
      reportDate: draft.reportDate,
      hijri: dateInfo.hijri,
      dayName: dateInfo.dayName,
      isFriday,
      uzlah: effectiveUzlah,
      villageId: selectedVillage?.id || '',
      villageName: selectedVillage?.name || `${effectiveUzlah} عموماً`,
      reporterName: draft.reporterName.trim() || state.central.managerName,
      reportType: draft.reportType,
      standsEnabled: draft.standsEnabled,
      standsCount: draft.stands.length,
      stands: draft.stands,
      schoolReports,
      mosqueReports,
      villageVisits,
      meetingsEnabled: draft.meetingsEnabled,
      meetingsCount: draft.meetings.length,
      meetings: draft.meetings,
      coursesEnabled: draft.coursesEnabled,
      coursesCount: draft.courses.length,
      courses: draft.courses,
      extraModules,
      summaryNotes: draft.summaryNotes.trim(),
      templateKey: draft.templateKey,
      linkedSummary:
        linkedSummaryParts.length > 0
          ? `ربط تلقائي (${effectiveUzlah}): ${linkedSummaryParts.join(' · ')} + الأرشيف`
          : `تقرير متابعة (${effectiveUzlah}) محفوظ بالأرشيف`,
    };

    return report;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, activeSchools, activeMosques, activeVillages, dateInfo.hijri, dateInfo.dayName, isFriday, selectedVillage, effectiveUzlah]);

  const quality = useMemo(() => evaluateStructuredReportQuality(assembledReport, state), [assembledReport, state]);
  const uzlahBrief = useMemo(
    () => computeUzlahExecutiveBrief(state, effectiveUzlah, assembledReport),
    [state, effectiveUzlah, assembledReport]
  );

  const finalizedReportPayload = useMemo(
    () => ({
      ...assembledReport,
      qualityScore: quality.scorePct,
      templateKey: draft.templateKey,
    }),
    [assembledReport, quality.scorePct, draft.templateKey]
  );

  const handleFinalSave = () => {
    if (!quality.canFinalize && quality.blockingErrors.length > 0) {
      const firstErr = quality.blockingErrors[0];
      showToast(firstErr.detail || firstErr.label);
      setDraft((d) => ({ ...d, step: firstErr.targetStep || 1 }));
      return;
    }

    // Build updated Smart Memory for next reports
    const nextMem: ReportSmartMemory = {
      ...memory,
      lastUzlahUsed: finalizedReportPayload.uzlah,
      lastReporterName: finalizedReportPayload.reporterName,
      lastStandLeader: finalizedReportPayload.stands[0]?.leaderName || memory.lastStandLeader,
      lastMeetingOrganizer: finalizedReportPayload.meetings[0]?.organizer || memory.lastMeetingOrganizer,
      lastCourseTrainer: finalizedReportPayload.courses[0]?.trainerName || memory.lastCourseTrainer,
      mosqueMemory: { ...memory.mosqueMemory },
      schoolMemory: { ...memory.schoolMemory },
      moduleLeaderMemory: { ...memory.moduleLeaderMemory },
      nameAliases: { ...mergedAliases },
      canonicalNames: [...(memory.canonicalNames || [])],
      approvedSuggestedSections: [...(memory.approvedSuggestedSections || [])],
    };

    const addCanonical = (val?: string) => {
      const t = val?.trim();
      if (t && t.length >= 2 && !isGenericPlaceholderName(t) && !nextMem.canonicalNames.includes(t)) {
        nextMem.canonicalNames.push(t);
      }
    };
    addCanonical(finalizedReportPayload.reporterName);
    finalizedReportPayload.stands.forEach((s) => addCanonical(s.leaderName));

    finalizedReportPayload.schoolReports.forEach((sr) => {
      nextMem.schoolMemory[sr.schoolId] = {
        ...nextMem.schoolMemory[sr.schoolId],
        ...(sr.principalName ? { principalName: sr.principalName } : {}),
        ...(sr.broadcastLeader ? { broadcastLeader: sr.broadcastLeader } : {}),
        ...(sr.stands[0]?.leaderName ? { standLeader: sr.stands[0].leaderName } : {}),
        ...(sr.otherActivities[0]?.leaderName ? { activityLeader: sr.otherActivities[0].leaderName } : {}),
      };
      addCanonical(sr.principalName);
      addCanonical(sr.broadcastLeader);
      sr.stands.forEach((st) => addCanonical(st.leaderName));
      sr.otherActivities.forEach((a) => addCanonical(a.leaderName));
    });

    finalizedReportPayload.mosqueReports.forEach((mr) => {
      nextMem.mosqueMemory[mr.mosqueId] = {
        ...nextMem.mosqueMemory[mr.mosqueId],
        ...(mr.khatibName ? { khatibName: mr.khatibName } : {}),
        ...(mr.khatiraLeader ? { khatiraLeader: mr.khatiraLeader } : {}),
        ...(mr.circles[0]?.teacherName ? { quranTeacher: mr.circles[0].teacherName } : {}),
        ...(mr.circles[0]?.levelAndNotes ? { hifzLevel: mr.circles[0].levelAndNotes } : {}),
        ...(mr.postStandLeader ? { postStandLeader: mr.postStandLeader } : {}),
      };
      addCanonical(mr.khatibName);
      addCanonical(mr.khatiraLeader);
      addCanonical(mr.postStandLeader);
      mr.circles.forEach((c) => addCanonical(c.teacherName));
    });

    finalizedReportPayload.meetings.forEach((m) => addCanonical(m.organizer));
    finalizedReportPayload.courses.forEach((c) => addCanonical(c.trainerName));
    finalizedReportPayload.extraModules.forEach((em) => {
      if (em.entries[0]?.leader) {
        nextMem.moduleLeaderMemory[em.moduleKey] = em.entries[0].leader;
      }
      em.entries.forEach((e) => addCanonical(e.leader));
    });

    const schoolBackfills = Object.entries(draft.schoolBackfillsMap).map(([id, patch]) => ({
      id,
      ...patch,
    }));
    const mosqueBackfills = Object.entries(draft.mosqueBackfillsMap).map(([id, patch]) => ({
      id,
      ...patch,
    }));

    const resultReport =
      editingReport && onUpdateStructuredReport
        ? onUpdateStructuredReport(editingReport.id, {
            report: finalizedReportPayload,
            schoolBackfills,
            mosqueBackfills,
            nextMemory: nextMem,
          })
        : onSaveStructuredReport({
            report: finalizedReportPayload,
            schoolBackfills,
            mosqueBackfills,
            nextMemory: nextMem,
          });

    clearDraft();
    setSavedReport(resultReport);
    showToast(
      editingReport
        ? 'تم تحديث التقرير وإعادة ربط مخرجاته بالعزلة دون تكرار السجلات'
        : 'تم حفظ التقرير واعتماده وربطه تلقائياً بملفات العزلة'
    );
  };

  const resetWizardForNewReport = () => {
    clearDraft();
    setSavedReport(null);
    setDraft(createInitialDraft(state));
    if (editingReport && onCancelEdit) {
      onCancelEdit();
    }
  };

  if (savedReport) {
    return (
      <div className="space-y-4">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/30">
          <div>
            <h3 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
              {editingReport
                ? 'تم تحديث التقرير وإعادة ربط كافة مخرجاته تلقائياً دون تكرار!'
                : 'تم حفظ التقرير واعتماده وربط كافة مخرجاته تلقائياً!'}
            </h3>
            <p className="mt-0.5 text-xs text-emerald-800 dark:text-emerald-300">
              نطاق التقرير: {savedReport.uzlah} · تغطية القرى {uzlahBrief.coveredVillagesCount}/{uzlahBrief.totalVillages} · درجة الجودة {quality.scorePct}% ({quality.level})
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onCancelEdit && editingReport && (
              <button type="button" onClick={onCancelEdit} className={btnOutlineClass}>
                <span>العودة لسجل التقارير</span>
              </button>
            )}
            <button type="button" onClick={resetWizardForNewReport} className={btnTealClass}>
              <FilePlus2 className="h-4 w-4" />
              <span>بدء تقرير ذكي جديد</span>
            </button>
          </div>
        </div>

        <StructuredReportSummary
          report={savedReport}
          state={state}
          systemName={state.meta.systemName}
          onOpenVillage={onOpenVillage}
          onLogExport={onLogExport}
          showToast={showToast}
        />
      </div>
    );
  }

  const currentSchool = activeSchools[safeSchoolIdx];
  const currentMosque = activeMosques[safeMosqueIdx];
  const currentVillage = activeVillages[safeVillageIdx];

  return (
    <div className="space-y-5">
      {editingReport && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs dark:border-amber-800 dark:bg-amber-950/30">
          <div>
            <p className="font-bold text-amber-950 dark:text-amber-200">
              وضع تعديل التقرير المحفوظ: {editingReport.reportType} — {editingReport.reportDate} ({editingReport.uzlah})
            </p>
            <p className="text-amber-800 dark:text-amber-300">
              عند الحفظ سيتم تحديث التقرير واستبدال مخرجاته المرتبطة بالمرجع تلقائياً بدون تكرار.
            </p>
          </div>
          {onCancelEdit && (
            <button type="button" onClick={onCancelEdit} className={btnOutlineClass}>
              إلغاء التعديل
            </button>
          )}
        </div>
      )}

      {/* Progress Stepper Bar + Live Uzlah & Quality Indicator */}
      <SectionCard
        title="نظام التقارير التفاعلي المتسلسل (سؤال وجواب)"
        subtitle="العزلة هي المرجع الأساسي: تُصفّى القرى والمدارس والمساجد والأقسام تلقائياً حسب العزلة المختارة"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-900 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200">
              العزلة: {effectiveUzlah}
            </span>
            <span
              className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
                quality.canFinalize
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
              }`}
            >
              اكتمال التقرير: {quality.scorePct}% ({quality.level})
            </span>
            <button
              type="button"
              onClick={() => {
                resetWizardForNewReport();
                showToast('تم تصفير المسودة وبدء تقرير جديد');
              }}
              className={btnOutlineClass}
            >
              <RotateCcw className="h-4 w-4" />
              <span>بدء من جديد</span>
            </button>
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span>
            تغطية القرى في {effectiveUzlah}: <strong className="font-mono tabular-nums">{uzlahBrief.coveredVillagesCount}/{uzlahBrief.totalVillages}</strong> ({uzlahBrief.coveragePct}%) · المدارس: {activeSchools.length} · المساجد: {activeMosques.length}
          </span>
          {quality.blockingErrors.length > 0 && (
            <button
              type="button"
              onClick={() => setDraft((d) => ({ ...d, step: quality.blockingErrors[0].targetStep }))}
              className="font-bold text-amber-700 hover:underline dark:text-amber-300"
            >
              ملاحظات قبل الاعتماد ({quality.blockingErrors.length}) — اضغط للانتقال
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
          {WIZARD_STEPS.map((st) => {
            const Icon = st.icon;
            const active = draft.step === st.id;
            const passed = draft.step > st.id;
            const hasStepError = quality.blockingErrors.some((e) => e.targetStep === st.id);
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setDraft((d) => ({ ...d, step: st.id }))}
                className={`flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-center text-[11px] font-bold transition-colors ${
                  active
                    ? 'border-[#0F2537] bg-[#0F2537] text-white dark:border-teal-500 dark:bg-teal-600'
                    : hasStepError
                      ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
                      : passed
                        ? 'border-teal-300 bg-teal-50 text-teal-900 dark:border-teal-800 dark:bg-teal-950/30 dark:text-teal-200'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="leading-tight">
                  {st.id}. {st.title}
                </span>
              </button>
            );
          })}
        </div>
      </SectionCard>

      {/* ================================================================ */}
      {/* STEP 1: BASIC METADATA & UZLAH TEMPLATES                         */}
      {/* ================================================================ */}
      {draft.step === 1 && (
        <SectionCard
          title="أولاً: بيانات التقرير الأساسية والمرجعية بالعزلة"
          subtitle="اختيار العزلة يضبط القرى والمدارس والمساجد والأقسام التابعة لها تلقائياً؛ ويمكنك تطبيق قالب جاهز حسب نوع التقرير"
        >
          {/* Quick Report Templates Bar */}
          <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-800/40">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F2537] dark:text-white">
                <LayoutTemplate className="h-4 w-4 text-teal-600" />
                <span>قوالب ومسوّدات جاهزة حسب نوع التقرير ({effectiveUzlah}):</span>
              </div>
              {draft.templateKey && (
                <span className="rounded-lg bg-teal-100 px-2 py-0.5 text-[11px] font-bold text-teal-900 dark:bg-teal-950 dark:text-teal-200">
                  القالب النشط: {templates.find((t) => t.key === draft.templateKey)?.reportType || draft.reportType}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {templates.map((tpl) => {
                const isSelected = draft.templateKey === tpl.key;
                return (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => applyTemplatePreset(tpl)}
                    title={tpl.description}
                    className={`min-h-[44px] rounded-xl border px-2.5 py-2 text-right text-xs transition-colors ${
                      isSelected
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-teal-400 hover:bg-teal-50/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    <p className="font-bold">قالب {tpl.reportType}</p>
                    <p className={`mt-0.5 line-clamp-1 text-[10px] ${isSelected ? 'text-teal-50' : 'text-slate-500'}`}>
                      {tpl.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <FieldWrapper label="العزلة (المرجع الأساسي للتقرير)" required>
              <div className="space-y-1.5">
                {!customUzlahInput ? (
                  <select
                    value={
                      availableUzlahs.some((u) => normalizeArabicSearch(u) === normalizeArabicSearch(draft.uzlah))
                        ? availableUzlahs.find((u) => normalizeArabicSearch(u) === normalizeArabicSearch(draft.uzlah))
                        : effectiveUzlah
                    }
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setCustomUzlahInput(true);
                      } else {
                        handleUzlahChange(e.target.value);
                      }
                    }}
                    className={inputClass}
                  >
                    {availableUzlahs.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                    <option value="__custom__">+ إدخال اسم عزلة أخرى...</option>
                  </select>
                ) : (
                  <div className="flex gap-1.5">
                    <input
                      value={draft.uzlah}
                      onChange={(e) => handleUzlahChange(e.target.value)}
                      placeholder="اكتب اسم العزلة..."
                      className={inputClass}
                    />
                    <button
                      type="button"
                      onClick={() => setCustomUzlahInput(false)}
                      className={btnOutlineClass}
                    >
                      قائمة
                    </button>
                  </div>
                )}
                <span className="text-[11px] text-slate-500">
                  النطاق: {activeVillages.length} قرية · {activeSchools.length} مدرسة · {activeMosques.length} مسجد
                </span>
              </div>
            </FieldWrapper>

            <FieldWrapper label="تاريخ التقرير (يختار من التقويم)" required>
              <input
                type="date"
                required
                value={draft.reportDate}
                onChange={(e) => setDraft((d) => ({ ...d, reportDate: e.target.value }))}
                className={inputClass}
              />
              <span className="text-[11px] text-slate-500">
                {dateInfo.dayName} {dateInfo.hijri ? `· ${dateInfo.hijri}` : ''} (تلقائياً اليوم؛ عدّله ليوم سابق عند الحاجة)
              </span>
            </FieldWrapper>

            <FieldWrapper label="نوع التقرير" required>
              <select
                value={draft.reportType}
                onChange={(e) => setDraft((d) => ({ ...d, reportType: e.target.value as StructuredReportType }))}
                className={inputClass}
              >
                {REPORT_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
            </FieldWrapper>

            <FieldWrapper label="اسم معد التقرير" required>
              <SmartNameInput
                value={draft.reporterName}
                onChange={(val) => setDraft((d) => ({ ...d, reporterName: val }))}
                canonicalNames={canonicalNames}
                aliases={mergedAliases}
                onRegisterAlias={registerAlias}
                autoFilledHint={Boolean(memory.lastReporterName || state.central.managerName)}
                placeholder="اكتب اسم معد التقرير..."
              />
            </FieldWrapper>

            <FieldWrapper label="القرية الرئيسية المرتبطة بالتقرير (ضمن العزلة)">
              <select
                value={draft.villageId}
                onChange={(e) => {
                  const vid = e.target.value;
                  const v = activeVillages.find((x) => x.id === vid) || allActiveVillages.find((x) => x.id === vid);
                  setDraft((d) => ({
                    ...d,
                    villageId: vid,
                    uzlah: v?.uzlah || d.uzlah || state.meta.uzlah,
                  }));
                }}
                className={inputClass}
              >
                {activeVillages.length === 0 && (
                  <option value="">لا توجد قرى مسجلة لهذه العزلة (عام على مستوى العزلة)</option>
                )}
                {activeVillages.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.code})
                  </option>
                ))}
              </select>
            </FieldWrapper>
          </div>

          {activeVillages.length === 0 && (
            <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              تنبيه العزلة: لا توجد قرى مسجلة حالياً ضمن «{effectiveUzlah}». يمكنك إكمال التقرير كنشاط عام للعزلة أو اختيار عزلة مسجلة أو إضافة قرى في قسم «القرى والمحليات».
            </div>
          )}

          {isFriday && (
            <div className="mt-4 rounded-xl border border-teal-300 bg-teal-50 p-3 text-xs font-semibold text-teal-900 dark:border-teal-800 dark:bg-teal-950/30 dark:text-teal-200">
              تنبيه ذكي: التاريخ المختار يوافق يوم <strong>الجمعة</strong> — سيُبرز النظام أسئلة خطبة الجمعة والوقفة بعد الجمعة تلقائياً في خطوة الجوامع والمساجد.
            </div>
          )}

          {selectedVillage && villageAutoFill && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-700 dark:bg-slate-800/50">
              <p className="font-bold text-[#0F2537] dark:text-white">
                تعبئة تلقائية لبيانات قرية {selectedVillage.name}:
              </p>
              <p className="mt-1 text-slate-600 dark:text-slate-300">
                • العزلة: {villageAutoFill.uzlah} · المدارس المسجلة ({villageAutoFill.schools.length}):{' '}
                {villageAutoFill.schools.map((s) => s.name).join('، ') || 'لا توجد'} · الجوامع المسجلة (
                {villageAutoFill.mosques.length}):{' '}
                {villageAutoFill.mosques.map((m) => m.name).join('، ') || 'لا توجد'}
              </p>
              <p className="mt-1 text-slate-600 dark:text-slate-300">
                • آخر زيارة مسجلة:{' '}
                {villageAutoFill.latestVisit
                  ? `${villageAutoFill.latestVisit.date} — ${villageAutoFill.latestVisit.summary}`
                  : 'لم تُسجل زيارة سابقة لهذه القرية'}
              </p>
            </div>
          )}

          <div className="mt-5 flex justify-end">
            <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 2 }))} className={btnTealClass}>
              <span>التالي: الوقفات</span>
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        </SectionCard>
      )}

      {/* ================================================================ */}
      {/* STEP 2: STANDS (الوقفات)                                        */}
      {/* ================================================================ */}
      {draft.step === 2 && (
        <SectionCard title="ثانياً: الوقفات" subtitle="أجب بنعم لتسجيل كل وقفة على حدة، أو لا للانتقال مباشرة إلى المدارس">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
            <p className="text-sm font-bold text-[#0F2537] dark:text-white">سؤال: هل سويت وقفة؟</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setStandsEnabledAndCount(true, draft.standsCount || 1)}
                className={draft.standsEnabled ? btnTealClass : btnOutlineClass}
              >
                نعم، سويت وقفة
              </button>
              <button
                type="button"
                onClick={() => {
                  setStandsEnabledAndCount(false, 0);
                  setDraft((d) => ({ ...d, step: 3 }));
                }}
                className={!draft.standsEnabled ? btnPrimaryClass : btnOutlineClass}
              >
                لا (انتقل للمدارس)
              </button>
            </div>

            {draft.standsEnabled && (
              <div className="mt-4 max-w-xs">
                <FieldWrapper label="كم عدد الوقفات؟" required>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={draft.standsCount}
                    onChange={(e) => setStandsEnabledAndCount(true, Number(e.target.value))}
                    className={inputClass}
                  />
                </FieldWrapper>
              </div>
            )}
          </div>

          {draft.standsEnabled && draft.stands.length > 0 && (
            <div className="mt-4 space-y-4">
              {draft.stands.map((st, idx) => (
                <div key={st.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <h4 className="mb-3 text-sm font-bold text-[#0F2537] dark:text-white">
                    بيانات الوقفة رقم ({idx + 1} من {draft.stands.length})
                  </h4>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <FieldWrapper label="وين مكان الوقفة؟" required>
                      <select
                        value={st.locationType}
                        onChange={(e) => {
                          const locType = e.target.value as StructuredStandItem['locationType'];
                          const nextList = [...draft.stands];
                          nextList[idx] = { ...st, locationType: locType, locationId: '', locationName: '' };
                          setDraft((d) => ({ ...d, stands: nextList }));
                        }}
                        className={inputClass}
                      >
                        <option value="قرية">قرية</option>
                        <option value="مدرسة">مدرسة</option>
                        <option value="مسجد">مسجد</option>
                        <option value="ساحة">ساحة</option>
                        <option value="غيره">غيره</option>
                      </select>
                    </FieldWrapper>

                    <FieldWrapper label="اسم المكان (اختر من المسجل أو اكتب)" required>
                      {st.locationType === 'مدرسة' ? (
                        <select
                          value={st.locationId || ''}
                          onChange={(e) => {
                            const sch = activeSchools.find((x) => x.id === e.target.value);
                            const nextList = [...draft.stands];
                            nextList[idx] = {
                              ...st,
                              locationId: sch?.id,
                              locationName: sch?.name || '',
                              villageId: sch?.villageId || st.villageId,
                              villageName: sch?.village || st.villageName,
                            };
                            setDraft((d) => ({ ...d, stands: nextList }));
                          }}
                          className={inputClass}
                        >
                          <option value="">اختر المدرسة...</option>
                          {activeSchools.map((s) => (
                            <option key={s.id} value={s.id}>{s.name} ({s.village})</option>
                          ))}
                        </select>
                      ) : st.locationType === 'مسجد' ? (
                        <select
                          value={st.locationId || ''}
                          onChange={(e) => {
                            const mq = activeMosques.find((x) => x.id === e.target.value);
                            const nextList = [...draft.stands];
                            nextList[idx] = {
                              ...st,
                              locationId: mq?.id,
                              locationName: mq?.name || '',
                              villageId: mq?.villageId || st.villageId,
                              villageName: mq?.village || st.villageName,
                            };
                            setDraft((d) => ({ ...d, stands: nextList }));
                          }}
                          className={inputClass}
                        >
                          <option value="">اختر الجامع / المسجد...</option>
                          {activeMosques.map((m) => (
                            <option key={m.id} value={m.id}>{m.name} ({m.village})</option>
                          ))}
                        </select>
                      ) : st.locationType === 'قرية' ? (
                        <select
                          value={st.locationId || ''}
                          onChange={(e) => {
                            const v = activeVillages.find((x) => x.id === e.target.value);
                            const nextList = [...draft.stands];
                            nextList[idx] = {
                              ...st,
                              locationId: v?.id,
                              locationName: v?.name || '',
                              villageId: v?.id,
                              villageName: v?.name,
                            };
                            setDraft((d) => ({ ...d, stands: nextList }));
                          }}
                          className={inputClass}
                        >
                          <option value="">اختر القرية...</option>
                          {activeVillages.map((v) => (
                            <option key={v.id} value={v.id}>{v.name}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          value={st.locationName}
                          onChange={(e) => {
                            const nextList = [...draft.stands];
                            nextList[idx] = { ...st, locationName: e.target.value };
                            setDraft((d) => ({ ...d, stands: nextList }));
                          }}
                          placeholder="اسم الساحة أو الموقع..."
                          className={inputClass}
                        />
                      )}
                    </FieldWrapper>

                    <FieldWrapper label="عنوان الوقفة" required>
                      <input
                        value={st.title}
                        onChange={(e) => {
                          const nextList = [...draft.stands];
                          nextList[idx] = { ...st, title: e.target.value };
                          setDraft((d) => ({ ...d, stands: nextList }));
                        }}
                        placeholder="عنوان الوقفة..."
                        className={inputClass}
                      />
                    </FieldWrapper>

                    <FieldWrapper label="عدد الحاضرين">
                      <input
                        type="number"
                        min={0}
                        value={st.attendeesCount}
                        onChange={(e) => {
                          const nextList = [...draft.stands];
                          nextList[idx] = { ...st, attendeesCount: Number(e.target.value) };
                          setDraft((d) => ({ ...d, stands: nextList }));
                        }}
                        className={inputClass}
                      />
                    </FieldWrapper>

                    <FieldWrapper label="القائم بالوقفة">
                      <SmartNameInput
                        value={st.leaderName}
                        onChange={(val) => {
                          const nextList = [...draft.stands];
                          nextList[idx] = { ...st, leaderName: val };
                          setDraft((d) => ({ ...d, stands: nextList }));
                        }}
                        canonicalNames={canonicalNames}
                        aliases={mergedAliases}
                        onRegisterAlias={registerAlias}
                        autoFilledHint={Boolean(memory.lastStandLeader)}
                      />
                    </FieldWrapper>

                    <FieldWrapper label="صورة أو مرفق (اختياري)">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const data = await readCompactImageAttachment(f);
                          const nextList = [...draft.stands];
                          nextList[idx] = { ...st, attachmentName: f.name, attachmentData: data };
                          setDraft((d) => ({ ...d, stands: nextList }));
                        }}
                        className={inputClass}
                      />
                      {st.attachmentName && (
                        <span className="text-[11px] text-teal-700 dark:text-teal-400">
                          تم إرفاق: {st.attachmentName}
                        </span>
                      )}
                    </FieldWrapper>

                    <div className="sm:col-span-2 lg:col-span-3">
                      <FieldWrapper label="كيف كانت الوقفة؟ (وصف مختصر) وملاحظات">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            value={st.summary}
                            onChange={(e) => {
                              const nextList = [...draft.stands];
                              nextList[idx] = { ...st, summary: e.target.value };
                              setDraft((d) => ({ ...d, stands: nextList }));
                            }}
                            placeholder="كيف كانت الوقفة؟ تفاعل الحاضرين وأبرز الكلمات..."
                            className={inputClass}
                          />
                          <input
                            value={st.notes}
                            onChange={(e) => {
                              const nextList = [...draft.stands];
                              nextList[idx] = { ...st, notes: e.target.value };
                              setDraft((d) => ({ ...d, stands: nextList }));
                            }}
                            placeholder="ملاحظات إضافية إن وجدت..."
                            className={inputClass}
                          />
                        </div>
                      </FieldWrapper>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-2">
            <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 1 }))} className={btnOutlineClass}>
              <ChevronRight className="h-4 w-4" />
              <span>السابق</span>
            </button>
            <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 3 }))} className={btnTealClass}>
              <span>التالي: المدارس</span>
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        </SectionCard>
      )}

      {/* ================================================================ */}
      {/* STEP 3: SCHOOLS (مدرسة مدرسة ضمن العزلة)                        */}
      {/* ================================================================ */}
      {draft.step === 3 && (
        <SectionCard
          title={`ثالثاً: المدارس (${effectiveUzlah}) — مدرسة مدرسة (${activeSchools.length > 0 ? `${safeSchoolIdx + 1} من ${activeSchools.length}` : '0'})`}
          subtitle="تُعرض المدارس التابعة للعزلة المختارة فقط؛ المدارس غير النشطة اليوم يمكن تخطيها بنقرة واحدة"
          actions={
            <button
              type="button"
              onClick={() => setDraft((d) => ({ ...d, step: 4 }))}
              className={btnOutlineClass}
            >
              <SkipForward className="h-4 w-4" />
              <span>تخطي باقي المدارس للجوامع</span>
            </button>
          }
        >
          {activeSchools.length === 0 ? (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
              <p>لا توجد مدارس مسجلة ضمن نطاق «{effectiveUzlah}» حالياً.</p>
              <div className="flex justify-between">
                <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 2 }))} className={btnOutlineClass}>
                  <ChevronRight className="h-4 w-4" />
                  <span>السابق: الوقفات</span>
                </button>
                <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 4 }))} className={btnTealClass}>
                  <span>التالي: الجوامع والمساجد</span>
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <>
          {/* Quick School Switcher Pills */}
          <div className="mb-4 flex flex-wrap gap-1.5">
            {activeSchools.map((sch, idx) => {
              const rep = draft.schoolReportsMap[sch.id];
              const hasAny = rep && (rep.didBroadcast || rep.didStand || rep.hasOtherActivities);
              const isCur = idx === safeSchoolIdx;
              return (
                <button
                  key={sch.id}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, schoolIndex: idx }))}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                    isCur
                      ? 'border-[#0F2537] bg-[#0F2537] text-white dark:bg-teal-600'
                      : hasAny
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {idx + 1}. {sch.name}
                </button>
              );
            })}
          </div>

          {currentSchool &&
            (() => {
              const af = getAutoFillForSchool(state, currentSchool);
              const sr = getSchoolReport(currentSchool.id);
              const bf = draft.schoolBackfillsMap[currentSchool.id] || {};
              return (
                <div className="space-y-4">
                  {/* Auto-filled Header + One-time backfill for missing principal/students */}
                  <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 dark:border-teal-800 dark:bg-teal-950/20">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-base font-bold text-[#0F2537] dark:text-white">
                          {currentSchool.name}
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          القرية: {af.villageName} · العزلة: {af.uzlah} · المرحلة: {currentSchool.stage}
                        </p>
                      </div>
                      <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-teal-700 dark:bg-slate-800 dark:text-teal-300">
                        بيانات معبأة تلقائياً
                      </span>
                    </div>

                    {(af.isMissingPrincipal || af.isMissingStudents) && (
                      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-teal-200 pt-3 sm:grid-cols-2 dark:border-teal-800">
                        {af.isMissingPrincipal && (
                          <FieldWrapper label="اسم مدير المدرسة (مفقود — أضفه مرة واحدة ليُحفظ دائماً)">
                            <SmartNameInput
                              value={bf.principal ?? sr.principalName}
                              onChange={(val) => {
                                updateSchoolReport(currentSchool.id, (p) => ({ ...p, principalName: val }));
                                setDraft((d) => ({
                                  ...d,
                                  schoolBackfillsMap: {
                                    ...d.schoolBackfillsMap,
                                    [currentSchool.id]: { ...d.schoolBackfillsMap[currentSchool.id], principal: val },
                                  },
                                }));
                              }}
                              canonicalNames={canonicalNames}
                              aliases={mergedAliases}
                              onRegisterAlias={registerAlias}
                              missingWarning="سيتم حفظ اسم المدير في ملف المدرسة للمرات القادمة."
                            />
                          </FieldWrapper>
                        )}
                        {af.isMissingStudents && (
                          <FieldWrapper label="عدد الطلاب التقريبي (أضفه مرة واحدة ليُحفظ دائماً)">
                            <input
                              type="number"
                              min={0}
                              value={bf.studentsCount ?? sr.studentsCount}
                              onChange={(e) => {
                                const num = Number(e.target.value);
                                updateSchoolReport(currentSchool.id, (p) => ({
                                  ...p,
                                  studentsCount: num,
                                  broadcastAttendees: p.broadcastAttendees || num,
                                }));
                                setDraft((d) => ({
                                  ...d,
                                  schoolBackfillsMap: {
                                    ...d.schoolBackfillsMap,
                                    [currentSchool.id]: { ...d.schoolBackfillsMap[currentSchool.id], studentsCount: num },
                                  },
                                }));
                              }}
                              className={inputClass}
                            />
                          </FieldWrapper>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Q1: Broadcast */}
                  <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#0F2537] dark:text-white">
                        1) هل المدرسة سوت إذاعة؟
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => updateSchoolReport(currentSchool.id, (p) => ({ ...p, didBroadcast: true }))}
                          className={sr.didBroadcast ? btnTealClass : btnOutlineClass}
                        >
                          نعم
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSchoolReport(currentSchool.id, (p) => ({ ...p, didBroadcast: false }))}
                          className={!sr.didBroadcast ? btnPrimaryClass : btnOutlineClass}
                        >
                          لا
                        </button>
                      </div>
                    </div>

                    {sr.didBroadcast && (
                      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 dark:border-slate-800">
                        <FieldWrapper label="عنوان الإذاعة" required>
                          <input
                            value={sr.broadcastTitle}
                            onChange={(e) => updateSchoolReport(currentSchool.id, (p) => ({ ...p, broadcastTitle: e.target.value }))}
                            placeholder="مثال: إذاعة عن النظافة والانضباط..."
                            className={inputClass}
                          />
                        </FieldWrapper>
                        <FieldWrapper label="عدد الطلاب الحاضرين">
                          <input
                            type="number"
                            min={0}
                            value={sr.broadcastAttendees}
                            onChange={(e) => updateSchoolReport(currentSchool.id, (p) => ({ ...p, broadcastAttendees: Number(e.target.value) }))}
                            className={inputClass}
                          />
                        </FieldWrapper>
                        <FieldWrapper label="القائم بالإذاعة">
                          <SmartNameInput
                            value={sr.broadcastLeader}
                            onChange={(val) => updateSchoolReport(currentSchool.id, (p) => ({ ...p, broadcastLeader: val }))}
                            canonicalNames={canonicalNames}
                            aliases={mergedAliases}
                            onRegisterAlias={registerAlias}
                            autoFilledHint={Boolean(af.broadcastLeader)}
                          />
                        </FieldWrapper>
                        <FieldWrapper label="متعلقات الإذاعة">
                          <input
                            value={sr.broadcastNotes}
                            onChange={(e) => updateSchoolReport(currentSchool.id, (p) => ({ ...p, broadcastNotes: e.target.value }))}
                            placeholder="كلمات، فقرات، توزيعات..."
                            className={inputClass}
                          />
                        </FieldWrapper>
                      </div>
                    )}
                  </div>

                  {/* Q2: School Stands */}
                  <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#0F2537] dark:text-white">
                        2) هل المدرسة سوت وقفة؟
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateSchoolReport(currentSchool.id, (p) => {
                              const nextStands = p.stands.length > 0 ? p.stands : [{ id: uid('sst'), title: '', attendeesCount: af.studentsCount || 0, leaderName: af.standLeader }];
                              return { ...p, didStand: true, standsCount: nextStands.length, stands: nextStands };
                            })
                          }
                          className={sr.didStand ? btnTealClass : btnOutlineClass}
                        >
                          نعم
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSchoolReport(currentSchool.id, (p) => ({ ...p, didStand: false, standsCount: 0, stands: [] }))}
                          className={!sr.didStand ? btnPrimaryClass : btnOutlineClass}
                        >
                          لا
                        </button>
                      </div>
                    </div>

                    {sr.didStand && (
                      <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <div className="max-w-xs">
                          <FieldWrapper label="كم عدد الوقفات في المدرسة؟">
                            <input
                              type="number"
                              min={1}
                              max={10}
                              value={sr.standsCount || 1}
                              onChange={(e) => {
                                const c = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                                updateSchoolReport(currentSchool.id, (p) => {
                                  const next = [...p.stands];
                                  while (next.length < c) {
                                    next.push({ id: uid('sst'), title: '', attendeesCount: af.studentsCount || 0, leaderName: af.standLeader });
                                  }
                                  return { ...p, standsCount: c, stands: next.slice(0, c) };
                                });
                              }}
                              className={inputClass}
                            />
                          </FieldWrapper>
                        </div>

                        {sr.stands.map((sst, idx) => (
                          <div key={sst.id} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-3 dark:border-slate-700">
                            <FieldWrapper label={`عنوان الوقفة (${idx + 1})`} required>
                              <input
                                value={sst.title}
                                onChange={(e) =>
                                  updateSchoolReport(currentSchool.id, (p) => ({
                                    ...p,
                                    stands: p.stands.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)),
                                  }))
                                }
                                className={inputClass}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="عدد الحاضرين">
                              <input
                                type="number"
                                min={0}
                                value={sst.attendeesCount}
                                onChange={(e) =>
                                  updateSchoolReport(currentSchool.id, (p) => ({
                                    ...p,
                                    stands: p.stands.map((x, i) => (i === idx ? { ...x, attendeesCount: Number(e.target.value) } : x)),
                                  }))
                                }
                                className={inputClass}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="القائم بالوقفة">
                              <SmartNameInput
                                value={sst.leaderName}
                                onChange={(val) =>
                                  updateSchoolReport(currentSchool.id, (p) => ({
                                    ...p,
                                    stands: p.stands.map((x, i) => (i === idx ? { ...x, leaderName: val } : x)),
                                  }))
                                }
                                canonicalNames={canonicalNames}
                                aliases={mergedAliases}
                                onRegisterAlias={registerAlias}
                                autoFilledHint={Boolean(af.standLeader)}
                              />
                            </FieldWrapper>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Q3: Other Activities */}
                  <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#0F2537] dark:text-white">
                        3) هل فيه أنشطة أخرى في المدرسة؟
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateSchoolReport(currentSchool.id, (p) => ({
                              ...p,
                              hasOtherActivities: true,
                              otherActivities:
                                p.otherActivities.length > 0
                                  ? p.otherActivities
                                  : [{ id: uid('sact'), title: '', count: 0, leaderName: af.activityLeader, notes: '' }],
                            }))
                          }
                          className={sr.hasOtherActivities ? btnTealClass : btnOutlineClass}
                        >
                          نعم
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSchoolReport(currentSchool.id, (p) => ({ ...p, hasOtherActivities: false, otherActivities: [] }))}
                          className={!sr.hasOtherActivities ? btnPrimaryClass : btnOutlineClass}
                        >
                          لا
                        </button>
                      </div>
                    </div>

                    {sr.hasOtherActivities && (
                      <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                        {sr.otherActivities.map((act, idx) => (
                          <div key={act.id} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-700">
                            <FieldWrapper label={`عنوان النشاط (${idx + 1})`} required>
                              <input
                                value={act.title}
                                onChange={(e) =>
                                  updateSchoolReport(currentSchool.id, (p) => ({
                                    ...p,
                                    otherActivities: p.otherActivities.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)),
                                  }))
                                }
                                className={inputClass}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="العدد (المشاركون)">
                              <input
                                type="number"
                                min={0}
                                value={act.count}
                                onChange={(e) =>
                                  updateSchoolReport(currentSchool.id, (p) => ({
                                    ...p,
                                    otherActivities: p.otherActivities.map((x, i) => (i === idx ? { ...x, count: Number(e.target.value) } : x)),
                                  }))
                                }
                                className={inputClass}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="القائم بالنشاط">
                              <SmartNameInput
                                value={act.leaderName}
                                onChange={(val) =>
                                  updateSchoolReport(currentSchool.id, (p) => ({
                                    ...p,
                                    otherActivities: p.otherActivities.map((x, i) => (i === idx ? { ...x, leaderName: val } : x)),
                                  }))
                                }
                                canonicalNames={canonicalNames}
                                aliases={mergedAliases}
                                onRegisterAlias={registerAlias}
                                autoFilledHint={Boolean(af.activityLeader)}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="التفاصيل">
                              <input
                                value={act.notes}
                                onChange={(e) =>
                                  updateSchoolReport(currentSchool.id, (p) => ({
                                    ...p,
                                    otherActivities: p.otherActivities.map((x, i) => (i === idx ? { ...x, notes: e.target.value } : x)),
                                  }))
                                }
                                className={inputClass}
                              />
                            </FieldWrapper>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            updateSchoolReport(currentSchool.id, (p) => ({
                              ...p,
                              otherActivities: [
                                ...p.otherActivities,
                                { id: uid('sact'), title: '', count: 0, leaderName: af.activityLeader, notes: '' },
                              ],
                            }))
                          }
                          className={btnOutlineClass}
                        >
                          <Plus className="h-4 w-4" />
                          <span>إضافة نشاط آخر لهذه المدرسة</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* School stepper buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (safeSchoolIdx > 0) {
                          setDraft((d) => ({ ...d, schoolIndex: safeSchoolIdx - 1 }));
                        } else {
                          setDraft((d) => ({ ...d, step: 2 }));
                        }
                      }}
                      className={btnOutlineClass}
                    >
                      <ChevronRight className="h-4 w-4" />
                      <span>{safeSchoolIdx > 0 ? 'المدرسة السابقة' : 'السابق: الوقفات'}</span>
                    </button>

                    <div className="flex flex-wrap gap-2">
                      {safeSchoolIdx < activeSchools.length - 1 ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setDraft((d) => ({ ...d, schoolIndex: safeSchoolIdx + 1 }))}
                            className={btnOutlineClass}
                          >
                            <span>تخطي للمدرسة التالية</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDraft((d) => ({ ...d, schoolIndex: safeSchoolIdx + 1 }))}
                            className={btnTealClass}
                          >
                            <span>حفظ المدرسة والانتقال للتالية</span>
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                        </>
                      ) : (
                        <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 4 }))} className={btnTealClass}>
                          <span>التالي: الجوامع والمساجد</span>
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
            </>
          )}
        </SectionCard>
      )}

      {/* ================================================================ */}
      {/* STEP 4: MOSQUES (جامع جامع ضمن العزلة)                           */}
      {/* ================================================================ */}
      {draft.step === 4 && (
        <SectionCard
          title={`رابعاً: الجوامع والمساجد (${effectiveUzlah}) — جامع جامع (${activeMosques.length > 0 ? `${safeMosqueIdx + 1} من ${activeMosques.length}` : '0'})`}
          subtitle={
            isFriday
              ? 'اليوم هو الجمعة — أسئلة الخطبة الرسمية والوقفة بعد الجمعة مبرَزة تلقائياً مع تعبئة الخطيب ومعلم الحلقات'
              : 'تُعرض مساجد العزلة المختارة وتُعبّأ أسماء الخطيب ومعلم الحلقات تلقائياً من آخر تقرير أو بطاقة الجامع'
          }
          actions={
            <button
              type="button"
              onClick={() => setDraft((d) => ({ ...d, step: 5 }))}
              className={btnOutlineClass}
            >
              <SkipForward className="h-4 w-4" />
              <span>تخطي باقي الجوامع للقرى</span>
            </button>
          }
        >
          {activeMosques.length === 0 ? (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
              <p>لا توجد جوامع أو مساجد مسجلة ضمن نطاق «{effectiveUzlah}» حالياً.</p>
              <div className="flex justify-between">
                <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 3 }))} className={btnOutlineClass}>
                  <ChevronRight className="h-4 w-4" />
                  <span>السابق: المدارس</span>
                </button>
                <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 5 }))} className={btnTealClass}>
                  <span>التالي: القرى</span>
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <>
          {/* Quick Mosque Switcher */}
          <div className="mb-4 flex flex-wrap gap-1.5">
            {activeMosques.map((mq, idx) => {
              const rep = draft.mosqueReportsMap[mq.id];
              const hasAny = rep && (rep.hasKhatira || rep.hasQuranCircle || rep.didOfficialKhutbah || rep.didPostFridayStand);
              const isCur = idx === safeMosqueIdx;
              return (
                <button
                  key={mq.id}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, mosqueIndex: idx }))}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                    isCur
                      ? 'border-[#0F2537] bg-[#0F2537] text-white dark:bg-teal-600'
                      : hasAny
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {idx + 1}. {mq.name}
                </button>
              );
            })}
          </div>

          {currentMosque &&
            (() => {
              const af = getAutoFillForMosque(state, currentMosque);
              const mr = getMosqueReport(currentMosque.id);
              const bf = draft.mosqueBackfillsMap[currentMosque.id] || {};
              return (
                <div className="space-y-4">
                  <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 dark:border-teal-800 dark:bg-teal-950/20">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-base font-bold text-[#0F2537] dark:text-white">
                          {currentMosque.name}
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          القرية: {af.villageName} · العزلة: {af.uzlah} · الخطيب المسجل: {mr.khatibName || 'غير مسجل بعد'}
                        </p>
                      </div>
                      <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-teal-700 dark:bg-slate-800 dark:text-teal-300">
                        تعبئة تلقائية ذكية
                      </span>
                    </div>

                    {af.isMissingKhatib && (
                      <div className="mt-3 border-t border-teal-200 pt-3 dark:border-teal-800">
                        <FieldWrapper label="اسم الخطيب غير مسجل بعد — أدخله مرة واحدة ليُحفظ دائماً في ملف الجامع">
                          <SmartNameInput
                            value={bf.khatib ?? mr.khatibName}
                            onChange={(val) => {
                              updateMosqueReport(currentMosque.id, (p) => ({
                                ...p,
                                khatibName: val,
                                khatiraLeader: p.khatiraLeader || val,
                              }));
                              setDraft((d) => ({
                                ...d,
                                mosqueBackfillsMap: {
                                  ...d.mosqueBackfillsMap,
                                  [currentMosque.id]: { ...d.mosqueBackfillsMap[currentMosque.id], khatib: val },
                                },
                              }));
                            }}
                            canonicalNames={canonicalNames}
                            aliases={mergedAliases}
                            onRegisterAlias={registerAlias}
                            missingWarning="بمجرد الحفظ سيتعبأ اسم الخطيب تلقائياً في التقارير القادمة."
                          />
                        </FieldWrapper>
                      </div>
                    )}
                  </div>

                  {/* Q1: Khatira */}
                  <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#0F2537] dark:text-white">1) هل هناك خاطرة؟</p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => updateMosqueReport(currentMosque.id, (p) => ({ ...p, hasKhatira: true }))}
                          className={mr.hasKhatira ? btnTealClass : btnOutlineClass}
                        >
                          نعم
                        </button>
                        <button
                          type="button"
                          onClick={() => updateMosqueReport(currentMosque.id, (p) => ({ ...p, hasKhatira: false }))}
                          className={!mr.hasKhatira ? btnPrimaryClass : btnOutlineClass}
                        >
                          لا
                        </button>
                      </div>
                    </div>

                    {mr.hasKhatira && (
                      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3 dark:border-slate-800">
                        <FieldWrapper label="عنوان الخاطرة" required>
                          <input
                            value={mr.khatiraTitle}
                            onChange={(e) => updateMosqueReport(currentMosque.id, (p) => ({ ...p, khatiraTitle: e.target.value }))}
                            className={inputClass}
                          />
                        </FieldWrapper>
                        <FieldWrapper label="عدد الحاضرين">
                          <input
                            type="number"
                            min={0}
                            value={mr.khatiraAttendees}
                            onChange={(e) => updateMosqueReport(currentMosque.id, (p) => ({ ...p, khatiraAttendees: Number(e.target.value) }))}
                            className={inputClass}
                          />
                        </FieldWrapper>
                        <FieldWrapper label="اسم القائم بالخاطرة">
                          <SmartNameInput
                            value={mr.khatiraLeader}
                            onChange={(val) => updateMosqueReport(currentMosque.id, (p) => ({ ...p, khatiraLeader: val }))}
                            canonicalNames={canonicalNames}
                            aliases={mergedAliases}
                            onRegisterAlias={registerAlias}
                            autoFilledHint={Boolean(af.khatiraLeader)}
                          />
                        </FieldWrapper>
                      </div>
                    )}
                  </div>

                  {/* Q2: Quran Circle */}
                  <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#0F2537] dark:text-white">2) هل هناك حلقة قرآن؟</p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateMosqueReport(currentMosque.id, (p) => {
                              const nextCircles: StructuredQuranCircleItem[] =
                                p.circles.length > 0
                                  ? p.circles
                                  : [{ id: uid('qc'), studentsCount: 15, teacherName: af.quranTeacher, levelAndNotes: af.hifzLevel }];
                              return { ...p, hasQuranCircle: true, circlesCount: nextCircles.length, circles: nextCircles };
                            })
                          }
                          className={mr.hasQuranCircle ? btnTealClass : btnOutlineClass}
                        >
                          نعم
                        </button>
                        <button
                          type="button"
                          onClick={() => updateMosqueReport(currentMosque.id, (p) => ({ ...p, hasQuranCircle: false, circlesCount: 0, circles: [] }))}
                          className={!mr.hasQuranCircle ? btnPrimaryClass : btnOutlineClass}
                        >
                          لا
                        </button>
                      </div>
                    </div>

                    {mr.hasQuranCircle && (
                      <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <div className="max-w-xs">
                          <FieldWrapper label="عدد الحلقات">
                            <input
                              type="number"
                              min={1}
                              max={15}
                              value={mr.circlesCount || 1}
                              onChange={(e) => {
                                const c = Math.max(1, Math.min(15, Number(e.target.value) || 1));
                                updateMosqueReport(currentMosque.id, (p) => {
                                  const next = [...p.circles];
                                  while (next.length < c) {
                                    next.push({ id: uid('qc'), studentsCount: 15, teacherName: af.quranTeacher, levelAndNotes: af.hifzLevel });
                                  }
                                  return { ...p, circlesCount: c, circles: next.slice(0, c) };
                                });
                              }}
                              className={inputClass}
                            />
                          </FieldWrapper>
                        </div>

                        {mr.circles.map((qc, idx) => (
                          <div key={qc.id} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-3 dark:border-slate-700">
                            <FieldWrapper label={`عدد الطلاب في الحلقة (${idx + 1})`}>
                              <input
                                type="number"
                                min={0}
                                value={qc.studentsCount}
                                onChange={(e) =>
                                  updateMosqueReport(currentMosque.id, (p) => ({
                                    ...p,
                                    circles: p.circles.map((x, i) => (i === idx ? { ...x, studentsCount: Number(e.target.value) } : x)),
                                  }))
                                }
                                className={inputClass}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="اسم المعلم القائم بالحلقة">
                              <SmartNameInput
                                value={qc.teacherName}
                                onChange={(val) =>
                                  updateMosqueReport(currentMosque.id, (p) => ({
                                    ...p,
                                    circles: p.circles.map((x, i) => (i === idx ? { ...x, teacherName: val } : x)),
                                  }))
                                }
                                canonicalNames={canonicalNames}
                                aliases={mergedAliases}
                                onRegisterAlias={registerAlias}
                                autoFilledHint={Boolean(af.quranTeacher)}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="مستوى الحلقة ومتعلقاتها">
                              <input
                                value={qc.levelAndNotes}
                                onChange={(e) =>
                                  updateMosqueReport(currentMosque.id, (p) => ({
                                    ...p,
                                    circles: p.circles.map((x, i) => (i === idx ? { ...x, levelAndNotes: e.target.value } : x)),
                                  }))
                                }
                                placeholder="مثال: جزء عمّ / مراجعة 3 أجزاء / متابعة التلاوة"
                                className={inputClass}
                              />
                            </FieldWrapper>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Q3: Friday Khutbah & Stand */}
                  <div
                    className={`rounded-xl border p-4 ${
                      isFriday
                        ? 'border-teal-400 bg-teal-50/30 dark:border-teal-700 dark:bg-teal-950/20'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <p className="mb-3 text-sm font-bold text-[#0F2537] dark:text-white">
                      3) خطبة ووقفات الجمعة {isFriday ? '(مفعّل تلقائياً ليوم الجمعة)' : '(اختياري لغير الجمعة)'}
                    </p>

                    <div className="space-y-4">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            • هل خطب الخطبة الرسمية؟
                          </span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => updateMosqueReport(currentMosque.id, (p) => ({ ...p, didOfficialKhutbah: true }))}
                              className={mr.didOfficialKhutbah ? btnTealClass : btnOutlineClass}
                            >
                              نعم
                            </button>
                            <button
                              type="button"
                              onClick={() => updateMosqueReport(currentMosque.id, (p) => ({ ...p, didOfficialKhutbah: false }))}
                              className={!mr.didOfficialKhutbah ? btnPrimaryClass : btnOutlineClass}
                            >
                              لا
                            </button>
                          </div>
                        </div>

                        {mr.didOfficialKhutbah && (
                          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <FieldWrapper label="اسم الخطيب" required>
                              <SmartNameInput
                                value={mr.khatibName}
                                onChange={(val) => updateMosqueReport(currentMosque.id, (p) => ({ ...p, khatibName: val }))}
                                canonicalNames={canonicalNames}
                                aliases={mergedAliases}
                                onRegisterAlias={registerAlias}
                                autoFilledHint={Boolean(af.khatibName)}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="عنوان الخطبة" required>
                              <input
                                value={mr.khutbahTitle}
                                onChange={(e) => updateMosqueReport(currentMosque.id, (p) => ({ ...p, khutbahTitle: e.target.value }))}
                                className={inputClass}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="عدد الحاضرين">
                              <input
                                type="number"
                                min={0}
                                value={mr.khutbahAttendees}
                                onChange={(e) => updateMosqueReport(currentMosque.id, (p) => ({ ...p, khutbahAttendees: Number(e.target.value) }))}
                                className={inputClass}
                              />
                            </FieldWrapper>
                          </div>
                        )}
                      </div>

                      <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            • هل عمل وقفة بعد الجمعة؟
                          </span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => updateMosqueReport(currentMosque.id, (p) => ({ ...p, didPostFridayStand: true }))}
                              className={mr.didPostFridayStand ? btnTealClass : btnOutlineClass}
                            >
                              نعم
                            </button>
                            <button
                              type="button"
                              onClick={() => updateMosqueReport(currentMosque.id, (p) => ({ ...p, didPostFridayStand: false }))}
                              className={!mr.didPostFridayStand ? btnPrimaryClass : btnOutlineClass}
                            >
                              لا
                            </button>
                          </div>
                        </div>

                        {mr.didPostFridayStand && (
                          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <FieldWrapper label="عنوان الوقفة" required>
                              <input
                                value={mr.postStandTitle}
                                onChange={(e) => updateMosqueReport(currentMosque.id, (p) => ({ ...p, postStandTitle: e.target.value }))}
                                className={inputClass}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="عدد الحاضرين">
                              <input
                                type="number"
                                min={0}
                                value={mr.postStandAttendees}
                                onChange={(e) => updateMosqueReport(currentMosque.id, (p) => ({ ...p, postStandAttendees: Number(e.target.value) }))}
                                className={inputClass}
                              />
                            </FieldWrapper>
                            <FieldWrapper label="القائم بالوقفة">
                              <SmartNameInput
                                value={mr.postStandLeader}
                                onChange={(val) => updateMosqueReport(currentMosque.id, (p) => ({ ...p, postStandLeader: val }))}
                                canonicalNames={canonicalNames}
                                aliases={mergedAliases}
                                onRegisterAlias={registerAlias}
                                autoFilledHint={Boolean(af.postStandLeader)}
                              />
                            </FieldWrapper>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Mosque Navigation Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (safeMosqueIdx > 0) {
                          setDraft((d) => ({ ...d, mosqueIndex: safeMosqueIdx - 1 }));
                        } else {
                          setDraft((d) => ({ ...d, step: 3 }));
                        }
                      }}
                      className={btnOutlineClass}
                    >
                      <ChevronRight className="h-4 w-4" />
                      <span>{safeMosqueIdx > 0 ? 'الجامع السابق' : 'السابق: المدارس'}</span>
                    </button>

                    <div className="flex flex-wrap gap-2">
                      {safeMosqueIdx < activeMosques.length - 1 ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setDraft((d) => ({ ...d, mosqueIndex: safeMosqueIdx + 1 }))}
                            className={btnOutlineClass}
                          >
                            <span>تخطي للجامع التالي</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDraft((d) => ({ ...d, mosqueIndex: safeMosqueIdx + 1 }))}
                            className={btnTealClass}
                          >
                            <span>حفظ الجامع والانتقال للتالي</span>
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                        </>
                      ) : (
                        <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 5 }))} className={btnTealClass}>
                          <span>التالي: القرى</span>
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
            </>
          )}
        </SectionCard>
      )}

      {/* ================================================================ */}
      {/* STEP 5: VILLAGES (قرية قرية ضمن العزلة أوتوماتيكياً)             */}
      {/* ================================================================ */}
      {draft.step === 5 && (
        <SectionCard
          title={`خامساً: القرى (${effectiveUzlah}) — قرية قرية (${activeVillages.length > 0 ? `${safeVillageIdx + 1} من ${activeVillages.length}` : '0'})`}
          subtitle="إذا أجبت (لا) تنتقل تلقائياً للقرية التالية ضمن العزلة فوراً، أو أجب (نعم) لتوثيق الزيارة والأعمال والمقابلات والاحتياجات"
          actions={
            <button
              type="button"
              onClick={() => setDraft((d) => ({ ...d, step: 6 }))}
              className={btnOutlineClass}
            >
              <SkipForward className="h-4 w-4" />
              <span>إنهاء القرى والانتقال للاجتماعات</span>
            </button>
          }
        >
          {activeVillages.length === 0 ? (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
              <p>لا توجد قرى مسجلة ضمن نطاق «{effectiveUzlah}» حالياً.</p>
              <div className="flex justify-between">
                <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 4 }))} className={btnOutlineClass}>
                  <ChevronRight className="h-4 w-4" />
                  <span>السابق: الجوامع</span>
                </button>
                <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 6 }))} className={btnTealClass}>
                  <span>التالي: الاجتماعات</span>
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <>
          {/* Quick Village Switcher */}
          <div className="mb-4 flex flex-wrap gap-1.5">
            {activeVillages.map((vil, idx) => {
              const vv = draft.villageVisitsMap[vil.id];
              const isCur = idx === safeVillageIdx;
              return (
                <button
                  key={vil.id}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, villageIndex: idx }))}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                    isCur
                      ? 'border-[#0F2537] bg-[#0F2537] text-white dark:bg-teal-600'
                      : vv?.visited
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {idx + 1}. {vil.name}
                </button>
              );
            })}
          </div>

          {currentVillage &&
            (() => {
              const vInfo = getAutoFillForVillage(state, currentVillage);
              const vv = getVillageVisit(currentVillage.id);
              const advanceVillage = () => {
                if (safeVillageIdx < activeVillages.length - 1) {
                  setDraft((d) => ({ ...d, villageIndex: safeVillageIdx + 1 }));
                } else {
                  setDraft((d) => ({ ...d, step: 6 }));
                }
              };

              return (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h4 className="text-base font-bold text-[#0F2537] dark:text-white">
                          قرية {currentVillage.name} ({currentVillage.code})
                        </h4>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                          العزلة: {vInfo.uzlah} · المدارس: {vInfo.schools.length} · المساجد: {vInfo.mosques.length} · السكان: {formatNum(currentVillage.pop)}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          آخر زيارة مسجلة: {vInfo.latestVisit ? `${vInfo.latestVisit.date} (${vInfo.latestVisit.summary})` : 'لا توجد زيارة سابقة'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#0F2537] dark:text-white">هل زرت القرية؟</span>
                        <button
                          type="button"
                          onClick={() => updateVillageVisit(currentVillage.id, (p) => ({ ...p, visited: true }))}
                          className={vv.visited ? btnTealClass : btnOutlineClass}
                        >
                          نعم، زرتها
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            updateVillageVisit(currentVillage.id, (p) => ({ ...p, visited: false }));
                            advanceVillage();
                          }}
                          className={!vv.visited ? btnPrimaryClass : btnOutlineClass}
                        >
                          لا (انتقل تلقائياً للتالية)
                        </button>
                      </div>
                    </div>
                  </div>

                  {vv.visited && (
                    <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2 dark:border-slate-700">
                      <FieldWrapper label="تاريخ الزيارة" required>
                        <input
                          type="date"
                          value={vv.visitDate}
                          onChange={(e) => updateVillageVisit(currentVillage.id, (p) => ({ ...p, visitDate: e.target.value }))}
                          className={inputClass}
                        />
                      </FieldWrapper>

                      <FieldWrapper label="صورة أو مرفق (إن وجد)">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const data = await readCompactImageAttachment(f);
                            updateVillageVisit(currentVillage.id, (p) => ({ ...p, attachmentName: f.name, attachmentData: data }));
                          }}
                          className={inputClass}
                        />
                        {vv.attachmentName && (
                          <span className="text-[11px] text-teal-700 dark:text-teal-400">مرفق: {vv.attachmentName}</span>
                        )}
                      </FieldWrapper>

                      <div className="sm:col-span-2">
                        <FieldWrapper label="ويش الأعمال التي عملتها عند زيارة القرية؟" required>
                          <textarea
                            rows={2}
                            value={vv.works}
                            onChange={(e) => updateVillageVisit(currentVillage.id, (p) => ({ ...p, works: e.target.value }))}
                            placeholder="تفاصيل اللقاءات، المعاينة، المتابعة الميدانية..."
                            className={inputClass}
                          />
                        </FieldWrapper>
                      </div>

                      <div className="sm:col-span-2">
                        <FieldWrapper label="من الذي قابلته في القرية؟">
                          <SmartNameInput
                            value={vv.metPeople}
                            onChange={(val) => updateVillageVisit(currentVillage.id, (p) => ({ ...p, metPeople: val }))}
                            canonicalNames={canonicalNames}
                            aliases={mergedAliases}
                            onRegisterAlias={registerAlias}
                            placeholder="أسماء الشخصيات والأعيان والمواطنين..."
                          />
                          {vInfo.suggestedContacts.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              {vInfo.suggestedContacts.slice(0, 6).map((person) => (
                                <button
                                  key={person}
                                  type="button"
                                  onClick={() =>
                                    updateVillageVisit(currentVillage.id, (p) => ({
                                      ...p,
                                      metPeople: p.metPeople
                                        ? p.metPeople.includes(person)
                                          ? p.metPeople
                                          : `${p.metPeople}، ${person}`
                                        : person,
                                    }))
                                  }
                                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                >
                                  + {person}
                                </button>
                              ))}
                            </div>
                          )}
                        </FieldWrapper>
                      </div>

                      <FieldWrapper label="ويش احتياجات القرية؟">
                        <input
                          value={vv.needs}
                          onChange={(e) => updateVillageVisit(currentVillage.id, (p) => ({ ...p, needs: e.target.value }))}
                          placeholder="أبرز الاحتياجات الخدمية أو التعليمية أو الصحية..."
                          className={inputClass}
                        />
                      </FieldWrapper>

                      <FieldWrapper label="ويش الملاحظات والمتعلقات؟">
                        <input
                          value={vv.notes}
                          onChange={(e) => updateVillageVisit(currentVillage.id, (p) => ({ ...p, notes: e.target.value }))}
                          placeholder="ملاحظات أو توصيات..."
                          className={inputClass}
                        />
                      </FieldWrapper>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (safeVillageIdx > 0) {
                          setDraft((d) => ({ ...d, villageIndex: safeVillageIdx - 1 }));
                        } else {
                          setDraft((d) => ({ ...d, step: 4 }));
                        }
                      }}
                      className={btnOutlineClass}
                    >
                      <ChevronRight className="h-4 w-4" />
                      <span>{safeVillageIdx > 0 ? 'القرية السابقة' : 'السابق: الجوامع'}</span>
                    </button>

                    <button type="button" onClick={advanceVillage} className={btnTealClass}>
                      <span>
                        {safeVillageIdx < activeVillages.length - 1
                          ? 'القرية التالية'
                          : 'التالي: الاجتماعات'}
                      </span>
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })()}
            </>
          )}
        </SectionCard>
      )}

      {/* ================================================================ */}
      {/* STEP 6: MEETINGS (الاجتماعات)                                    */}
      {/* ================================================================ */}
      {draft.step === 6 && (
        <SectionCard title="سادساً: الاجتماعات" subtitle="أجب بنعم لتسجيل الاجتماع ومحاوره وقراراته، أو لا للانتقال إلى الدورات">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
            <p className="text-sm font-bold text-[#0F2537] dark:text-white">سؤال: هل عقدت اجتماعاً؟</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setMeetingsEnabledAndCount(true, draft.meetingsCount || 1)}
                className={draft.meetingsEnabled ? btnTealClass : btnOutlineClass}
              >
                نعم
              </button>
              <button
                type="button"
                onClick={() => {
                  setMeetingsEnabledAndCount(false, 0);
                  setDraft((d) => ({ ...d, step: 7 }));
                }}
                className={!draft.meetingsEnabled ? btnPrimaryClass : btnOutlineClass}
              >
                لا (انتقل للدورات)
              </button>
            </div>

            {draft.meetingsEnabled && (
              <div className="mt-4 max-w-xs">
                <FieldWrapper label="كم عدد الاجتماعات؟">
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={draft.meetingsCount}
                    onChange={(e) => setMeetingsEnabledAndCount(true, Number(e.target.value))}
                    className={inputClass}
                  />
                </FieldWrapper>
              </div>
            )}
          </div>

          {draft.meetingsEnabled && draft.meetings.length > 0 && (
            <div className="mt-4 space-y-4">
              {draft.meetings.map((mtg, idx) => (
                <div key={mtg.id} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-700">
                  <h4 className="text-sm font-bold text-[#0F2537] sm:col-span-2 lg:col-span-3 dark:text-white">
                    الاجتماع رقم ({idx + 1})
                  </h4>
                  <FieldWrapper label="تاريخ الاجتماع" required>
                    <input
                      type="date"
                      value={mtg.date}
                      onChange={(e) => {
                        const next = [...draft.meetings];
                        next[idx] = { ...mtg, date: e.target.value };
                        setDraft((d) => ({ ...d, meetings: next }));
                      }}
                      className={inputClass}
                    />
                  </FieldWrapper>
                  <FieldWrapper label="مكان الاجتماع" required>
                    <input
                      value={mtg.place}
                      onChange={(e) => {
                        const next = [...draft.meetings];
                        next[idx] = { ...mtg, place: e.target.value };
                        setDraft((d) => ({ ...d, meetings: next }));
                      }}
                      className={inputClass}
                    />
                  </FieldWrapper>
                  <FieldWrapper label="عدد الحاضرين">
                    <input
                      type="number"
                      min={0}
                      value={mtg.attendeesCount}
                      onChange={(e) => {
                        const next = [...draft.meetings];
                        next[idx] = { ...mtg, attendeesCount: Number(e.target.value) };
                        setDraft((d) => ({ ...d, meetings: next }));
                      }}
                      className={inputClass}
                    />
                  </FieldWrapper>
                  <FieldWrapper label="من حضر الاجتماع؟">
                    <input
                      value={mtg.attendees}
                      onChange={(e) => {
                        const next = [...draft.meetings];
                        next[idx] = { ...mtg, attendees: e.target.value };
                        setDraft((d) => ({ ...d, meetings: next }));
                      }}
                      placeholder="أسماء أو صفات المشاركين..."
                      className={inputClass}
                    />
                  </FieldWrapper>
                  <FieldWrapper label="محور الاجتماع" required>
                    <input
                      value={mtg.agenda}
                      onChange={(e) => {
                        const next = [...draft.meetings];
                        next[idx] = { ...mtg, agenda: e.target.value };
                        setDraft((d) => ({ ...d, meetings: next }));
                      }}
                      className={inputClass}
                    />
                  </FieldWrapper>
                  <FieldWrapper label="القائم بالاجتماع">
                    <SmartNameInput
                      value={mtg.organizer}
                      onChange={(val) => {
                        const next = [...draft.meetings];
                        next[idx] = { ...mtg, organizer: val };
                        setDraft((d) => ({ ...d, meetings: next }));
                      }}
                      canonicalNames={canonicalNames}
                      aliases={mergedAliases}
                      onRegisterAlias={registerAlias}
                      autoFilledHint={Boolean(memory.lastMeetingOrganizer)}
                    />
                  </FieldWrapper>
                  <div className="sm:col-span-2">
                    <FieldWrapper label="القرارات">
                      <input
                        value={mtg.decisions}
                        onChange={(e) => {
                          const next = [...draft.meetings];
                          next[idx] = { ...mtg, decisions: e.target.value };
                          setDraft((d) => ({ ...d, meetings: next }));
                        }}
                        className={inputClass}
                      />
                    </FieldWrapper>
                  </div>
                  <FieldWrapper label="ملاحظات">
                    <input
                      value={mtg.notes}
                      onChange={(e) => {
                        const next = [...draft.meetings];
                        next[idx] = { ...mtg, notes: e.target.value };
                        setDraft((d) => ({ ...d, meetings: next }));
                      }}
                      className={inputClass}
                    />
                  </FieldWrapper>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-2">
            <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 5 }))} className={btnOutlineClass}>
              <ChevronRight className="h-4 w-4" />
              <span>السابق: القرى</span>
            </button>
            <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 7 }))} className={btnTealClass}>
              <span>التالي: الدورات</span>
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        </SectionCard>
      )}

      {/* ================================================================ */}
      {/* STEP 7: COURSES (الدورات)                                        */}
      {/* ================================================================ */}
      {draft.step === 7 && (
        <SectionCard title="سابعاً: الدورات" subtitle="توثيق الدورات التدريبية أو التثقيفية وربطها بالمدرسة أو المسجد أو القرية">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
            <p className="text-sm font-bold text-[#0F2537] dark:text-white">سؤال: هل عقدت دورة؟</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCoursesEnabledAndCount(true, draft.coursesCount || 1)}
                className={draft.coursesEnabled ? btnTealClass : btnOutlineClass}
              >
                نعم
              </button>
              <button
                type="button"
                onClick={() => {
                  setCoursesEnabledAndCount(false, 0);
                  setDraft((d) => ({ ...d, step: 8 }));
                }}
                className={!draft.coursesEnabled ? btnPrimaryClass : btnOutlineClass}
              >
                لا (انتقل لباقي الأقسام)
              </button>
            </div>

            {draft.coursesEnabled && (
              <div className="mt-4 max-w-xs">
                <FieldWrapper label="كم عدد الدورات؟">
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={draft.coursesCount}
                    onChange={(e) => setCoursesEnabledAndCount(true, Number(e.target.value))}
                    className={inputClass}
                  />
                </FieldWrapper>
              </div>
            )}
          </div>

          {draft.coursesEnabled && draft.courses.length > 0 && (
            <div className="mt-4 space-y-4">
              {draft.courses.map((crs, idx) => (
                <div key={crs.id} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-700">
                  <h4 className="text-sm font-bold text-[#0F2537] sm:col-span-2 lg:col-span-3 dark:text-white">
                    الدورة رقم ({idx + 1})
                  </h4>
                  <FieldWrapper label="عنوان الدورة" required>
                    <input
                      value={crs.title}
                      onChange={(e) => {
                        const next = [...draft.courses];
                        next[idx] = { ...crs, title: e.target.value };
                        setDraft((d) => ({ ...d, courses: next }));
                      }}
                      className={inputClass}
                    />
                  </FieldWrapper>
                  <FieldWrapper label="مكان الدورة (مدرسة / مسجد / قرية)">
                    <select
                      value={crs.locationType}
                      onChange={(e) => {
                        const lt = e.target.value as StructuredCourseItem['locationType'];
                        const next = [...draft.courses];
                        next[idx] = { ...crs, locationType: lt, locationId: '', locationName: '' };
                        setDraft((d) => ({ ...d, courses: next }));
                      }}
                      className={inputClass}
                    >
                      <option value="قرية">قرية</option>
                      <option value="مدرسة">مدرسة</option>
                      <option value="مسجد">مسجد</option>
                    </select>
                  </FieldWrapper>
                  <FieldWrapper label="اسم المكان" required>
                    {crs.locationType === 'مدرسة' ? (
                      <select
                        value={crs.locationId || ''}
                        onChange={(e) => {
                          const s = activeSchools.find((x) => x.id === e.target.value);
                          const next = [...draft.courses];
                          next[idx] = { ...crs, locationId: s?.id, locationName: s?.name || '', villageId: s?.villageId, villageName: s?.village };
                          setDraft((d) => ({ ...d, courses: next }));
                        }}
                        className={inputClass}
                      >
                        <option value="">اختر المدرسة...</option>
                        {activeSchools.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    ) : crs.locationType === 'مسجد' ? (
                      <select
                        value={crs.locationId || ''}
                        onChange={(e) => {
                          const m = activeMosques.find((x) => x.id === e.target.value);
                          const next = [...draft.courses];
                          next[idx] = { ...crs, locationId: m?.id, locationName: m?.name || '', villageId: m?.villageId, villageName: m?.village };
                          setDraft((d) => ({ ...d, courses: next }));
                        }}
                        className={inputClass}
                      >
                        <option value="">اختر الجامع...</option>
                        {activeMosques.map((m) => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                      </select>
                    ) : (
                      <select
                        value={crs.locationId || ''}
                        onChange={(e) => {
                          const v = activeVillages.find((x) => x.id === e.target.value);
                          const next = [...draft.courses];
                          next[idx] = { ...crs, locationId: v?.id, locationName: v?.name || '', villageId: v?.id, villageName: v?.name };
                          setDraft((d) => ({ ...d, courses: next }));
                        }}
                        className={inputClass}
                      >
                        <option value="">اختر القرية...</option>
                        {activeVillages.map((v) => (
                          <option key={v.id} value={v.id}>{v.name}</option>
                        ))}
                      </select>
                    )}
                  </FieldWrapper>
                  <FieldWrapper label="عدد المتدربين">
                    <input
                      type="number"
                      min={0}
                      value={crs.traineesCount}
                      onChange={(e) => {
                        const next = [...draft.courses];
                        next[idx] = { ...crs, traineesCount: Number(e.target.value) };
                        setDraft((d) => ({ ...d, courses: next }));
                      }}
                      className={inputClass}
                    />
                  </FieldWrapper>
                  <FieldWrapper label="اسم المدرب">
                    <SmartNameInput
                      value={crs.trainerName}
                      onChange={(val) => {
                        const next = [...draft.courses];
                        next[idx] = { ...crs, trainerName: val };
                        setDraft((d) => ({ ...d, courses: next }));
                      }}
                      canonicalNames={canonicalNames}
                      aliases={mergedAliases}
                      onRegisterAlias={registerAlias}
                      autoFilledHint={Boolean(memory.lastCourseTrainer)}
                    />
                  </FieldWrapper>
                  <FieldWrapper label="مدة الدورة">
                    <input
                      value={crs.duration}
                      onChange={(e) => {
                        const next = [...draft.courses];
                        next[idx] = { ...crs, duration: e.target.value };
                        setDraft((d) => ({ ...d, courses: next }));
                      }}
                      placeholder="مثال: 3 أيام / ساعتان"
                      className={inputClass}
                    />
                  </FieldWrapper>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <FieldWrapper label="ملاحظات">
                      <input
                        value={crs.notes}
                        onChange={(e) => {
                          const next = [...draft.courses];
                          next[idx] = { ...crs, notes: e.target.value };
                          setDraft((d) => ({ ...d, courses: next }));
                        }}
                        className={inputClass}
                      />
                    </FieldWrapper>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-2">
            <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 6 }))} className={btnOutlineClass}>
              <ChevronRight className="h-4 w-4" />
              <span>السابق: الاجتماعات</span>
            </button>
            <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 8 }))} className={btnTealClass}>
              <span>التالي: باقي المواضيع والأقسام</span>
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        </SectionCard>
      )}

      {/* ================================================================ */}
      {/* STEP 8: OTHER APP TOPICS & SUGGESTED NEW SECTIONS                */}
      {/* ================================================================ */}
      {draft.step === 8 && (
        <div className="space-y-5">
          <SectionCard
            title={`ثامناً: باقي المواضيع والأقسام في التطبيق (${otherTopics.length} قسم)`}
            subtitle="اختر (نعم) لأي موضوع أنجزت فيه عملاً لتحديد: العدد، أين، كيف، من القائم، والمتعلقات — والباقي يبقى (لا) تلقائياً"
          >
            <div className="space-y-3">
              {otherTopics.map((topic) => {
                const ans: StructuredModuleTopicAnswer = draft.extraModulesMap[topic.key] || {
                  moduleKey: topic.key,
                  moduleLabel: topic.label,
                  didConduct: false,
                  count: 0,
                  entries: [],
                };

                const toggleConduct = (yes: boolean) => {
                  const defaultLeader = memory.moduleLeaderMemory[topic.key] || draft.reporterName;
                  setDraft((d) => ({
                    ...d,
                    extraModulesMap: {
                      ...d.extraModulesMap,
                      [topic.key]: yes
                        ? {
                            moduleKey: topic.key,
                            moduleLabel: topic.label,
                            didConduct: true,
                            count: ans.entries.length > 0 ? ans.entries.length : 1,
                            entries:
                              ans.entries.length > 0
                                ? ans.entries
                                : [
                                    {
                                      id: uid('emt'),
                                      targetId: topic.sampleTargets[0]?.id,
                                      targetName: topic.sampleTargets[0]?.name || '',
                                      villageId: selectedVillage?.id || '',
                                      villageName: selectedVillage?.name || 'العزلة عموماً',
                                      where: topic.defaultWhere,
                                      how: '',
                                      leader: topic.sampleTargets[0]?.leader || defaultLeader,
                                      count: 1,
                                      notes: '',
                                    },
                                  ],
                          }
                        : {
                            moduleKey: topic.key,
                            moduleLabel: topic.label,
                            didConduct: false,
                            count: 0,
                            entries: [],
                          },
                    },
                  }));
                };

                const setTopicCount = (countVal: number) => {
                  const c = Math.max(1, Math.min(10, countVal || 1));
                  const defaultLeader = memory.moduleLeaderMemory[topic.key] || draft.reporterName;
                  setDraft((d) => {
                    const next = [...ans.entries];
                    while (next.length < c) {
                      next.push({
                        id: uid('emt'),
                        targetName: '',
                        villageId: selectedVillage?.id || '',
                        villageName: selectedVillage?.name || 'العزلة عموماً',
                        where: topic.defaultWhere,
                        how: '',
                        leader: defaultLeader,
                        count: 1,
                        notes: '',
                      });
                    }
                    return {
                      ...d,
                      extraModulesMap: {
                        ...d.extraModulesMap,
                        [topic.key]: { ...ans, count: c, entries: next.slice(0, c) },
                      },
                    };
                  });
                };

                return (
                  <div key={topic.key} className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#0F2537] dark:text-white">{topic.label}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">{topic.question}</p>
                      </div>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => toggleConduct(true)} className={ans.didConduct ? btnTealClass : btnOutlineClass}>
                          نعم
                        </button>
                        <button type="button" onClick={() => toggleConduct(false)} className={!ans.didConduct ? btnPrimaryClass : btnOutlineClass}>
                          لا
                        </button>
                      </div>
                    </div>

                    {ans.didConduct && (
                      <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <div className="max-w-xs">
                          <FieldWrapper label="كم العدد؟">
                            <input
                              type="number"
                              min={1}
                              max={10}
                              value={ans.count || 1}
                              onChange={(e) => setTopicCount(Number(e.target.value))}
                              className={inputClass}
                            />
                          </FieldWrapper>
                        </div>

                        {ans.entries.map((ent, idx) => (
                          <div key={ent.id} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-700">
                            <FieldWrapper label={`الموضوع / البند (${idx + 1})`} required>
                              {topic.sampleTargets.length > 0 ? (
                                <div className="space-y-1.5">
                                  <select
                                    value={ent.targetId || ''}
                                    onChange={(e) => {
                                      const tgt = topic.sampleTargets.find((x) => x.id === e.target.value);
                                      setDraft((d) => ({
                                        ...d,
                                        extraModulesMap: {
                                          ...d.extraModulesMap,
                                          [topic.key]: {
                                            ...ans,
                                            entries: ans.entries.map((x, i) =>
                                              i === idx
                                                ? {
                                                    ...x,
                                                    targetId: tgt?.id,
                                                    targetName: tgt?.name || x.targetName,
                                                    villageId: tgt?.villageId || x.villageId,
                                                    villageName: tgt?.villageName || x.villageName,
                                                    leader: tgt?.leader || x.leader,
                                                  }
                                                : x
                                            ),
                                          },
                                        },
                                      }));
                                    }}
                                    className={inputClass}
                                  >
                                    <option value="">اختر من المسجل أو اكتب بالأسفل...</option>
                                    {topic.sampleTargets.map((t) => (
                                      <option key={t.id} value={t.id}>
                                        {t.name}{t.villageName ? ` (${t.villageName})` : ''}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    value={ent.targetName}
                                    onChange={(e) =>
                                      setDraft((d) => ({
                                        ...d,
                                        extraModulesMap: {
                                          ...d.extraModulesMap,
                                          [topic.key]: {
                                            ...ans,
                                            entries: ans.entries.map((x, i) => (i === idx ? { ...x, targetName: e.target.value } : x)),
                                          },
                                        },
                                      }))
                                    }
                                    placeholder="اسم الموضوع أو العنصر..."
                                    className={inputClass}
                                  />
                                </div>
                              ) : (
                                <input
                                  value={ent.targetName}
                                  onChange={(e) =>
                                    setDraft((d) => ({
                                      ...d,
                                      extraModulesMap: {
                                        ...d.extraModulesMap,
                                        [topic.key]: {
                                          ...ans,
                                          entries: ans.entries.map((x, i) => (i === idx ? { ...x, targetName: e.target.value } : x)),
                                        },
                                      },
                                    }))
                                  }
                                  placeholder="اسم الموضوع..."
                                  className={inputClass}
                                />
                              )}
                            </FieldWrapper>

                            <FieldWrapper label="وين؟ (المكان / القرية)">
                              <input
                                value={ent.where}
                                onChange={(e) =>
                                  setDraft((d) => ({
                                    ...d,
                                    extraModulesMap: {
                                      ...d.extraModulesMap,
                                      [topic.key]: {
                                        ...ans,
                                        entries: ans.entries.map((x, i) => (i === idx ? { ...x, where: e.target.value } : x)),
                                      },
                                    },
                                  }))
                                }
                                className={inputClass}
                              />
                            </FieldWrapper>

                            <FieldWrapper label="من القائم؟">
                              <SmartNameInput
                                value={ent.leader}
                                onChange={(val) =>
                                  setDraft((d) => ({
                                    ...d,
                                    extraModulesMap: {
                                      ...d.extraModulesMap,
                                      [topic.key]: {
                                        ...ans,
                                        entries: ans.entries.map((x, i) => (i === idx ? { ...x, leader: val } : x)),
                                      },
                                    },
                                  }))
                                }
                                canonicalNames={canonicalNames}
                                aliases={mergedAliases}
                                onRegisterAlias={registerAlias}
                              />
                            </FieldWrapper>

                            <FieldWrapper label="كيف تم؟ (التفاصيل)">
                              <input
                                value={ent.how}
                                onChange={(e) =>
                                  setDraft((d) => ({
                                    ...d,
                                    extraModulesMap: {
                                      ...d.extraModulesMap,
                                      [topic.key]: {
                                        ...ans,
                                        entries: ans.entries.map((x, i) => (i === idx ? { ...x, how: e.target.value } : x)),
                                      },
                                    },
                                  }))
                                }
                                className={inputClass}
                              />
                            </FieldWrapper>

                            <FieldWrapper label="العدد / المستفيدون">
                              <input
                                type="number"
                                min={0}
                                value={ent.count}
                                onChange={(e) =>
                                  setDraft((d) => ({
                                    ...d,
                                    extraModulesMap: {
                                      ...d.extraModulesMap,
                                      [topic.key]: {
                                        ...ans,
                                        entries: ans.entries.map((x, i) => (i === idx ? { ...x, count: Number(e.target.value) } : x)),
                                      },
                                    },
                                  }))
                                }
                                className={inputClass}
                              />
                            </FieldWrapper>

                            <FieldWrapper label="المتعلقات والملاحظات">
                              <input
                                value={ent.notes}
                                onChange={(e) =>
                                  setDraft((d) => ({
                                    ...d,
                                    extraModulesMap: {
                                      ...d.extraModulesMap,
                                      [topic.key]: {
                                        ...ans,
                                        entries: ans.entries.map((x, i) => (i === idx ? { ...x, notes: e.target.value } : x)),
                                      },
                                    },
                                  }))
                                }
                                className={inputClass}
                              />
                            </FieldWrapper>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </SectionCard>

          {/* Suggested New Sections — strict explicit approval only */}
          <SectionCard
            title="أقسام مقترحة غير موجودة حالياً (لا تُضاف إلا بموافقتك الصريحة)"
            subtitle="إذا كانت مفيدة لعملك في العزلة، اضغط موافقة ليتم تضمينها كسؤال داخل التقارير التفاعلية"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {SUGGESTED_NEW_REPORT_SECTIONS.map((sug) => {
                const approved = (memory.approvedSuggestedSections || []).includes(sug.key);
                return (
                  <div key={sug.key} className="flex flex-col justify-between rounded-xl border border-slate-200 p-3.5 text-xs dark:border-slate-700">
                    <div>
                      <p className="font-bold text-[#0F2537] dark:text-white">{sug.label}</p>
                      <p className="mt-1 text-slate-600 dark:text-slate-300">{sug.reason}</p>
                    </div>
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateReportMemory(
                            (prev) => ({
                              ...prev,
                              approvedSuggestedSections: approved
                                ? (prev.approvedSuggestedSections || []).filter((k) => k !== sug.key)
                                : Array.from(new Set([...(prev.approvedSuggestedSections || []), sug.key])),
                            }),
                            `${approved ? 'إزالة موافقة' : 'موافقة على قسم مقترح'}: ${sug.label}`
                          );
                          showToast(approved ? `تم إلغاء تضمين "${sug.label}"` : `تمت الموافقة وإضافة "${sug.label}" إلى أسئلة التقرير`);
                        }}
                        className={approved ? btnTealClass : btnOutlineClass}
                      >
                        {approved ? 'مفعّل في التقرير (إلغاء)' : 'موافقة وإضافة للتقارير'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex items-center justify-between gap-2">
              <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 7 }))} className={btnOutlineClass}>
                <ChevronRight className="h-4 w-4" />
                <span>السابق: الدورات</span>
              </button>
              <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 9 }))} className={btnTealClass}>
                <span>التالي: الملخص والاعتماد</span>
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </SectionCard>
        </div>
      )}

      {/* ================================================================ */}
      {/* STEP 9: SUMMARY, QUALITY AUDIT & SAVE WITH AUTO-LINKING          */}
      {/* ================================================================ */}
      {draft.step === 9 && (
        <div className="space-y-5">
          {/* Quality Audit & Completeness Card */}
          <SectionCard
            title={`مؤشر اكتمال التقرير وفحص الجودة (${quality.scorePct}% — ${quality.level})`}
            subtitle={`تقييم تلقائي قبل الاعتماد والطباعة لنطاق: ${effectiveUzlah}`}
          >
            <div className="mb-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className={`h-full rounded-full transition-all ${
                  quality.canFinalize ? 'bg-teal-600' : 'bg-amber-500'
                }`}
                style={{ width: `${Math.max(5, quality.scorePct)}%` }}
              />
            </div>

            {quality.blockingErrors.length > 0 && (
              <div className="mb-3 space-y-2 rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs dark:border-red-900 dark:bg-red-950/30">
                <p className="flex items-center gap-1.5 font-bold text-red-800 dark:text-red-300">
                  <AlertTriangle className="h-4 w-4" />
                  <span>نواقص إلزامية تمنع الحفظ أو الطباعة حتى تُستكمل ({quality.blockingErrors.length}):</span>
                </p>
                {quality.blockingErrors.map((err) => (
                  <div key={err.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/90 px-2.5 py-2 dark:bg-slate-900">
                    <div>
                      <p className="font-bold text-red-900 dark:text-red-200">{err.label}</p>
                      {err.detail && <p className="text-red-700 dark:text-red-300">{err.detail}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, step: err.targetStep }))}
                      className={btnOutlineClass}
                    >
                      انتقال للإصلاح
                    </button>
                  </div>
                ))}
              </div>
            )}

            {quality.warnings.length > 0 && (
              <div className="mb-3 space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/20">
                <p className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-300">
                  <ClipboardCheck className="h-4 w-4" />
                  <span>توصيات اختيارية لرفع جودة التقرير ({quality.warnings.length}):</span>
                </p>
                {quality.warnings.map((w) => (
                  <div key={w.key} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-amber-800 dark:text-amber-200">• {w.label}: {w.detail}</span>
                    {w.targetStep !== 9 && (
                      <button
                        type="button"
                        onClick={() => setDraft((d) => ({ ...d, step: w.targetStep }))}
                        className="font-bold text-amber-900 hover:underline dark:text-amber-200"
                      >
                        مراجعة
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {quality.canFinalize && quality.warnings.length === 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-bold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
                جميع فحوصات الاكتمال والجودة ناجحة بنسبة 100% — التقرير جاهز للاعتماد والطباعة والتصدير.
              </div>
            )}
          </SectionCard>

          <SectionCard
            title={
              editingReport
                ? 'تاسعاً: مراجعة التحديث وإعادة الربط التلقائي'
                : 'تاسعاً: مراجعة التقرير والاعتماد والربط التلقائي'
            }
            subtitle="تأكد من صحة البيانات ثم اضغط حفظ؛ سيتم ربط الإجابات تلقائياً بملفات القرى والمدارس والجوامع والأنشطة والأرشيف"
            actions={
              <button type="button" onClick={handleFinalSave} className={btnTealClass}>
                <Save className="h-4 w-4" />
                <span>
                  {editingReport ? 'حفظ التعديلات وإعادة الربط' : 'اعتماد وحفظ التقرير وربطه تلقائياً'}
                </span>
              </button>
            }
          >
            <div className="mb-4">
              <FieldWrapper label="ملاحظات ختامية عامة على التقرير (اختياري)">
                <textarea
                  rows={2}
                  value={draft.summaryNotes}
                  onChange={(e) => setDraft((d) => ({ ...d, summaryNotes: e.target.value }))}
                  placeholder="أضف أي خلاصة عامة أو توصيات لمدير الإدارة..."
                  className={inputClass}
                />
              </FieldWrapper>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-300 bg-teal-50/50 p-3.5 text-xs dark:border-teal-800 dark:bg-teal-950/20">
              <span className="font-bold text-teal-900 dark:text-teal-200">
                نطاق الربط التلقائي الجاهز: {finalizedReportPayload.linkedSummary}
              </span>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setDraft((d) => ({ ...d, step: 8 }))} className={btnOutlineClass}>
                  <ArrowRight className="h-4 w-4" />
                  <span>العودة للتعديل</span>
                </button>
                <button type="button" onClick={handleFinalSave} className={btnTealClass}>
                  <Save className="h-4 w-4" />
                  <span>{editingReport ? 'حفظ التحديث النهائي' : 'اعتماد وحفظ نهائي'}</span>
                </button>
              </div>
            </div>
          </SectionCard>

          <StructuredReportSummary
            report={finalizedReportPayload}
            state={state}
            systemName={state.meta.systemName}
            onOpenVillage={onOpenVillage}
            onLogExport={onLogExport}
            showToast={showToast}
          />
        </div>
      )}
    </div>
  );
};
