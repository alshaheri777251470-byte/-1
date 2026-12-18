export type ThemeMode = 'mortakiz-navy' | 'royal-green' | 'dark-emerald';

export type CustomFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'time'
  | 'select'
  | 'multiselect'
  | 'boolean'
  | 'percent'
  | 'currency'
  | 'coords'
  | 'file'
  | 'auto';

export interface BaseRecord {
  id: string;
  archived?: boolean;
  createdAt?: string;
  updatedAt?: string;
  custom?: Record<string, string | number | boolean | string[]>;
  extraFields?: string[];
  history?: Array<{ at: string; action: string; summary: string }>;
}

export interface Village extends BaseRecord {
  code: string;
  name: string;
  uzlah?: string;
  district?: string;
  governorate?: string;
  location: string;
  coords: string;
  pop: number;
  families: number;
  males: number;
  females: number;
  notes: string;
}

export interface CensusRecord extends BaseRecord {
  villageId: string;
  village: string;
  censusDate: string;
  periodLabel: string;
  totalPop: number;
  males: number;
  females: number;
  families: number;
  children: number;
  ageGroupsSummary: string;
  enrolledEducation: number;
  unenrolledEducation: number;
  dataSource: string;
  methodology: string;
  notes: string;
}

export interface Resident extends BaseRecord {
  villageId?: string;
  name: string;
  village: string;
  familyCount: number;
  age?: number | string;
  job: string;
  phone: string;
  qualification: string;
  role: string;
  skills: string;
  notes: string;
}

export interface Figure extends BaseRecord {
  category: string;
  name: string;
  scope: 'uzlah' | 'village';
  villageId?: string;
  village: string;
  phone: string;
  contactConsent?: boolean;
  specialty: string;
  qualification?: string;
  experience: string;
  contributions?: string;
  linkedEntityType?: string;
  linkedEntityId?: string;
  notes: string;
}

export interface School extends BaseRecord {
  name: string;
  sectorType?: 'حكومية' | 'أهلية';
  villageId?: string;
  village: string;
  location?: string;
  type: string;
  stage: string;
  principal: string;
  principalPhone: string;
  teachersCount: number;
  studentsCount: number;
  classesCount: number;
  coords: string;
  buildingStatus: string;
  equipment?: string;
  educationalProjects?: string;
  needs: string;
  notes: string;
}

export interface Teacher extends BaseRecord {
  name: string;
  schoolId: string;
  schoolName: string;
  villageId?: string;
  specialty: string;
  qualification: string;
  experienceYears: number;
  jobStatus: string;
  phone: string;
  notes: string;
}

export interface EducationProgram extends BaseRecord {
  subType: 'مركز محو أمية' | 'نشاط محو أمية' | 'خريج تعليم عالي' | 'برنامج تعليمي';
  title: string;
  villageId?: string;
  village: string;
  schoolId?: string;
  organizer: string;
  beneficiariesCount: number;
  date: string;
  status: string;
  notes: string;
}

export interface Mosque extends BaseRecord {
  name: string;
  villageId?: string;
  village: string;
  location: string;
  structuralStatus?: string;
  capacity?: number;
  caretaker: string;
  khatib: string;
  khatibPhone: string;
  coords: string;
  services?: string;
  activities: string;
  maintenance: string;
  needs: string;
  notes: string;
}

export interface Facility extends BaseRecord {
  name: string;
  category: string;
  villageId?: string;
  village: string;
  manager: string;
  status: string;
  benefitScope?: string;
  coords: string;
  needs: string;
  maintenanceWorks?: string;
  notes: string;
}

export interface AdminUnit extends BaseRecord {
  name: string;
  type: string;
  parentId?: string;
  villageId?: string;
  village: string;
  head: string;
  staffCount?: number;
  compliance: number;
  responsibilities?: string;
  achievements?: string;
  needs?: string;
  tasks: string;
  reportsSummary?: string;
  status: string;
}

