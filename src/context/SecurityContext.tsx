import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { loadAttachmentBlob } from '../storage/vaultStorage';

interface SecurityContextValue {
  activeKey: CryptoKey | null;
  isOwnerApproved: boolean;
  requireOwnerApprovalForExport: boolean;
  blockUnauthorizedCopy: boolean;
  requestOwnerPermission: (actionLabel: string, onAuthorized: () => void) => void;
  revokeApproval: () => void;
  unlockAttachmentBlob: (blobId?: string, inlineFileData?: string) => Promise<string | null>;
}

const SecurityContext = createContext<SecurityContextValue>({
  activeKey: null,
  isOwnerApproved: false,
  requireOwnerApprovalForExport: true,
  blockUnauthorizedCopy: true,
  requestOwnerPermission: (_label, cb) => cb(),
  revokeApproval: () => {},
  unlockAttachmentBlob: async (_id, inline) => inline || null,
});

export const useSecurity = () => useContext(SecurityContext);

export const SecurityProvider: React.FC<{
  activeKey: CryptoKey | null;
  requireOwnerApprovalForExport: boolean;
  blockUnauthorizedCopy: boolean;
  onVerifyPassword: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onNotify?: (msg: string) => void;
  children: React.ReactNode;
}> = ({
  activeKey,
  requireOwnerApprovalForExport,
  blockUnauthorizedCopy,
  onVerifyPassword,
  onNotify,
  children,
}) => {
  const [approvalExpiresAt, setApprovalExpiresAt] = useState<number>(0);
  const [pendingAction, setPendingAction] = useState<{ label: string; callback: () => void } | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [rememberSession, setRememberSession] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [verifying, setVerifying] = useState(false);

  // Clear approval whenever vault locks (activeKey cleared)
  useEffect(() => {
    if (!activeKey) {
      setApprovalExpiresAt(0);
      setPendingAction(null);
      setPasswordInput('');
      setErrorMsg('');
    }
  }, [activeKey]);

  const isOwnerApproved = approvalExpiresAt > Date.now();

  // Auto-expire session approval
  useEffect(() => {
    if (!approvalExpiresAt) return;
    const ms = approvalExpiresAt - Date.now();
    if (ms <= 0) {
      setApprovalExpiresAt(0);
      return;
    }
    const timer = window.setTimeout(() => setApprovalExpiresAt(0), ms);
    return () => window.clearTimeout(timer);
  }, [approvalExpiresAt]);

  const pendingCallbackRef = useRef<(() => void) | null>(null);

  const requestOwnerPermission = useCallback(
    (actionLabel: string, onAuthorized: () => void) => {
      if (!requireOwnerApprovalForExport || approvalExpiresAt > Date.now()) {
        onAuthorized();
        return;
      }
      pendingCallbackRef.current = onAuthorized;
      setErrorMsg('');
      setPasswordInput('');
      setPendingAction({ label: actionLabel, callback: onAuthorized });
    },
    [requireOwnerApprovalForExport, approvalExpiresAt]
  );

  const revokeApproval = useCallback(() => {
    setApprovalExpiresAt(0);
    onNotify?.('تم إلغاء إذن التصدير والنسخ المؤقت');
  }, [onNotify]);

  const unlockAttachmentBlob = useCallback(
    async (blobId?: string, inlineFileData?: string): Promise<string | null> => {
      if (inlineFileData) return inlineFileData;
      if (!blobId) return null;
      return loadAttachmentBlob(blobId, activeKey);
    },
    [activeKey]
  );

  const handleConfirmPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAction) return;
    setErrorMsg('');
    setVerifying(true);
    const res = await onVerifyPassword(passwordInput);
    setVerifying(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'كلمة المرور غير صحيحة.');
      return;
    }
    if (rememberSession) {
      setApprovalExpiresAt(Date.now() + 5 * 60 * 1000);
    }
    const cb = pendingAction.callback;
    setPendingAction(null);
    setPasswordInput('');
    onNotify?.('تم التحقق من إذن صاحب التطبيق بنجاح');
    cb();
  };

  return (
    <SecurityContext.Provider
      value={{
        activeKey,
        isOwnerApproved,
        requireOwnerApprovalForExport,
        blockUnauthorizedCopy,
        requestOwnerPermission,
        revokeApproval,
        unlockAttachmentBlob,
      }}
    >
      {children}

      {pendingAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="إذن صاحب التطبيق"
        >
          <form
            onSubmit={handleConfirmPassword}
            className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-right shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0F2537] dark:text-white">
                    مطلوب إذن صاحب التطبيق
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    الإجراء: {pendingAction.label}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="إلغاء"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              لحماية البيانات ومنع النسخ أو التحميل أو التصدير أو الحذف النهائي غير المصرح به، يرجى إدخال كلمة مرور صاحب التطبيق للمتابعة.
            </p>

            <div className="mt-4">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                كلمة مرور صاحب التطبيق
              </label>
              <input
                type="password"
                required
                autoFocus
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="أدخل كلمة المرور..."
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-white"
              />
              {errorMsg && <p className="mt-2 text-xs font-semibold text-red-600">{errorMsg}</p>}
            </div>

            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={rememberSession}
                onChange={(e) => setRememberSession(e.target.checked)}
              />
              <span>منح إذن التصدير والنسخ لمدة 5 دقائق في هذه الجلسة</span>
            </label>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={verifying}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                <span>{verifying ? 'جاري التحقق...' : 'اعتماد وتنفيذ الإجراء'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </SecurityContext.Provider>
  );
};

export const LockIconBadge = Lock;
