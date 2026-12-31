import { AlertTriangleIcon, CheckCircleIcon, CloseIcon, SparklesIcon } from '@orbisloom/icons';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';

import { cn } from '../../utils/cn';
import { IconButton } from '../IconButton';
import { Spinner } from '../Spinner';

export type ToastTone = 'info' | 'success' | 'warning' | 'error' | 'ai' | 'loading';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  durationMs?: number;
}

type ToastInput = Omit<ToastItem, 'id' | 'tone'> & { tone?: ToastTone };
type ToastEvent =
  | { type: 'add'; item: ToastItem }
  | { type: 'update'; id: string; patch: Partial<Omit<ToastItem, 'id'>> }
  | { type: 'dismiss'; id: string };
type ToastListener = (ev: ToastEvent) => void;

const listeners = new Set<ToastListener>();
let toastSeq = 0;

function broadcast(ev: ToastEvent): void {
  listeners.forEach((fn) => fn(ev));
}

function emitToast(input: ToastInput): string {
  const id = `ol-toast-${++toastSeq}`;
  const tone = input.tone ?? 'info';
  const item: ToastItem = {
    id,
    title: input.title,
    description: input.description,
    tone,
    durationMs: input.durationMs ?? (tone === 'loading' ? 0 : tone === 'error' ? 5200 : 3400),
  };
  broadcast({ type: 'add', item });
  return id;
}

export const toast = {
  show: (input: ToastInput) => emitToast(input),
  info: (title: string, description?: string) => emitToast({ title, description, tone: 'info' }),
  success: (title: string, description?: string) => emitToast({ title, description, tone: 'success' }),
  warning: (title: string, description?: string) => emitToast({ title, description, tone: 'warning' }),
  error: (title: string, description?: string) => emitToast({ title, description, tone: 'error', durationMs: 5200 }),
  ai: (title: string, description?: string) => emitToast({ title, description, tone: 'ai' }),
  loading: (title: string, description?: string) => emitToast({ title, description, tone: 'loading', durationMs: 0 }),
  update: (id: string, patch: Partial<Omit<ToastItem, 'id'>>) => broadcast({ type: 'update', id, patch }),
  dismiss: (id: string) => broadcast({ type: 'dismiss', id }),
  async promise<T>(
    promise: Promise<T>,
    msgs: {
      loading: string;
      success: string | ((val: T) => { title: string; description?: string } | string);
      error?: string | ((err: unknown) => { title: string; description?: string } | string);
    },
  ): Promise<T> {
    const id = emitToast({ title: msgs.loading, tone: 'loading', durationMs: 0 });
    try {
      const value = await promise;
      const resolved = typeof msgs.success === 'function' ? msgs.success(value) : msgs.success;
      const patch =
        typeof resolved === 'string'
          ? { title: resolved, description: undefined }
          : { title: resolved.title, description: resolved.description };
      broadcast({ type: 'update', id, patch: { ...patch, tone: 'success', durationMs: 3200 } });
      return value;
    } catch (err: unknown) {
      const fallback = err instanceof Error ? err.message : String(err);
      const resolved =
        msgs.error === undefined
          ? { title: 'Operation failed', description: fallback }
          : typeof msgs.error === 'function'
            ? msgs.error(err)
            : { title: msgs.error, description: fallback };
      const patch =
        typeof resolved === 'string'
          ? { title: resolved, description: undefined }
          : { title: resolved.title, description: resolved.description };
      broadcast({ type: 'update', id, patch: { ...patch, tone: 'error', durationMs: 5200 } });
      throw err;
    }
  },
};

const ToastContext = createContext<typeof toast>(toast);

export function useToast() {
  return useContext(ToastContext);
}

const toneIcon: Record<ToastTone, ReactNode> = {
  info: <span className="size-2 rounded-full bg-ol-status-info shrink-0" />,
  success: <CheckCircleIcon size={15} className="text-ol-status-success shrink-0" />,
  warning: <AlertTriangleIcon size={15} className="text-ol-status-warning shrink-0" />,
  error: <AlertTriangleIcon size={15} className="text-ol-status-danger shrink-0" />,
  ai: <SparklesIcon size={15} className="text-ol-text-ai shrink-0" />,
  loading: <Spinner size="sm" className="text-ol-text-ai shrink-0" />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    const timers = new Map<string, number>();

    const scheduleDismiss = (id: string, durationMs?: number) => {
      const prev = timers.get(id);
      if (prev !== undefined) {
        window.clearTimeout(prev);
        timers.delete(id);
      }
      if ((durationMs ?? 0) > 0) {
        const handle = window.setTimeout(() => {
          timers.delete(id);
          dismiss(id);
        }, durationMs);
        timers.set(id, handle);
      }
    };

    const onEvent: ToastListener = (ev) => {
      if (ev.type === 'add') {
        setItems((prev) => [ev.item, ...prev].slice(0, 5));
        scheduleDismiss(ev.item.id, ev.item.durationMs);
      } else if (ev.type === 'update') {
        setItems((prev) =>
          prev.map((it) => (it.id === ev.id ? { ...it, ...ev.patch } : it)),
        );
        if (ev.patch.durationMs !== undefined) {
          scheduleDismiss(ev.id, ev.patch.durationMs);
        }
      } else if (ev.type === 'dismiss') {
        scheduleDismiss(ev.id, 0);
        dismiss(ev.id);
      }
    };
    listeners.add(onEvent);
    return () => {
      listeners.delete(onEvent);
      timers.forEach((h) => window.clearTimeout(h));
      timers.clear();
    };
  }, [dismiss]);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div
        aria-live="polite"
        className="fixed top-16 right-4 z-[80] flex flex-col items-end gap-2 pointer-events-none"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className={cn(
              'ol-animate-pop-in pointer-events-auto flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-ol-10 border',
              'bg-ol-bg-float-glass-strong backdrop-blur-2xl backdrop-saturate-150 border-ol-border-l2 text-ol-text-default shadow-ol-300',
              'max-w-[420px]',
            )}
          >
            {toneIcon[item.tone]}
            <div className="min-w-0">
              <div className="text-ol-body-sm font-medium truncate">{item.title}</div>
              {item.description && (
                <div className="text-ol-body-xs text-ol-text-secondary truncate">{item.description}</div>
              )}
            </div>
            {item.tone !== 'loading' && (
              <IconButton size="xs" variant="ghost" aria-label="Dismiss" onClick={() => dismiss(item.id)}>
                <CloseIcon size={12} />
              </IconButton>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