export interface AdminTask extends BaseRecord {
  title: string;
  description: string;
  unitId?: string;
  unitName: string;
  villageId?: string;
  village: string;
  projectId?: string;
  assignedDate: string;
  dueDate: string;
  priority: 'عاجلة' | 'عالية' | 'متوسطة' | 'منخفضة';
  status: 'جديدة' | 'قيد التنفيذ' | 'متوقفة' | 'مكتملة' | 'متأخرة' | 'ملغاة';
  progress: number;
  result: string;
  notes: string;
  attachmentName?: string;
}

export interface Project extends BaseRecord {
  name: string;
  villageId?: string;
  village: string;
  location?: string;
  type: string;
  startDate: string;
  endDate: string;
  cost: string;
  fundingSource?: string;
  executor: string;
  beneficiary?: string;
  supervisor: string;
  description?: string;
  progress: number;
  status: string;
  phases?: string;
  obstacles: string;
  needs: string;
  handoverNotes?: string;
  notes: string;
}

export interface Study extends BaseRecord {
  title: string;
  villageId?: string;
  village: string;
  sector: string;
  priority: string;
  estimatedCost: string;
  status: string;
  summary: string;
}

export interface DailyActivity extends BaseRecord {
  bismillah?: string;
  date: string;
  time?: string;
  hijri: string;
  dayName: string;
  title: string;
  type: string;
  villageId?: string;
  village: string;
  location?: string;
  organizer?: string;
  targetType: string;
  targetId?: string;
  targetName: string;
  works: string;
  results: string;
  beneficiaries: number;
  obstacles: string;
  notes: string;
  axis: string;
  status?: 'مخطط' | 'قيد التنفيذ' | 'منفذ' | 'مكتمل' | 'مؤجل' | 'ملغى';
}

export interface CouncilSession extends BaseRecord {
  sessionType: string;
  date: string;
  location: string;
  villageId?: string;
  village: string;
  organizer: string;
  topic: string;
  attendanceCount: number;
  results: string;
  recommendations: string;
  resultingTasks: string;
  notes: string;
}

export interface FieldVisit extends BaseRecord {
  date: string;
  place: string;
  villageId?: string;
  village: string;
  targetEntity: string;
  purpose: string;
  notes: string;
  needs: string;
  recommendations: string;
  requiredActions: string;
  followUpStatus: 'مفتوحة' | 'قيد المتابعة' | 'مكتملة' | 'متأخرة';
  nextFollowUpDate: string;
}

export interface Meeting extends BaseRecord {
  title: string;
  date: string;
  place: string;
  villageId?: string;
  village?: string;
  organizer: string;
  agenda: string;
  discussionSummary?: string;
  decisions: string;
  recommendations: string;
  resultingTasks?: string;
  results: string;
}

export interface TrainingCourse extends BaseRecord {
  title: string;
  field?: string;
  organizer: string;
  place: string;
  date: string;
  endDate?: string;
  participantsCount: number;
  participantsList: string;
  description?: string;
  results: string;
  evaluation?: string;
  reportNotes: string;
}

export interface ServiceIssue extends BaseRecord {
  recordNo: string;
  bismillah?: string;
  date: string;
  hijri?: string;
  dayName?: string;
  subject: string;
  villageId?: string;
  village: string;
  issueType: string;
  priority?: 'عاجلة' | 'عالية' | 'متوسطة' | 'منخفضة';
  description: string;
  actionTaken: string;
  supervisor: string;
  status: string;
  closeDate: string;
  notes: string;
}

export interface SocialAffairsRecord extends BaseRecord {
  programName: string;
  category: string;
  villageId?: string;
  village: string;
  targetGroup: string;
  beneficiariesCount: number;
  date: string;
  status: string;
  supportDetails: string;
  notes: string;
}

export interface SafetyIncident extends BaseRecord {
  date: string;
  villageId?: string;
  village: string;
  category: string;
  severity: string;
  description: string;
  action: string;
  status: string;
}

export interface CatalogItem extends BaseRecord {
  code: string;
  category: string;
  title: string;
  spec: string;
  extraFields?: string[];
}

