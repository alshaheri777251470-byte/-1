import {
  Facility,
  MortakizState,
  Mosque,
  Project,
  ReportSmartMemory,
  School,
  StructuredReport,
  StructuredReportQualityItem,
  StructuredReportQualityResult,
  StructuredReportTemplatePreset,
  UzlahComparisonMetricDelta,
  UzlahComparisonResult,
  UzlahExecutiveBrief,
  Village,
} from '../types/mortakiz';
import { getTodayInfo, isValidIsoDate, normalizeArabicSearch } from './dateAndId';

const GENERIC_PLACEHOLDERS = new Set([
  '',
  'مدير المدرسة',
  'خطيب الجامع',
  'القائم على الجامع',
  'المسؤول',
  'مسؤول',
  'غير محدد',
  'غير مسجل',
  '-',
]);

export function isGenericPlaceholderName(name?: string): boolean {
  if (!name) return true;
  const cleaned = name.trim();
  return !cleaned || GENERIC_PLACEHOLDERS.has(cleaned);
}

export function isFridayIsoDate(iso: string): boolean {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T12:00:00`);
  return !Number.isNaN(d.getTime()) && d.getDay() === 5;
}

export function extractAllCanonicalNames(state: MortakizState): string[] {
  const seen = new Map<string, string>();
  const add = (val?: string) => {
    if (!val) return;
    const trimmed = val.trim().replace(/\s+/g, ' ');
    if (trimmed.length < 2 || isGenericPlaceholderName(trimmed)) return;
    const norm = normalizeArabicSearch(trimmed);
    if (!norm) return;
    if (!seen.has(norm)) seen.set(norm, trimmed);
  };

  (state.reportMemory?.canonicalNames || []).forEach(add);
  state.figures.filter((f) => !f.archived).forEach((f) => add(f.name));
  state.teachers.filter((t) => !t.archived).forEach((t) => add(t.name));
  state.schools.filter((s) => !s.archived).forEach((s) => add(s.principal));
  state.mosques.filter((m) => !m.archived).forEach((m) => {
    add(m.khatib);
    add(m.caretaker);
  });
  state.facilities.filter((f) => !f.archived).forEach((f) => add(f.manager));
  state.units.filter((u) => !u.archived).forEach((u) => add(u.head));
  add(state.central.managerName);
  state.central.orgStructure.forEach((o) => add(o.holder));

  if (state.reportMemory) {
    add(state.reportMemory.lastReporterName);
    add(state.reportMemory.lastStandLeader);
    add(state.reportMemory.lastMeetingOrganizer);
    add(state.reportMemory.lastCourseTrainer);
    Object.values(state.reportMemory.mosqueMemory || {}).forEach((mm) => {
      add(mm.khatibName);
      add(mm.khatiraLeader);
      add(mm.quranTeacher);
      add(mm.postStandLeader);
    });
    Object.values(state.reportMemory.schoolMemory || {}).forEach((sm) => {
      add(sm.principalName);
      add(sm.broadcastLeader);
      add(sm.standLeader);
      add(sm.activityLeader);
    });
    Object.values(state.reportMemory.moduleLeaderMemory || {}).forEach(add);
  }

  (state.structuredReports || []).forEach((rep) => {
    add(rep.reporterName);
    rep.stands.forEach((st) => add(st.leaderName));
    rep.schoolReports.forEach((sr) => {
      add(sr.principalName);
      add(sr.broadcastLeader);
      sr.stands.forEach((s) => add(s.leaderName));
      sr.otherActivities.forEach((a) => add(a.leaderName));
    });
    rep.mosqueReports.forEach((mr) => {
      add(mr.khatiraLeader);
      add(mr.khatibName);
      add(mr.postStandLeader);
      mr.circles.forEach((c) => add(c.teacherName));
    });
    rep.meetings.forEach((m) => add(m.organizer));
    rep.courses.forEach((c) => add(c.trainerName));
    rep.extraModules.forEach((em) => em.entries.forEach((e) => add(e.leader)));
  });

  return Array.from(seen.values());
}

export function findSimilarCanonicalMatch(
  input: string,
  canonicalNames: string[],
  aliases: Record<string, string> = {}
): {
  exactAliasTarget?: string;
  suggestions: string[];
  duplicateCandidate?: string;
} {
  const trimmed = input.trim().replace(/\s+/g, ' ');
  const norm = normalizeArabicSearch(trimmed);
  if (!norm) return { suggestions: canonicalNames.slice(0, 8) };

  const exactAliasTarget = aliases[norm];

  // Filter suggestions containing query
  const suggestions = canonicalNames
    .filter((n) => {
      const nNorm = normalizeArabicSearch(n);
      return nNorm.includes(norm) || norm.includes(nNorm);
    })
    .slice(0, 8);

  // Detect duplicate variant like "محمد" vs "محمد بن علي" when not exact match
  const exactExists = canonicalNames.some((n) => normalizeArabicSearch(n) === norm);
  let duplicateCandidate: string | undefined;
  if (!exactExists && norm.length >= 3) {
    const stripBin = (s: string) => s.replace(/\b(بن|ابن|ابو|أبو|عبد)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const normCore = stripBin(norm);
    const inputTokens = normCore.split(' ').filter((w) => w.length >= 2);
    duplicateCandidate = canonicalNames.find((cand) => {
      const cNorm = normalizeArabicSearch(cand);
      if (cNorm === norm) return false;
      const cCore = stripBin(cNorm);
      // Either shorter name is a prefix/first-name match of a full canonical name, or vice versa
      if (cNorm.startsWith(norm + ' ') || norm.startsWith(cNorm + ' ')) return true;
      if (cCore === normCore) return true;
      if (inputTokens.length >= 2 && inputTokens.every((tok) => cCore.includes(tok))) return true;
      return false;
    });
  }

  return { exactAliasTarget, suggestions, duplicateCandidate };
}

export function getAutoFillForMosque(state: MortakizState, mosque: Mosque) {
  const mem = state.reportMemory?.mosqueMemory?.[mosque.id] || {};
  const villageObj = state.villages.find((v) => v.id === mosque.villageId || v.name === mosque.village);
  const uzlah = villageObj?.uzlah || state.meta.uzlah;

  // Check if there is a figure registered for this mosque/village as خطيب
  const figureKhatib = state.figures.find(
    (f) =>
      !f.archived &&
      f.category.includes('خطباء') &&
      (f.linkedEntityId === mosque.id || f.villageId === mosque.villageId) &&
      !isGenericPlaceholderName(f.name)
  )?.name;

  const rawKhatib = mem.khatibName || (!isGenericPlaceholderName(mosque.khatib) ? mosque.khatib : figureKhatib || '');
  const rawKhatiraLeader = mem.khatiraLeader || rawKhatib || '';
  const rawTeacher = mem.quranTeacher || mem.khatiraLeader || rawKhatib || '';
  const rawStandLeader = mem.postStandLeader || state.reportMemory?.lastStandLeader || rawKhatib || '';

  return {
    mosqueName: mosque.name,
    villageId: villageObj?.id || mosque.villageId || '',
    villageName: villageObj?.name || mosque.village || 'العزلة عموماً',
    uzlah,
    khatibName: rawKhatib,
    khatiraLeader: rawKhatiraLeader,
    quranTeacher: rawTeacher,
    hifzLevel: mem.hifzLevel || 'حلقات تحفيظ ومراجعة عامة',
    postStandLeader: rawStandLeader,
    isMissingKhatib: isGenericPlaceholderName(mosque.khatib) && !mem.khatibName,
  };
}

export function getAutoFillForSchool(state: MortakizState, school: School) {
  const mem = state.reportMemory?.schoolMemory?.[school.id] || {};
  const villageObj = state.villages.find((v) => v.id === school.villageId || v.name === school.village);
  const uzlah = villageObj?.uzlah || state.meta.uzlah;
  const schoolTeacher = state.teachers.find((t) => !t.archived && t.schoolId === school.id)?.name || '';

  const principalName =
    mem.principalName || (!isGenericPlaceholderName(school.principal) ? school.principal : '');

  return {
    schoolName: school.name,
    villageId: villageObj?.id || school.villageId || '',
    villageName: villageObj?.name || school.village || 'العزلة عموماً',
    uzlah,
    principalName,
    studentsCount: Number(school.studentsCount || 0),
    broadcastLeader: mem.broadcastLeader || schoolTeacher || principalName || '',
    standLeader: mem.standLeader || state.reportMemory?.lastStandLeader || principalName || '',
    activityLeader: mem.activityLeader || schoolTeacher || principalName || '',
    isMissingPrincipal: isGenericPlaceholderName(school.principal) && !mem.principalName,
    isMissingStudents: !school.studentsCount || school.studentsCount <= 0,
  };
}

export function getAutoFillForVillage(state: MortakizState, village: Village) {
  const uzlah = village.uzlah || state.meta.uzlah;
  const schools = state.schools.filter(
    (s) => !s.archived && (s.villageId === village.id || s.village.trim() === village.name.trim())
  );
  const mosques = state.mosques.filter(
    (m) => !m.archived && (m.villageId === village.id || m.village.trim() === village.name.trim())
  );

  // Latest previous visit from either fieldVisits or previous structuredReports
  const prevVisits = state.fieldVisits
    .filter((fv) => !fv.archived && (fv.villageId === village.id || fv.village.trim() === village.name.trim()))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const prevStructVisits = (state.structuredReports || [])
    .filter((sr) => !sr.archived)
    .flatMap((sr) =>
      sr.villageVisits
        .filter((vv) => vv.visited && (vv.villageId === village.id || vv.villageName === village.name))
        .map((vv) => ({ date: vv.visitDate || sr.reportDate, works: vv.works, needs: vv.needs }))
    )
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const latestFv = prevVisits[0];
  const latestSv = prevStructVisits[0];
  const latestVisit =
    latestSv && (!latestFv || latestSv.date >= latestFv.date)
      ? { date: latestSv.date, summary: latestSv.works, needs: latestSv.needs }
      : latestFv
        ? { date: latestFv.date, summary: latestFv.purpose, needs: latestFv.needs }
        : null;

  const suggestedContacts = state.figures
    .filter((f) => !f.archived && (f.villageId === village.id || f.village === village.name))
    .map((f) => f.name)
    .filter((n) => !isGenericPlaceholderName(n));

  return {
    uzlah,
    schools,
    mosques,
    latestVisit,
    suggestedContacts,
  };
}

export interface OtherAppTopicDef {
  key: string;
  label: string;
  question: string;
  defaultWhere: string;
  sampleTargets: Array<{ id: string; name: string; villageId?: string; villageName?: string; leader?: string }>;
}

export function buildAllOtherAppTopics(state: MortakizState, uzlahFilter?: string): OtherAppTopicDef[] {
  const activeUzlah = uzlahFilter ? normalizeUzlahName(uzlahFilter, state.meta.uzlah) : '';
  const matchUzlah = (entity: { villageId?: string; village?: string; uzlah?: string }) => {
    if (!activeUzlah) return true;
    const resolved = resolveEntityUzlah(state, entity);
    return normalizeArabicSearch(resolved) === normalizeArabicSearch(activeUzlah);
  };

  const list: OtherAppTopicDef[] = [
    {
      key: 'facilities',
      label: 'المرافق والخدمات والصحة',
      question: 'هل تابعت أو قيّمت مرفقاً صحياً أو خدمياً (مياه، طرق، كهرباء، صحة)؟',
      defaultWhere: 'مرافق العزلة',
      sampleTargets: state.facilities
        .filter((f) => !f.archived && matchUzlah(f))
        .map((f: Facility) => ({ id: f.id, name: f.name, villageId: f.villageId, villageName: f.village, leader: f.manager })),
    },
    {
      key: 'projects',
      label: 'المشاريع والأشغال التنموية',
      question: 'هل تابعت تنفيذ أعمال أو إنجاز جديد في أحد المشاريع التنموية؟',
      defaultWhere: 'موقع المشروع',
      sampleTargets: state.projects
        .filter((p) => !p.archived && matchUzlah(p))
        .map((p: Project) => ({ id: p.id, name: p.name, villageId: p.villageId, villageName: p.village, leader: p.supervisor || p.executor })),
    },
    {
      key: 'tasks',
      label: 'المهام الإدارية والتكليفات',
      question: 'هل نُفذت أو كُلِّفت مهام إدارية جديدة أو تم تحديث إنجاز مهمة قائمة؟',
      defaultWhere: 'الإدارة والوحدات',
      sampleTargets: state.tasks
        .filter((t) => !t.archived && matchUzlah(t))
        .map((t) => ({ id: t.id, name: t.title, villageId: t.villageId, villageName: t.village, leader: t.unitName })),
    },
    {
      key: 'councils',
      label: 'المجالس والجلسات العامة',
      question: 'هل انعقد مجلس أعيان وعقال أو جلسة لقاء عام مجتمعية؟',
      defaultWhere: 'ديوان العزلة / القرية',
      sampleTargets: state.councils
        .filter((c) => !c.archived && matchUzlah(c))
        .map((c) => ({ id: c.id, name: c.topic, villageId: c.villageId, villageName: c.village, leader: c.organizer })),
    },
    {
      key: 'reportsAndIssues',
      label: 'الطلبات الخدمية والبلاغات',
      question: 'هل تم استلام أو معالجة طلب خدمي أو بلاغ من المواطنين؟',
      defaultWhere: 'القرية / المرفق',
      sampleTargets: state.reportsAndIssues
        .filter((i) => !i.archived && matchUzlah(i))
        .map((i) => ({ id: i.id, name: i.subject, villageId: i.villageId, villageName: i.village, leader: i.supervisor })),
    },
    {
      key: 'socialAffairs',
      label: 'الشؤون الاجتماعية والتكافل',
      question: 'هل نُفذت مبادرة تكافل اجتماعي أو دعم للأسر المحتاجة أو إصلاح ذات البين؟',
      defaultWhere: 'العزلة / القرى',
      sampleTargets: state.socialAffairs
        .filter((s) => !s.archived && matchUzlah(s))
        .map((s) => ({ id: s.id, name: s.programName, villageId: s.villageId, villageName: s.village })),
    },
    {
      key: 'safetyIncidents',
      label: 'السلامة الميدانية والطوارئ',
      question: 'هل تم رصد حالة طارئة أو إجراء سلامة ميدانية (سيول، طرق، سلامة عامة)؟',
      defaultWhere: 'الموقع الميداني',
      sampleTargets: state.safetyIncidents
        .filter((s) => !s.archived && matchUzlah(s))
        .map((s) => ({ id: s.id, name: s.description, villageId: s.villageId, villageName: s.village })),
    },
    {
      key: 'studies',
      label: 'الدراسات والاحتياجات التنموية',
      question: 'هل أُعدت دراسة احتياج أو حصر فني لمشروع مستقبلي؟',
      defaultWhere: 'العزلة / القرية',
      sampleTargets: state.studies
        .filter((s) => !s.archived && matchUzlah(s))
        .map((s) => ({ id: s.id, name: s.title, villageId: s.villageId, villageName: s.village })),
    },
    {
      key: 'units',
      label: 'المكاتب والفروع واللجان',
      question: 'هل تم تقييم أو متابعة أداء مكتب أو فرع أو لجنة إدارية؟',
      defaultWhere: 'مقر الوحدة الإدارية',
      sampleTargets: state.units
        .filter((u) => !u.archived && matchUzlah(u))
        .map((u) => ({ id: u.id, name: u.name, villageId: u.villageId, villageName: u.village, leader: u.head })),
    },
    {
      key: 'educationPrograms',
      label: 'محو الأمية والخريجون والبرامج التعليمية',
      question: 'هل نُفذ نشاط في مراكز محو الأمية أو برامج الخريجين والتعليم الإضافي؟',
      defaultWhere: 'المركز / المدرسة',
      sampleTargets: state.educationPrograms
        .filter((p) => !p.archived && matchUzlah(p))
        .map((p) => ({ id: p.id, name: p.title, villageId: p.villageId, villageName: p.village, leader: p.organizer })),
    },
    {
      key: 'figures',
      label: 'الكفاءات والشخصيات الاجتماعية',
      question: 'هل تم التنسيق مع شخصية اجتماعية/كفاءة جديدة أو توثيق مساهمتها؟',
      defaultWhere: 'القرية / العزلة',
      sampleTargets: state.figures
        .filter((f) => !f.archived && (f.scope === 'uzlah' || matchUzlah(f)))
        .map((f) => ({ id: f.id, name: f.name, villageId: f.villageId, villageName: f.village, leader: f.name })),
    },
    {
      key: 'archive',
      label: 'الأرشيف والوثائق والكتالوج والحوكمة',
      question: 'هل تم اعتماد وثيقة أو محضر جديد أو تحديث لبروتوكولات الحوكمة؟',
      defaultWhere: 'مكتب المعلومات والأرشفة',
      sampleTargets: state.archive
        .filter((a) => !a.archived && matchUzlah({ villageId: a.villageId, village: a.linkedTo }))
        .slice(0, 15)
        .map((a) => ({ id: a.id, name: a.title, villageId: a.villageId, villageName: a.linkedTo })),
    },
  ];

  // Dynamically include every custom section created by the user
  (state.customSections || []).forEach((cs) => {
    list.push({
      key: `cs_${cs.id}`,
      label: `قسم مخصص: ${cs.name}`,
      question: `هل سُجّل نشاط أو إدخال جديد في قسم «${cs.name}»؟`,
      defaultWhere: cs.name,
      sampleTargets: (cs.records || [])
        .filter((r) => !r.archived && matchUzlah(r))
        .slice(0, 15)
        .map((r) => ({
          id: r.id,
          name: r.title,
          villageId: r.villageId,
          villageName: r.village,
        })),
    });
  });

  // Dynamically include only user-approved suggested sections
  const approved = state.reportMemory?.approvedSuggestedSections || [];
  SUGGESTED_NEW_REPORT_SECTIONS.forEach((sug) => {
    if (approved.includes(sug.key)) {
      list.push({
        key: sug.key,
        label: sug.label,
        question: sug.question,
        defaultWhere: sug.defaultWhere,
        sampleTargets: [],
      });
    }
  });

  return list;
}

export const SUGGESTED_NEW_REPORT_SECTIONS = [
  {
    key: 'suggested_market_supply',
    label: 'الرقابة التموينية والأسواق المحلية',
    question: 'هل نُفذت جولة رقابة تموينية أو متابعة توفر الغاز والمواد الأساسية؟',
    reason: 'غير موجود كقسم مستقل حالياً في التطبيق — مفيد لتوثيق مراقبة الأسعار والتموين في القرى.',
    defaultWhere: 'الأسواق والمحلات',
  },
  {
    key: 'suggested_youth_sports',
    label: 'الأنشطة الشبابية والرياضية',
    question: 'هل أقيمت فعالية شبابية أو مبادرة تطوعية أو نشاط رياضي في العزلة؟',
    reason: 'غير موجود كقسم مستقل — يجمع مبادرات الشباب والبطولات الودية والأعمال التطوعية.',
    defaultWhere: 'الساحات والملاعب',
  },
  {
    key: 'suggested_wells_agriculture',
    label: 'الآبار الزراعية والمدرجات والسيول',
    question: 'هل تم رصد وضع الآبار الزراعية أو المدرجات أو قنوات حصاد المياه؟',
    reason: 'مقترح تكميلي للقرى الزراعية لتوثيق أوضاع الري والمدرجات بعيداً عن مياه الشرب.',
    defaultWhere: 'الوديان والآبار',
  },
];

export function emptyReportMemory(): ReportSmartMemory {
  return {
    mosqueMemory: {},
    schoolMemory: {},
    moduleLeaderMemory: {},
    canonicalNames: [],
    nameAliases: {},
    approvedSuggestedSections: [],
  };
}

/* ==========================================================================
   UZLAH-CENTRIC HELPERS: SCOPING, EXECUTIVE BRIEF, QUALITY, TEMPLATES & DIFF
   ========================================================================== */

export function normalizeUzlahName(name?: string, fallback = 'عزلة الشرنمة العليا'): string {
  const cleaned = String(name || '').trim().replace(/\s+/g, ' ');
  return cleaned || fallback;
}

export function getAvailableUzlahs(state: MortakizState): string[] {
  const seen = new Map<string, string>();
  const add = (val?: string) => {
    const cleaned = String(val || '').trim().replace(/\s+/g, ' ');
    if (!cleaned) return;
    const norm = normalizeArabicSearch(cleaned);
    if (norm && !seen.has(norm)) seen.set(norm, cleaned);
  };
  add(state.meta.uzlah);
  state.villages.filter((v) => !v.archived).forEach((v) => add(v.uzlah));
  (state.structuredReports || []).filter((r) => !r.archived).forEach((r) => add(r.uzlah));
  if (seen.size === 0) add('عزلة الشرنمة العليا');
  return Array.from(seen.values());
}

export function resolveEntityUzlah(
  state: MortakizState,
  entity: { uzlah?: string; villageId?: string; village?: string }
): string {
  if (entity.uzlah && entity.uzlah.trim()) return entity.uzlah.trim();
  const v = state.villages.find(
    (item) =>
      (entity.villageId && item.id === entity.villageId) ||
      (entity.village && normalizeArabicSearch(item.name) === normalizeArabicSearch(entity.village))
  );
  return v?.uzlah?.trim() || state.meta.uzlah;
}

export function filterVillagesByUzlah(state: MortakizState, uzlah: string): Village[] {
  const targetNorm = normalizeArabicSearch(normalizeUzlahName(uzlah, state.meta.uzlah));
  return state.villages.filter(
    (v) => !v.archived && normalizeArabicSearch(v.uzlah || state.meta.uzlah) === targetNorm
  );
}

export function filterSchoolsByUzlah(state: MortakizState, uzlah: string): School[] {
  const targetNorm = normalizeArabicSearch(normalizeUzlahName(uzlah, state.meta.uzlah));
  return state.schools.filter(
    (s) => !s.archived && normalizeArabicSearch(resolveEntityUzlah(state, s)) === targetNorm
  );
}

export function filterMosquesByUzlah(state: MortakizState, uzlah: string): Mosque[] {
  const targetNorm = normalizeArabicSearch(normalizeUzlahName(uzlah, state.meta.uzlah));
  return state.mosques.filter(
    (m) => !m.archived && normalizeArabicSearch(resolveEntityUzlah(state, m)) === targetNorm
  );
}

export type StructuredReportLike = Omit<StructuredReport, 'id' | 'createdAt' | 'updatedAt' | 'archived'> & {
  id?: string;
  createdAt?: string;
};

export function computeUzlahExecutiveBrief(
  state: MortakizState,
  uzlahInput?: string,
  report?: StructuredReportLike
): UzlahExecutiveBrief {
  const todayIso = getTodayInfo().iso;
  const uzlah = normalizeUzlahName(uzlahInput || report?.uzlah, state.meta.uzlah);
  const uzlahNorm = normalizeArabicSearch(uzlah);

  const uzlahVillages = filterVillagesByUzlah(state, uzlah);
  const uzlahSchools = filterSchoolsByUzlah(state, uzlah);
  const uzlahMosques = filterMosquesByUzlah(state, uzlah);

  const coveredIdSet = new Set<string>();
  const coveredNameSet = new Set<string>();
  const markCovered = (villageId?: string, villageName?: string) => {
    if (villageId) {
      const vObj = uzlahVillages.find((v) => v.id === villageId);
      if (vObj) {
        coveredIdSet.add(vObj.id);
        coveredNameSet.add(vObj.name);
        return;
      }
    }
    if (villageName) {
      const vObj = uzlahVillages.find((v) => normalizeArabicSearch(v.name) === normalizeArabicSearch(villageName));
      if (vObj) {
        coveredIdSet.add(vObj.id);
        coveredNameSet.add(vObj.name);
      }
    }
  };

  let activeSchoolsInReport = 0;
  let activeMosquesInReport = 0;
  let totalBeneficiariesInReport = 0;
  const urgentNeeds: string[] = [];

  if (report) {
    report.stands.forEach((st) => {
      markCovered(st.villageId, st.villageName);
      totalBeneficiariesInReport += Number(st.attendeesCount || 0);
    });
    report.schoolReports.forEach((sr) => {
      if (sr.didBroadcast || sr.didStand || sr.hasOtherActivities) {
        activeSchoolsInReport++;
        markCovered(sr.villageId, sr.villageName);
        if (sr.didBroadcast) totalBeneficiariesInReport += Number(sr.broadcastAttendees || 0);
        if (sr.didStand) sr.stands.forEach((x) => { totalBeneficiariesInReport += Number(x.attendeesCount || 0); });
        if (sr.hasOtherActivities) sr.otherActivities.forEach((x) => { totalBeneficiariesInReport += Number(x.count || 0); });
      }
    });
    report.mosqueReports.forEach((mr) => {
      if (mr.hasKhatira || mr.hasQuranCircle || mr.didOfficialKhutbah || mr.didPostFridayStand) {
        activeMosquesInReport++;
        markCovered(mr.villageId, mr.villageName);
        if (mr.hasKhatira) totalBeneficiariesInReport += Number(mr.khatiraAttendees || 0);
        if (mr.hasQuranCircle) mr.circles.forEach((c) => { totalBeneficiariesInReport += Number(c.studentsCount || 0); });
        if (mr.didOfficialKhutbah) totalBeneficiariesInReport += Number(mr.khutbahAttendees || 0);
        if (mr.didPostFridayStand) totalBeneficiariesInReport += Number(mr.postStandAttendees || 0);
      }
    });
    report.villageVisits.forEach((vv) => {
      if (vv.visited) {
        markCovered(vv.villageId, vv.villageName);
        if (vv.needs && vv.needs.trim()) {
          urgentNeeds.push(`${vv.villageName}: ${vv.needs.trim()}`);
        }
      }
    });
    report.meetings.forEach((m) => {
      markCovered(m.villageId, m.villageName);
      totalBeneficiariesInReport += Number(m.attendeesCount || 0);
    });
    report.courses.forEach((c) => {
      markCovered(c.villageId, c.villageName);
      totalBeneficiariesInReport += Number(c.traineesCount || 0);
    });
    report.extraModules
      .filter((em) => em.didConduct)
      .forEach((em) => {
        em.entries.forEach((ent) => {
          markCovered(ent.villageId, ent.villageName);
          totalBeneficiariesInReport += Number(ent.count || 0);
          if ((em.moduleKey === 'reportsAndIssues' || em.moduleKey === 'safetyIncidents') && ent.targetName) {
            urgentNeeds.push(`[${em.moduleLabel}] ${ent.targetName}${ent.where ? ` (${ent.where})` : ''}`);
          }
        });
      });

    // Cover primary report village only if report itself has any recorded activity or explicitly marks it
    if (report.villageId && coveredIdSet.size === 0 && (report.stands.length > 0 || report.meetings.length > 0 || report.courses.length > 0)) {
      markCovered(report.villageId, report.villageName);
    }
  }

  const coveredVillageNames = uzlahVillages.filter((v) => coveredIdSet.has(v.id)).map((v) => v.name);
  const uncoveredVillageNames = uzlahVillages.filter((v) => !coveredIdSet.has(v.id)).map((v) => v.name);
  const totalVillages = uzlahVillages.length;
  const coveragePct = totalVillages > 0 ? Math.round((coveredVillageNames.length / totalVillages) * 100) : 0;

  const openIssuesInUzlah = state.reportsAndIssues
    .filter(
      (i) =>
        !i.archived &&
        i.status !== 'مكتمل' &&
        normalizeArabicSearch(resolveEntityUzlah(state, i)) === uzlahNorm
    )
    .map((i) => ({
      id: i.id,
      subject: i.subject,
      village: i.village || 'العزلة عموماً',
      priority: i.priority || 'متوسطة',
      status: i.status || 'جديد',
    }));

  const openTasksList = state.tasks
    .filter(
      (t) =>
        !t.archived &&
        t.status !== 'مكتملة' &&
        t.status !== 'ملغاة' &&
        normalizeArabicSearch(resolveEntityUzlah(state, t)) === uzlahNorm
    )
    .map((t) => {
      const isOverdue = t.status === 'متأخرة' || Boolean(t.dueDate && t.dueDate < todayIso);
      return {
        id: t.id,
        title: t.title,
        unitName: t.unitName,
        village: t.village || 'العزلة عموماً',
        dueDate: t.dueDate || '-',
        priority: t.priority,
        status: t.status,
        isOverdue,
      };
    })
    .sort((a, b) => Number(b.isOverdue) - Number(a.isOverdue));

  // Add top urgent open issues/safety items into urgentNeeds if few report-level needs
  state.safetyIncidents
    .filter(
      (s) =>
        !s.archived &&
        s.status !== 'مغلقة' &&
        s.status !== 'مكتملة' &&
        normalizeArabicSearch(resolveEntityUzlah(state, s)) === uzlahNorm
    )
    .slice(0, 3)
    .forEach((s) => {
      urgentNeeds.push(`[سلامة - ${s.severity}] ${s.description} (${s.village})`);
    });

  return {
    uzlah,
    totalVillages,
    coveredVillagesCount: coveredVillageNames.length,
    coveragePct,
    coveredVillageNames,
    uncoveredVillageNames,
    totalSchools: uzlahSchools.length,
    activeSchoolsInReport,
    totalMosques: uzlahMosques.length,
    activeMosquesInReport,
    totalBeneficiariesInReport,
    urgentNeeds: Array.from(new Set(urgentNeeds)).slice(0, 8),
    openIssuesInUzlah: openIssuesInUzlah.slice(0, 8),
    openTasksCount: openTasksList.length,
    overdueTasksCount: openTasksList.filter((t) => t.isOverdue).length,
    openTasksList: openTasksList.slice(0, 8),
  };
}

export function getStructuredReportTemplates(
  state: MortakizState,
  uzlahInput?: string
): StructuredReportTemplatePreset[] {
  const uzlah = normalizeUzlahName(uzlahInput, state.meta.uzlah);
  return [
    {
      key: 'tpl_daily',
      reportType: 'يومي',
      title: `قالب المتابعة اليومية — ${uzlah}`,
      description: 'يهيئ التقرير اليومي بوقفة ميدانية افتراضية ومتابعة المدارس والمساجد.',
      uzlah,
      enableStands: true,
      defaultStandTitle: 'وقفة توعوية ومتابعة ميدانية يومية',
      defaultStandSummary: 'تم تنفيذ الوقفة وفق البرنامج اليومي مع التفاعل الميداني.',
      summaryNotesTemplate: `خلاصة المتابعة اليومية في ${uzlah}: استمرار الانضباط الميداني وتوثيق الملاحظات أولاً بأول.`,
    },
    {
      key: 'tpl_weekly',
      reportType: 'أسبوعي',
      title: `قالب التقرير الأسبوعي والجمعة — ${uzlah}`,
      description: 'يهيئ التقرير الأسبوعي مع اجتماع تنسيقي وزيارة القرية الرئيسية ومخرجات الجمعة.',
      uzlah,
      enableStands: true,
      defaultStandTitle: 'وقفة أسبوعية موحدة',
      enableMeetings: true,
      defaultMeetingAgenda: `مراجعة خطة الأسبوع ومؤشرات التنفيذ في ${uzlah}`,
      markPrimaryVillageVisited: true,
      defaultVisitWorks: 'متابعة أسبوعية لأوضاع القرية والخدمات والمدارس والمساجد.',
      summaryNotesTemplate: `التقييم الأسبوعي العام لـ ${uzlah}: حصر المنجزات والمهام المتأخرة للأسبوع القادم.`,
    },
    {
      key: 'tpl_monthly',
      reportType: 'شهري',
      title: `قالب التقييم الشهري الشامل — ${uzlah}`,
      description: 'يفعّل متابعة المشاريع والمهام الإدارية والطلبات والدورات والاجتماع الشهري للعزلة.',
      uzlah,
      enableMeetings: true,
      defaultMeetingAgenda: `اجتماع التقييم الشهري الشامل لقيادة وقرى ${uzlah}`,
      enableCourses: true,
      defaultCourseTitle: 'برنامج تأهيلي / تثقيفي شهري',
      markPrimaryVillageVisited: true,
      defaultVisitWorks: 'جرد شهري لاحتياجات القرية ومتابعة المشاريع القائمة.',
      activateModuleKeys: ['projects', 'tasks', 'reportsAndIssues'],
      summaryNotesTemplate: `التقرير الشهري الشامل لـ ${uzlah}: مراجعة نسب الإنجاز وأولويات الشهر القادم.`,
    },
    {
      key: 'tpl_activity',
      reportType: 'نشاط',
      title: `قالب فعالية أو نشاط ميداني — ${uzlah}`,
      description: 'مخصص لتوثيق فعالية أو وقفة أو دورة تدريبية محددة مع قياس الحضور.',
      uzlah,
      enableStands: true,
      defaultStandTitle: 'فعالية / وقفة ميدانية خاصة',
      defaultStandSummary: 'تفاصيل الفعالية والجهات المشاركة والتوصيات.',
      summaryNotesTemplate: `تقرير نشاط خاص ضمن نطاق ${uzlah}.`,
    },
    {
      key: 'tpl_visit',
      reportType: 'زيارة',
      title: `قالب الزيارة الميدانية التفقدية — ${uzlah}`,
      description: 'يفتح نموذج زيارة القرية الرئيسية جاهزاً لتدوين الأعمال والمقابلات والاحتياجات.',
      uzlah,
      markPrimaryVillageVisited: true,
      defaultVisitWorks: 'زيارة ميدانية تفقدية للاطلاع على احتياجات المواطنين والمرافق والمدارس.',
      activateModuleKeys: ['facilities', 'reportsAndIssues'],
      summaryNotesTemplate: `ملخص نتائج الزيارة الميدانية والتوصيات العاجلة في ${uzlah}.`,
    },
    {
      key: 'tpl_emergency',
      reportType: 'طارئ',
      title: `قالب بلاغ ومتابعة طارئة — ${uzlah}`,
      description: 'يفعّل فوراً أقسام السلامة والطوارئ والبلاغات والزيارة الميدانية السريعة.',
      uzlah,
      markPrimaryVillageVisited: true,
      defaultVisitWorks: 'معاينة ميدانية عاجلة وتقدير الأضرار والإجراءات الإسعافية.',
      activateModuleKeys: ['safetyIncidents', 'reportsAndIssues', 'tasks'],
      summaryNotesTemplate: `تقرير حالة طارئة في ${uzlah} — يتطلب متابعة فورية من إدارة العزلة.`,
    },
  ];
}

export function evaluateStructuredReportQuality(
  report: StructuredReportLike,
  state?: MortakizState
): StructuredReportQualityResult {
  const checks: StructuredReportQualityItem[] = [];
  const defaultUzlah = state?.meta.uzlah || report.uzlah;
  const uzlahNorm = normalizeArabicSearch(normalizeUzlahName(report.uzlah, defaultUzlah));
  const uzlahVillages = state ? filterVillagesByUzlah(state, report.uzlah) : [];

  const validDate = isValidIsoDate(report.reportDate);
  checks.push({
    key: 'date',
    label: 'صحة تاريخ التقرير',
    passed: validDate,
    severity: validDate ? 'ok' : 'error',
    targetStep: 1,
    detail: validDate ? report.reportDate : 'تاريخ التقرير غير صالح أو غير محدد.',
  });

  const hasUzlah = Boolean(report.uzlah && report.uzlah.trim().length >= 2);
  checks.push({
    key: 'uzlah',
    label: 'تحديد العزلة الأساسية',
    passed: hasUzlah,
    severity: hasUzlah ? 'ok' : 'error',
    targetStep: 1,
    detail: hasUzlah ? report.uzlah : 'يرجى تحديد العزلة التي يرتبط بها التقرير.',
  });

  const hasReporter = Boolean(report.reporterName && report.reporterName.trim().length >= 2);
  checks.push({
    key: 'reporter',
    label: 'اسم معد التقرير',
    passed: hasReporter,
    severity: hasReporter ? 'ok' : 'error',
    targetStep: 1,
    detail: hasReporter ? report.reporterName : 'اسم معد التقرير مطلوب قبل الحفظ أو الطباعة.',
  });

  // Check cross-uzlah linkage consistency if a primary village is chosen
  const chosenVillage = state?.villages.find((v) => !v.archived && v.id === report.villageId);
  const villageMatchesUzlah =
    !report.villageId ||
    !chosenVillage ||
    uzlahVillages.length === 0 ||
    normalizeArabicSearch(chosenVillage.uzlah || defaultUzlah) === uzlahNorm;

  checks.push({
    key: 'village_uzlah_match',
    label: 'تطابق القرية الرئيسية مع العزلة',
    passed: villageMatchesUzlah,
    severity: villageMatchesUzlah ? 'ok' : 'error',
    targetStep: 1,
    detail: villageMatchesUzlah
      ? 'القرية المختارة تتبع نفس العزلة.'
      : `القرية "${chosenVillage?.name}" لا تتبع "${report.uzlah}"، يرجى مطابقة القرية مع العزلة.`,
  });

  // Check stands validity
  const badStands = report.standsEnabled
    ? report.stands.filter((s) => !s.title.trim() || !s.locationName.trim())
    : [];
  const standsCountZero = report.standsEnabled && report.stands.length === 0;
  checks.push({
    key: 'stands_valid',
    label: 'اكتمال بيانات الوقفات',
    passed: badStands.length === 0 && !standsCountZero,
    severity: badStands.length === 0 && !standsCountZero ? 'ok' : 'error',
    targetStep: 2,
    detail: standsCountZero
      ? 'اخترت تنفيذ وقفة ولكن لم تُسجل أي وقفة.'
      : badStands.length > 0
        ? `يوجد ${badStands.length} وقفة ينقصها العنوان أو اسم المكان.`
        : undefined,
  });

  // Check schools validity
  const badSchools = report.schoolReports.filter(
    (s) =>
      (s.didBroadcast && !s.broadcastTitle.trim()) ||
      (s.didStand && (s.stands.length === 0 || s.stands.some((st) => !st.title.trim()))) ||
      (s.hasOtherActivities && (s.otherActivities.length === 0 || s.otherActivities.some((a) => !a.title.trim())))
  );
  checks.push({
    key: 'schools_valid',
    label: 'اكتمال بيانات المدارس المفعلة',
    passed: badSchools.length === 0,
    severity: badSchools.length === 0 ? 'ok' : 'error',
    targetStep: 3,
    detail:
      badSchools.length > 0
        ? `المدارس (${badSchools.map((s) => s.schoolName).join('، ')}) تحتوي على بند مفعّل بدون عنوان.`
        : undefined,
  });

  // Check mosques validity
  const badMosques = report.mosqueReports.filter(
    (m) =>
      (m.hasKhatira && !m.khatiraTitle.trim()) ||
      (m.didOfficialKhutbah && (!m.khutbahTitle.trim() || !m.khatibName.trim())) ||
      (m.didPostFridayStand && !m.postStandTitle.trim())
  );
  checks.push({
    key: 'mosques_valid',
    label: 'اكتمال بيانات المساجد المفعلة',
    passed: badMosques.length === 0,
    severity: badMosques.length === 0 ? 'ok' : 'error',
    targetStep: 4,
    detail:
      badMosques.length > 0
        ? `الجوامع (${badMosques.map((m) => m.mosqueName).join('، ')}) ينقصها عنوان الخاطرة/الخطبة/الوقفة أو اسم الخطيب.`
        : undefined,
  });

  // Check village visits validity
  const badVisits = report.villageVisits.filter((v) => v.visited && (!v.works.trim() || !isValidIsoDate(v.visitDate)));
  checks.push({
    key: 'visits_valid',
    label: 'اكتمال بيانات زيارات القرى',
    passed: badVisits.length === 0,
    severity: badVisits.length === 0 ? 'ok' : 'error',
    targetStep: 5,
    detail:
      badVisits.length > 0
        ? `القرى المُزارة (${badVisits.map((v) => v.villageName).join('، ')}) ينقصها تاريخ الزيارة أو وصف الأعمال المنفذة.`
        : undefined,
  });

  // Check meetings validity
  const badMeetings = report.meetingsEnabled
    ? report.meetings.filter((m) => !m.agenda.trim() || !m.place.trim() || !isValidIsoDate(m.date))
    : [];
  const meetingsEmpty = report.meetingsEnabled && report.meetings.length === 0;
  checks.push({
    key: 'meetings_valid',
    label: 'اكتمال بيانات الاجتماعات',
    passed: badMeetings.length === 0 && !meetingsEmpty,
    severity: badMeetings.length === 0 && !meetingsEmpty ? 'ok' : 'error',
    targetStep: 6,
    detail: meetingsEmpty
      ? 'اخترت عقد اجتماع ولكن لم تُسجل أي اجتماعات.'
      : badMeetings.length > 0
        ? `يوجد ${badMeetings.length} اجتماع ينقصه التاريخ أو المكان أو محور الاجتماع.`
        : undefined,
  });

  // Check courses validity
  const badCourses = report.coursesEnabled
    ? report.courses.filter((c) => !c.title.trim() || !c.locationName.trim())
    : [];
  const coursesEmpty = report.coursesEnabled && report.courses.length === 0;
  checks.push({
    key: 'courses_valid',
    label: 'اكتمال بيانات الدورات',
    passed: badCourses.length === 0 && !coursesEmpty,
    severity: badCourses.length === 0 && !coursesEmpty ? 'ok' : 'error',
    targetStep: 7,
    detail: coursesEmpty
      ? 'اخترت عقد دورة ولكن لم تُسجل أي دورة.'
      : badCourses.length > 0
        ? `يوجد ${badCourses.length} دورة ينقصها العنوان أو اسم المكان.`
        : undefined,
  });

  // Check extra modules validity
  const badExtra = report.extraModules
    .filter((em) => em.didConduct)
    .filter((em) => em.entries.length === 0 || em.entries.some((e) => !e.targetName.trim() || !e.how.trim()));
  checks.push({
    key: 'extra_valid',
    label: 'اكتمال بنود الأقسام الإضافية',
    passed: badExtra.length === 0,
    severity: badExtra.length === 0 ? 'ok' : 'error',
    targetStep: 8,
    detail:
      badExtra.length > 0
        ? `الأقسام (${badExtra.map((e) => e.moduleLabel).join('، ')}) ينقصها اسم الموضوع أو تفاصيل التنفيذ.`
        : undefined,
  });

  // Check that report has at least one meaningful output or summary
  const activeSchools = report.schoolReports.filter((s) => s.didBroadcast || s.didStand || s.hasOtherActivities);
  const activeMosques = report.mosqueReports.filter((m) => m.hasKhatira || m.hasQuranCircle || m.didOfficialKhutbah || m.didPostFridayStand);
  const visitedVillages = report.villageVisits.filter((v) => v.visited);
  const conductedExtra = report.extraModules.filter((e) => e.didConduct && e.entries.length > 0);
  const hasAnyContent =
    report.stands.length > 0 ||
    activeSchools.length > 0 ||
    activeMosques.length > 0 ||
    visitedVillages.length > 0 ||
    report.meetings.length > 0 ||
    report.courses.length > 0 ||
    conductedExtra.length > 0 ||
    Boolean(report.summaryNotes && report.summaryNotes.trim());

  checks.push({
    key: 'non_empty_content',
    label: 'وجود محتوى ميداني أو خلاصة في التقرير',
    passed: hasAnyContent,
    severity: hasAnyContent ? 'ok' : 'error',
    targetStep: 2,
    detail: hasAnyContent
      ? 'التقرير يحتوي على مخرجات ميدانية موثقة.'
      : 'التقرير فارغ تماماً؛ أضف نشاطاً واحداً على الأقل (وقفة، مدرسة، جامع، زيارة، اجتماع، دورة، أو ملاحظة ختامية).',
  });

  // Quality warnings (non-blocking recommendations)
  const missingAttendees =
    report.stands.some((s) => Number(s.attendeesCount || 0) <= 0) ||
    activeSchools.some((s) => s.didBroadcast && Number(s.broadcastAttendees || 0) <= 0) ||
    report.meetings.some((m) => Number(m.attendeesCount || 0) <= 0);

  checks.push({
    key: 'attendees_numbers',
    label: 'توثيق أعداد الحاضرين والمستفيدين',
    passed: !missingAttendees,
    severity: missingAttendees ? 'warning' : 'ok',
    targetStep: 2,
    detail: missingAttendees ? 'بعض الأنشطة المفعلة مسجل بها عدد حضور (0)؛ يفضل إدخال العدد التقديري.' : undefined,
  });

  const hasSummaryNotes = Boolean(report.summaryNotes && report.summaryNotes.trim().length >= 5);
  checks.push({
    key: 'summary_notes',
    label: 'الملاحظات الختامية والتوصيات',
    passed: hasSummaryNotes,
    severity: hasSummaryNotes ? 'ok' : 'warning',
    targetStep: 9,
    detail: hasSummaryNotes ? undefined : 'إضافة خلاصة وتوصيات ختامية يرفع جودة التقرير الإداري.',
  });

  const blockingErrors = checks.filter((c) => c.severity === 'error');
  const warnings = checks.filter((c) => c.severity === 'warning');

  const totalWeight = checks.length;
  const passedWeight = checks.reduce((acc, c) => acc + (c.passed ? 1 : c.severity === 'warning' ? 0.5 : 0), 0);
  const scorePct = totalWeight > 0 ? Math.round((passedWeight / totalWeight) * 100) : 0;

  const level: StructuredReportQualityResult['level'] =
    blockingErrors.length > 0
      ? scorePct >= 65
        ? 'يحتاج استكمال'
        : 'ناقص'
      : warnings.length === 0
        ? 'ممتاز'
        : 'جيد';

  return {
    scorePct,
    level,
    canFinalize: blockingErrors.length === 0,
    hasPrintableContent: hasAnyContent && hasUzlah && validDate,
    blockingErrors,
    warnings,
    checks,
  };
}

function summarizeReportNumbers(rep: StructuredReport) {
  const activeSchools = rep.schoolReports.filter((s) => s.didBroadcast || s.didStand || s.hasOtherActivities);
  const activeMosques = rep.mosqueReports.filter(
    (m) => m.hasKhatira || m.hasQuranCircle || m.didOfficialKhutbah || m.didPostFridayStand
  );
  const visitedVillages = rep.villageVisits.filter((v) => v.visited);
  const standsAttendees = rep.stands.reduce((s, x) => s + Number(x.attendeesCount || 0), 0);
  const quranStudents = activeMosques.reduce(
    (s, m) => s + (m.hasQuranCircle ? m.circles.reduce((cs, c) => cs + Number(c.studentsCount || 0), 0) : 0),
    0
  );
  const extraCount = rep.extraModules.reduce((s, em) => s + (em.didConduct ? em.entries.length : 0), 0);
  return {
    standsCount: rep.stands.length,
    standsAttendees,
    activeSchoolsCount: activeSchools.length,
    activeMosquesCount: activeMosques.length,
    quranStudents,
    visitedVillagesCount: visitedVillages.length,
    visitedVillageNames: visitedVillages.map((v) => v.villageName),
    needsList: visitedVillages.filter((v) => v.needs.trim()).map((v) => `${v.villageName}: ${v.needs.trim()}`),
    meetingsCount: rep.meetings.length,
    coursesCount: rep.courses.length,
    extraCount,
  };
}

export function compareStructuredReports(
  first: StructuredReport,
  second: StructuredReport
): UzlahComparisonResult {
  const uzlah = normalizeUzlahName(second.uzlah || first.uzlah);
  const a = summarizeReportNumbers(first);
  const b = summarizeReportNumbers(second);

  const metrics: UzlahComparisonMetricDelta[] = [
    { label: 'عدد الوقفات', firstValue: a.standsCount, secondValue: b.standsCount, delta: b.standsCount - a.standsCount },
    { label: 'المدارس النشطة', firstValue: a.activeSchoolsCount, secondValue: b.activeSchoolsCount, delta: b.activeSchoolsCount - a.activeSchoolsCount },
    { label: 'الجوامع النشطة', firstValue: a.activeMosquesCount, secondValue: b.activeMosquesCount, delta: b.activeMosquesCount - a.activeMosquesCount },
    { label: 'طلاب حلقات القرآن', firstValue: a.quranStudents, secondValue: b.quranStudents, delta: b.quranStudents - a.quranStudents },
    { label: 'القرى المُزارة', firstValue: a.visitedVillagesCount, secondValue: b.visitedVillagesCount, delta: b.visitedVillagesCount - a.visitedVillagesCount },
    { label: 'الاجتماعات', firstValue: a.meetingsCount, secondValue: b.meetingsCount, delta: b.meetingsCount - a.meetingsCount },
    { label: 'الدورات التدريبية', firstValue: a.coursesCount, secondValue: b.coursesCount, delta: b.coursesCount - a.coursesCount },
    { label: 'مخرجات الأقسام الأخرى', firstValue: a.extraCount, secondValue: b.extraCount, delta: b.extraCount - a.extraCount },
  ];

  const completedItems: string[] = [];
  const delayedItems: string[] = [];
  const newDevelopments: string[] = [];

  metrics.forEach((m) => {
    if (m.delta > 0) completedItems.push(`ارتفاع ${m.label} بمقدار (+${m.delta}) ليصل إلى ${m.secondValue}`);
    if (m.delta < 0) delayedItems.push(`انخفاض ${m.label} بمقدار (${m.delta}) مقارنة بـ ${first.reportDate}`);
  });

  const newlyVisited = b.visitedVillageNames.filter((name) => !a.visitedVillageNames.includes(name));
  const missedVisited = a.visitedVillageNames.filter((name) => !b.visitedVillageNames.includes(name));
  if (newlyVisited.length > 0) {
    newDevelopments.push(`قرى تمت تغطيتها حديثاً في التقرير الثاني: ${newlyVisited.join('، ')}`);
  }
  if (missedVisited.length > 0) {
    delayedItems.push(`قرى زيرت في التقرير الأول ولم تُزر في الثاني: ${missedVisited.join('، ')}`);
  }

  const newNeeds = b.needsList.filter((n) => !a.needsList.includes(n));
  newNeeds.forEach((n) => newDevelopments.push(`احتياج مرصود حديثاً — ${n}`));

  if (second.summaryNotes && second.summaryNotes !== first.summaryNotes) {
    newDevelopments.push(`ملاحظة التقرير الأحدث: ${second.summaryNotes}`);
  }
  if (completedItems.length === 0) {
    completedItems.push(`استقرار النشاط في التقرير (${second.reportDate}) بإجمالي ${b.visitedVillagesCount} قرية و${b.activeSchoolsCount} مدرسة و${b.activeMosquesCount} جامع.`);
  }

  return {
    uzlah,
    firstLabel: `${first.reportType} (${first.reportDate}) — ${first.reporterName}`,
    secondLabel: `${second.reportType} (${second.reportDate}) — ${second.reporterName}`,
    metrics,
    completedItems,
    delayedItems,
    newDevelopments,
  };
}

export function compareUzlahPeriods(
  state: MortakizState,
  uzlahInput: string,
  firstRange: { from: string; to: string; label?: string },
  secondRange: { from: string; to: string; label?: string }
): UzlahComparisonResult {
  const uzlah = normalizeUzlahName(uzlahInput, state.meta.uzlah);
  const uzlahNorm = normalizeArabicSearch(uzlah);
  const inRange = (d?: string, from?: string, to?: string) => {
    if (!d) return false;
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  };
  const belongsToUzlah = (entity: { uzlah?: string; villageId?: string; village?: string }) =>
    normalizeArabicSearch(resolveEntityUzlah(state, entity)) === uzlahNorm;

  const statsForRange = (from: string, to: string) => {
    const struct = (state.structuredReports || []).filter(
      (r) => !r.archived && normalizeArabicSearch(r.uzlah) === uzlahNorm && inRange(r.reportDate, from, to)
    );
    const acts = state.dailyActivities.filter(
      (a) => !a.archived && belongsToUzlah(a) && inRange(a.date, from, to)
    );
    const visits = state.fieldVisits.filter(
      (v) => !v.archived && belongsToUzlah(v) && inRange(v.date, from, to)
    );
    const completedTasks = state.tasks.filter(
      (t) =>
        !t.archived &&
        belongsToUzlah(t) &&
        t.status === 'مكتملة' &&
        inRange((t.updatedAt || t.dueDate || t.assignedDate).slice(0, 10), from, to)
    );
    const delayedTasks = state.tasks.filter(
      (t) =>
        !t.archived &&
        belongsToUzlah(t) &&
        (t.status === 'متأخرة' || t.status === 'متوقفة') &&
        inRange((t.dueDate || t.assignedDate).slice(0, 10), from, to)
    );
    const newIssues = state.reportsAndIssues.filter(
      (i) => !i.archived && belongsToUzlah(i) && inRange(i.date, from, to)
    );
    const resolvedIssues = newIssues.filter((i) => i.status === 'مكتمل');
    const visitedVillageNames = Array.from(
      new Set([
        ...visits.map((v) => v.village).filter(Boolean),
        ...struct.flatMap((r) => r.villageVisits.filter((vv) => vv.visited).map((vv) => vv.villageName)),
      ])
    );

    return {
      structCount: struct.length,
      actsCount: acts.length,
      visitsCount: visits.length,
      completedTasksCount: completedTasks.length,
      delayedTasksCount: delayedTasks.length,
      newIssuesCount: newIssues.length,
      resolvedIssuesCount: resolvedIssues.length,
      visitedVillageNames,
      delayedTitles: delayedTasks.map((t) => `${t.title} (${t.village || uzlah})`),
      openIssuesTitles: newIssues.filter((i) => i.status !== 'مكتمل').map((i) => `${i.subject} (${i.village})`),
      completedTitles: completedTasks.map((t) => `${t.title} (${t.village || uzlah})`),
    };
  };

  const a = statsForRange(firstRange.from, firstRange.to);
  const b = statsForRange(secondRange.from, secondRange.to);

  const metrics: UzlahComparisonMetricDelta[] = [
    { label: 'التقارير المهيكلة', firstValue: a.structCount, secondValue: b.structCount, delta: b.structCount - a.structCount },
    { label: 'الأنشطة اليومية', firstValue: a.actsCount, secondValue: b.actsCount, delta: b.actsCount - a.actsCount },
    { label: 'الزيارات الميدانية', firstValue: a.visitsCount, secondValue: b.visitsCount, delta: b.visitsCount - a.visitsCount },
    { label: 'المهام المكتملة', firstValue: a.completedTasksCount, secondValue: b.completedTasksCount, delta: b.completedTasksCount - a.completedTasksCount },
    { label: 'المهام المتأخرة/المتوقفة', firstValue: a.delayedTasksCount, secondValue: b.delayedTasksCount, delta: b.delayedTasksCount - a.delayedTasksCount },
    { label: 'الطلبات والبلاغات المعالجة', firstValue: a.resolvedIssuesCount, secondValue: b.resolvedIssuesCount, delta: b.resolvedIssuesCount - a.resolvedIssuesCount },
  ];

  const completedItems: string[] = [
    ...b.completedTitles.slice(0, 6).map((t) => `مهمة منجزة: ${t}`),
    ...(b.actsCount > a.actsCount ? [`زيادة الأنشطة الميدانية بمقدار (+${b.actsCount - a.actsCount}) نشاطاً`] : []),
    ...(b.resolvedIssuesCount > 0 ? [`تمت معالجة ${b.resolvedIssuesCount} بلاغاً خلال الفترة الثانية`] : []),
  ];

  const delayedItems: string[] = [
    ...b.delayedTitles.slice(0, 6).map((t) => `مهمة متأخرة/متوقفة: ${t}`),
    ...b.openIssuesTitles.slice(0, 5).map((i) => `بلاغ قيد المعالجة: ${i}`),
  ];

  const newlyCovered = b.visitedVillageNames.filter((n) => !a.visitedVillageNames.includes(n));
  const newDevelopments: string[] = [
    ...(newlyCovered.length > 0 ? [`قرى تمت زيارتها في الفترة الثانية فقط: ${newlyCovered.join('، ')}`] : []),
    ...(b.newIssuesCount > a.newIssuesCount ? [`رصد ${b.newIssuesCount - a.newIssuesCount} بلاغات/طلبات إضافية مقارنة بالفترة الأولى`] : []),
    ...(b.structCount > a.structCount ? [`ارتفاع وتيرة التقارير الذكية بمقدار (+${b.structCount - a.structCount})`] : []),
  ];

  return {
    uzlah,
    firstLabel: firstRange.label || `${firstRange.from || 'البداية'} إلى ${firstRange.to || 'النهاية'}`,
    secondLabel: secondRange.label || `${secondRange.from || 'البداية'} إلى ${secondRange.to || 'النهاية'}`,
    metrics,
    completedItems: completedItems.length ? completedItems : ['لا توجد مهام مكتملة مسجلة في الفترة الثانية بعد.'],
    delayedItems: delayedItems.length ? delayedItems : ['لا توجد متأخرات مسجلة ضمن الفترة المحددة.'],
    newDevelopments: newDevelopments.length ? newDevelopments : ['لا توجد مستجدات فارقة مسجلة بين الفترتين.'],
  };
}
