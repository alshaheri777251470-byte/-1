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

export interface MortakizNativeVaultPluginInterface {
  setKeychainItem(options: { key: string; value: string }): Promise<{ ok: boolean }>;
  getKeychainItem(options: { key: string }): Promise<{ value: string | null }>;
  deleteKeychainItem(options: { key: string }): Promise<{ ok: boolean }>;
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