export interface ArchiveDocument extends BaseRecord {
  title: string;
  category: string;
  linkedTo: string;
  villageId?: string;
  unitId?: string;
  date: string;
  description: string;
  keywords?: string;
  confidentiality?: 'عام' | 'إداري داخلي' | 'مقيد';
  fileName: string;
  fileType?: string;
  fileSize?: number;
  fileData: string;
  blobId?: string;
  blobEncrypted?: boolean;
}

export interface TrashBinItem {
  id: string;
  deletedAt: string;
  sourceType: 'collection' | 'orgItem' | 'customField' | 'customSection' | 'customSectionRecord';
  collection?: string;
  moduleLabel: string;
  recordTitle: string;
  payload: unknown;
  orgKind?: 'orgStructure' | 'committees' | 'decisions';
  customSectionId?: string;
}

export interface OperationLogEntry {
  id: string;
  timestamp: string;
  action: 'إضافة' | 'تعديل' | 'أرشفة' | 'استعادة' | 'حذف' | 'استيراد' | 'تصدير' | 'نسخ احتياطي' | 'استعادة نسخة' | 'دمج';
  moduleKey: string;
  moduleLabel: string;
  recordId: string;
  recordTitle: string;
  result: 'نجاح' | 'تنبيه' | 'فشل';
  details?: string;
}

export interface UnitConfig {
  key: string;
  label: string;
  icon: string;
  description: string;
  order: number;
  visible: boolean;
}

export interface CustomFieldDef {
  id: string;
  targetSection: string;
  label: string;
  type: CustomFieldType;
  required: boolean;
  defaultValue?: string;
  options?: string;
  linkedModule?: string;
  visible: boolean;
}

export interface CustomSectionRecord extends BaseRecord {
  title: string;
  village: string;
  villageId?: string;
  date: string;
  details: string;
  status?: string;
  notes?: string;
  extraFields?: string[];
}

export interface CustomSection {
  id: string;
  name: string;
  desc: string;
  icon?: string;
  order?: number;
  visible?: boolean;
  extraFields?: string[];
  records: CustomSectionRecord[];
}

export interface MortakizState {
  meta: {
    schemaVersion: number;
    systemName: string;
    uzlah: string;
    district: string;
    governorate: string;
    country: string;
    ownerTitle: string;
    theme: ThemeMode;
    whatsappNumber: string;
    tabLabels: Record<string, string>;
    autoBackupEnabled?: boolean;
    lastAutoBackupAt?: string;
    lastBackupExportedAt?: string;
    changesSinceLastBackup?: number;
    backupReminderDismissedAt?: string;
    autoLockMinutes?: number;
    requireOwnerApprovalForExport?: boolean;
    blockUnauthorizedCopy?: boolean;
    securityUpdatedAt?: string;
    biometricEnabled?: boolean;
    pinKeypadPreferred?: boolean;
    appVersion?: string;
    lastZipBackupAt?: string;
    extraFields?: string[];
  };
  central: {
    uzlahInfo: string;
    managerName: string;
    managerPhone: string;
    managerNotes: string;
    extraFields?: string[];
    orgStructure: Array<{ id: string; role: string; holder: string; unit: string; tasks: string; status: string; extraFields?: string[] }>;
    committees: Array<{ id: string; name: string; head: string; scope: string; status: string; extraFields?: string[] }>;
    decisions: Array<{ id: string; date: string; title: string; body: string; status: string; extraFields?: string[] }>;
  };
  units: AdminUnit[];
  villages: Village[];
  censusRecords: CensusRecord[];
  residents: Resident[];
  figures: Figure[];
  schools: School[];
  teachers: Teacher[];
  educationPrograms: EducationProgram[];
  mosques: Mosque[];
  facilities: Facility[];
  tasks: AdminTask[];
  projects: Project[];
  studies: Study[];
  dailyActivities: DailyActivity[];
  councils: CouncilSession[];
  fieldVisits: FieldVisit[];
  meetings: Meeting[];
  courses: TrainingCourse[];
  reportsAndIssues: ServiceIssue[];
  socialAffairs: SocialAffairsRecord[];
  safetyIncidents: SafetyIncident[];
  catalogItems: CatalogItem[];
  archive: ArchiveDocument[];
  operationsLog: OperationLogEntry[];
  unitConfigs: UnitConfig[];
  customSections: CustomSection[];
  customFields: CustomFieldDef[];
  trashBin?: TrashBinItem[];
  structuredReports: StructuredReport[];
  reportMemory?: ReportSmartMemory;
}

