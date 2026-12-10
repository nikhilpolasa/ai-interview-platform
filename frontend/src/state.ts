import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type PendingCommand } from './api';

// Only explicitly submitted, unconfirmed commands persist in this tab. Never credentials.
export const pendingKey = (userId: string, id: string) => `aperture.pending:${userId}:${id}`;
export function readPending(key: string): PendingCommand | null {
  try { const value = JSON.parse(sessionStorage.getItem(key) ?? 'null'); return value && typeof value.key === 'string' && Number.isInteger(value.version) && typeof value.command?.type === 'string' && typeof value.command?.payload === 'object' ? value : null; } catch { return null; }
}
export function clearPrivateState() {
  for (let i = sessionStorage.length - 1; i >= 0; i--) { const key = sessionStorage.key(i); if (key?.startsWith('aperture.')) sessionStorage.removeItem(key); }
}
export function usePolling<T>(load: (signal: AbortSignal) => Promise<T>, interval: number | ((value: T) => number) = 2500, keepRetrying = false) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [stopped, setStopped] = useState(false);
  const [revision, setRevision] = useState(0);
  const last = useRef<T | null>(null);
  useEffect(() => {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>; let failures = 0; let alive = true;
    setStopped(false); setLoading(last.current === null);
    async function poll() {
      try {
        const value = await load(controller.signal);
        if (!alive) return;
        failures = 0; last.current = value; setData(value); setError(null); setLoading(false);
        timer = setTimeout(poll, typeof interval === 'function' ? interval(value) : interval);
      } catch (error) {
        if (!alive) return;
        setError(error); setLoading(false); failures++;
        if ((error instanceof ApiError && !error.retryable) || (!keepRetrying && failures >= 5)) { setStopped(true); return; }
        timer = setTimeout(poll, Math.min(15000, 1000 * 2 ** failures));
      }
    }
    void poll();
    return () => { alive = false; controller.abort(); clearTimeout(timer); };
  }, [load, interval, revision, keepRetrying]);
  const refresh = useCallback(() => setRevision(v => v + 1), []);
  return { data, error, loading, stopped, refresh };
}
