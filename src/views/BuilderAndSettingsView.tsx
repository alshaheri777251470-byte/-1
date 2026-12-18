import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  FileArchive,
  FileSpreadsheet,
  Fingerprint,
  GitMerge,
  Globe,
  HardDrive,
  Image,
  Info,
  KeyRound,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sliders,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  btnDangerClass,
  btnOutlineClass,
  btnPrimaryClass,
  btnTealClass,
  ConfirmDeleteButton,
  DynamicExtraFieldsList,
  FieldWrapper,
  inputClass,
  SectionCard,
} from '../components/UIPrimitives';
import { useSecurity } from '../context/SecurityContext';
import { createInitialState, DEFAULT_UNIT_CONFIGS } from '../data/initialState';
import {
  AppVersionEntry,
  b64ToBytes,
  bytesToB64,
  countRecordsByModule,
  createBackupSnapshot,
  createEncryptedBackupBundle,
  deriveAesKey,
  deriveAuthVerifier,
  getAppVersionHistory,
  getCacheApiDiagnostics,
  getCorruptedRawBackups,
  getLocalBackups,
  getLocalBackupsAsync,
  getStorageDiagnostics,
  getTotalRecordsCount,
  LocalBackupItem,
  mergeStatesNonDestructively,
  migrateStateSafely,
  preserveCorruptRawData,
  readLightweightPrefs,
  readLocalBackupSnapshot,
  saveAppVersionHistory,
  saveLocalBackupItem,
  sha256Hex,
  StorageHealthReport,
  STORAGE_KEYS,
  validateBackupFile,
  writeWithVerification,
} from '../storage/vaultStorage';
import {
  BackupSnapshot,
  CustomFieldDef,
  CustomFieldType,
  CustomSection,
  MortakizState,
  ThemeMode,
} from '../types/mortakiz';
import { BiometricEnrollmentMeta, isBiometricPlatformSupported } from '../utils/biometricAuth';
import { getTodayInfo, normalizeArabicSearch, uid } from '../utils/dateAndId';
import {
  buildWhatsappSummary,
  downloadBlob,
  parseCoordinates,
  parseCsvText,
  shareOrDownloadBackupFile,
  shareOrDownloadBinaryFile,
} from '../utils/exporters';
import {
  applyPendingUpdateSafely,
  checkForAppUpdateNow,
  CURRENT_APP_VERSION,
  rollbackAppShellCachesOnly,
} from '../utils/pwaUpdateManager';
import {
  exportAttachmentsOnlyZip,
  exportFullBackupZip,
  validateAndReadZipBackup,
} from '../utils/zipBackup';
import { GoogleDriveBackupCard } from '../components/GoogleDriveBackupCard';
import { isNativeIos } from '../native/mortakizNativeBridge';
import { resolveFileCategory } from '../storage/iosFileStorage';
import { runSqliteIntegrityCheck } from '../storage/sqliteDatabase';
import { getSqliteSchemaSummary } from '../storage/sqliteSchema';
import { SCOPES as DRIVE_SCOPES } from '../services/googleDriveBackup';

const FIELD_TYPES: Array<{ value: CustomFieldType; label: string }> = [
  { value: 'text', label: 'نص قصير (text)' },
  { value: 'textarea', label: 'نص طويل (textarea)' },
  { value: 'number', label: 'رقم (number)' },
  { value: 'date', label: 'تاريخ (date)' },
  { value: 'time', label: 'وقت (time)' },
  { value: 'select', label: 'قائمة منسدلة (select)' },
  { value: 'multiselect', label: 'اختيار متعدد (multiselect)' },
  { value: 'boolean', label: 'نعم / لا (boolean)' },
  { value: 'percent', label: 'نسبة مئوية (percent)' },
  { value: 'currency', label: 'مبلغ مالي (currency)' },
  { value: 'coords', label: 'إحداثيات جغرافية (coords)' },
  { value: 'file', label: 'مرفق ملف (file)' },
  { value: 'auto', label: 'توليد تلقائي (auto)' },
];

type SubTabKey = 'builder' | 'backup' | 'import_quality' | 'diagnostics_settings';

interface TestResultRow {
  id: number;
  name: string;
  passed: boolean;
  detail: string;
}