export type StructuredReportType = 'يومي' | 'أسبوعي' | 'شهري' | 'نشاط' | 'زيارة' | 'طارئ';

export interface StructuredStandItem {
  id: string;
  locationType: 'مدرسة' | 'مسجد' | 'قرية' | 'ساحة' | 'غيره';
  locationId?: string;
  locationName: string;
  villageId?: string;
  villageName?: string;
  title: string;
  summary: string;
  attendeesCount: number;
  leaderName: string;
  notes: string;
  attachmentName?: string;
  attachmentData?: string;
}

export interface StructuredSchoolActivityItem {
  id: string;
  title: string;
  count: number;
  leaderName: string;
  notes: string;
}

export interface StructuredSchoolStandItem {
  id: string;
  title: string;
  attendeesCount: number;
  leaderName: string;
  notes?: string;
}

export interface StructuredSchoolReport {
  schoolId: string;
  schoolName: string;
  villageId: string;
  villageName: string;
  uzlah: string;
  principalName: string;
  studentsCount: number;
  didBroadcast: boolean;
  broadcastTitle: string;
  broadcastAttendees: number;
  broadcastLeader: string;
  broadcastNotes: string;
  didStand: boolean;
  standsCount: number;
  stands: StructuredSchoolStandItem[];
  hasOtherActivities: boolean;
  otherActivities: StructuredSchoolActivityItem[];
}

export interface StructuredQuranCircleItem {
  id: string;
  studentsCount: number;
  teacherName: string;
  levelAndNotes: string;
}

export interface StructuredMosqueReport {
  mosqueId: string;
  mosqueName: string;
  villageId: string;
  villageName: string;
  uzlah: string;
  hasKhatira: boolean;
  khatiraTitle: string;
  khatiraAttendees: number;
  khatiraLeader: string;
  hasQuranCircle: boolean;
  circlesCount: number;
  circles: StructuredQuranCircleItem[];
  didOfficialKhutbah: boolean;
  khatibName: string;
  khutbahTitle: string;
  khutbahAttendees: number;
  didPostFridayStand: boolean;
  postStandTitle: string;
  postStandAttendees: number;
  postStandLeader: string;
}

export interface StructuredVillageVisitReport {
  villageId: string;
  villageName: string;
  uzlah: string;
  visited: boolean;
  visitDate: string;
  works: string;
  metPeople: string;
  needs: string;
  notes: string;
  attachmentName?: string;
  attachmentData?: string;
}

export interface StructuredMeetingItem {
  id: string;
  date: string;
  place: string;
  villageId?: string;
  villageName?: string;
  attendees: string;
  attendeesCount: number;
  agenda: string;
  decisions: string;
  organizer: string;
  notes: string;
}

export interface StructuredCourseItem {
  id: string;
  title: string;
  locationType: 'مدرسة' | 'مسجد' | 'قرية';
  locationId?: string;
  locationName: string;
  villageId?: string;
  villageName?: string;
  traineesCount: number;
  trainerName: string;
  duration: string;
  notes: string;
}

export interface StructuredModuleTopicEntry {
  id: string;
  targetId?: string;
  targetName: string;
  villageId?: string;
  villageName?: string;
  where: string;
  how: string;
  leader: string;
  count: number;
  notes: string;
}

export interface StructuredModuleTopicAnswer {
  moduleKey: string;
  moduleLabel: string;
  didConduct: boolean;
  count: number;
  entries: StructuredModuleTopicEntry[];
}

