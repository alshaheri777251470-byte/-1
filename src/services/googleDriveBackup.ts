import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];
const DRIVE_BACKUP_FOLDER_NAME = 'Mortakiz Backups';

export interface CloudDriveUser {
  displayName: string;
  email: string;
  photoURL?: string;
}

export interface CloudDriveBackupFile {
  id: string;
  name: string;
  sizeBytes: number;
  modifiedTime: string;
  mimeType: string;
  sha256?: string;
  schemaVersion?: string;
  encrypted?: boolean;
  app?: string;
}

export interface DriveAuthConfigStatus {
  mode: 'firebase' | 'gis' | 'unconfigured';
  configured: boolean;
  reason?: string;
}

interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
}

interface GisTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GisGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (resp: GisTokenResponse) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => {
        requestAccessToken: (opts?: { prompt?: string }) => void;
      };
      revoke?: (token: string, done?: () => void) => void;
    };
  };
}

// Optional dynamic lookup so missing firebase-applet-config.json never breaks Vite/TypeScript build
const optionalFirebaseConfigs = import.meta.glob('/firebase-applet-config.json', {
  eager: true,
}) as Record<string, { default?: Partial<FirebaseWebConfig> } | Partial<FirebaseWebConfig>>;

function resolveFirebaseConfig(): FirebaseWebConfig | null {
  const fileMod = optionalFirebaseConfigs['/firebase-applet-config.json'];
  const fromFile: Partial<FirebaseWebConfig> | undefined =
    fileMod && 'default' in fileMod ? fileMod.default : (fileMod as Partial<FirebaseWebConfig> | undefined);
  if (fromFile?.apiKey && fromFile?.authDomain && fromFile?.projectId) {
    return {
      apiKey: fromFile.apiKey,
      authDomain: fromFile.authDomain,
      projectId: fromFile.projectId,
      appId: fromFile.appId,
    };
  }

  const envApiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const envAuthDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
  const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const envAppId = import.meta.env.VITE_FIREBASE_APP_ID;
  if (envApiKey && envAuthDomain && envProjectId) {
    return {
      apiKey: String(envApiKey),
      authDomain: String(envAuthDomain),
      projectId: String(envProjectId),
      appId: envAppId ? String(envAppId) : undefined,
    };
  }
  return null;
}

function resolveGisClientId(): string | null {
  const id = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  return id && String(id).trim().length > 10 ? String(id).trim() : null;
}

export function getDriveAuthConfigStatus(): DriveAuthConfigStatus {
  if (resolveFirebaseConfig()) {
    return { mode: 'firebase', configured: true };
  }
  if (resolveGisClientId()) {
    return { mode: 'gis', configured: true };
  }
  return {
    mode: 'unconfigured',
    configured: false,
    reason:
      'يتطلب ربط Google Drive تفعيل إعدادات عميل OAuth في المشروع (VITE_GOOGLE_CLIENT_ID أو firebase-applet-config.json). يمكنك الاستمرار في حفظ واستعادة النسخ المشفرة محلياً وفي تطبيق الملفات حتى إتمام التهيئة.',
  };
}

// Strict in-memory token cache (never stored in localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let cachedUser: CloudDriveUser | null = null;
let isSigningIn = false;

function getOrInitFirebaseAuth() {
  const cfg = resolveFirebaseConfig();
  if (!cfg) return null;
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(cfg);
  return getAuth(app);
}

export function initDriveAuthListener(
  onAuthenticated: (user: CloudDriveUser, accessToken: string) => void,
  onSignedOut: () => void
): () => void {
  const auth = getOrInitFirebaseAuth();
  if (!auth) {
    if (cachedUser && cachedAccessToken) {
      onAuthenticated(cachedUser, cachedAccessToken);
    } else {
      onSignedOut();
    }
    return () => {};
  }

  return onAuthStateChanged(auth, (fbUser: User | null) => {
    if (fbUser && cachedAccessToken) {
      const mapped: CloudDriveUser = {
        displayName: fbUser.displayName || fbUser.email || 'حساب Google',
        email: fbUser.email || '',
        photoURL: fbUser.photoURL || undefined,
      };
      cachedUser = mapped;
      onAuthenticated(mapped, cachedAccessToken);
    } else if (!fbUser || !isSigningIn) {
      cachedAccessToken = null;
      cachedUser = null;
      onSignedOut();
    }
  });
}

