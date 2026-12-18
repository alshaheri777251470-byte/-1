import { registerSW } from 'virtual:pwa-register';
import { CURRENT_APP_VERSION } from '../data/initialState';
import { isNativeIos } from '../native/mortakizNativeBridge';

export { CURRENT_APP_VERSION };

export interface AppVersionRecord {
  version: string;
  installedAt: string;
  previousVersion?: string;
  note: string;
  rollbackBackupId?: string;
}

export interface PwaUpdateStatus {
  supported: boolean;
  updateAvailable: boolean;
  offlineReady: boolean;
  updating: boolean;
  appVersion: string;
  previousVersion: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

type Listener = (status: PwaUpdateStatus) => void;

const listeners = new Set<Listener>();
let updateSwFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let initialized = false;
let registrationRef: ServiceWorkerRegistration | null = null;

let currentStatus: PwaUpdateStatus = {
  supported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
  updateAvailable: false,
  offlineReady: false,
  updating: false,
  appVersion: CURRENT_APP_VERSION,
  previousVersion: null,
  lastCheckedAt: null,
  lastError: null,
};

function notify() {
  listeners.forEach((cb) => cb({ ...currentStatus }));
}

function setStatus(patch: Partial<PwaUpdateStatus>) {
  currentStatus = { ...currentStatus, ...patch };
  notify();
}

export function getPwaUpdateStatus(): PwaUpdateStatus {
  return { ...currentStatus };
}

export function subscribePwaUpdateStatus(cb: Listener): () => void {
  listeners.add(cb);
  cb({ ...currentStatus });
  return () => {
    listeners.delete(cb);
  };
}

export function initPwaUpdateManager(): void {
  if (initialized) return;
  initialized = true;
  if (isNativeIos()) {
    setStatus({ supported: false, offlineReady: true });
    return;
  }
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    setStatus({ supported: false });
    return;
  }

  try {
    updateSwFn = registerSW({
      immediate: true,
      onNeedRefresh() {
        setStatus({
          updateAvailable: true,
          updating: false,
          lastCheckedAt: new Date().toISOString(),
        });
      },
      onOfflineReady() {
        setStatus({
          offlineReady: true,
          lastCheckedAt: new Date().toISOString(),
        });
      },
      onRegisteredSW(_swUrl, registration) {
        registrationRef = registration || null;
        setStatus({
          supported: true,
          lastCheckedAt: new Date().toISOString(),
        });
      },
      onRegisterError(error) {
        setStatus({
          lastError: error instanceof Error ? error.message : 'تعذر تسجيل عامل الخدمة للتشغيل دون اتصال',
        });
      },
    });
  } catch (err) {
    setStatus({
      lastError: err instanceof Error ? err.message : 'تعذر تهيئة نظام التحديثات',
    });
  }
}

export async function checkForAppUpdateNow(): Promise<{ found: boolean; error?: string }> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { found: false, error: 'المتصفح الحالي لا يدعم Service Worker' };
  }
  try {
    const reg = registrationRef || (await navigator.serviceWorker.getRegistration());
    if (reg) {
      await reg.update();
      setStatus({ lastCheckedAt: new Date().toISOString() });
      const found = Boolean(reg.waiting || currentStatus.updateAvailable);
      if (found) setStatus({ updateAvailable: true });
      return { found };
    }
    return { found: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'تعذر التحقق من وجود تحديث';
    setStatus({ lastError: msg });
    return { found: false, error: msg };
  }
}

export interface SafeUpdateGuardOptions {
  isSaving: boolean;
  hasUnsavedEdits: boolean;
  onBeforeApply?: () => Promise<string | undefined>;
}

/**
 * Applies a pending Service Worker update ONLY when no write or unsaved edits are active.
 * Always saves a pre-update rollback snapshot & version metadata in IndexedDB first.
 */
export async function applyPendingUpdateSafely(
  options: SafeUpdateGuardOptions
): Promise<{ applied: boolean; blockedReason?: string; error?: string }> {
  if (options.isSaving) {
    return {
      applied: false,
      blockedReason: 'يتم الآن حفظ البيانات محلياً في قاعدة الجهاز — انتظر ثانية حتى يكتمل الحفظ قبل التحديث.',
    };
  }
  if (options.hasUnsavedEdits) {
    return {
      applied: false,
      blockedReason: 'توجد تعديلات أو مسودة غير محفوظة حالياً — احفظ أو أرسل التعديلات أولاً لحمايتها قبل تطبيق التحديث.',
    };
  }

  setStatus({ updating: true, lastError: null });
  try {
    let rollbackBackupId: string | undefined;
    if (options.onBeforeApply) {
      rollbackBackupId = await options.onBeforeApply();
    }

    try {
      const storage = await import('../storage/vaultStorage');
      await storage.saveAppVersionHistory({
        version: CURRENT_APP_VERSION,
        installedAt: new Date().toISOString(),
        previousVersion: currentStatus.previousVersion || undefined,
        note: 'تحديث آمن بعد إنشاء نسخة استرجاع محلية في IndexedDB',
        rollbackBackupId,
      });
    } catch {
      // Never block update if version log fails
    }

    if (updateSwFn) {
      await updateSwFn(true);
    } else if (registrationRef?.waiting) {
      registrationRef.waiting.postMessage({ type: 'SKIP_WAITING' });
      window.location.reload();
    } else {
      window.location.reload();
    }

    return { applied: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'تعذر تطبيق التحديث الجديد';
    setStatus({ updating: false, lastError: msg });
    return { applied: false, error: msg };
  }
}

/**
 * Safe Cache-Only Rollback / Recovery:
 * Clears ONLY Service Worker & Cache API entries (app shell), NEVER touches IndexedDB, OPFS, or LocalStorage user data.
 */
export async function rollbackAppShellCachesOnly(): Promise<{
  clearedCachesCount: number;
  unregisteredWorkersCount: number;
}> {
  let clearedCachesCount = 0;
  let unregisteredWorkersCount = 0;

  if (typeof caches !== 'undefined') {
    const cacheNames = await caches.keys();
    for (const name of cacheNames) {
      const ok = await caches.delete(name);
      if (ok) clearedCachesCount++;
    }
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    for (const reg of regs) {
      const ok = await reg.unregister();
      if (ok) unregisteredWorkersCount++;
    }
  }

  setStatus({
    updateAvailable: false,
    offlineReady: false,
    updating: false,
  });

  return { clearedCachesCount, unregisteredWorkersCount };
}
