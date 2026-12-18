import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudUpload,
  Download,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useSecurity } from '../context/SecurityContext';
import {
  CloudDriveBackupFile,
  CloudDriveUser,
  deleteCloudBackupFile,
  downloadCloudBackupFile,
  getDriveAuthConfigStatus,
  getInMemoryDriveToken,
  initDriveAuthListener,
  listCloudBackups,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  uploadBackupToGoogleDrive,
} from '../services/googleDriveBackup';
import { sha256Hex } from '../storage/vaultStorage';
import { MortakizState } from '../types/mortakiz';
import { getTodayInfo } from '../utils/dateAndId';
import { exportFullBackupZip } from '../utils/zipBackup';
import { btnDangerClass, btnOutlineClass, btnTealClass, inputClass, SectionCard } from './UIPrimitives';

interface GoogleDriveBackupCardProps {
  state: MortakizState;
  onBackupLoadedForVerification: (buffer: ArrayBuffer, fileName: string) => Promise<void>;
  onMarkZipBackupExported?: () => void;
  onLogAction?: (summary: string) => void;
  showToast: (msg: string) => void;
}

export const GoogleDriveBackupCard: React.FC<GoogleDriveBackupCardProps> = ({
  state,
  onBackupLoadedForVerification,
  onMarkZipBackupExported,
  onLogAction,
  showToast,
}) => {
  const { activeKey, requestOwnerPermission } = useSecurity();
  const [authConfig] = useState(() => getDriveAuthConfigStatus());
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [user, setUser] = useState<CloudDriveUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() => getInMemoryDriveToken());
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [cloudFiles, setCloudFiles] = useState<CloudDriveBackupFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);

  const [showUploadConfirm, setShowUploadConfirm] = useState(false);
  const [cloudPassword, setCloudPassword] = useState('');
  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<CloudDriveBackupFile | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const refreshCloudList = useCallback(async (token: string) => {
    setLoadingFiles(true);
    setFilesError(null);
    try {
      const files = await listCloudBackups(token);
      setCloudFiles(files);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر قراءة ملفات النسخ من Google Drive';
      setFilesError(msg);
      if (msg.includes('401')) {
        setAccessToken(null);
        setUser(null);
      }
    } finally {
      setLoadingFiles(false);
    }
  }, []);

  useEffect(() => {
    const unsub = initDriveAuthListener(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        setIsCheckingAuth(false);
        refreshCloudList(token).catch(() => {});
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setCloudFiles([]);
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, [refreshCloudList]);

  const handleGoogleSignIn = async () => {
    setAuthNotice(null);
    setIsSigningIn(true);
    try {
      const res = await signInWithGoogleDrive();
      setUser(res.user);
      setAccessToken(res.accessToken);
      await refreshCloudList(res.accessToken);
      showToast('تم ربط حساب Google Drive بنجاح');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر Google';
      setAuthNotice(msg);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogleDrive();
    setUser(null);
    setAccessToken(null);
    setCloudFiles([]);
    setConfirmDeleteFile(null);
    setShowUploadConfirm(false);
    showToast('تم فصل جلسة Google Drive من الذاكرة بأمان');
  };

  const handleUploadEncryptedZip = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) {
      setAuthNotice('يرجى تسجيل الدخول إلى Google Drive أولاً.');
      return;
    }
    if (cloudPassword.trim().length < 6) {
      showToast('أدخل كلمة مرور من 6 خانات على الأقل لتشفير النسخة قبل رفعها السحابي');
      return;
    }

    requestOwnerPermission('رفع نسخة احتياطية مشفرة (ZIP) إلى Google Drive', async () => {
      setUploading(true);
      try {
        const { blob, manifest } = await exportFullBackupZip(state, activeKey, cloudPassword.trim());
        const fileName = `mortakiz_cloud_encrypted_${getTodayInfo().iso}_${Date.now().toString(36)}.zip`;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const shaHex = await sha256Hex(`${manifest.databaseChecksum}:${bytes.byteLength}`);

        await uploadBackupToGoogleDrive(accessToken, {
          fileName,
          blob,
          sha256: shaHex,
          schemaVersion: state.meta.schemaVersion,
          encrypted: true,
        });

        setCloudPassword('');
        setShowUploadConfirm(false);
        onMarkZipBackupExported?.();
        onLogAction?.(`رفع نسخة احتياطية مشفرة إلى Google Drive (${fileName})`);
        await refreshCloudList(accessToken);
        showToast('تم تشفير النسخة ورفعها إلى مجلد Mortakiz Backups في Google Drive بنجاح');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'فشل رفع النسخة إلى Google Drive';
        setFilesError(msg);
        showToast(`⚠️ ${msg}`);
      } finally {
        setUploading(false);
      }
    });
  };

  const handleDownloadAndInspect = async (file: CloudDriveBackupFile) => {
    if (!accessToken) return;
    setDownloadingId(file.id);
    setFilesError(null);
    try {
      const buffer = await downloadCloudBackupFile(accessToken, file.id);
      await onBackupLoadedForVerification(buffer, file.name);
      showToast(`تم تنزيل "${file.name}" — اختر الدمج الآمن أو الاستبدال من مربع التحقق أدناه`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تنزيل النسخة من Google Drive';
      setFilesError(msg);
      showToast(`⚠️ ${msg}`);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmDeleteCloudFile = async () => {
    if (!accessToken || !confirmDeleteFile) return;
    setDeletingId(confirmDeleteFile.id);
    try {
      await deleteCloudBackupFile(accessToken, confirmDeleteFile.id);
      onLogAction?.(`حذف نسخة سحابية من Google Drive: ${confirmDeleteFile.name}`);
      setConfirmDeleteFile(null);
      await refreshCloudList(accessToken);
      showToast('تم حذف النسخة من Google Drive');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حذف الملف من Google Drive';
      setFilesError(msg);
      showToast(`⚠️ ${msg}`);
    } finally {
      setDeletingId(null);
    }
  };

  const needsAuth = !accessToken || !user;

  return (
    <SectionCard
      title="النسخ الاحتياطي السحابي المشفر عبر Google Drive (اختياري)"
      subtitle="مزامنة ورفع نسخ احتياطية مشفرة (AES-GCM) إلى مجلد Mortakiz Backups في حسابك فقط عند اتصالك وطلبك المباشر"
      actions={
        !needsAuth ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingFiles}
              onClick={() => accessToken && refreshCloudList(accessToken)}
              className={btnOutlineClass}
            >
              <RefreshCw className={`h-4 w-4 ${loadingFiles ? 'animate-spin' : ''}`} />
              <span>تحديث القائمة</span>
            </button>
            <button
              type="button"
              onClick={() => setShowUploadConfirm((v) => !v)}
              className={btnTealClass}
            >
              <CloudUpload className="h-4 w-4" />
              <span>رفع نسخة مشفرة إلى Drive</span>
            </button>
            <button type="button" onClick={handleGoogleSignOut} className={btnOutlineClass}>
              <LogOut className="h-4 w-4 text-red-600" />
              <span>فصل الحساب</span>
            </button>
          </div>
        ) : undefined
      }
    >
      {isCheckingAuth ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-4 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
          <span>جاري التحقق من حالة ربط Google Drive...</span>
        </div>
      ) : needsAuth ? (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-teal-700 shadow-xs dark:bg-slate-900 dark:text-teal-400">
              <Cloud className="h-5 w-5" />
            </div>
            <div className="space-y-1 text-xs">
              <p className="font-bold text-[#0F2537] dark:text-white">
                ربط Google Drive للنسخ السحابي المشفر (نطاق drive.file فقط)
              </p>
              <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                يصل التطبيق فقط إلى الملفات التي ينشئها داخل مجلد <strong>Mortakiz Backups</strong>، وتُشفّر البيانات والمرفقات محلياً بـ <strong>AES-GCM 256-bit</strong> قبل الرفع. لا تُحفظ رموز الدخول في التخزين الدائم.
              </p>
            </div>
          </div>

          {!authConfig.configured && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
              <span>{authConfig.reason}</span>
            </div>
          )}

          {authNotice && (
            <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{authNotice}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={isSigningIn || !authConfig.configured}
              onClick={handleGoogleSignIn}
              className="gsi-material-button inline-flex min-h-[44px] items-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper flex items-center gap-2.5">
                <div className="gsi-material-button-icon h-5 w-5 shrink-0">
                  <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isSigningIn ? 'جاري تسجيل الدخول...' : 'Sign in with Google'}
                </span>
              </div>
            </button>
            <span className="text-[11px] text-slate-500">
              يعمل التطبيق بالكامل دون إنترنت حتى لو لم يتم ربط السحابة.
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <div>
                <p className="font-bold text-[#0F2537] dark:text-white">{user.displayName}</p>
                {user.email && <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300">{user.email}</p>}
              </div>
            </div>
            <span className="rounded-lg bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
              متصل بـ Google Drive (drive.file)
            </span>
          </div>

          {showUploadConfirm && (
            <form
              onSubmit={handleUploadEncryptedZip}
              className="rounded-xl border border-teal-300 bg-teal-50/70 p-4 dark:border-teal-800 dark:bg-teal-950/30"
            >
              <p className="text-xs font-bold text-[#0F2537] dark:text-white">
                تأكيد تشفير ورفع حزمة ZIP كاملة إلى Google Drive
              </p>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                سيتم تشفير كافة السجلات والمرفقات محلياً بكلمة المرور التالية قبل رفعها إلى مجلد Mortakiz Backups.
              </p>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <div className="min-w-0 flex-1 sm:max-w-xs">
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={cloudPassword}
                    onChange={(e) => setCloudPassword(e.target.value)}
                    placeholder="كلمة مرور النسخة السحابية (6+ خانات)..."
                    className={inputClass}
                  />
                </div>
                <button type="submit" disabled={uploading} className={btnTealClass}>
                  <Lock className="h-4 w-4" />
                  <span>{uploading ? 'جاري التشفير والرفع...' : 'تأكيد التشفير والرفع الآن'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowUploadConfirm(false)}
                  className={btnOutlineClass}
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}

          {filesError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              <span>{filesError}</span>
              <button
                type="button"
                onClick={() => accessToken && refreshCloudList(accessToken)}
                className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-red-700"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {confirmDeleteFile && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50/80 p-3 text-xs dark:border-red-900 dark:bg-red-950/30">
              <span className="font-bold text-red-800 dark:text-red-200">
                هل أنت متأكد من حذف النسخة «{confirmDeleteFile.name}» نهائياً من Google Drive؟ لن تتأثر بيانات جهازك المحلية.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deletingId === confirmDeleteFile.id}
                  onClick={handleConfirmDeleteCloudFile}
                  className={btnDangerClass}
                >
                  {deletingId === confirmDeleteFile.id ? 'جاري الحذف...' : 'نعم، حذف من Drive'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteFile(null)}
                  className={btnOutlineClass}
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}

          {loadingFiles ? (
            <div className="space-y-2">
              <div className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
              <div className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
            </div>
          ) : cloudFiles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
              لا توجد نسخ احتياطية مرفوعة في مجلد Mortakiz Backups على Google Drive حتى الآن.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {cloudFiles.map((file) => (
                <div key={file.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
                  <div>
                    <p className="font-bold text-[#0F2537] dark:text-white">
                      {file.name} {file.encrypted ? '🔒' : ''}
                    </p>
                    <p className="text-slate-500">
                      {(file.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                      {file.modifiedTime ? file.modifiedTime.slice(0, 16).replace('T', ' ') : '-'}
                      {file.sha256 ? ` · SHA: ${file.sha256.slice(0, 10)}...` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={downloadingId === file.id}
                      onClick={() => handleDownloadAndInspect(file)}
                      className={btnOutlineClass}
                    >
                      <Download className="h-3.5 w-3.5 text-teal-700" />
                      <span>{downloadingId === file.id ? 'جاري التنزيل...' : 'تنزيل وفحص للاستعادة'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteFile(file)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-red-200 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
};