async function ensureGisScriptLoaded(): Promise<void> {
  if (typeof window === 'undefined') throw new Error('غير متاح خارج المتصفح');
  const g = (window as unknown as { google?: GisGlobal }).google;
  if (g?.accounts?.oauth2) return;

  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-mortakiz-gis="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('تعذر تحميل مكتبة تسجيل الدخول من Google')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.mortakizGis = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('تعذر الاتصال بخدمة Google للمصادقة (تأكد من الاتصال بالإنترنت)'));
    document.head.appendChild(script);
  });
}

async function fetchGoogleUserInfo(accessToken: string): Promise<CloudDriveUser> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    return { displayName: 'حساب Google المرتبط', email: '' };
  }
  const data = (await res.json()) as { name?: string; email?: string; picture?: string };
  return {
    displayName: data.name || data.email || 'حساب Google',
    email: data.email || '',
    photoURL: data.picture,
  };
}

export async function signInWithGoogleDrive(): Promise<{ user: CloudDriveUser; accessToken: string }> {
  const fbAuth = getOrInitFirebaseAuth();
  if (fbAuth) {
    isSigningIn = true;
    try {
      const provider = new GoogleAuthProvider();
      SCOPES.forEach((scope) => provider.addScope(scope));
      const result = await signInWithPopup(fbAuth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('لم يتم استلام رمز الوصول من Google Drive');
      }
      cachedAccessToken = credential.accessToken;
      const user: CloudDriveUser = {
        displayName: result.user.displayName || result.user.email || 'حساب Google',
        email: result.user.email || '',
        photoURL: result.user.photoURL || undefined,
      };
      cachedUser = user;
      return { user, accessToken: credential.accessToken };
    } finally {
      isSigningIn = false;
    }
  }

  const clientId = resolveGisClientId();
  if (!clientId) {
    throw new Error(
      'لم يتم العثور على إعدادات عميل Google OAuth في البيئة الحالية (VITE_GOOGLE_CLIENT_ID أو firebase-applet-config.json).'
    );
  }

  await ensureGisScriptLoaded();
  const g = (window as unknown as { google?: GisGlobal }).google;
  if (!g?.accounts?.oauth2) {
    throw new Error('واجهة Google Identity Services غير متاحة حالياً.');
  }

  const token = await new Promise<string>((resolve, reject) => {
    const tokenClient = g.accounts!.oauth2!.initTokenClient({
      client_id: clientId,
      scope: `${SCOPES.join(' ')} https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile`,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'فشل تفويض Google Drive'));
          return;
        }
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || 'تم إلغاء نافذة تسجيل الدخول'));
      },
    });
    tokenClient.requestAccessToken({ prompt: 'consent' });
  });

  cachedAccessToken = token;
  const user = await fetchGoogleUserInfo(token);
  cachedUser = user;
  return { user, accessToken: token };
}

export async function signOutGoogleDrive(): Promise<void> {
  const tokenToRevoke = cachedAccessToken;
  cachedAccessToken = null;
  cachedUser = null;

  const fbAuth = getOrInitFirebaseAuth();
  if (fbAuth) {
    await signOut(fbAuth).catch(() => {});
  }

  const g = (window as unknown as { google?: GisGlobal }).google;
  if (tokenToRevoke && g?.accounts?.oauth2?.revoke) {
    await new Promise<void>((resolve) => {
      g.accounts!.oauth2!.revoke!(tokenToRevoke, () => resolve());
    });
  }
}

