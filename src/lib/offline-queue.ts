export type PendingLogPayload = Record<string, unknown>;
type PendingLog = { id: string; payload: PendingLogPayload; queuedAt: number };

const KEY = 'mitora-pending-logs-v1';

function readQueue(): PendingLog[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingLog =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as PendingLog).id === 'string' &&
        typeof (item as PendingLog).payload === 'object' &&
        (item as PendingLog).payload !== null,
    );
  } catch {
    return [];
  }
}

function writeQueue(items: PendingLog[]) {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Storage may be full or blocked; nothing else we can do.
  }
}

export function queuePendingLog(payload: PendingLogPayload): void {
  const queue = readQueue();
  queue.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    payload,
    queuedAt: Date.now(),
  });
  writeQueue(queue.slice(-200));
  window.dispatchEvent(new CustomEvent('mitora:queue-changed', { detail: { pending: readQueue().length } }));
}

export function pendingLogCount(): number {
  return readQueue().length;
}

let flushing = false;

export async function flushPendingLogs(): Promise<number> {
  if (typeof window === 'undefined' || flushing) return pendingLogCount();
  if (typeof navigator !== 'undefined' && !navigator.onLine) return pendingLogCount();
  let queue = readQueue();
  if (queue.length === 0) return 0;
  flushing = true;
  try {
    const keep: PendingLog[] = [];
    for (const item of queue) {
      try {
        const res = await fetch('/api/log-set', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(item.payload),
        });
        if (res.ok) continue;
        // Keep items that may succeed later (auth, rate limit, server errors).
        if (res.status === 401 || res.status === 429 || res.status >= 500) {
          keep.push(item);
        }
        // Other 4xx responses are invalid or conflict; drop them to avoid loops.
      } catch {
        keep.push(item);
      }
    }
    queue = keep;
    writeQueue(queue);
    window.dispatchEvent(new CustomEvent('mitora:queue-changed', { detail: { pending: queue.length } }));
    return queue.length;
  } finally {
    flushing = false;
  }
}
