import React from 'react';
import { AlertTriangle, Download, RefreshCw, RotateCcw } from 'lucide-react';
import { isNativeIos } from '../native/mortakizNativeBridge';
import { sqliteGetMeta } from '../storage/sqliteDatabase';
import { readPrimaryVaultRecord, STORAGE_KEYS } from '../storage/vaultStorage';
import { shareOrDownloadBinaryFile } from '../utils/exporters';
import { rollbackAppShellCachesOnly } from '../utils/pwaUpdateManager';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  recoveringCache: boolean;
}

// Crash Handling boundary to prevent blank screens and allow instant recovery/backup export from SQLite or IndexedDB
export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '', recoveringCache: false };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'حدث خطأ غير متوقع في واجهة النظام.',
    };
  }

  handleEmergencyExport = async () => {
    try {
      let sqlVault: string | null = null;
      let sqlPlain: string | null = null;
      if (isNativeIos()) {
        sqlVault = await sqliteGetMeta('vault_state_v1').catch(() => null);
        sqlPlain = await sqliteGetMeta(STORAGE_KEYS.MORTAKIZ_PLAIN).catch(() => null);
      }
      const idbPlain = await readPrimaryVaultRecord(STORAGE_KEYS.MORTAKIZ_PLAIN);
      const idbVault = await readPrimaryVaultRecord(STORAGE_KEYS.VAULT);
      const raw =
        sqlVault ||
        sqlPlain ||
        idbPlain ||
        idbVault ||
        localStorage.getItem(STORAGE_KEYS.MORTAKIZ_PLAIN) ||
        localStorage.getItem(STORAGE_KEYS.VAULT) ||
        localStorage.getItem(STORAGE_KEYS.LEGACY_YAUMI) ||
        '{}';
      const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
      const todayLocal = new Date();
      const dateStr = `${todayLocal.getFullYear()}-${String(todayLocal.getMonth() + 1).padStart(2, '0')}-${String(todayLocal.getDate()).padStart(2, '0')}`;
      await shareOrDownloadBinaryFile(
        blob,
        `mortakiz_emergency_backup_${dateStr}.json`,
        'نسخة أمان طارئة - نظام مرتكز',
        'نسخة استرداد طارئة للبيانات المحلية.'
      );
    } catch {
      // Ignore export error during crash
    }
  };

  handleCacheOnlyRecovery = async () => {
    this.setState({ recoveringCache: true });
    try {
      await rollbackAppShellCachesOnly();
      window.location.reload();
    } catch {
      this.setState({ recoveringCache: false });
    }
  };

  render() {
    if (this.state.hasError) {
      const storageLabel = isNativeIos() ? 'SQLite الداخلية المحمية' : 'IndexedDB';
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 text-right dark:bg-slate-950" dir="rtl">
          <div className="w-full max-w-lg rounded-2xl border border-red-300 bg-white p-6 shadow-xl dark:border-red-900 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-7 w-7 shrink-0 text-red-600" />
              <div>
                <h1 className="text-base font-bold text-[#0F2537] dark:text-white">
                  معالجة الأخطاء الطارئة — بياناتك محفوظة بأمان في {storageLabel}
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {this.state.errorMessage}
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, errorMessage: '' });
                  window.location.reload();
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <RotateCcw className="h-4 w-4" />
                <span>إعادة تحميل النظام</span>
              </button>
              <button
                type="button"
                disabled={this.state.recoveringCache}
                onClick={this.handleCacheOnlyRecovery}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <RefreshCw className="h-4 w-4" />
                <span>{this.state.recoveringCache ? 'جاري مسح الكاش...' : 'إصلاح كاش التحديث (بياناتك آمنة)'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void this.handleEmergencyExport();
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Download className="h-4 w-4" />
                <span>تنزيل نسخة أمان فورية</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
