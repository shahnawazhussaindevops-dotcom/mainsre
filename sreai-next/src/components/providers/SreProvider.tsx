'use client';

// Central client store: polls /api/state every 2 s, exposes mutation helpers and toasts.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Snapshot } from '@/lib/types';

type ToastKind = 'ok' | 'error' | 'info';
export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

interface SreContextValue {
  state: Snapshot | null;
  error: string | null;
  lastOkAt: number;
  refresh: () => Promise<void>;
  /** Performs a JSON API call, refreshes state afterwards, and toasts errors. */
  call: <T = unknown>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown) => Promise<T | undefined>;
  toast: (text: string, kind?: ToastKind) => void;
  toasts: Toast[];
  dismissToast: (id: number) => void;
}

const SreContext = createContext<SreContextValue | null>(null);

export function SreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastOkAt, setLastOkAt] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const alive = useRef(true);

  const toast = useCallback((text: string, kind: ToastKind = 'info') => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), kind === 'error' ? 6000 : 3200);
  }, []);

  const dismissToast = useCallback((id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as Snapshot;
      if (!alive.current) return;
      setState(data);
      setError(null);
      setLastOkAt(Date.now());
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    }
  }, []);

  // Polling loop: sequential (never overlapping) every 2 s.
  useEffect(() => {
    alive.current = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await refresh();
      if (alive.current) timer = setTimeout(loop, 2000);
    };
    loop();
    return () => {
      alive.current = false;
      clearTimeout(timer);
    };
  }, [refresh]);

  const call = useCallback<SreContextValue['call']>(
    async (method, url, body) => {
      try {
        const res = await fetch(url, {
          method,
          headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `Request failed (${res.status})`);
        void refresh();
        return data as never;
      } catch (e) {
        toast((e as Error).message, 'error');
        return undefined;
      }
    },
    [refresh, toast],
  );

  const value = useMemo<SreContextValue>(
    () => ({ state, error, lastOkAt, refresh, call, toast, toasts, dismissToast }),
    [state, error, lastOkAt, refresh, call, toast, toasts, dismissToast],
  );

  return <SreContext.Provider value={value}>{children}</SreContext.Provider>;
}

export function useSre(): SreContextValue {
  const ctx = useContext(SreContext);
  if (!ctx) throw new Error('useSre must be used inside <SreProvider>');
  return ctx;
}
