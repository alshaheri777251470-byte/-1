import { useCallback, useEffect, useRef } from 'react';
import { useSecurity } from '../context/SecurityContext';
import { clearDraftSnapshot, loadDraftSnapshot, saveDraftSnapshot } from '../storage/vaultStorage';
import { markDraftFlushPending, markFormDirty } from '../utils/unsavedChangesTracker';

// Auto-saves unsaved form drafts offline (encrypted when vault active) and restores them if interrupted
export function useDraftAutoSave<T>(
  formKey: string,
  value: T,
  onRestore: (saved: T) => void,
  enabled = true
) {
  const { activeKey } = useSecurity();
  const restoredRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const initialSnapshotRef = useRef<string>('');

  useEffect(() => {
    if (!enabled || restoredRef.current) return;
    restoredRef.current = true;
    initialSnapshotRef.current = JSON.stringify(value);
    loadDraftSnapshot<T>(formKey, activeKey)
      .then((saved) => {
        if (saved && typeof saved === 'object') {
          onRestore(saved);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const serialized = JSON.stringify(value);
    if (serialized === initialSnapshotRef.current) {
      markFormDirty(formKey, false);
      markDraftFlushPending(formKey, false);
      return;
    }
    markFormDirty(formKey, true);
    markDraftFlushPending(formKey, true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      saveDraftSnapshot(formKey, value, activeKey)
        .catch(() => {})
        .finally(() => {
          markDraftFlushPending(formKey, false);
        });
    }, 350);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [formKey, value, activeKey, enabled]);

  useEffect(() => {
    return () => {
      markFormDirty(formKey, false);
      markDraftFlushPending(formKey, false);
    };
  }, [formKey]);

  const clearDraft = useCallback(() => {
    initialSnapshotRef.current = '';
    markFormDirty(formKey, false);
    markDraftFlushPending(formKey, false);
    clearDraftSnapshot(formKey, activeKey).catch(() => {});
  }, [formKey, activeKey]);

  return { clearDraft };
}