export interface StructuredReport extends BaseRecord {
  reportDate: string;
  hijri: string;
  dayName: string;
  isFriday: boolean;
  uzlah: string;
  villageId: string;
  villageName: string;
  reporterName: string;
  reportType: StructuredReportType;
  standsEnabled: boolean;
  standsCount: number;
  stands: StructuredStandItem[];
  schoolReports: StructuredSchoolReport[];
  mosqueReports: StructuredMosqueReport[];
  villageVisits: StructuredVillageVisitReport[];
  meetingsEnabled: boolean;
  meetingsCount: number;
  meetings: StructuredMeetingItem[];
  coursesEnabled: boolean;
  coursesCount: number;
  courses: StructuredCourseItem[];
  extraModules: StructuredModuleTopicAnswer[];
  summaryNotes: string;
  linkedSummary: string;
  qualityScore?: number;
  templateKey?: string;
}

export interface StructuredReportTemplatePreset {
  key: string;
  reportType: StructuredReportType;
  title: string;
  description: string;
  uzlah: string;
  defaultStandTitle?: string;
  defaultStandSummary?: string;
  enableStands?: boolean;
  enableMeetings?: boolean;
  defaultMeetingAgenda?: string;
  enableCourses?: boolean;
  defaultCourseTitle?: string;
  markPrimaryVillageVisited?: boolean;
  defaultVisitWorks?: string;
  activateModuleKeys?: string[];
  summaryNotesTemplate?: string;
}

export interface UzlahExecutiveBrief {
  uzlah: string;
  totalVillages: number;
  coveredVillagesCount: number;
  coveragePct: number;
  coveredVillageNames: string[];
  uncoveredVillageNames: string[];
  totalSchools: number;
  activeSchoolsInReport: number;
  totalMosques: number;
  activeMosquesInReport: number;
  totalBeneficiariesInReport: number;
  urgentNeeds: string[];
  openIssuesInUzlah: Array<{ id: string; subject: string; village: string; priority: string; status: string }>;
  openTasksCount: number;
  overdueTasksCount: number;
  openTasksList: Array<{
    id: string;
    title: string;
    unitName: string;
    village: string;
    dueDate: string;
    priority: string;
    status: string;
    isOverdue: boolean;
  }>;
}

export interface StructuredReportQualityItem {
  key: string;
  label: string;
  passed: boolean;
  severity: 'error' | 'warning' | 'ok';
  targetStep: number;
  detail?: string;
}

export interface StructuredReportQualityResult {
  scorePct: number;
  level: 'ممتاز' | 'جيد' | 'يحتاج استكمال' | 'ناقص';
  canFinalize: boolean;
  hasPrintableContent: boolean;
  blockingErrors: StructuredReportQualityItem[];
  warnings: StructuredReportQualityItem[];
  checks: StructuredReportQualityItem[];
}

export interface UzlahComparisonMetricDelta {
  label: string;
  firstValue: number;
  secondValue: number;
  delta: number;
}

export interface UzlahComparisonResult {
  uzlah: string;
  firstLabel: string;
  secondLabel: string;
  metrics: UzlahComparisonMetricDelta[];
  completedItems: string[];
  delayedItems: string[];
  newDevelopments: string[];
}

export interface ReportSmartMemory {
  lastReporterName?: string;
  lastStandLeader?: string;
  lastMeetingOrganizer?: string;
  lastCourseTrainer?: string;
  mosqueMemory: Record<
    string,
    {
      khatibName?: string;
      khatiraLeader?: string;
      quranTeacher?: string;
      hifzLevel?: string;
      postStandLeader?: string;
    }
  >;
  schoolMemory: Record<
    string,
    {
      principalName?: string;
      broadcastLeader?: string;
      standLeader?: string;
      activityLeader?: string;
    }
  >;
  moduleLeaderMemory: Record<string, string>;
  canonicalNames: string[];
  nameAliases: Record<string, string>;
  approvedSuggestedSections: string[];
  lastUzlahUsed?: string;
}

export interface BackupSnapshot {
  app: 'MortakizSystem';
  schemaVersion: number;
  createdAt: string;
  countsByModule: Record<string, number>;
  checksum: string;
  state: MortakizState;
}

export interface EncryptedBackupBundle {
  app: 'MortakizEncryptedBackup';
  v: 1;
  createdAt: string;
  schemaVersion: number;
  recordsCount: number;
  salt: string;
  iv: string;
  data: string;
  checksum: string;
}
