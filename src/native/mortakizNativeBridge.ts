import { Capacitor, registerPlugin } from '@capacitor/core';

export interface SandboxDiagnosticsResult {
  platform: string;
  databaseDirectory: string;
  vaultFilesDirectory: string;
  documentsDirectory: string;
  independentFromSafari: boolean;
  freeStorageBytes: number;
  totalStorageBytes: number;
}

export type HapticStyle = 'light' | 'medium' | 'success' | 'warning' | 'error';

export interface MortakizNativeVaultPluginInterface {
  setKeychainItem(options: { key: string; value: string }): Promise<{ ok: boolean }>;
  getKeychainItem(options: { key: string }): Promise<{ value: string | null }>;
  deleteKeychainItem(options: { key: string }): Promise<{ ok: boolean }>;
  setNativePref(options: { key: string; value: string }): Promise<{ ok: boolean }>;
  getNativePref(options: { key: string }): Promise<{ value: string | null }>;
  deleteNativePref(options: { key: string }): Promise<{ ok: boolean }>;
  isBiometricAvailable(): Promise<{
    available: boolean;
    biometryType: 'faceID' | 'touchID' | 'opticID' | 'none';
    reason?: string;
  }>;
  authenticateWithBiometrics(options: { reason?: string }): Promise<{ ok: boolean; error?: string }>;
  getSandboxDiagnostics(): Promise<SandboxDiagnosticsResult>;
  shareFileFromSandbox(options: {
    relativePath: string;
    directory?: 'data' | 'documents';
  }): Promise<{ ok: boolean }>;
  shareText(options: { text: string; title?: string }): Promise<{ ok: boolean }>;
  triggerHaptic(options: { style?: HapticStyle }): Promise<{ ok: boolean }>;
  openExternalUrl(options: { url: string }): Promise<{ ok: boolean }>;
}

export const MortakizNativeVault = registerPlugin<MortakizNativeVaultPluginInterface>('MortakizNativeVault');

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeIos(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
  } catch {
    return false;
  }
}

export function getRuntimePlatformLabel(): 'ios-native' | 'android-native' | 'web-browser' {
  if (!isNativePlatform()) return 'web-browser';
  return Capacitor.getPlatform() === 'ios' ? 'ios-native' : 'android-native';
}

export function triggerIosHaptic(style: HapticStyle = 'light'): void {
  if (!isNativeIos()) return;
  MortakizNativeVault.triggerHaptic({ style }).catch(() => {});
}

export async function openIosExternalUrl(url: string): Promise<boolean> {
  if (!isNativeIos()) return false;
  try {
    const res = await MortakizNativeVault.openExternalUrl({ url });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}
