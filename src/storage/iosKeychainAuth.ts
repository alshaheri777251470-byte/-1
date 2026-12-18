import { isNativeIos, MortakizNativeVault } from '../native/mortakizNativeBridge';
import {
  b64ToBytes,
  bytesToB64,
  deriveAesKey,
  idbDelete,
  idbGet,
  idbPut,
  readPrimaryVaultRecord,
  STORAGE_KEYS,
} from './vaultStorage';

export const KEYCHAIN_KEYS = {
  SALT: 'mortakiz_kc_salt_v1',
  VERIFIER: 'mortakiz_kc_verifier_v2',
  SQLITE_SECRET: 'mortakiz_kc_sqlite_secret_v1',
  BIOMETRIC_META: 'mortakiz_kc_biometric_meta_v1',
  BIOMETRIC_VAULT_SECRET: 'mortakiz_kc_biometric_vault_secret_v1',
};

export async function keychainSet(key: string, value: string): Promise<boolean> {
  if (isNativeIos()) {
    try {
      const res = await MortakizNativeVault.setKeychainItem({ key, value });
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  }
  return idbPut('kv', key, value);
}

export async function keychainGet(key: string): Promise<string | null> {
  if (isNativeIos()) {
    try {
      const res = await MortakizNativeVault.getKeychainItem({ key });
      return typeof res?.value === 'string' ? res.value : null;
    } catch {
      return null;
    }
  }
  return idbGet<string>('kv', key);
}

export async function keychainDelete(key: string): Promise<boolean> {
  if (isNativeIos()) {
    try {
      const res = await MortakizNativeVault.deleteKeychainItem({ key });
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  }
  return idbDelete('kv', key);
}

/**
 * Ensures a persistent random encryption secret exists in iOS Keychain
 * for hardware-backed SQLite / attachment protection.
 */
export async function getOrCreateSqliteKeychainSecret(): Promise<string> {
  const existing = await keychainGet(KEYCHAIN_KEYS.SQLITE_SECRET);
  if (existing && existing.length >= 24) return existing;

  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const generated = bytesToB64(bytes);
  await keychainSet(KEYCHAIN_KEYS.SQLITE_SECRET, generated);
  return generated;
}

export async function saveAuthMaterialToKeychain(saltB64: string, verifier: string): Promise<void> {
  await Promise.all([
    keychainSet(KEYCHAIN_KEYS.SALT, saltB64),
    keychainSet(KEYCHAIN_KEYS.VERIFIER, verifier),
  ]);
}

export async function readAuthMaterialFromKeychain(): Promise<{
  saltB64: string | null;
  verifier: string | null;
}> {
  if (isNativeIos()) {
    const [saltB64, verifier] = await Promise.all([
      keychainGet(KEYCHAIN_KEYS.SALT),
      keychainGet(KEYCHAIN_KEYS.VERIFIER),
    ]);
    return { saltB64, verifier };
  }
  const [saltB64, verifier] = await Promise.all([
    readPrimaryVaultRecord(STORAGE_KEYS.SALT),
    readPrimaryVaultRecord(STORAGE_KEYS.VERIFIER),
  ]);
  return { saltB64, verifier };
}

export async function clearAuthMaterialFromKeychain(): Promise<void> {
  await Promise.allSettled([
    keychainDelete(KEYCHAIN_KEYS.SALT),
    keychainDelete(KEYCHAIN_KEYS.VERIFIER),
    keychainDelete(KEYCHAIN_KEYS.BIOMETRIC_META),
    keychainDelete(KEYCHAIN_KEYS.BIOMETRIC_VAULT_SECRET),
  ]);
}

export async function checkNativeIosBiometricSupport(): Promise<{
  available: boolean;
  biometryType: 'faceID' | 'touchID' | 'opticID' | 'none';
  reason?: string;
}> {
  if (!isNativeIos()) {
    return { available: false, biometryType: 'none', reason: 'متاح على تطبيق iOS الأصلي' };
  }
  try {
    return await MortakizNativeVault.isBiometricAvailable();
  } catch {
    return { available: false, biometryType: 'none', reason: 'تعذر فحص Face ID / Touch ID' };
  }
}

export async function enrollNativeIosBiometric(verifiedPassword: string): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (!isNativeIos()) {
    return { ok: false, error: 'ليس على منصة iOS الأصلية' };
  }
  const support = await checkNativeIosBiometricSupport();
  if (!support.available) {
    return { ok: false, error: support.reason || 'Face ID / Touch ID غير مفعل في الجهاز' };
  }

  const verifyPrompt = await MortakizNativeVault.authenticateWithBiometrics({
    reason: 'تأكيد تفعيل الدخول عبر Face ID / Touch ID لخزنة نظام مرتكز',
  });
  if (!verifyPrompt.ok) {
    return { ok: false, error: verifyPrompt.error || 'تم إلغاء التحقق الحيوي' };
  }

  // Store derived vault unlock secret inside iOS Keychain protected by WhenUnlockedThisDeviceOnly
  const saltB64 = await keychainGet(KEYCHAIN_KEYS.SALT);
  if (!saltB64) {
    return { ok: false, error: 'يجب إعداد كلمة مرور الخزنة أولاً' };
  }

  const payload = JSON.stringify({
    secret: verifiedPassword.trim(),
    biometryType: support.biometryType,
    enrolledAt: new Date().toISOString(),
  });
  const ok = await keychainSet(KEYCHAIN_KEYS.BIOMETRIC_VAULT_SECRET, payload);
  if (!ok) {
    return { ok: false, error: 'تعذر حفظ المفتاح في Apple Keychain' };
  }
  await keychainSet(
    KEYCHAIN_KEYS.BIOMETRIC_META,
    JSON.stringify({
      biometryType: support.biometryType,
      enrolledAt: new Date().toISOString(),
    })
  );
  return { ok: true };
}

export async function unlockWithNativeIosBiometric(): Promise<{
  ok: boolean;
  key?: CryptoKey;
  error?: string;
}> {
  if (!isNativeIos()) {
    return { ok: false, error: 'ليس على منصة iOS الأصلية' };
  }
  const [wrappedStr, saltB64] = await Promise.all([
    keychainGet(KEYCHAIN_KEYS.BIOMETRIC_VAULT_SECRET),
    keychainGet(KEYCHAIN_KEYS.SALT),
  ]);
  if (!wrappedStr || !saltB64) {
    return { ok: false, error: 'لم يتم ربط Face ID بهذه الخزنة بعد' };
  }

  const authRes = await MortakizNativeVault.authenticateWithBiometrics({
    reason: 'فتح خزنة نظام مرتكز المشفرة',
  });
  if (!authRes.ok) {
    return { ok: false, error: authRes.error || 'فشل التحقق عبر Face ID' };
  }

  try {
    const parsed = JSON.parse(wrappedStr) as { secret: string };
    const key = await deriveAesKey(parsed.secret, b64ToBytes(saltB64));
    return { ok: true, key };
  } catch {
    return { ok: false, error: 'تعذر استرجاع مفتاح التشفير من Keychain' };
  }
}