export function getInMemoryDriveToken(): string | null {
  return cachedAccessToken;
}

export function clearInMemoryDriveSession(): void {
  cachedAccessToken = null;
  cachedUser = null;
}

async function driveFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.headers || {}),
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('انتهت صلاحية جلسة Google Drive (401). يرجى تسجيل الدخول مجدداً.');
  }
  return res;
}

export async function ensureBackupFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent(
    `name='${DRIVE_BACKUP_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&spaces=drive`,
    accessToken
  );
  if (!searchRes.ok) {
    throw new Error('تعذر البحث عن مجلد النسخ الاحتياطية في Google Drive');
  }
  const searchData = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: DRIVE_BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    throw new Error('تعذر إنشاء مجلد Mortakiz Backups في Google Drive');
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function listCloudBackups(accessToken: string): Promise<CloudDriveBackupFile[]> {
  const folderId = await ensureBackupFolder(accessToken);
  const query = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const fields = encodeURIComponent('files(id,name,size,modifiedTime,mimeType,appProperties)');
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=${fields}&orderBy=modifiedTime desc&pageSize=30`,
    accessToken
  );
  if (!res.ok) {
    throw new Error('تعذر جلب قائمة النسخ الاحتياطية من Google Drive');
  }
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      size?: string;
      modifiedTime?: string;
      mimeType?: string;
      appProperties?: Record<string, string>;
    }>;
  };
  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    sizeBytes: Number(f.size || 0),
    modifiedTime: f.modifiedTime || '',
    mimeType: f.mimeType || 'application/octet-stream',
    sha256: f.appProperties?.sha256,
    schemaVersion: f.appProperties?.schemaVersion,
    encrypted: f.appProperties?.encrypted === 'true',
    app: f.appProperties?.app,
  }));
}

export async function uploadBackupToGoogleDrive(
  accessToken: string,
  options: {
    fileName: string;
    blob: Blob;
    sha256: string;
    schemaVersion: number;
    encrypted: boolean;
  }
): Promise<CloudDriveBackupFile> {
  const folderId = await ensureBackupFolder(accessToken);
  const metadata = {
    name: options.fileName,
    parents: [folderId],
    mimeType: options.blob.type || 'application/octet-stream',
    appProperties: {
      app: 'Mortakiz',
      sha256: options.sha256,
      schemaVersion: String(options.schemaVersion),
      encrypted: options.encrypted ? 'true' : 'false',
    },
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', options.blob, options.fileName);

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,modifiedTime,mimeType,appProperties',
    accessToken,
    {
      method: 'POST',
      body: form,
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`فشل رفع النسخة إلى Google Drive (${res.status}): ${errText || 'خطأ في الرفع'}`);
  }
  const f = (await res.json()) as {
    id: string;
    name: string;
    size?: string;
    modifiedTime?: string;
    mimeType?: string;
    appProperties?: Record<string, string>;
  };
  return {
    id: f.id,
    name: f.name,
    sizeBytes: Number(f.size || options.blob.size),
    modifiedTime: f.modifiedTime || new Date().toISOString(),
    mimeType: f.mimeType || options.blob.type,
    sha256: f.appProperties?.sha256 || options.sha256,
    schemaVersion: f.appProperties?.schemaVersion || String(options.schemaVersion),
    encrypted: f.appProperties?.encrypted === 'true' || options.encrypted,
    app: 'Mortakiz',
  };
}

export async function downloadCloudBackupFile(
  accessToken: string,
  fileId: string
): Promise<ArrayBuffer> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
  if (!res.ok) {
    throw new Error('تعذر تنزيل ملف النسخة الاحتياطية من Google Drive');
  }
  return res.arrayBuffer();
}

export async function deleteCloudBackupFile(accessToken: string, fileId: string): Promise<void> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    accessToken,
    { method: 'DELETE' }
  );
  if (!res.ok) {
    throw new Error('تعذر حذف النسخة من Google Drive');
  }
}
