import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { isNativeIos } from '../native/mortakizNativeBridge';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isHttps, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || isNativeIos()) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-700 whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowIOSGuide(true)}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
      >
        <Smartphone className="h-4 w-4 text-teal-600 dark:text-teal-400" />
        <span>{isIOS ? 'تثبيت على iPhone' : 'دليل التثبيت'}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur-xs"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-right shadow-xl sm:p-6 dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-700">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                تثبيت نظام مرتكز على iPhone والعمل دون اتصال
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              <p>لتثبيت التطبيق على الشاشة الرئيسية في iPhone (متصفح Safari) وتشغيله كتطبيق مستقل دون الحاجة لمتجر App Store:</p>
              <ol className="list-inside list-decimal space-y-2 pr-1">
                <li>افتح الرابط (عبر اتصال <strong>HTTPS</strong> آمن) في متصفح <strong>Safari</strong>.</li>
                <li>اضغط على زر <strong>المشاركة (Share)</strong> أسفل الشاشة.</li>
                <li>اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</li>
                <li>اضغط <strong>إضافة (Add)</strong>. سيتم تخزين التطبيق محلياً في جهازك للعمل دون إنترنت.</li>
              </ol>
              {!isHttps && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  ملاحظة iPhone: يتطلب نظام iOS استضافة التطبيق على رابط <strong>HTTPS</strong> لتفعيل Service Worker والتخزين الدائم عند الإضافة للشاشة الرئيسية.
                </div>
              )}
              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <p className="font-semibold text-slate-800 dark:text-slate-200">ملاحظة الخصوصية:</p>
                <p className="mt-1">
                  يعمل التطبيق محلياً بالكامل على جهازك (IndexedDB + OPFS)، ويبقى محمياً بكلمة المرور / رمز PIN والبصمة عند التفعيل.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 min-h-[44px] w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-700"
            >
              فهمت، إغلاق
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="no-print fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 z-50 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 shadow-lg md:bottom-4 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
      <WifiOff className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <span>وضع عدم الاتصال — يتم الحفظ محلياً بأمان</span>
    </div>
  );
};