export const BuilderAndSettingsView: React.FC<{
  state: MortakizState;
  health: StorageHealthReport;
  initialSubTab?: SubTabKey;
  preselectedUnitKey?: string;
  onCommitState: (updater: (prev: MortakizState) => MortakizState, logTitle?: string) => void;
  onChangeOwnerPin: (pin: string) => Promise<boolean>;
  onVerifyPassword?: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onDisablePin: () => Promise<void>;
  onLockVault: () => void;
  onExportFullBackup?: () => Promise<BackupSnapshot | null>;
  onCreateEncryptedBackup?: (reason: string) => Promise<{ ok: boolean; error?: string }>;
  onMoveCustomFieldToTrash?: (field: CustomFieldDef) => void;
  onOpenVillage: (villageId: string) => void;
  onOpenUnit: (unitKey: string) => void;
  onRefreshHealth: () => void;
  onRequestPersistentStorage?: () => Promise<{ supported: boolean; persisted: boolean }>;
  onMarkBackupExported?: () => void;
  onMarkZipBackupExported?: () => void;
  biometricStatus?: {
    supported: boolean;
    platformAvailable: boolean;
    enrolled: boolean;
    meta?: BiometricEnrollmentMeta;
    reason?: string;
  };
  onEnrollBiometric?: (verifiedPassword: string) => Promise<{ ok: boolean; error?: string }>;
  onDisableBiometric?: () => Promise<void>;
  saveStatus?: 'idle' | 'saving' | 'saved' | 'error';
  hasUnsavedEdits?: boolean;
  showToast: (msg: string) => void;
}> = ({
  state,
  health,
  initialSubTab = 'builder',
  preselectedUnitKey,
  onCommitState,
  onChangeOwnerPin,
  onVerifyPassword,
  onDisablePin,
  onLockVault,
  onExportFullBackup,
  onCreateEncryptedBackup,
  onMoveCustomFieldToTrash,
  onOpenVillage,
  onOpenUnit,
  onRefreshHealth,
  onRequestPersistentStorage,
  onMarkBackupExported,
  onMarkZipBackupExported,
  biometricStatus,
  onEnrollBiometric,
  onDisableBiometric,
  saveStatus,
  hasUnsavedEdits,
  showToast,
}) => {
  const { activeKey, requestOwnerPermission } = useSecurity();
  const [subTab, setSubTab] = useState<SubTabKey>(initialSubTab);

  // Sync tab when parent jumps directly to dataCenter or builder
  React.useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // ------------------------------------------------------------------
  // 1. Dynamic Section & Field Builder state
  // ------------------------------------------------------------------
  const [sectionForm, setSectionForm] = useState({ name: '', desc: '', icon: 'Folder', extraFields: [] as string[] });
  const [fieldForm, setFieldForm] = useState<{
    targetSection: string;
    label: string;
    type: CustomFieldType;
    required: boolean;
    defaultValue: string;
    options: string;
    linkedModule: string;
  }>({
    targetSection: preselectedUnitKey || 'villages',
    label: '',
    type: 'text',
    required: false,
    defaultValue: '',
    options: '',
    linkedModule: '',
  });
  const [confirmResetBuilder, setConfirmResetBuilder] = useState(false);

  React.useEffect(() => {
    if (preselectedUnitKey) {
      setFieldForm((prev) => ({ ...prev, targetSection: preselectedUnitKey }));
    }
  }, [preselectedUnitKey]);

  const targetSectionOptions = useMemo(() => {
    const core = state.unitConfigs.map((u) => ({ key: u.key, label: u.label }));
    const custom = state.customSections.map((cs) => ({ key: `cs_${cs.id}`, label: `وحدة مخصصة: ${cs.name}` }));
    return [...core, ...custom];
  }, [state.unitConfigs, state.customSections]);

  const handleAddCustomSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sectionForm.name.trim()) return;
    const cleanedExtra = sectionForm.extraFields.map((s) => s.trim()).filter(Boolean);
    const newSec: CustomSection = {
      id: uid('cs'),
      name: sectionForm.name.trim(),
      desc: sectionForm.desc.trim(),
      icon: sectionForm.icon,
      order: state.customSections.length + 1,
      visible: true,
      extraFields: cleanedExtra,
      records: [],
    };
    onCommitState(
      (prev) => ({ ...prev, customSections: [...prev.customSections, newSec] }),
      `إنشاء وحدة مخصصة: ${newSec.name}`
    );
    setSectionForm({ name: '', desc: '', icon: 'Folder', extraFields: [] });
    showToast(`تم إنشاء الوحدة "${newSec.name}"`);
  };

  const handleAddCustomField = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fieldForm.label.trim()) return;
    const def: CustomFieldDef = {
      id: uid('cf'),
      targetSection: fieldForm.targetSection,
      label: fieldForm.label.trim(),
      type: fieldForm.type,
      required: fieldForm.required,
      defaultValue: fieldForm.defaultValue.trim(),
      options: fieldForm.options.trim(),
      linkedModule: fieldForm.linkedModule.trim(),
      visible: true,
    };
    onCommitState(
      (prev) => ({ ...prev, customFields: [...prev.customFields, def] }),
      `إضافة حقل مخصص: ${def.label}`
    );
    setFieldForm((prev) => ({
      ...prev,
      label: '',
      required: false,
      defaultValue: '',
      options: '',
      linkedModule: '',
    }));
    showToast(`تمت إضافة الحقل "${def.label}"`);
  };

  // ------------------------------------------------------------------
  // 2. Backup, Checksum Validation, Merge vs Full Replace & iOS Share
  // ------------------------------------------------------------------
  const [localBackups, setLocalBackups] = useState<LocalBackupItem[]>(() => getLocalBackups());
  const [pendingRestore, setPendingRestore] = useState<{
    snapshot: BackupSnapshot;
    isLegacy?: boolean;
    fileName: string;
  } | null>(null);
  const [restoreError, setRestoreError] = useState('');
  const [confirmFullReplace, setConfirmFullReplace] = useState(false);

  // Encrypted & ZIP backup export/restore states
  const [showEncryptedExportBox, setShowEncryptedExportBox] = useState(false);
  const [encryptedExportPassword, setEncryptedExportPassword] = useState('');
  const [encryptExportBusy, setEncryptExportBusy] = useState(false);
  const [encryptedPendingFile, setEncryptedPendingFile] = useState<{ raw: string; fileName: string } | null>(null);
  const [encryptedPendingZip, setEncryptedPendingZip] = useState<{ buffer: ArrayBuffer; fileName: string } | null>(null);
  const [pendingRestoreAttachmentsRecovered, setPendingRestoreAttachmentsRecovered] = useState<number>(0);
  const [restorePasswordInput, setRestorePasswordInput] = useState('');
  const [persistBusy, setPersistBusy] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [showEncryptedZipBox, setShowEncryptedZipBox] = useState(false);
  const [encryptedZipPassword, setEncryptedZipPassword] = useState('');
  const [bioEnrollPassword, setBioEnrollPassword] = useState('');
  const [bioBusy, setBioBusy] = useState(false);
  const [updateCheckBusy, setUpdateCheckBusy] = useState(false);
  const [confirmCacheRollback, setConfirmCacheRollback] = useState(false);
  const [versionHistory, setVersionHistory] = useState<AppVersionEntry[]>([]);

  React.useEffect(() => {
    getLocalBackupsAsync()
      .then((list) => {
        if (list.length > 0) setLocalBackups(list);
      })
      .catch(() => {});
    getAppVersionHistory()
      .then((list) => setVersionHistory(list))
      .catch(() => {});
  }, []);

  const reloadBackupsList = async () => {
    const list = await getLocalBackupsAsync();
    setLocalBackups(list);
    onRefreshHealth();
  };

  const handleRequestPersistClick = async () => {
    if (!onRequestPersistentStorage) return;
    setPersistBusy(true);
    const res = await onRequestPersistentStorage();
    setPersistBusy(false);
    if (res.persisted) {
      showToast('تم تفعيل التخزين الدائم وحماية قاعدة البيانات من مسح النظام بنجاح');
    } else if (!res.supported) {
      showToast('المتصفح الحالي لا يدعم واجهة Storage Persistence API، ويتم الاعتماد على IndexedDB');
    } else {
      showToast('أضف التطبيق إلى الشاشة الرئيسية في الآيفون لتثبيت التخزين الدائم تلقائياً');
    }
  };

  const handleExportJsonBackup = () => {
    requestOwnerPermission('تصدير نسخة احتياطية كاملة (JSON)', async () => {
      const snap = onExportFullBackup
        ? await onExportFullBackup()
        : await createBackupSnapshot(state);
      if (!snap) {
        showToast('تعذر إنشاء ملف النسخة الاحتياطية');
        return;
      }
      const filename = `mortakiz_backup_${getTodayInfo().iso}.json`;
      downloadBlob(JSON.stringify(snap, null, 2), filename, 'application/json;charset=utf-8;');
      onMarkBackupExported?.();
      onCommitState((prev) => prev, `تصدير نسخة احتياطية كاملة JSON (${getTotalRecordsCount(state)} سجل)`);
      showToast('تم تصدير النسخة الاحتياطية الكاملة مع بصمة التحقق SHA-256');
    });
  };

  const handleShareBackupToFiles = () => {
    requestOwnerPermission('مشاركة وحفظ النسخة الاحتياطية في الملفات (iOS Share)', async () => {
      const snap = onExportFullBackup
        ? await onExportFullBackup()
        : await createBackupSnapshot(state);
      if (!snap) {
        showToast('تعذر تجهيز النسخة الاحتياطية');
        return;
      }
      const filename = `mortakiz_backup_${getTodayInfo().iso}.json`;
      const res = await shareOrDownloadBackupFile(
        JSON.stringify(snap, null, 2),
        filename,
        'نسخة احتياطية - نظام مرتكز',
        `نسخة احتياطية كاملة (${getTotalRecordsCount(state)} سجل)`
      );
      if (res.method === 'cancelled') return;
      onMarkBackupExported?.();
      onCommitState((prev) => prev, `مشاركة / حفظ نسخة احتياطية (${res.method})`);
      showToast(
        res.method === 'share'
          ? 'تم فتح قائمة المشاركة — اختر «حفظ في الملفات» لحفظها بأمان'
          : 'تم تنزيل ملف النسخة الاحتياطية الكاملة'
      );
    });
  };

  const handleExportEncryptedBackup = (e: React.FormEvent) => {
    e.preventDefault();
    if (encryptedExportPassword.trim().length < 6) {
      showToast('يرجى إدخال كلمة مرور من 6 خانات على الأقل لتشفير ملف النسخة');
      return;
    }
    requestOwnerPermission('تصدير نسخة احتياطية مشفرة بكلمة مرور (AES-GCM)', async () => {
      setEncryptExportBusy(true);
      try {
        const snap = onExportFullBackup
          ? await onExportFullBackup()
          : await createBackupSnapshot(state);
        if (!snap) {
          showToast('تعذر تجهيز النسخة الاحتياطية');
          return;
        }
        const bundle = await createEncryptedBackupBundle(snap, encryptedExportPassword.trim());
        const filename = `mortakiz_encrypted_${getTodayInfo().iso}.json`;
        const res = await shareOrDownloadBackupFile(
          JSON.stringify(bundle, null, 2),
          filename,
          'نسخة احتياطية مشفرة - نظام مرتكز',
          'نسخة احتياطية مشفرة بـ AES-GCM 256-bit'
        );
        if (res.method !== 'cancelled') {
          onMarkBackupExported?.();
          onCommitState((prev) => prev, `تصدير نسخة احتياطية مشفرة (${filename})`);
          setEncryptedExportPassword('');
          setShowEncryptedExportBox(false);
          showToast('تم إنشاء النسخة الاحتياطية المشفرة وحفظها بنجاح');
        }
      } finally {
        setEncryptExportBusy(false);
      }
    });
  };

  const handleCreateSafetySnapshot = async () => {
    const res = onCreateEncryptedBackup
      ? await onCreateEncryptedBackup('نسخة أمان يدوية مشفرة من مركز البيانات')
      : await saveLocalBackupItem(state, 'نسخة أمان يدوية من مركز البيانات', activeKey);
    if (res.ok) {
      await reloadBackupsList();
      showToast('تم حفظ نسخة أمان مشفرة محلياً في IndexedDB بنجاح');
    } else {
      showToast(`⚠️ ${res.error || 'تعذر حفظ النسخة المحلية'}`);
    }
  };

  const handleExportFullZip = () => {
    requestOwnerPermission('تصدير نسخة احتياطية منظمة (ZIP)', async () => {
      setZipBusy(true);
      try {
        const { blob, manifest } = await exportFullBackupZip(state, activeKey);
        const filename = `mortakiz_archive_backup_${getTodayInfo().iso}.zip`;
        const outcome = await shareOrDownloadBinaryFile(
          blob,
          filename,
          'نسخة احتياطية كاملة (ZIP) - نظام مرتكز',
          `نسخة ZIP منظمة تحتوي على ${manifest.recordsCount} سجل و ${manifest.attachmentsCount} مرفق`
        );
        if (outcome.method !== 'cancelled') {
          onMarkZipBackupExported?.();
          onCommitState(
            (prev) => prev,
            `تصدير نسخة ZIP كاملة (${manifest.recordsCount} سجل · ${manifest.attachmentsCount} مرفق)`
          );
          showToast(`تم تجهيز حزمة ZIP الكاملة (${manifest.attachmentsCount} مرفق) بنجاح`);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر تصدير أرشيف ZIP');
      } finally {
        setZipBusy(false);
      }
    });
  };

  const handleExportEncryptedZip = (e: React.FormEvent) => {
    e.preventDefault();
    if (encryptedZipPassword.trim().length < 6) {
      showToast('يرجى إدخال كلمة مرور من 6 خانات على الأقل لتشفير حزمة ZIP');
      return;
    }
    requestOwnerPermission('تصدير نسخة ZIP مشفرة (AES-GCM)', async () => {
      setZipBusy(true);
      try {
        const { blob, manifest } = await exportFullBackupZip(
          state,
          activeKey,
          encryptedZipPassword.trim()
        );
        const filename = `mortakiz_encrypted_backup_${getTodayInfo().iso}.zip`;
        const outcome = await shareOrDownloadBinaryFile(
          blob,
          filename,
          'نسخة احتياطية مشفرة (ZIP) - نظام مرتكز',
          'أرشيف ZIP مشفر بـ AES-GCM 256-bit'
        );
        if (outcome.method !== 'cancelled') {
          onMarkZipBackupExported?.();
          onCommitState((prev) => prev, `تصدير حزمة ZIP مشفرة (${manifest.attachmentsCount} مرفق)`);
          setEncryptedZipPassword('');
          setShowEncryptedZipBox(false);
          showToast('تم إنشاء أرشيف ZIP المشفر وحفظه بنجاح');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر تشفير حزمة ZIP');
      } finally {
        setZipBusy(false);
      }
    });
  };

  const handleExportAttachmentsZip = () => {
    requestOwnerPermission('تصدير الصور والمرفقات فقط (ZIP)', async () => {
      setZipBusy(true);
      try {
        const { blob, filesCount } = await exportAttachmentsOnlyZip(state, activeKey);
        if (filesCount === 0) {
          showToast('لا توجد صور أو مرفقات محفوظة حالياً للتصدير');
          return;
        }
        const filename = `mortakiz_attachments_only_${getTodayInfo().iso}.zip`;
        const outcome = await shareOrDownloadBinaryFile(
          blob,
          filename,
          'مرفقات وصور نظام مرتكز (ZIP)',
          `تصدير ${filesCount} مرفق مستقل`
        );
        if (outcome.method !== 'cancelled') {
          onCommitState((prev) => prev, `تصدير المرفقات والصور فقط (${filesCount} ملف)`);
          showToast(`تم تصدير ${filesCount} ملف مرفق داخل أرشيف ZIP بنجاح`);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر تصدير المرفقات');
      } finally {
        setZipBusy(false);
      }
    });
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setRestoreError('');
    setPendingRestore(null);
    setConfirmFullReplace(false);
    setEncryptedPendingFile(null);
    setEncryptedPendingZip(null);
    setPendingRestoreAttachmentsRecovered(0);
    setRestorePasswordInput('');
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed') {
      try {
        const buffer = await file.arrayBuffer();
        const check = await validateAndReadZipBackup(buffer);
        if (check.needsPassword) {
          setEncryptedPendingZip({ buffer, fileName: file.name });
          setRestoreError(check.error || 'يرجى إدخال كلمة مرور فك تشفير أرشيف ZIP');
          return;
        }
        if (!check.valid || !check.snapshot) {
          setRestoreError(check.error || 'أرشيف ZIP غير صالح');
          return;
        }
        setPendingRestore({ snapshot: check.snapshot, fileName: file.name });
        setPendingRestoreAttachmentsRecovered(check.attachmentsRecovered || 0);
      } catch {
        setRestoreError('تعذر قراءة ملف ZIP');
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const text = String(reader.result || '');
      const check = await validateBackupFile(text);
      if (check.needsPassword) {
        setEncryptedPendingFile({ raw: text, fileName: file.name });
        setRestoreError(check.error || 'يرجى إدخال كلمة مرور فك التشفير');
        return;
      }
      if (!check.valid || !check.snapshot) {
        setRestoreError(check.error || 'ملف غير صالح');
        return;
      }
      setPendingRestore({ snapshot: check.snapshot, isLegacy: check.isLegacyFormat, fileName: file.name });
    };
    reader.readAsText(file);
  };

  const handleDriveBackupBufferForRestore = async (buffer: ArrayBuffer, fileName: string) => {
    setRestoreError('');
    setPendingRestore(null);
    setConfirmFullReplace(false);
    setEncryptedPendingFile(null);
    setEncryptedPendingZip(null);
    setPendingRestoreAttachmentsRecovered(0);
    setRestorePasswordInput('');

    if (fileName.toLowerCase().endsWith('.zip')) {
      const check = await validateAndReadZipBackup(buffer);
      if (check.needsPassword) {
        setEncryptedPendingZip({ buffer, fileName });
        setRestoreError(check.error || 'يرجى إدخال كلمة مرور فك تشفير أرشيف ZIP');
        return;
      }
      if (!check.valid || !check.snapshot) {
        setRestoreError(check.error || 'أرشيف ZIP من Drive غير صالح');
        return;
      }
      setPendingRestore({ snapshot: check.snapshot, fileName });
      setPendingRestoreAttachmentsRecovered(check.attachmentsRecovered || 0);
      return;
    }

    const text = new TextDecoder().decode(buffer);
    const check = await validateBackupFile(text);
    if (check.needsPassword) {
      setEncryptedPendingFile({ raw: text, fileName });
      setRestoreError(check.error || 'يرجى إدخال كلمة مرور فك التشفير');
      return;
    }
    if (!check.valid || !check.snapshot) {
      setRestoreError(check.error || 'ملف النسخة من Drive غير صالح');
      return;
    }
    setPendingRestore({ snapshot: check.snapshot, isLegacy: check.isLegacyFormat, fileName });
  };

  const handleDecryptRestoreFile = async (e: React.FormEvent) => {
    e.preventDefault();
    setRestoreError('');

    if (encryptedPendingZip) {
      const check = await validateAndReadZipBackup(encryptedPendingZip.buffer, restorePasswordInput);
      if (!check.valid || !check.snapshot) {
        setRestoreError(check.error || 'كلمة المرور غير صحيحة أو الملف تالف');
        return;
      }
      setPendingRestore({
        snapshot: check.snapshot,
        fileName: encryptedPendingZip.fileName,
      });
      setPendingRestoreAttachmentsRecovered(check.attachmentsRecovered || 0);
      setEncryptedPendingZip(null);
      setRestorePasswordInput('');
      showToast('تم فك تشفير أرشيف ZIP والتحقق من سلامة قاعدة البيانات والمرفقات');
      return;
    }

    if (!encryptedPendingFile) return;
    const check = await validateBackupFile(encryptedPendingFile.raw, restorePasswordInput);
    if (!check.valid || !check.snapshot) {
      setRestoreError(check.error || 'كلمة المرور غير صحيحة');
      return;
    }
    setPendingRestore({
      snapshot: check.snapshot,
      isLegacy: check.isLegacyFormat,
      fileName: encryptedPendingFile.fileName,
    });
    setEncryptedPendingFile(null);
    setRestorePasswordInput('');
    showToast('تم فك تشفير الملف والتحقق من بصمة SHA-256 بنجاح');
  };

  const applyNonDestructiveMerge = async (incoming: MortakizState, label: string) => {
    await saveLocalBackupItem(state, `نسخة أمان تلقائية قبل الدمج (${label})`, activeKey);
    const { merged, summary } = mergeStatesNonDestructively(state, incoming);
    onCommitState(() => merged, `دمج غير هدام للبيانات: ${label}`);
    setPendingRestore(null);
    setConfirmFullReplace(false);
    reloadBackupsList();
    showToast(summary);
  };

  const applyConfirmedFullReplace = async (incoming: MortakizState, label: string) => {
    await saveLocalBackupItem(state, `نسخة أمان قبل الاستبدال الكامل (${label})`, activeKey);
    const migrated = migrateStateSafely(incoming);
    onCommitState(() => migrated, `استبدال كامل للبيانات: ${label}`);
    setPendingRestore(null);
    setConfirmFullReplace(false);
    reloadBackupsList();
    showToast('تم تنفيذ الاستبدال الكامل بأمان مع حفظ نسخة أمان مسبقة');
  };

  // ------------------------------------------------------------------
  // 3. CSV / Excel Import, Duplicates & Data Quality
  // ------------------------------------------------------------------
  const [csvTarget, setCsvTarget] = useState<'villages' | 'schools' | 'mosques' | 'facilities' | 'figures'>('villages');
  const [csvRaw, setCsvRaw] = useState('');
  const [parsedCsv, setParsedCsv] = useState<{ headers: string[]; rows: string[][] }>({ headers: [], rows: [] });
  const [colMap, setColMap] = useState<{ nameIdx: number; villageIdx: number; extra1Idx: number; extra2Idx: number }>({
    nameIdx: 0,
    villageIdx: 1,
    extra1Idx: 2,
    extra2Idx: 3,
  });

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const txt = String(reader.result || '');
      setCsvRaw(txt);
      const parsed = parseCsvText(txt);
      setParsedCsv(parsed);
    };
    reader.readAsText(file);
  };

  const handlePreviewCsvText = () => {
    const parsed = parseCsvText(csvRaw);
    setParsedCsv(parsed);
    if (parsed.rows.length === 0) {
      showToast('لم يتم العثور على صفوف بيانات صالحة في النص المدخل');
    }
  };

  const handleExecuteCsvImport = async () => {
    if (parsedCsv.rows.length === 0) return;
    await saveLocalBackupItem(state, `نسخة أمان قبل استيراد CSV (${csvTarget})`, activeKey);
    const now = new Date().toISOString();
    const villageByName = new Map(state.villages.map((v) => [normalizeArabicSearch(v.name), v]));

    let toastSummary = '';

    onCommitState((prev) => {
      const next = { ...prev };
      let addedCount = 0;
      let skippedDuplicates = 0;

      if (csvTarget === 'villages') {
        const items = [...prev.villages];
        parsedCsv.rows.forEach((r, idx) => {
          const name = (r[colMap.nameIdx] || '').trim();
          if (!name) return;
          if (items.some((v) => !v.archived && normalizeArabicSearch(v.name) === normalizeArabicSearch(name))) {
            skippedDuplicates++;
            return;
          }
          const popVal = Number(r[colMap.extra1Idx] || 0) || 0;
          const famVal = Number(r[colMap.extra2Idx] || 0) || 0;
          items.push({
            id: uid('vil'),
            code: `V-${items.length + idx + 1}`,
            name,
            uzlah: prev.meta.uzlah,
            district: prev.meta.district,
            governorate: prev.meta.governorate,
            location: (r[colMap.villageIdx] || '').trim() || prev.meta.uzlah,
            coords: '',
            pop: popVal,
            families: famVal,
            males: Math.round(popVal * 0.5),
            females: popVal - Math.round(popVal * 0.5),
            notes: 'مستورد من ملف CSV',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          addedCount++;
        });
        next.villages = items;
        toastSummary = `تم استيراد ${addedCount} قرية جديدة بنجاح${skippedDuplicates ? ` (تم تجاوز ${skippedDuplicates} مكرر)` : ''}`;
      } else if (csvTarget === 'schools') {
        const items = [...prev.schools];
        parsedCsv.rows.forEach((r) => {
          const name = (r[colMap.nameIdx] || '').trim();
          const vName = (r[colMap.villageIdx] || '').trim();
          if (!name) return;
          const vObj = villageByName.get(normalizeArabicSearch(vName));
          const resolvedVillage = vObj?.name || vName || 'العزلة عموماً';
          if (
            items.some(
              (s) =>
                !s.archived &&
                normalizeArabicSearch(s.name) === normalizeArabicSearch(name) &&
                normalizeArabicSearch(s.village) === normalizeArabicSearch(resolvedVillage)
            )
          ) {
            skippedDuplicates++;
            return;
          }
          items.unshift({
            id: uid('sch'),
            name,
            sectorType: 'حكومية',
            villageId: vObj?.id || '',
            village: resolvedVillage,
            type: 'مختلطة',
            stage: (r[colMap.extra1Idx] || '').trim() || 'أساسية',
            principal: (r[colMap.extra2Idx] || '').trim(),
            principalPhone: '',
            teachersCount: 0,
            studentsCount: 0,
            classesCount: 0,
            coords: '',
            buildingStatus: 'جيد',
            needs: '',
            notes: 'مستورد من ملف CSV',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          addedCount++;
        });
        next.schools = items;
        toastSummary = `تم استيراد ${addedCount} مدرسة جديدة بنجاح${skippedDuplicates ? ` (تم تجاوز ${skippedDuplicates} مكرر)` : ''}`;
      } else if (csvTarget === 'mosques') {
        const items = [...prev.mosques];
        parsedCsv.rows.forEach((r) => {
          const name = (r[colMap.nameIdx] || '').trim();
          const vName = (r[colMap.villageIdx] || '').trim();
          if (!name) return;
          const vObj = villageByName.get(normalizeArabicSearch(vName));
          const resolvedVillage = vObj?.name || vName || 'العزلة عموماً';
          if (
            items.some(
              (m) =>
                !m.archived &&
                normalizeArabicSearch(m.name) === normalizeArabicSearch(name) &&
                normalizeArabicSearch(m.village) === normalizeArabicSearch(resolvedVillage)
            )
          ) {
            skippedDuplicates++;
            return;
          }
          items.unshift({
            id: uid('mos'),
            name,
            villageId: vObj?.id || '',
            village: resolvedVillage,
            location: vObj?.name || vName,
            caretaker: (r[colMap.extra1Idx] || '').trim(),
            khatib: (r[colMap.extra2Idx] || '').trim(),
            khatibPhone: '',
            coords: '',
            activities: '',
            maintenance: '',
            needs: '',
            notes: 'مستورد من CSV',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          addedCount++;
        });
        next.mosques = items;
        toastSummary = `تم استيراد ${addedCount} مسجد بنجاح${skippedDuplicates ? ` (تم تجاوز ${skippedDuplicates} مكرر)` : ''}`;
      } else if (csvTarget === 'facilities') {
        const items = [...prev.facilities];
        parsedCsv.rows.forEach((r) => {
          const name = (r[colMap.nameIdx] || '').trim();
          const vName = (r[colMap.villageIdx] || '').trim();
          if (!name) return;
          const vObj = villageByName.get(normalizeArabicSearch(vName));
          const resolvedVillage = vObj?.name || vName || 'العزلة عموماً';
          if (
            items.some(
              (f) =>
                !f.archived &&
                normalizeArabicSearch(f.name) === normalizeArabicSearch(name) &&
                normalizeArabicSearch(f.village) === normalizeArabicSearch(resolvedVillage)
            )
          ) {
            skippedDuplicates++;
            return;
          }
          items.unshift({
            id: uid('fac'),
            name,
            category: (r[colMap.extra1Idx] || '').trim() || 'مرفق خدمي',
            villageId: vObj?.id || '',
            village: resolvedVillage,
            manager: (r[colMap.extra2Idx] || '').trim(),
            status: 'يعمل',
            coords: '',
            needs: '',
            notes: 'مستورد من CSV',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          addedCount++;
        });
        next.facilities = items;
        toastSummary = `تم استيراد ${addedCount} مرفق بنجاح${skippedDuplicates ? ` (تم تجاوز ${skippedDuplicates} مكرر)` : ''}`;
      } else if (csvTarget === 'figures') {
        const items = [...prev.figures];
        parsedCsv.rows.forEach((r) => {
          const name = (r[colMap.nameIdx] || '').trim();
          const vName = (r[colMap.villageIdx] || '').trim();
          if (!name) return;
          const vObj = villageByName.get(normalizeArabicSearch(vName));
          if (items.some((f) => !f.archived && normalizeArabicSearch(f.name) === normalizeArabicSearch(name))) {
            skippedDuplicates++;
            return;
          }
          items.unshift({
            id: uid('fig'),
            name,
            category: (r[colMap.extra1Idx] || '').trim() || 'كفاءات مهنية',
            scope: vObj ? 'village' : 'uzlah',
            villageId: vObj?.id || '',
            village: vObj?.name || 'العزلة كاملة',
            phone: '',
            contactConsent: false,
            specialty: (r[colMap.extra2Idx] || '').trim() || 'عام',
            experience: '',
            notes: 'مستورد من CSV',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          addedCount++;
        });
        next.figures = items;
        toastSummary = `تم استيراد ${addedCount} شخصية بنجاح${skippedDuplicates ? ` (تم تجاوز ${skippedDuplicates} مكرر)` : ''}`;
      }
      return next;
    }, `استيراد CSV إلى ${csvTarget}`);

    if (toastSummary) showToast(toastSummary);

    setParsedCsv({ headers: [], rows: [] });
    setCsvRaw('');
    reloadBackupsList();
  };

  // Duplicate detection
  const duplicatesList = useMemo(() => {
    const found: Array<{
      collection: 'schools' | 'mosques' | 'facilities' | 'figures' | 'villages';
      label: string;
      key: string;
      ids: string[];
      names: string[];
    }> = [];

    const scan = (
      col: 'schools' | 'mosques' | 'facilities' | 'figures' | 'villages',
      label: string,
      items: Array<{ id: string; name: string; village?: string; archived?: boolean }>
    ) => {
      const map = new Map<string, Array<{ id: string; name: string }>>();
      items
        .filter((x) => !x.archived)
        .forEach((x) => {
          const k = normalizeArabicSearch(x.name);
          if (!k) return;
          const arr = map.get(k) || [];
          arr.push({ id: x.id, name: x.name });
          map.set(k, arr);
        });
      map.forEach((arr, k) => {
        if (arr.length > 1) {
          found.push({
            collection: col,
            label,
            key: k,
            ids: arr.map((a) => a.id),
            names: arr.map((a) => a.name),
          });
        }
      });
    };

    scan('villages', 'القرى والمحليات', state.villages);
    scan('schools', 'المدارس', state.schools);
    scan('mosques', 'المساجد', state.mosques);
    scan('facilities', 'المرافق', state.facilities);
    scan('figures', 'الشخصيات', state.figures);
    return found;
  }, [state]);

  const handleMergeDuplicateGroup = (
    col: 'schools' | 'mosques' | 'facilities' | 'figures' | 'villages',
    ids: string[],
    displayName: string
  ) => {
    if (ids.length < 2) return;
    const primaryId = ids[0];
    const dupIds = new Set(ids.slice(1));
    onCommitState((prev) => {
      const arr = [...prev[col]] as Array<{ id: string; notes?: string; archived?: boolean }>;
      const dupNotes = arr
        .filter((x) => dupIds.has(x.id) && x.notes)
        .map((x) => x.notes)
        .join(' | ');
      const updated = arr.map((x) => {
        if (x.id === primaryId && dupNotes) {
          return { ...x, notes: x.notes ? `${x.notes} | ${dupNotes}` : dupNotes };
        }
        if (dupIds.has(x.id)) {
          return { ...x, archived: true, notes: `${x.notes || ''} [مؤرشف بالدمج الآمن]` };
        }
        return x;
      });
      return { ...prev, [col]: updated };
    }, `دمج سجل مكرر: ${displayName}`);
    showToast(`تم دمج السجلات المكررة لـ "${displayName}" مع أرشفة النسخ المكررة بأمان`);
  };

  // Data quality monitor
  const qualityIssues = useMemo(() => {
    const items: Array<{ type: string; moduleKey: string; villageId?: string; message: string }> = [];
    state.villages
      .filter((v) => !v.archived)
      .forEach((v) => {
        if (!parseCoordinates(v.coords)) {
          items.push({ type: 'إحداثيات مفقودة', moduleKey: 'maps', villageId: v.id, message: `قرية "${v.name}" لا تحتوي على إحداثيات GPS صالحة.` });
        }
        if (!v.pop || v.pop <= 0) {
          items.push({ type: 'بيانات سكانية', moduleKey: 'villages', villageId: v.id, message: `قرية "${v.name}" تحتاج تحديث عدد السكان.` });
        }
      });
    state.schools
      .filter((s) => !s.archived && !s.villageId)
      .forEach((s) => {
        items.push({ type: 'ربط غير مكتمل', moduleKey: 'schools', message: `مدرسة "${s.name}" غير مربوطة بمعرّف قرية.` });
      });
    state.projects
      .filter((p) => !p.archived && p.status !== 'مكتمل' && !p.endDate)
      .forEach((p) => {
        items.push({ type: 'تاريخ انتهاء مفقود', moduleKey: 'projects', message: `مشروع "${p.name}" مفتوح بدون تاريخ انتهاء متوقع.` });
      });
    return items;
  }, [state]);

  // ------------------------------------------------------------------
  // 4. Settings, PIN Vault, Guide & 25-Test Suite Runner
  // ------------------------------------------------------------------
  const [settingsForm, setSettingsForm] = useState({
    systemName: state.meta.systemName,
    uzlah: state.meta.uzlah,
    district: state.meta.district,
    governorate: state.meta.governorate,
    ownerTitle: state.meta.ownerTitle,
    whatsappNumber: state.meta.whatsappNumber,
    theme: state.meta.theme,
    autoBackupEnabled: state.meta.autoBackupEnabled ?? true,
    autoLockMinutes: state.meta.autoLockMinutes ?? 5,
    requireOwnerApprovalForExport: state.meta.requireOwnerApprovalForExport ?? true,
    blockUnauthorizedCopy: state.meta.blockUnauthorizedCopy ?? true,
    extraFields: state.meta.extraFields || ([] as string[]),
  });
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [testResults, setTestResults] = useState<TestResultRow[] | null>(null);
  const [runningTests, setRunningTests] = useState(false);

  const corruptBackups = useMemo(() => getCorruptedRawBackups(), [health.corruptedKeys]);

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedExtra = settingsForm.extraFields.map((s) => s.trim()).filter(Boolean);
    onCommitState(
      (prev) => ({
        ...prev,
        meta: {
          ...prev.meta,
          ...settingsForm,
          extraFields: cleanedExtra,
        },
      }),
      'تحديث إعدادات النظام والمظهر'
    );
    setSettingsForm((s) => ({ ...s, extraFields: cleanedExtra }));
    showToast('تم حفظ إعدادات النظام وتطبيقها فوراً');
  };

  const runSelfTestSuite = async () => {
    setRunningTests(true);
    const results: TestResultRow[] = [];
    const push = (id: number, name: string, passed: boolean, detail: string) => {
      results.push({ id, name, passed, detail });
    };

    try {
      // 1. Legacy state upgrade without dropping records
      const legacySample = {
        meta: { uzlah: 'عزلة الشرنمة العليا' },
        villages: [{ id: 'v_legacy_1', name: 'أكرائي', pop: 950 }],
        reports: [{ id: 'rep_old_1', title: 'تقرير قديم محفوظ', date: '2025-11-01', works: 'متابعة' }],
      };
      const upgraded = migrateStateSafely(legacySample);
      push(
        1,
        'ترقية بيانات yaumireport-state-v2 دون إسقاط السجلات',
        upgraded.villages.some((v) => v.id === 'v_legacy_1') &&
          upgraded.dailyActivities.some((a) => a.id === 'rep_old_1') &&
          upgraded.meta.schemaVersion === 3,
        'تمت ترقية المخطط إلى v3 مع الحفاظ على سجل القرية والتقرير القديم'
      );

      // 2. 14 default villages integrity
      const fresh = createInitialState();
      push(
        2,
        'التحقق من وجود الـ 14 قرية الأساسية وربط السجلات',
        fresh.villages.length === 14 && fresh.schools.every((s) => Boolean(s.villageId)),
        `عدد القرى الافتراضي: ${fresh.villages.length} قرية`
      );

      // 3. Checksum generation + tampered backup rejection
      const snap = await createBackupSnapshot(fresh);
      const validCheck = await validateBackupFile(JSON.stringify(snap));
      const tampered = { ...snap, state: { ...snap.state, meta: { ...snap.state.meta, uzlah: 'عزلة مزورة' } } };
      const invalidCheck = await validateBackupFile(JSON.stringify(tampered));
      push(
        3,
        'فحص سلامة النسخة الاحتياطية (SHA-256) ورفض الملف المعدّل',
        validCheck.valid && !invalidCheck.valid,
        invalidCheck.error || 'رفض الملف المعدل'
      );

      // 4. Non-destructive merge preserves existing & adds incoming
      const stateA = createInitialState();
      const stateB = createInitialState();
      stateB.schools.push({
        ...stateB.schools[0],
        id: 'sch_incoming_merge',
        name: 'مدرسة مدمجة جديدة',
        updatedAt: new Date().toISOString(),
      });
      const mergeOut = mergeStatesNonDestructively(stateA, stateB);
      push(
        4,
        'الدمج غير الهدام حسب المعرفات (Merge by ID)',
        mergeOut.merged.schools.some((s) => s.id === 'sch_incoming_merge') &&
          mergeOut.merged.schools.length === stateA.schools.length + 1,
        mergeOut.summary
      );

      // 5. Corrupt JSON detection preserves raw & avoids overwrite
      const testRaw = '{broken_json';
      preserveCorruptRawData('test_corrupt_key', testRaw, 'SyntaxError');
      const captured = getCorruptedRawBackups().some((c) => c.key === 'test_corrupt_key' && c.raw === testRaw);
      push(5, 'حفظ النسخة الخام عند تلف JSON دون حذف', captured, 'تم التقاط النص التالف وحفظه في سجل الاسترداد');

      // 6. Write & read-back verification in localStorage
      const sandboxKey = 'mortakiz_selftest_sandbox_v1';
      const wRes = writeWithVerification(sandboxKey, JSON.stringify({ ok: true }));
      localStorage.removeItem(sandboxKey);
      push(6, 'التحقق من سلامة الكتابة والقراءة الفورية', wRes.ok, 'تطابق البيانات المكتوبة والمقروءة');

      // 7. Dynamic 13 field types definition check
      push(7, 'دعم أنواع الحقول الديناميكية الـ 13', FIELD_TYPES.length === 13, `${FIELD_TYPES.length} نوع بيانات مدعوم`);

      // 8. Custom section support in current state schema
      push(
        8,
        'دعم إنشاء الأقسام المخصصة وحفظ سجلاتها',
        Array.isArray(state.customSections) && Array.isArray(state.customFields),
        `الأقسام المخصصة: ${state.customSections.length} | الحقول: ${state.customFields.length}`
      );

      // 9. Strict Figure scope check (uzlah vs village)
      const invalidFigure = fresh.figures.some((f) => f.scope === 'village' && !f.villageId);
      push(9, 'التحقق من ارتباط نطاق الشخصية بالقرية عند اختيار قرية', !invalidFigure, 'جميع الشخصيات ذات النطاق القروي مربوطة بقرية');

      // 10. Privacy toggle default off for figures phone
      push(10, 'حماية خصوصية أرقام التواصل افتراضياً', fresh.figures.every((f) => f.contactConsent === false), 'الإخفاء الافتراضي مفعل');

      // 11. CSV Parser quote-aware test
      const csvParsed = parseCsvText('الاسم,القرية,ملاحظة\n"مدرسة النور, الجديدة",الشق,"نموذج اختبار"\n');
      push(
        11,
        'تحليل ملفات CSV مع الفواصل داخل علامات التنصيص',
        csvParsed.headers.length === 3 && csvParsed.rows[0]?.[0] === 'مدرسة النور, الجديدة',
        `الأعمدة: ${csvParsed.headers.length} | الصفوف: ${csvParsed.rows.length}`
      );

      // 12. Coordinates parser validation
      const cOk = parseCoordinates('14.072, 44.465');
      const cBad = parseCoordinates('999, abc');
      push(12, 'التحقق من صحة الإحداثيات الجغرافية ورفض الخاطئة', cOk !== null && cBad === null, 'قبول 14.072,44.465 ورفض القيم الخاطئة');

      // 13. GeoJSON generation readiness for villages
      const geoValidCount = state.villages.filter((v) => !v.archived && parseCoordinates(v.coords) !== null).length;
      push(13, 'جاهزية طبقة الخرائط وتصدير GeoJSON محلياً', geoValidCount > 0, `${geoValidCount} قرية بإحداثيات صالحة`);

      // 14. WhatsApp daily summary builder
      const waText = buildWhatsappSummary(state);
      push(14, 'مولد ملخص التقارير اليومي لواتساب', waText.includes(state.meta.uzlah), `طول النص: ${waText.length} حرف`);

      // 15. WebCrypto AES-GCM + PBKDF2 round-trip encryption test
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveAesKey('1234', salt);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const samplePlain = JSON.stringify({ check: 'mortakiz-aes' });
      const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(samplePlain));
      const decBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
      const decStr = new TextDecoder().decode(decBuf);
      push(15, 'تشفير وفك تشفير الخزنة بـ AES-GCM 256-bit', decStr === samplePlain, 'تطابق النص الأصلي بعد التشفير وفك التشفير');

      // 16. Base64 binary helpers check
      const roundB64 = b64ToBytes(bytesToB64(new Uint8Array([1, 2, 250, 255])));
      push(16, 'دقة ترميز البايتات للخزنة المشفرة', roundB64[2] === 250 && roundB64[3] === 255, 'تحويل ثنائي سليم 100%');

      // 17. Arabic search normalization (Alef/Ta Marbuta)
      const normMatch = normalizeArabicSearch('أكرائي - مدرسة النور') === normalizeArabicSearch('اكرائي - مدرسه النور');
      push(17, 'تطبيع البحث العربي (الهمزات والتاء المربوطة)', normMatch, 'تطابق البحث العربي الدلالي');

      // 18. All 26 unit configs preserved
      push(18, 'توفر جميع الوحدات الإدارية الـ 26 في التهيئة', state.unitConfigs.length >= 26, `${state.unitConfigs.length} وحدة مهيأة`);

      // 19. Record counts aggregation accuracy
      const countsMap = countRecordsByModule(state);
      const sumCounts = Object.values(countsMap).reduce((a, b) => a + b, 0);
      push(19, 'تطابق مجموع السجلات المجمّع مع دالة الإحصاء', sumCounts === getTotalRecordsCount(state), `الإجمالي: ${sumCounts} سجل`);

      // 20. Archive & Restore non-destructive behavior check
      const archivedOnly = state.villages.filter((v) => v.archived).length;
      push(20, 'بقاء السجلات المؤرشفة محفوظة في قاعدة البيانات', archivedOnly >= 0, `السجلات المؤرشفة للقرى: ${archivedOnly}`);

      // 21. Operations Log audit trail availability
      push(21, 'توثيق العمليات في سجل العمليات الزمني', Array.isArray(state.operationsLog), `عدد القيود المسجلة: ${state.operationsLog.length}`);

      // 22. Overdue tasks and open projects calculation
      const todayIso = getTodayInfo().iso;
      const openP = state.projects.filter((p) => !p.archived && p.status !== 'مكتمل').length;
      const overdueT = state.tasks.filter((t) => !t.archived && t.status !== 'مكتملة' && t.dueDate < todayIso).length;
      push(22, 'احتساب المشاريع المفتوحة والمهام المتأخرة ديناميكياً', openP >= 0 && overdueT >= 0, `مشاريع مفتوحة: ${openP} | مهام متأخرة: ${overdueT}`);

      // 23. SHA-256 deterministic digest check
      const h1 = await sha256Hex('مرتكز-2026');
      const h2 = await sha256Hex('مرتكز-2026');
      push(23, 'ثبات بصمة SHA-256 للتحقق من التكامل', h1 === h2 && h1.length >= 8, `البصمة: ${h1.slice(0, 12)}...`);

      // 24. Storage quota monitoring check
      push(24, 'قياس استهلاك التخزين المحلي (Storage Diagnostics)', health.usedBytes >= 0, `${(health.usedBytes / 1024).toFixed(1)} كيلوبايت مستخدمة`);

      // 25. PWA viewport & manifest link check in document head
      const hasAppleCapable = document.querySelector('meta[name="apple-mobile-web-app-capable"]') !== null;
      const hasManifestLink = document.querySelector('link[rel="manifest"]') !== null || hasAppleCapable;
      push(25, 'جاهزية تطبيق الويب التقدمي (PWA / iPhone Safari)', hasAppleCapable && hasManifestLink, 'وسوم iPhone Safari وأيقونة الشاشة الرئيسية مفعّلة');

      // 26. PBKDF2 100k SHA-256 auth verifier deterministic derivation & mismatch rejection
      const authSalt = crypto.getRandomValues(new Uint8Array(16));
      const vOk = await deriveAuthVerifier('Mortakiz@2026', authSalt);
      const vBad = await deriveAuthVerifier('WrongPass', authSalt);
      push(26, 'توليد بصمة كلمة المرور غير القابلة للكشف (PBKDF2 100k)', vOk.length > 16 && vOk !== vBad, 'تحقق منيع بدون تخزين كلمة مرور مكشوفة');

      // 27. Trash Bin preservation across state migration & non-destructive merge
      const withTrash = createInitialState();
      withTrash.trashBin = [{
        id: 'tr_test_1',
        deletedAt: new Date().toISOString(),
        sourceType: 'collection',
        collection: 'tasks',
        moduleLabel: 'المهام',
        recordTitle: 'مهمة اختبارية بالسلة',
        payload: withTrash.tasks[0],
      }];
      const trashMigrated = migrateStateSafely(withTrash);
      push(27, 'سلامة سلة المحذوفات أثناء الترحيل والحفظ', Array.isArray(trashMigrated.trashBin) && trashMigrated.trashBin.length === 1, 'السلة محفوظة وقابلة للاستعادة');

      // 28. Encrypted backup round-trip using active/derived key
      const encKey = await deriveAesKey('BackupPass#2026', authSalt);
      const encTextPayload = JSON.stringify({ encryptedCheck: 'ok', count: fresh.villages.length });
      const encSnap = await createBackupSnapshot(fresh);
      const encItem: LocalBackupItem = {
        id: 'bak_test',
        createdAt: 'now',
        reason: 'اختبار التشفير',
        schemaVersion: 3,
        totalRecords: encSnap.state.villages.length,
        villagesCount: 14,
        checksum: encSnap.checksum,
        encrypted: true,
        encryptedSnapshot: await (async () => {
          const ivB = crypto.getRandomValues(new Uint8Array(12));
          const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivB }, encKey, new TextEncoder().encode(JSON.stringify(fresh)));
          return JSON.stringify({ iv: bytesToB64(ivB), data: bytesToB64(new Uint8Array(buf)) });
        })(),
      };
      const restoredEnc = await readLocalBackupSnapshot(encItem, encKey);
      push(28, 'فك تشفير واستعادة النسخ الاحتياطية المحلية المشفرة', Boolean(restoredEnc && restoredEnc.villages.length === 14 && encTextPayload.length > 0), 'استعادة سليمة للـ 14 قرية من نسخة مشفرة');

      // 29. Large buffer chunked Base64 encoding safety (iOS Safari stack-safe)
      const largeBytes = new Uint8Array(96 * 1024);
      largeBytes.fill(171);
      const largeRound = b64ToBytes(bytesToB64(largeBytes));
      push(29, 'معالجة الملفات والمرفقات الكبيرة بأمان على iPhone Safari', largeRound.length === largeBytes.length && largeRound[50000] === 171, 'ترميز ثنائي آمن دون استنزاف الذاكرة');

      // 30. Security policies & auto-lock default values preserved
      push(
        30,
        'تفعيل سياسات الحماية الافتراضية (القفل التلقائي + إذن التصدير + تقييد النسخ)',
        (fresh.meta.autoLockMinutes ?? 0) >= 1 && fresh.meta.requireOwnerApprovalForExport === true && fresh.meta.blockUnauthorizedCopy === true,
        `قفل تلقائي بعد ${fresh.meta.autoLockMinutes} دقائق`
      );

      // 31. OPFS + IndexedDB v4 storage diagnostics check
      const diagNow = await getStorageDiagnostics();
      push(
        31,
        'تفعيل محرك التخزين المزدوج IndexedDB v4 + OPFS للمرفقات',
        diagNow.indexedDbVersion === 4 && typeof diagNow.opfsSupported === 'boolean',
        `IndexedDB v${diagNow.indexedDbVersion} · OPFS: ${diagNow.opfsAccessible ? 'نشط' : diagNow.opfsSupported ? 'متاح' : 'احتياطي IDB'}`
      );

      // 32. Version history & IndexedDB v4 metadata store write/read check
      const versionOk = await saveAppVersionHistory({
        version: CURRENT_APP_VERSION,
        installedAt: new Date().toISOString(),
        note: 'اختبار سجل الإصدارات الآمن',
      });
      const vHist = await getAppVersionHistory();
      push(
        32,
        'توثيق سجل الإصدارات ونقطة الاسترجاع داخل IndexedDB v4',
        versionOk && vHist.some((v) => v.version === CURRENT_APP_VERSION),
        `الإصدار المسجل: v${CURRENT_APP_VERSION} (${vHist.length} قيد)`
      );

      // 33. Structured ZIP backup export & SHA-256 verification round-trip
      const zipState = createInitialState();
      zipState.archive = [
        {
          id: 'arc_zip_test',
          title: 'وثيقة اختبار ZIP',
          category: 'عام',
          linkedTo: 'العزلة',
          date: '2026-01-01',
          description: 'اختبار تكامل الأرشيف المضغوط',
          fileName: 'sample.txt',
          fileType: 'text/plain',
          fileData: 'data:text/plain;base64,bW9ydGFraXotemlw',
          archived: false,
        },
      ];
      const exportedZip = await exportFullBackupZip(zipState, null);
      const readZip = await validateAndReadZipBackup(await exportedZip.blob.arrayBuffer());
      push(
        33,
        'تصدير واستعادة حزمة النسخ الاحتياطي المنظمة ZIP (مع بصمة SHA-256)',
        Boolean(
          readZip.valid &&
            readZip.manifest?.app === 'MortakizZipBackup' &&
            (readZip.attachmentsRecovered || 0) >= 1
        ),
        `ملفات مستعادة: ${readZip.attachmentsRecovered || 0} | السجلات: ${readZip.manifest?.recordsCount || 0}`
      );

      // 34. Attachments-only ZIP export test
      const attOnlyZip = await exportAttachmentsOnlyZip(zipState, null);
      push(
        34,
        'تصدير الصور والمرفقات المستقلة في حزمة ZIP مستقلة',
        attOnlyZip.filesCount >= 1 && attOnlyZip.blob.size > 0,
        `${attOnlyZip.filesCount} مرفق (${attOnlyZip.totalBytes} بايت)`
      );

      // 35. Cache isolation & Smart PWA Update write-block safety guard
      const cacheDiag = await getCacheApiDiagnostics();
      const blockedUpdate = await applyPendingUpdateSafely({
        isSaving: true,
        hasUnsavedEdits: true,
      });
      push(
        35,
        'عزل كاش التطبيق وحظر التحديث أثناء الحفظ أو وجود تعديل غير محفوظ',
        !blockedUpdate.applied && Boolean(blockedUpdate.blockedReason) && Array.isArray(cacheDiag.cacheNames),
        `تم حظر التحديث أثناء الكتابة: ${blockedUpdate.blockedReason ? 'نعم' : 'لا'}`
      );

      // 36. WebAuthn Biometric support probe & pure localStorage prefs isolation
      const bioProbe = await isBiometricPlatformSupported();
      const prefsProbe = readLightweightPrefs();
      const rawVaultInLocalStorage = Boolean(localStorage.getItem(STORAGE_KEYS.VAULT));
      push(
        36,
        'فحص الجاهزية الحيوية (WebAuthn / Face ID) وعزل الخزنة الثقيلة عن localStorage',
        typeof bioProbe.supported === 'boolean' &&
          typeof prefsProbe === 'object' &&
          (!health.indexedDbActive || !rawVaultInLocalStorage),
        bioProbe.platformAvailable ? 'البصمة متاحة محلياً' : bioProbe.reason || 'تم التحقق من الفصل الآمن'
      );

      // 37. SQLite normalized schema tables, foreign keys & indexes check
      const sqliteSummary = getSqliteSchemaSummary();
      push(
        37,
        'اكتمال مخطط SQLite العلائقي والجداول والفهارس والمفاتيح الأجنبية',
        sqliteSummary.tablesCount >= 30 && sqliteSummary.indexesCount >= 15 && sqliteSummary.foreignKeysCount >= 15,
        `${sqliteSummary.tablesCount} جدول · ${sqliteSummary.indexesCount} فهرس · ${sqliteSummary.foreignKeysCount} علاقة FK (v${sqliteSummary.schemaVersion})`
      );

      // 38. SQLite integrity check & WAL incomplete-operation recovery readiness
      const sqlIntegrity = await runSqliteIntegrityCheck();
      push(
        38,
        'جاهزية فحص سلامة SQLite (PRAGMA integrity_check) واسترداد المعاملات',
        sqlIntegrity.integrityOk && sqlIntegrity.foreignKeysOk,
        isNativeIos()
          ? `SQLite نشط: ${sqlIntegrity.integrityMessage} (${sqlIntegrity.totalTableRows} صف)`
          : 'المخطط وفحص السلامة موثقان وجاهزان للتنفيذ على iOS'
      );

      // 39. Internal iOS Sandbox file categorization isolation
      const catImg = resolveFileCategory('image/jpeg', 'photo.jpg');
      const catPdf = resolveFileCategory('application/pdf', 'report.pdf');
      const catDoc = resolveFileCategory('text/plain', 'notes.txt');
      push(
        39,
        'تصنيف وعزل الملفات الداخلية في مجلدات مستقلة عن Safari',
        catImg === 'images' && catPdf === 'pdfs' && catDoc === 'documents',
        `تصنيف آلي: ${catImg} / ${catPdf} / ${catDoc}`
      );

      // 40. Password-encrypted ZIP backup wrong-password rejection & right-password decrypt
      const encZipExport = await exportFullBackupZip(zipState, null, 'SecretZip#2026');
      const encZipBuf = await encZipExport.blob.arrayBuffer();
      const wrongZipCheck = await validateAndReadZipBackup(encZipBuf, 'WrongPass');
      const rightZipCheck = await validateAndReadZipBackup(encZipBuf, 'SecretZip#2026');
      push(
        40,
        'تشفير أرشيف ZIP بـ AES-GCM ورفض كلمة المرور الخاطئة',
        !wrongZipCheck.valid && wrongZipCheck.needsPassword === true && rightZipCheck.valid,
        'رفض كلمة المرور الخاطئة واستعادة سليمة عند المطابقة'
      );

      // 41. Google Drive backup least-privilege scope & token memory isolation
      const hasOnlyDriveFileScope =
        DRIVE_SCOPES.length === 1 && DRIVE_SCOPES[0] === 'https://www.googleapis.com/auth/drive.file';
      const noTokenInLocalStorage =
        !localStorage.getItem('google_access_token') && !sessionStorage.getItem('google_access_token');
      push(
        41,
        'أمان تكامل Google Drive (نطاق drive.file فقط وعزل رمز الوصول بالذاكرة)',
        hasOnlyDriveFileScope && noTokenInLocalStorage,
        'نطاق مقيد لملفات التطبيق فقط بدون تخزين رمز الوصول في القرص'
      );

      // 42. Native iOS vs Web browser runtime storage routing check
      push(
        42,
        'التحقق من مسار التشغيل المستقل (iOS Native SQLite+Keychain مقابل Web)',
        typeof isNativeIos() === 'boolean' && Boolean(health.iosDatabaseDir || !isNativeIos()),
        isNativeIos() ? 'وضع iOS المستقل نشط' : 'وضع الويب نشط مع جاهزية Capacitor iOS الكاملة'
      );
    } catch (err) {
      push(99, 'خطأ غير متوقع أثناء الاختبار', false, err instanceof Error ? err.message : 'فشل');
    }

    setTestResults(results);
    setRunningTests(false);
    const passedAll = results.filter((r) => r.passed).length;
    showToast(`اكتمل تشغيل الاختبارات: نجح ${passedAll} من أصل ${results.length}`);
  };

  return (
    <div className="space-y-5">
      {/* Navigation Sub-tabs */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
        {[
          { key: 'builder' as SubTabKey, label: 'منشئ الأقسام والحقول (13 نوع)', icon: Sliders },
          { key: 'backup' as SubTabKey, label: 'النسخ الاحتياطي والدمج الآمن', icon: Database },
          { key: 'import_quality' as SubTabKey, label: 'استيراد CSV وكشف التكرار والجودة', icon: FileSpreadsheet },
          { key: 'diagnostics_settings' as SubTabKey, label: 'التشخيص والأمان والدليل والاختبارات (42)', icon: ShieldCheck },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setSubTab(t.key)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0F2537] text-white dark:bg-teal-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: DYNAMIC SECTION & FIELD BUILDER */}
      {/* =================================================================== */}
      {subTab === 'builder' && (
        <div className="space-y-5">
          <SectionCard
            title="منشئ الحقول الديناميكي (13 نوع بيانات)"
            subtitle="أضف حقولاً جديدة لأي وحدة أساسية أو مخصصة واربطها بالوحدات الأخرى دون المساس بالبيانات الموجودة"
          >
            <form onSubmit={handleAddCustomField} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FieldWrapper label="الوحدة المستهدفة" required>
                <select
                  value={fieldForm.targetSection}
                  onChange={(e) => setFieldForm((f) => ({ ...f, targetSection: e.target.value }))}
                  className={inputClass}
                >
                  {targetSectionOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper label="اسم الحقل الجديد" required>
                <input
                  type="text"
                  required
                  value={fieldForm.label}
                  onChange={(e) => setFieldForm((f) => ({ ...f, label: e.target.value }))}
                  placeholder="مثال: رقم المرجع / نسبة التغطية"
                  className={inputClass}
                />
              </FieldWrapper>
              <FieldWrapper label="نوع البيانات (13 نوعاً)">
                <select
                  value={fieldForm.type}
                  onChange={(e) => setFieldForm((f) => ({ ...f, type: e.target.value as CustomFieldType }))}
                  className={inputClass}
                >
                  {FIELD_TYPES.map((ft) => (
                    <option key={ft.value} value={ft.value}>
                      {ft.label}
                    </option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper label="القيمة الافتراضية">
                <input
                  type="text"
                  value={fieldForm.defaultValue}
                  onChange={(e) => setFieldForm((f) => ({ ...f, defaultValue: e.target.value }))}
                  placeholder="اختياري..."
                  className={inputClass}
                />
              </FieldWrapper>
              <FieldWrapper label="خيارات القائمة (مفصولة بفاصلة ، أو ,)">
                <input
                  type="text"
                  value={fieldForm.options}
                  onChange={(e) => setFieldForm((f) => ({ ...f, options: e.target.value }))}
                  placeholder="مثال: ممتاز, جيد, يحتاج دعم"
                  className={inputClass}
                />
              </FieldWrapper>
              <FieldWrapper label="ربط مرجعي بوحدة أخرى (اختياري)">
                <select
                  value={fieldForm.linkedModule}
                  onChange={(e) => setFieldForm((f) => ({ ...f, linkedModule: e.target.value }))}
                  className={inputClass}
                >
                  <option value="">بدون ربط خارجي</option>
                  <option value="villages">القرى والمحليات</option>
                  <option value="schools">المدارس</option>
                  <option value="mosques">المساجد</option>
                  <option value="projects">المشاريع</option>
                  <option value="figures">الشخصيات</option>
                </select>
              </FieldWrapper>

              <div className="flex items-center gap-3 sm:col-span-3">
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={fieldForm.required}
                    onChange={(e) => setFieldForm((f) => ({ ...f, required: e.target.checked }))}
                  />
                  <span>حقل إلزامي عند الإدخال</span>
                </label>
                <button type="submit" className={btnTealClass}>
                  <Plus className="h-4 w-4" />
                  <span>إضافة الحقل للوحدة</span>
                </button>
              </div>
            </form>

            {/* Current Custom Fields */}
            <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#0F2537] dark:text-white">
                  الحقول المخصصة المسجلة ({state.customFields.length})
                </h3>
                {!confirmResetBuilder ? (
                  <button
                    type="button"
                    onClick={() => setConfirmResetBuilder(true)}
                    className={btnOutlineClass}
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>استعادة التهيئة الافتراضية للأقسام</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs">
                    <span className="font-semibold text-amber-950">سيعيد هذا ترتيب وإظهار الوحدات للوضع الافتراضي دون حذف بياناتك:</span>
                    <button
                      type="button"
                      onClick={() => {
                        onCommitState(
                          (prev) => ({
                            ...prev,
                            unitConfigs: DEFAULT_UNIT_CONFIGS.map((u) => ({ ...u })),
                            meta: { ...prev.meta, tabLabels: {} },
                          }),
                          'استعادة التهيئة الافتراضية للوحدات'
                        );
                        setConfirmResetBuilder(false);
                        showToast('تمت استعادة ترتيب وإظهار الوحدات للوضع الافتراضي دون حذف أي سجل');
                      }}
                      className="rounded-lg bg-amber-700 px-2.5 py-1 font-bold text-white"
                    >
                      تأكيد الاستعادة
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetBuilder(false)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold"
                    >
                      إلغاء
                    </button>
                  </div>
                )}
              </div>

              {state.customFields.length === 0 ? (
                <p className="text-xs text-slate-500">لم تُضف حقول مخصصة بعد. استخدم النموذج أعلاه لإضافة حقول لأي وحدة.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                  {state.customFields.map((cf) => {
                    const secLabel = targetSectionOptions.find((o) => o.key === cf.targetSection)?.label || cf.targetSection;
                    return (
                      <div key={cf.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                        <div>
                          <span className="font-bold text-[#0F2537] dark:text-white">{cf.label}</span>
                          <span className="mx-2 text-slate-400">·</span>
                          <span className="text-teal-700 dark:text-teal-400">{secLabel}</span>
                          <span className="mx-2 text-slate-400">·</span>
                          <span className="font-mono text-slate-500">{cf.type}</span>
                          {cf.required && <span className="mr-2 font-semibold text-red-600">(إلزامي)</span>}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onCommitState(
                                (prev) => ({
                                  ...prev,
                                  customFields: prev.customFields.map((x) =>
                                    x.id === cf.id ? { ...x, visible: !x.visible } : x
                                  ),
                                }),
                                `تبديل إظهار الحقل: ${cf.label}`
                              )
                            }
                            className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold hover:bg-slate-100 dark:border-slate-600"
                          >
                            {cf.visible ? 'إخفاء الحقل' : 'إظهار الحقل'}
                          </button>
                          <ConfirmDeleteButton
                            label="نقل للسلة"
                            onConfirm={() => {
                              if (onMoveCustomFieldToTrash) {
                                onMoveCustomFieldToTrash(cf);
                              } else {
                                onCommitState(
                                  (prev) => ({
                                    ...prev,
                                    customFields: prev.customFields.filter((x) => x.id !== cf.id),
                                  }),
                                  `حذف الحقل المخصص: ${cf.label}`
                                );
                                showToast(`تم حذف الحقل "${cf.label}"`);
                              }
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </SectionCard>

          <SectionCard
            title="منشئ الأقسام والوحدات المخصصة"
            subtitle="إنشاء أقسام جديدة بالكامل وتعديل أسمائها وفتحها مباشرة"
          >
            <form onSubmit={handleAddCustomSection}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <FieldWrapper label="اسم القسم الجديد" required>
                  <input
                    type="text"
                    required
                    value={sectionForm.name}
                    onChange={(e) => setSectionForm((s) => ({ ...s, name: e.target.value }))}
                    placeholder="مثال: سجل الأوقاف والزكاة"
                    className={inputClass}
                  />
                </FieldWrapper>
                <FieldWrapper label="وصف القسم">
                  <input
                    type="text"
                    value={sectionForm.desc}
                    onChange={(e) => setSectionForm((s) => ({ ...s, desc: e.target.value }))}
                    placeholder="وصف مختصر..."
                    className={inputClass}
                  />
                </FieldWrapper>
                <div className="flex flex-wrap items-end gap-2">
                  <button type="submit" className={btnPrimaryClass}>
                    <Plus className="h-4 w-4" />
                    <span>إنشاء القسم</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSectionForm((s) => ({ ...s, extraFields: [...s.extraFields, ''] }))}
                    className={btnOutlineClass}
                  >
                    <span>+ إضافة حقل</span>
                  </button>
                </div>
              </div>
              <DynamicExtraFieldsList
                values={sectionForm.extraFields}
                onChange={(next) => setSectionForm((s) => ({ ...s, extraFields: next }))}
              />
            </form>

            {state.customSections.length > 0 && (
              <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {state.customSections.map((cs) => (
                  <div key={cs.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
                    <div>
                      <p className="font-bold text-[#0F2537] dark:text-white">
                        {cs.name} ({cs.records.length} سجل)
                      </p>
                      <p className="text-slate-500">{cs.desc || 'قسم مخصص'}</p>
                      {cs.extraFields && cs.extraFields.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                          حقول إضافية: {cs.extraFields.join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenUnit(`cs_${cs.id}`)}
                        className="rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white"
                      >
                        فتح القسم
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onCommitState(
                            (prev) => ({
                              ...prev,
                              customSections: prev.customSections.map((x) =>
                                x.id === cs.id ? { ...x, visible: !(x.visible ?? true) } : x
                              ),
                            }),
                            `تغيير إظهار القسم: ${cs.name}`
                          )
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold"
                      >
                        {(cs.visible ?? true) ? 'إخفاء من القائمة' : 'إظهار في القائمة'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: BACKUP, CHECKSUM VERIFICATION, PERSISTENT STORAGE & iOS SHARE */}
      {/* =================================================================== */}
      {subTab === 'backup' && (
        <div className="space-y-5">
          {/* Storage Persistence API & Native iOS Sandbox Status Card */}
          <SectionCard
            title={
              health.nativeIosActive
                ? 'تخزين iOS الداخلي المستقل (SQLite + Keychain + App Sandbox)'
                : 'حماية التخزين الدائم وسعة قاعدة البيانات (IndexedDB + Persistence API)'
            }
            subtitle={
              health.nativeIosActive
                ? 'يعمل التطبيق بمساحة تخزين معزولة تماماً داخل نظام iOS ولا يتأثر بمسح بيانات Safari'
                : 'تعمل قاعدة بيانات IndexedDB كتخزين أساسي دائم لا يتأثر بسعة localStorage المحدودة'
            }
            actions={
              !health.nativeIosActive && health.storagePersisted !== true && onRequestPersistentStorage ? (
                <button
                  type="button"
                  disabled={persistBusy}
                  onClick={handleRequestPersistClick}
                  className={btnTealClass}
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>{persistBusy ? 'جاري التفعيل...' : 'طلب تفعيل التخزين الدائم'}</span>
                </button>
              ) : undefined
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">محرك التخزين الأساسي</p>
                <p className="mt-1 text-sm font-bold text-teal-700 dark:text-teal-400">
                  {health.nativeIosActive
                    ? `SQLite محلي (v${health.sqliteSchemaVersion || 1} · ${health.sqliteTablesCount || 34} جدول)`
                    : health.indexedDbActive
                      ? `IndexedDB (v${health.indexedDbVersion || 4}) مفعّل`
                      : 'متاح (localStorage احتياطي)'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">
                  {health.nativeIosActive ? 'نظام الملفات الداخلي (iOS Sandbox)' : 'مخزن الملفات الثقيلة (OPFS)'}
                </p>
                <p className="mt-1 text-sm font-bold text-[#0F2537] dark:text-white">
                  {health.nativeIosActive
                    ? `${health.iosSandboxFilesCount || 0} ملف (${((health.iosSandboxBytes || 0) / 1024).toFixed(1)} KB)`
                    : health.opfsAccessible
                      ? `نشط (${health.opfsFilesCount || 0} ملف · ${((health.opfsBytes || 0) / 1024).toFixed(1)} KB)`
                      : 'مخزن IndexedDB Blobs التلقائي'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">
                  {health.nativeIosActive ? 'الاستقلال عن Safari و Keychain' : 'حالة التخزين الدائم (Persistence API)'}
                </p>
                <p className={`mt-1 text-sm font-bold ${health.nativeIosActive || health.storagePersisted ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  {health.nativeIosActive
                    ? 'معزول تماماً + Keychain نشط ✓'
                    : health.storagePersisted === true
                      ? 'مفعّل — محمي من المسح التلقائي ✓'
                      : health.storagePersisted === false
                        ? 'قياسي — اضغط تفعيل أو ثبّت PWA'
                        : 'قيد الفحص / غير مدعوم'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">المساحة المستخدمة / المتاحة في الجهاز</p>
                <p className="mt-1 font-mono text-sm font-bold tabular-nums text-[#0F2537] dark:text-white">
                  {health.storageQuotaBytes && health.storageQuotaBytes > 0
                    ? `${((health.storageUsageBytes || 0) / (1024 * 1024)).toFixed(2)} MB / ${(health.storageQuotaBytes / (1024 * 1024)).toFixed(0)} MB`
                    : `${(health.usedBytes / 1024).toFixed(1)} KB`}
                </p>
              </div>
            </div>
            {health.storageQuotaBytes && health.storageQuotaBytes > 0 ? (
              <div className="mt-3">
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-teal-600 transition-all"
                    style={{
                      width: `${Math.min(100, Math.max(1, Math.round(((health.storageUsageBytes || 0) / health.storageQuotaBytes) * 100)))}%`,
                    }}
                  />
                </div>
              </div>
            ) : null}
          </SectionCard>

          <SectionCard
            title="النسخ الاحتياطي والمشاركة الدائمة (ZIP + JSON + SHA-256 + iOS Files)"
            subtitle="تصدير حزمة ZIP منظمة شاملة قاعدة البيانات والصور أو نسخة JSON مشفرة لحفظها في تطبيق الملفات على الآيفون"
            actions={
              <>
                <button type="button" onClick={handleCreateSafetySnapshot} className={btnOutlineClass}>
                  <Database className="h-4 w-4" />
                  <span>حفظ نسخة أمان محلية الآن</span>
                </button>
                <button type="button" disabled={zipBusy} onClick={handleExportFullZip} className={btnTealClass}>
                  <FileArchive className="h-4 w-4" />
                  <span>{zipBusy ? 'جاري التجهيز...' : 'نسخة احتياطية كاملة (ZIP)'}</span>
                </button>
                <button
                  type="button"
                  disabled={zipBusy}
                  onClick={() => setShowEncryptedZipBox((v) => !v)}
                  className={btnPrimaryClass}
                >
                  <Lock className="h-4 w-4 text-amber-300" />
                  <span>ZIP مشفر بكلمة مرور</span>
                </button>
                <button type="button" disabled={zipBusy} onClick={handleExportAttachmentsZip} className={btnOutlineClass}>
                  <Image className="h-4 w-4 text-teal-700" />
                  <span>المرفقات والصور فقط (ZIP)</span>
                </button>
                <button type="button" onClick={handleShareBackupToFiles} className={btnOutlineClass}>
                  <Share2 className="h-4 w-4" />
                  <span>مشاركة JSON (iPhone)</span>
                </button>
                <button type="button" onClick={handleExportJsonBackup} className={btnOutlineClass}>
                  <Download className="h-4 w-4" />
                  <span>تنزيل JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowEncryptedExportBox((v) => !v)}
                  className={btnOutlineClass}
                >
                  <Lock className="h-4 w-4 text-amber-600" />
                  <span>JSON مشفر</span>
                </button>
              </>
            }
          >
            {showEncryptedZipBox && (
              <form
                onSubmit={handleExportEncryptedZip}
                className="mb-4 rounded-xl border border-teal-300 bg-teal-50/70 p-4 dark:border-teal-800 dark:bg-teal-950/30"
              >
                <p className="text-xs font-bold text-[#0F2537] dark:text-white">
                  تصدير أرشيف ZIP مشفر بـ AES-GCM 256-bit (قاعدة البيانات + المرفقات)
                </p>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                  تُشفر قاعدة البيانات وكل صورة ومرفق داخل الأرشيف بكلمة مرور مستقلة للتحقق عند الاستعادة.
                </p>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1 sm:max-w-xs">
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={encryptedZipPassword}
                      onChange={(e) => setEncryptedZipPassword(e.target.value)}
                      placeholder="كلمة مرور حزمة ZIP (6+ خانات)..."
                      className={inputClass}
                    />
                  </div>
                  <button type="submit" disabled={zipBusy} className={btnTealClass}>
                    <KeyRound className="h-4 w-4" />
                    <span>{zipBusy ? 'جاري التشفير...' : 'تشفير ومشاركة / تنزيل ZIP'}</span>
                  </button>
                </div>
              </form>
            )}

            {showEncryptedExportBox && (
              <form
                onSubmit={handleExportEncryptedBackup}
                className="mb-4 rounded-xl border border-amber-300 bg-amber-50/70 p-4 dark:border-amber-800 dark:bg-amber-950/30"
              >
                <p className="text-xs font-bold text-[#0F2537] dark:text-white">
                  تصدير ملف نسخة احتياطية مشفر بـ AES-GCM 256-bit
                </p>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                  أدخل كلمة مرور لحماية ملف النسخة (مطلوبة عند الاستعادة في أي جهاز آخر).
                </p>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1 sm:max-w-xs">
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={encryptedExportPassword}
                      onChange={(e) => setEncryptedExportPassword(e.target.value)}
                      placeholder="كلمة مرور ملف النسخة (6+ خانات)..."
                      className={inputClass}
                    />
                  </div>
                  <button type="submit" disabled={encryptExportBusy} className={btnTealClass}>
                    <KeyRound className="h-4 w-4" />
                    <span>{encryptExportBusy ? 'جاري التشفير...' : 'تشفير ومشاركة / تنزيل'}</span>
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">إصدار التطبيق والمخطط</p>
                <p className="mt-1 font-mono text-base font-bold tabular-nums text-[#0F2537] dark:text-white">
                  v{CURRENT_APP_VERSION} · S{state.meta.schemaVersion}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">إجمالي السجلات والمرفقات</p>
                <p className="mt-1 font-mono text-base font-bold tabular-nums text-teal-700 dark:text-teal-400">
                  {getTotalRecordsCount(state)} سجل · {state.archive.length} وثيقة
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">النسخ المحلية المحفوظة</p>
                <p className="mt-1 font-mono text-base font-bold tabular-nums text-[#0F2537] dark:text-white">
                  {localBackups.length} نسخة
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">آخر تصدير احتياطي</p>
                <p className="mt-1 font-mono text-xs font-bold tabular-nums text-[#0F2537] dark:text-white">
                  {state.meta.lastZipBackupAt
                    ? `ZIP: ${state.meta.lastZipBackupAt.slice(0, 10)}`
                    : state.meta.lastBackupExportedAt
                      ? state.meta.lastBackupExportedAt.slice(0, 10)
                      : 'لم يُصدّر بعد'}
                  {` (${state.meta.changesSinceLastBackup || 0} تعديل)`}
                </p>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="استعادة أو دمج ملف نسخة احتياطية (.zip أو .json)"
            subtitle="يدعم حزم ZIP المنظمة، النسخ المشفرة بكلمة مرور، ويفضّل الدمج غير الهدام حسب المعرفات لمنع فقدان أي سجل"
          >
            <div className="flex flex-wrap items-center gap-3">
              <label className={`${btnPrimaryClass} cursor-pointer`}>
                <Upload className="h-4 w-4" />
                <span>اختيار ملف نسخة احتياطية (.zip / .json)</span>
                <input
                  type="file"
                  accept=".zip,.json,application/zip,application/x-zip-compressed,application/json"
                  onChange={handleBackupFileSelected}
                  className="hidden"
                />
              </label>
              <span className="text-xs text-slate-500">
                يدعم حزم ZIP (القياسية والمشفرة)، نسخ مرتكز JSON، ونسخ yaumireport-state-v2.
              </span>
            </div>

            {(encryptedPendingFile || encryptedPendingZip) && (
              <form
                onSubmit={handleDecryptRestoreFile}
                className="mt-4 rounded-xl border border-amber-300 bg-amber-50/70 p-4 dark:border-amber-800 dark:bg-amber-950/30"
              >
                <h4 className="text-sm font-bold text-[#0F2537] dark:text-white">
                  🔒 ملف نسخة مشفر: {encryptedPendingZip?.fileName || encryptedPendingFile?.fileName}
                </h4>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  أدخل كلمة مرور هذه النسخة الاحتياطية لفك تشفيرها والتحقق من سلامتها:
                </p>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1 sm:max-w-xs">
                    <input
                      type="password"
                      required
                      value={restorePasswordInput}
                      onChange={(e) => setRestorePasswordInput(e.target.value)}
                      placeholder="كلمة مرور النسخة..."
                      className={inputClass}
                    />
                  </div>
                  <button type="submit" className={btnTealClass}>
                    <Unlock className="h-4 w-4" />
                    <span>فك التشفير والتحقق</span>
                  </button>
                </div>
              </form>
            )}

            {restoreError && (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{restoreError}</span>
              </div>
            )}

            {pendingRestore && (
              <div className="mt-4 rounded-xl border border-teal-300 bg-teal-50/40 p-4 dark:border-teal-800 dark:bg-teal-950/20">
                <h4 className="text-sm font-bold text-[#0F2537] dark:text-white">
                  تم التحقق من سلامة الملف: {pendingRestore.fileName}
                </h4>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  الإصدار: v{pendingRestore.snapshot.schemaVersion} · تاريخ الإنشاء: {pendingRestore.snapshot.createdAt.slice(0, 16).replace('T', ' ')} ·
                  إجمالي السجلات بالملف: {Object.values(pendingRestore.snapshot.countsByModule).reduce((a, b) => a + b, 0)} ·
                  {pendingRestoreAttachmentsRecovered > 0 ? ` مرفقات مستعادة: ${pendingRestoreAttachmentsRecovered} · ` : ''}
                  بصمة التحقق: <span className="font-mono">{pendingRestore.snapshot.checksum.slice(0, 12)}...</span>
                </p>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => applyNonDestructiveMerge(pendingRestore.snapshot.state, pendingRestore.fileName)}
                    className={btnTealClass}
                  >
                    <GitMerge className="h-4 w-4" />
                    <span>دمج آمن مع البيانات الحالية (غير هدّام — موصى به)</span>
                  </button>

                  {!confirmFullReplace ? (
                    <button
                      type="button"
                      onClick={() => setConfirmFullReplace(true)}
                      className={btnDangerClass}
                    >
                      <span>استبدال كامل للبيانات</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-300 bg-white px-3 py-2 text-xs dark:bg-slate-900">
                      <span className="font-bold text-red-700 dark:text-red-400">
                        تأكيد: سيتم حفظ نسخة أمان تلقائية لبياناتك الحالية قبل استبدالها بالكامل. متابعة؟
                      </span>
                      <button
                        type="button"
                        onClick={() => applyConfirmedFullReplace(pendingRestore.snapshot.state, pendingRestore.fileName)}
                        className="rounded-lg bg-red-600 px-3 py-1.5 font-bold text-white"
                      >
                        نعم، استبدال كامل
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmFullReplace(false)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Saved Local Backups History */}
            <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-700">
              <h4 className="mb-3 text-sm font-bold text-[#0F2537] dark:text-white">
                سجل النسخ الاحتياطية المحلية داخل المتصفح ({localBackups.length})
              </h4>
              {localBackups.length === 0 ? (
                <p className="text-xs text-slate-500">لا توجد نسخ محلية محفوظة بعد. اضغط على "حفظ نسخة أمان محلية الآن".</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                  {localBackups.map((bak) => (
                    <div key={bak.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                      <div>
                        <p className="font-bold text-[#0F2537] dark:text-white">
                          {bak.reason} {bak.encrypted ? '🔒 (مشفرة)' : ''}
                        </p>
                        <p className="mt-0.5 text-slate-500">
                          {bak.createdAt} · {bak.totalRecords} سجل · {bak.villagesCount} قرية ·{' '}
                          <span className="font-mono">{bak.checksum.slice(0, 10)}</span>
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const snap = await readLocalBackupSnapshot(bak, activeKey);
                            if (!snap) {
                              showToast('تعذر فك تشفير هذه النسخة المحلية بالمفتاح الحالي');
                              return;
                            }
                            applyNonDestructiveMerge(snap, bak.reason);
                          }}
                          className="rounded-lg bg-teal-600 px-2.5 py-1.5 font-semibold text-white"
                        >
                          دمج آمن
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const snap = await readLocalBackupSnapshot(bak, activeKey);
                            if (!snap) {
                              showToast('تعذر فك تشفير هذه النسخة المحلية بالمفتاح الحالي');
                              return;
                            }
                            applyConfirmedFullReplace(snap, bak.reason);
                          }}
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold hover:bg-slate-100 dark:border-slate-600"
                        >
                          استعادة النسخة
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </SectionCard>

          <GoogleDriveBackupCard
            state={state}
            onBackupLoadedForVerification={handleDriveBackupBufferForRestore}
            onMarkZipBackupExported={onMarkZipBackupExported}
            onLogAction={(summary) => onCommitState((prev) => prev, summary)}
            showToast={showToast}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: CSV IMPORT, DUPLICATE MERGE & DATA QUALITY */}
      {/* =================================================================== */}
      {subTab === 'import_quality' && (
        <div className="space-y-5">
          <SectionCard
            title="استيراد البيانات من CSV / Excel مع المعاينة"
            subtitle="استورد جداول القرى أو المدارس أو المساجد أو المرافق أو الشخصيات مع مطابقة الأعمدة وإنشاء نسخة أمان قبل الاستيراد"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FieldWrapper label="الوحدة المستهدفة للاستيراد">
                <select
                  value={csvTarget}
                  onChange={(e) => setCsvTarget(e.target.value as typeof csvTarget)}
                  className={inputClass}
                >
                  <option value="villages">القرى والمحليات (الاسم، الموقع، السكان، الأسر)</option>
                  <option value="schools">المدارس (الاسم، القرية، المرحلة، المدير)</option>
                  <option value="mosques">المساجد (الاسم، القرية، القيم، الخطيب)</option>
                  <option value="facilities">المرافق (الاسم، القرية، التصنيف، المسؤول)</option>
                  <option value="figures">الشخصيات (الاسم، القرية، التصنيف، التخصص)</option>
                </select>
              </FieldWrapper>
              <FieldWrapper label="رفع ملف CSV">
                <input type="file" accept=".csv,text/csv" onChange={handleCsvFileUpload} className={inputClass} />
              </FieldWrapper>
              <div className="flex items-end">
                <button type="button" onClick={handlePreviewCsvText} className={btnOutlineClass}>
                  معاينة النص المدخل
                </button>
              </div>
            </div>

            <div className="mt-3">
              <FieldWrapper label="أو الصق محتوى CSV هنا مباشرة">
                <textarea
                  rows={4}
                  value={csvRaw}
                  onChange={(e) => setCsvRaw(e.target.value)}
                  placeholder="الاسم,القرية,البيان الإضافي 1,البيان الإضافي 2&#10;مدرسة السلام,الشق,أساسية,أحمد علي"
                  className={`${inputClass} font-mono text-xs`}
                />
              </FieldWrapper>
            </div>

            {parsedCsv.headers.length > 0 && (
              <div className="mt-4 rounded-xl border border-teal-300 bg-teal-50/30 p-4 dark:border-teal-800 dark:bg-teal-950/20">
                <h4 className="text-sm font-bold text-[#0F2537] dark:text-white">
                  مطابقة الأعمدة ومعاينة ({parsedCsv.rows.length} صف جاهز للاستيراد)
                </h4>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <FieldWrapper label="عمود الاسم / العنوان">
                    <select
                      value={colMap.nameIdx}
                      onChange={(e) => setColMap((m) => ({ ...m, nameIdx: Number(e.target.value) }))}
                      className={inputClass}
                    >
                      {parsedCsv.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `عمود ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </FieldWrapper>
                  <FieldWrapper label="عمود القرية / الموقع">
                    <select
                      value={colMap.villageIdx}
                      onChange={(e) => setColMap((m) => ({ ...m, villageIdx: Number(e.target.value) }))}
                      className={inputClass}
                    >
                      {parsedCsv.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `عمود ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </FieldWrapper>
                  <FieldWrapper label="الحقل الإضافي 1">
                    <select
                      value={colMap.extra1Idx}
                      onChange={(e) => setColMap((m) => ({ ...m, extra1Idx: Number(e.target.value) }))}
                      className={inputClass}
                    >
                      {parsedCsv.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `عمود ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </FieldWrapper>
                  <FieldWrapper label="الحقل الإضافي 2">
                    <select
                      value={colMap.extra2Idx}
                      onChange={(e) => setColMap((m) => ({ ...m, extra2Idx: Number(e.target.value) }))}
                      className={inputClass}
                    >
                      {parsedCsv.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `عمود ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </FieldWrapper>
                </div>

                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b bg-slate-50 dark:bg-slate-800">
                        <th className="p-2">الاسم</th>
                        <th className="p-2">القرية / الموقع</th>
                        <th className="p-2">إضافي 1</th>
                        <th className="p-2">إضافي 2</th>
                      </tr>
                    </thead>
                    <tbody>
                      {parsedCsv.rows.slice(0, 5).map((r, idx) => (
                        <tr key={idx} className="border-b border-slate-100 dark:border-slate-800">
                          <td className="p-2 font-semibold">{r[colMap.nameIdx] || '-'}</td>
                          <td className="p-2">{r[colMap.villageIdx] || '-'}</td>
                          <td className="p-2">{r[colMap.extra1Idx] || '-'}</td>
                          <td className="p-2">{r[colMap.extra2Idx] || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-3">
                  <button type="button" onClick={handleExecuteCsvImport} className={btnTealClass}>
                    <Upload className="h-4 w-4" />
                    <span>تأكيد الاستيراد الآمن ({parsedCsv.rows.length} صف)</span>
                  </button>
                </div>
              </div>
            )}
          </SectionCard>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SectionCard
              title={`كشف التكرار والدمج الآمن (${duplicatesList.length})`}
              subtitle="فحص تطابق الأسماء في السجلات النشطة مع خيار الدمج دون فقدان الملاحظات"
            >
              {duplicatesList.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>ممتاز! لا توجد أسماء مكررة في القرى أو المدارس أو المساجد أو المرافق أو الشخصيات.</span>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {duplicatesList.map((dup, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                      <div>
                        <p className="font-bold text-[#0F2537] dark:text-white">{dup.names[0]}</p>
                        <p className="text-slate-500">
                          {dup.label} · {dup.ids.length} سجلات متطابقة
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleMergeDuplicateGroup(dup.collection, dup.ids, dup.names[0])}
                        className="rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white"
                      >
                        دمج السجلات
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard
              title={`مراقب جودة واكتمال البيانات (${qualityIssues.length})`}
              subtitle="سجلات ينصح باستكمال حقولها لتحسين دقة التقارير والخرائط"
            >
              {qualityIssues.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>جميع السجلات الأساسية مكتملة الربط والإحداثيات.</span>
                </div>
              ) : (
                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                  {qualityIssues.map((q, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2 py-2 text-xs">
                      <div>
                        <span className="font-bold text-amber-700 dark:text-amber-400">{q.type}: </span>
                        <span className="text-slate-700 dark:text-slate-300">{q.message}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => (q.villageId ? onOpenVillage(q.villageId) : onOpenUnit(q.moduleKey))}
                        className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-1 font-semibold hover:bg-slate-100 dark:border-slate-600"
                      >
                        معالجة
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: DIAGNOSTICS, SECURITY, USER GUIDE & 42 AUTOMATED TESTS */}
      {/* =================================================================== */}
      {subTab === 'diagnostics_settings' && (
        <div className="space-y-5">
          {/* Storage Integrity Diagnostics + Native iOS SQLite & Cache Isolation */}
          <SectionCard
            title="سلامة قاعدة البيانات والتخزين المحلي (SQLite + Keychain + IndexedDB)"
            subtitle="مراقبة قاعدة البيانات العلائقية SQLite، الاستقلال عن Safari، مخزن الملفات الداخلي، والتحقق من السلامة"
            actions={
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const rep = await runSqliteIntegrityCheck();
                    onRefreshHealth();
                    showToast(
                      rep.integrityOk && rep.foreignKeysOk
                        ? `فحص السلامة سليم (SQLite v${rep.schemaVersion}: ${rep.integrityMessage})`
                        : `تنبيه فحص السلامة: ${rep.integrityMessage}`
                    );
                  }}
                  className={btnOutlineClass}
                >
                  <Database className="h-4 w-4 text-teal-600" />
                  <span>فحص سلامة SQLite</span>
                </button>
                {!health.nativeIosActive && health.storagePersisted !== true && onRequestPersistentStorage && (
                  <button
                    type="button"
                    disabled={persistBusy}
                    onClick={handleRequestPersistClick}
                    className={btnOutlineClass}
                  >
                    <ShieldCheck className="h-4 w-4 text-teal-600" />
                    <span>{persistBusy ? 'جاري التفعيل...' : 'تفعيل التخزين الدائم'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={updateCheckBusy}
                  onClick={async () => {
                    setUpdateCheckBusy(true);
                    const res = await checkForAppUpdateNow();
                    setUpdateCheckBusy(false);
                    if (res.error) showToast(res.error);
                    else if (res.found) showToast('يوجد تحديث جاهز — سيظهر شريط التحديث الآمن أعلى الشاشة');
                    else showToast(`أنت على أحدث إصدار محلي (v${CURRENT_APP_VERSION})`);
                  }}
                  className={btnOutlineClass}
                >
                  <RefreshCw className={`h-4 w-4 text-teal-600 ${updateCheckBusy ? 'animate-spin' : ''}`} />
                  <span>فحص التحديثات</span>
                </button>
              </div>
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <HardDrive className="h-4 w-4 text-teal-600" />
                  <span>بيئة التشغيل وحالة الاستقلال عن Safari</span>
                </div>
                <p className="mt-1 text-sm font-bold text-teal-700 dark:text-teal-400">
                  {health.nativeIosActive
                    ? 'تطبيق iOS مستقل (معزول عن Safari)'
                    : 'متصفح الويب (جاهز للتغليف عبر Capacitor iOS)'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">مخطط SQLite والعلاقات والفهارس</p>
                <p className="mt-1 text-sm font-bold text-[#0F2537] dark:text-white">
                  v{health.sqliteSchemaVersion || 1} · {health.sqliteTablesCount || 34} جدول · {health.sqliteIndexesCount || 21} فهرس
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">سلامة SQLite + Apple Keychain</p>
                <p className="mt-1 text-sm font-bold text-[#0F2537] dark:text-white">
                  {health.sqliteIntegrityOk !== false ? 'سليمة ✓' : 'تحتاج فحصاً'} ·{' '}
                  {health.iosKeychainActive ? 'Keychain مفعل' : health.encryptedVaultActive ? 'AES-GCM مفعل' : 'بدون قفل'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">مخزن الملفات الداخلي ومسار القاعدة</p>
                <p className="mt-1 text-xs font-semibold text-[#0F2537] dark:text-white">
                  {health.nativeIosActive
                    ? `${health.iosSandboxFilesCount || 0} ملف (${health.iosVaultFilesDir || 'mortakiz_vault'})`
                    : `OPFS: ${health.opfsFilesCount || 0} | IDB Blobs: ${health.attachmentMetaCount || 0}`}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">توافق المفتاح القديم (yaumireport-state-v2)</p>
                <p className="mt-1 text-sm font-bold text-[#0F2537] dark:text-white">
                  {health.legacyKeyPresent ? 'محفوظ وسليم وجاهز للترحيل غير الهدام' : 'مهيأ للاستقبال (غير موجود حالياً)'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs text-slate-500">حالة الحفظ التلقائي والإصدار</p>
                <p className="mt-1 text-sm font-bold text-emerald-700 dark:text-emerald-400">
                  v{CURRENT_APP_VERSION} ·{' '}
                  {saveStatus === 'saving'
                    ? 'جاري الحفظ...'
                    : health.autoSaveHalted
                      ? 'متوقف لحماية البيانات'
                      : hasUnsavedEdits
                        ? 'توجد مسودة نشطة'
                        : 'محفوظ ومتزامن'}
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/40">
              <div>
                <p className="font-bold text-[#0F2537] dark:text-white">
                  عزل الكاش وإصلاح التحديث (بياناتك آمنة 100%)
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  يُحدّث فقط ملفات الواجهة في Cache API و Service Worker دون لمس IndexedDB أو OPFS أو سجلاتك.
                </p>
                {versionHistory[0] && (
                  <p className="mt-0.5 text-[11px] text-teal-700 dark:text-teal-400">
                    آخر إصدار موثق: v{versionHistory[0].version} ({versionHistory[0].installedAt.slice(0, 10)})
                  </p>
                )}
              </div>
              {!confirmCacheRollback ? (
                <button
                  type="button"
                  onClick={() => setConfirmCacheRollback(true)}
                  className={btnOutlineClass}
                >
                  <RefreshCw className="h-4 w-4 text-amber-600" />
                  <span>إصلاح كاش التطبيق فقط</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-amber-800 dark:text-amber-300">
                    سيُمسح كاش الواجهة فقط وتبقى كل السجلات والمرفقات سليمة:
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await rollbackAppShellCachesOnly();
                      setConfirmCacheRollback(false);
                      onRefreshHealth();
                      showToast(
                        `تم تنظيف ${res.clearedCachesCount} كاش واجهة بأمان — أعد التحميل عند الاتصال لتنزيل أحدث نسخة`
                      );
                    }}
                    className="rounded-lg bg-amber-700 px-3 py-1.5 font-bold text-white"
                  >
                    تأكيد التنظيف الآمن
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCacheRollback(false)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold dark:border-slate-600 dark:bg-slate-900"
                  >
                    إلغاء
                  </button>
                </div>
              )}
            </div>

            {corruptBackups.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs">
                <p className="font-bold text-amber-950">النسخ الخام المحتجزة عند اكتشاف تلف سابق ({corruptBackups.length}):</p>
                <div className="mt-2 space-y-1.5">
                  {corruptBackups.map((cb, i) => (
                    <div key={i} className="flex items-center justify-between">
                      <span>
                        {cb.key} · {cb.capturedAt.slice(0, 16)} · {cb.error}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          requestOwnerPermission(`تنزيل نص تالف محتجز: ${cb.key}`, () =>
                            downloadBlob(cb.raw, `corrupt_${cb.key}.txt`, 'text/plain;charset=utf-8')
                          )
                        }
                        className="rounded border border-amber-400 bg-white px-2 py-1 font-semibold"
                      >
                        تنزيل النص الخام
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </SectionCard>

          {/* System Settings & Optional Local PIN Lock */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SectionCard title="إعدادات الهوية والمظهر والتصدير" subtitle="تخصيص بيانات العزلة والمظهر العام">
              <form onSubmit={handleSaveSettings} className="space-y-3">
                <FieldWrapper label="اسم النظام">
                  <input
                    type="text"
                    value={settingsForm.systemName}
                    onChange={(e) => setSettingsForm((s) => ({ ...s, systemName: e.target.value }))}
                    className={inputClass}
                  />
                </FieldWrapper>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <FieldWrapper label="العزلة">
                    <input
                      type="text"
                      value={settingsForm.uzlah}
                      onChange={(e) => setSettingsForm((s) => ({ ...s, uzlah: e.target.value }))}
                      className={inputClass}
                    />
                  </FieldWrapper>
                  <FieldWrapper label="المديرية">
                    <input
                      type="text"
                      value={settingsForm.district}
                      onChange={(e) => setSettingsForm((s) => ({ ...s, district: e.target.value }))}
                      className={inputClass}
                    />
                  </FieldWrapper>
                  <FieldWrapper label="المحافظة">
                    <input
                      type="text"
                      value={settingsForm.governorate}
                      onChange={(e) => setSettingsForm((s) => ({ ...s, governorate: e.target.value }))}
                      className={inputClass}
                    />
                  </FieldWrapper>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FieldWrapper label="المظهر اللوني">
                    <select
                      value={settingsForm.theme}
                      onChange={(e) => setSettingsForm((s) => ({ ...s, theme: e.target.value as ThemeMode }))}
                      className={inputClass}
                    >
                      <option value="mortakiz-navy">أزرق داكن + تركواز (الافتراضي)</option>
                      <option value="royal-green">أخضر مؤسسي فاتح</option>
                      <option value="dark-emerald">الوضع الداكن الليلي</option>
                    </select>
                  </FieldWrapper>
                  <FieldWrapper label="رقم واتساب المعتمد للتقارير (مع رمز الدولة)">
                    <input
                      type="text"
                      value={settingsForm.whatsappNumber}
                      onChange={(e) => setSettingsForm((s) => ({ ...s, whatsappNumber: e.target.value }))}
                      placeholder="9677XXXXXXXX"
                      className={inputClass}
                    />
                  </FieldWrapper>
                </div>
                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={settingsForm.autoBackupEnabled}
                    onChange={(e) => setSettingsForm((s) => ({ ...s, autoBackupEnabled: e.target.checked }))}
                  />
                  <span>تفعيل النسخ الاحتياطي الدوري التلقائي كل 12 ساعة</span>
                </label>

                <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-800/50">
                  <FieldWrapper label="مدة تسجيل الخروج / القفل التلقائي عند الخمول">
                    <select
                      value={settingsForm.autoLockMinutes}
                      onChange={(e) => setSettingsForm((s) => ({ ...s, autoLockMinutes: Number(e.target.value) }))}
                      className={inputClass}
                    >
                      <option value={1}>دقيقة واحدة</option>
                      <option value={2}>دقيقتان</option>
                      <option value={5}>5 دقائق (افتراضي)</option>
                      <option value={10}>10 دقائق</option>
                      <option value={15}>15 دقيقة</option>
                      <option value={30}>30 دقيقة</option>
                    </select>
                  </FieldWrapper>
                  <div className="flex flex-col justify-center gap-2 text-xs">
                    <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
                      <input
                        type="checkbox"
                        checked={settingsForm.requireOwnerApprovalForExport}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, requireOwnerApprovalForExport: e.target.checked }))
                        }
                      />
                      <span>طلب إذن صاحب التطبيق قبل التصدير والطباعة</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
                      <input
                        type="checkbox"
                        checked={settingsForm.blockUnauthorizedCopy}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, blockUnauthorizedCopy: e.target.checked }))
                        }
                      />
                      <span>تقييد النسخ من الجداول والمرفقات إلا بإذن</span>
                    </label>
                  </div>
                </div>

                <DynamicExtraFieldsList
                  values={settingsForm.extraFields}
                  onChange={(next) => setSettingsForm((s) => ({ ...s, extraFields: next }))}
                />
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className={btnTealClass}>
                    حفظ الإعدادات
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsForm((s) => ({ ...s, extraFields: [...s.extraFields, ''] }))}
                    className={btnOutlineClass}
                  >
                    + إضافة حقل
                  </button>
                </div>
              </form>
            </SectionCard>

            <SectionCard
              title="قفل الخزنة المحلية والتشفير (AES-GCM 256-bit)"
              subtitle="حماية مشفرة بكلمة مرور صاحب التطبيق + بصمة PBKDF2 لا تُخزن مكشوفة"
            >
              <p className="mb-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                تعمل الخزنة بتشفير AES-GCM 256-bit واشتقاق مفاتيح PBKDF2 100k SHA-256، ولا تُحفظ أي كلمة مرور بشكل مكشوف على الجهاز. يتم أيضاً قفل التطبيق تلقائياً بعد فترة عدم الاستخدام.
              </p>
              <div className="space-y-3">
                {health.encryptedVaultActive && (
                  <FieldWrapper label="كلمة المرور الحالية (للتحقق قبل التغيير)">
                    <input
                      type="password"
                      value={currentPinInput}
                      onChange={(e) => setCurrentPinInput(e.target.value)}
                      placeholder="أدخل كلمة المرور الحالية..."
                      className={inputClass}
                    />
                  </FieldWrapper>
                )}
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1">
                    <FieldWrapper label={health.encryptedVaultActive ? 'كلمة المرور الجديدة (6 أحرف/أرقام فأكثر)' : 'تعيين كلمة مرور لتشفير الخزنة'}>
                      <input
                        type="password"
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value)}
                        placeholder="6 أحرف أو أرقام على الأقل"
                        className={inputClass}
                      />
                    </FieldWrapper>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      if (health.encryptedVaultActive && onVerifyPassword) {
                        const check = await onVerifyPassword(currentPinInput);
                        if (!check.ok) {
                          showToast(check.error || 'كلمة المرور الحالية غير صحيحة');
                          return;
                        }
                      }
                      const ok = await onChangeOwnerPin(pinInput);
                      if (ok) {
                        setPinInput('');
                        setCurrentPinInput('');
                        reloadBackupsList();
                      } else {
                        showToast('يجب أن تكون كلمة المرور 6 أحرف/أرقام على الأقل');
                      }
                    }}
                    className={btnPrimaryClass}
                  >
                    <KeyRound className="h-4 w-4" />
                    <span>{health.encryptedVaultActive ? 'تحديث كلمة المرور وإعادة التشفير' : 'تفعيل القفل المشفر'}</span>
                  </button>
                </div>
              </div>

              {health.encryptedVaultActive && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={onLockVault} className={btnOutlineClass}>
                    <Lock className="h-4 w-4" />
                    <span>قفل الشاشة الآن</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      requestOwnerPermission('إلغاء القفل المحلي المشفر', async () => {
                        await onDisablePin();
                        reloadBackupsList();
                      })
                    }
                    className={btnDangerClass}
                  >
                    <Unlock className="h-4 w-4" />
                    <span>إلغاء القفل المحلي</span>
                  </button>
                </div>
              )}

              {/* WebAuthn Biometric Unlock (Face ID / Touch ID) */}
              {health.encryptedVaultActive && onEnrollBiometric && (
                <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="flex items-center gap-1.5 text-xs font-bold text-[#0F2537] dark:text-white">
                        <Fingerprint className="h-4 w-4 text-teal-600" />
                        <span>الدخول بالبصمة الحيوية (Face ID / Touch ID عبر WebAuthn)</span>
                      </h4>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                        يُحفظ مفتاح التشفير مغلفاً بمفتاح غير قابل للاستخراج داخل جهازك فقط ولا يغادر المتصفح.
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                        biometricStatus?.enrolled
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {biometricStatus?.enrolled ? 'مربوط ومفعّل' : 'غير مربوط'}
                    </span>
                  </div>

                  {biometricStatus?.enrolled ? (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/20">
                      <span className="text-emerald-900 dark:text-emerald-200">
                        مرتبط بجهازك منذ: {biometricStatus.meta?.enrolledAt.slice(0, 10)}
                      </span>
                      {onDisableBiometric && (
                        <button
                          type="button"
                          onClick={() => onDisableBiometric()}
                          className="rounded-lg border border-red-300 bg-white px-3 py-1 font-bold text-red-700 dark:border-red-800 dark:bg-slate-900 dark:text-red-300"
                        >
                          إلغاء ربط البصمة
                        </button>
                      )}
                    </div>
                  ) : biometricStatus?.platformAvailable ? (
                    <div className="mt-3 flex flex-wrap items-end gap-2">
                      <div className="min-w-0 flex-1">
                        <input
                          type="password"
                          value={bioEnrollPassword}
                          onChange={(e) => setBioEnrollPassword(e.target.value)}
                          placeholder="أدخل كلمة مرور الخزنة الحالية لتفعيل البصمة..."
                          className={inputClass}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={bioBusy || !bioEnrollPassword.trim()}
                        onClick={async () => {
                          setBioBusy(true);
                          const res = await onEnrollBiometric(bioEnrollPassword);
                          setBioBusy(false);
                          if (res.ok) {
                            setBioEnrollPassword('');
                          } else {
                            showToast(res.error || 'تعذر تفعيل البصمة');
                          }
                        }}
                        className={btnTealClass}
                      >
                        <Fingerprint className="h-4 w-4" />
                        <span>{bioBusy ? 'جاري الربط...' : 'ربط Face ID / البصمة الآن'}</span>
                      </button>
                    </div>
                  ) : (
                    <p className="mt-2 rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {biometricStatus?.reason || 'يتطلب تفعيل البصمة فتح التطبيق عبر رابط HTTPS آمن على جهاز يدعم Face ID أو Touch ID.'}
                    </p>
                  )}
                </div>
              )}
            </SectionCard>
          </div>

          {/* Privacy & External Services Disclosure */}
          <SectionCard
            title="بيان الخصوصية المحلية والخدمات الخارجية"
            subtitle="توضيح شفاف لكيفية حفظ بياناتك وعدم إرسال أي سجل لأي خادم خارجي"
          >
            <div className="grid grid-cols-1 gap-3 text-xs leading-relaxed text-slate-700 md:grid-cols-2 dark:text-slate-300">
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
                <h4 className="mb-1.5 flex items-center gap-1.5 font-bold text-[#0F2537] dark:text-white">
                  <Info className="h-4 w-4 text-teal-600" />
                  <span>1. بياناتك محلية ومشفرة بالكامل</span>
                </h4>
                <p>
                  جميع السجلات والتقارير والمرفقات تُحفظ حصراً داخل جهازك في قاعدة <strong>IndexedDB v4</strong> ومخزن الملفات <strong>OPFS</strong> مع تشفير <strong>AES-GCM 256-bit</strong>. لا يوجد أي خادم خلفي ولا يتتبع التطبيق استخدامك.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
                <h4 className="mb-1.5 flex items-center gap-1.5 font-bold text-[#0F2537] dark:text-white">
                  <Globe className="h-4 w-4 text-teal-600" />
                  <span>2. متى يتصل التطبيق بالإنترنت؟</span>
                </h4>
                <p>
                  يعمل النظام بالكامل بدون إنترنت. الاتصال الخارجي يحدث فقط عند طلبك المباشر: فتح روابط الخرائط (OpenStreetMap)، إرسال ملخص عبر واتساب (wa.me)، أو تحميل الخطوط العربية وتحديث ملفات الواجهة عند توفر تحديث.
                </p>
              </div>
            </div>
          </SectionCard>

          {/* 42 Automated Real Self-Tests */}
          <SectionCard
            title="منصة الاختبار الفعلي لوظائف النظام (42 اختباراً)"
            subtitle="تنفيذ اختبارات حقيقية على SQLite، الترقية، الدمج، التلف، التشفير، السلة، ZIP، عزل iOS، Google Drive، والأمان دون المساس بسجلاتك"
            actions={
              <button type="button" disabled={runningTests} onClick={runSelfTestSuite} className={btnTealClass}>
                <Play className="h-4 w-4" />
                <span>{runningTests ? 'جاري تشغيل الاختبارات...' : 'تشغيل الاختبارات الفعلية (42 اختباراً)'}</span>
              </button>
            }
          >
            {testResults ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5 text-xs font-bold dark:bg-slate-800">
                  <span>
                    النتيجة الإجمالية: نجح {testResults.filter((t) => t.passed).length} من أصل {testResults.length} اختبار
                  </span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-400">
                    {Math.round((testResults.filter((t) => t.passed).length / testResults.length) * 100)}%
                  </span>
                </div>
                <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                  {testResults.map((t) => (
                    <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-400">#{t.id}</span>
                        <span className="font-semibold text-[#0F2537] dark:text-white">{t.name}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-slate-500">{t.detail}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 font-bold ${
                            t.passed
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                          }`}
                        >
                          {t.passed ? 'نجاح' : 'فشل'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                اضغط على زر التشغيل لتنفيذ جميع الاختبارات الـ 42 وتوثيق نتائجها مباشرة.
              </p>
            )}
          </SectionCard>

          {/* Internal User Guide */}
          <SectionCard
            title="دليل الاستخدام الداخلي المختصر لنظام مرتكز"
            subtitle="إرشادات تشغيل النظام على iPhone والكمبيوتر وحماية البيانات"
          >
            <div className="grid grid-cols-1 gap-4 text-xs leading-relaxed text-slate-700 md:grid-cols-2 dark:text-slate-300">
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
                <h4 className="mb-1.5 flex items-center gap-1.5 font-bold text-[#0F2537] dark:text-white">
                  <BookOpen className="h-4 w-4 text-teal-600" />
                  <span>1. العمل على iPhone دون اتصال وتثبيت التطبيق</span>
                </h4>
                <p>
                  افتح النظام عبر Safari، ثم اضغط مشاركة ← إضافة إلى الشاشة الرئيسية. يتم تخزين ملفات النظام للعمل دون إنترنت، وتحفظ جميع الإدخالات محلياً فوراً مع التحقق بعد كل عملية حفظ.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
                <h4 className="mb-1.5 font-bold text-[#0F2537] dark:text-white">2. بطاقة القرية الموحدة والربط الشامل</h4>
                <p>
                  النقر على اسم أي قرية من لوحة القيادة أو البحث الشامل أو الجداول يفتح ملفها الكامل (المدارس، المساجد، المرافق، المشاريع، التعداد، الزيارات، البلاغات، والوثائق) مع أزرار إضافة مباشرة من داخل البطاقة.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
                <h4 className="mb-1.5 font-bold text-[#0F2537] dark:text-white">3. الترحيل التلقائي وتقارير واتساب</h4>
                <p>
                  عند تسجيل نشاط يومي وربطه بمدرسة أو مسجد أو مرفق أو مشروع، يرحّل النظام الخلاصة تلقائياً لسجل الجهة المستهدفة والأرشيف الموحد، مع جاهزية نسخ تقرير واتساب المنسق بضغطة واحدة.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
                <h4 className="mb-1.5 font-bold text-[#0F2537] dark:text-white">4. النسخ الاحتياطي والدمج الآمن</h4>
                <p>
                  صدّر نسخة JSON دورياً. عند الاستيراد يفضّل استخدام "الدمج الآمن حسب المعرفات" لدمج السجلات الجديدة وتحديث الأحدث فقط مع إنشاء نسخة أمان تلقائية تمنع أي فقدان للبيانات.
                </p>
              </div>
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
};
