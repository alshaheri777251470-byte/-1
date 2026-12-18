import { useEffect, useState } from 'react';

const dirtySources = new Set<string>();
const pendingFlushSources = new Set<string>();
const listeners = new Set<(hasUnsaved: boolean, dirtyCount: number, pendingFlushCount: number) => void>();

function emit(): void {
  const dirtyCount = dirtySources.size;
  const pendingFlushCount = pendingFlushSources.size;
  const hasUnsaved = dirtyCount > 0 || pendingFlushCount > 0;
  listeners.forEach((cb) => {
    try {
      cb(hasUnsaved, dirtyCount, pendingFlushCount);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function markFormDirty(formKey: string, dirty: boolean): void {
  if (dirty) {
    dirtySources.add(formKey);
  } else {
    dirtySources.delete(formKey);
  }
  emit();
}

export function markDraftFlushPending(formKey: string, pending: boolean): void {
  if (pending) {
    pendingFlushSources.add(formKey);
  } else {
    pendingFlushSources.delete(formKey);
  }
  emit();
}

export function clearAllUnsavedFlags(): void {
  dirtySources.clear();
  pendingFlushSources.clear();
  emit();
}

export function hasAnyUnsavedEdits(): boolean {
  return dirtySources.size > 0 || pendingFlushSources.size > 0;
}

export function getDirtyFormKeys(): string[] {
  return Array.from(new Set([...dirtySources, ...pendingFlushSources]));
}

export function subscribeUnsavedEdits(
  cb: (hasUnsaved: boolean, dirtyCount: number, pendingFlushCount: number) => void
): () => void {
  listeners.add(cb);
  cb(hasAnyUnsavedEdits(), dirtySources.size, pendingFlushSources.size);
  return () => {
    listeners.delete(cb);
  };
}

export function useUnsavedEditsStatus(): {
  hasUnsavedEdits: boolean;
  dirtyCount: number;
  pendingFlushCount: number;
} {
  const [status, setStatus] = useState(() => ({
    hasUnsavedEdits: hasAnyUnsavedEdits(),
    dirtyCount: dirtySources.size,
    pendingFlushCount: pendingFlushSources.size,
  }));

  useEffect(() => {
    return subscribeUnsavedEdits((hasUnsaved, dirtyCount, pendingFlushCount) => {
      setStatus({ hasUnsavedEdits: hasUnsaved, dirtyCount, pendingFlushCount });
    });
  }, []);

  return status;
}
