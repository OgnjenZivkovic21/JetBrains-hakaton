/**
 * WebSocket URL on the same host the page was loaded from.
 * In dev, Vite proxies /ws to the Ktor server on :8080; in production Ktor serves both.
 */
export function wsUrl(path: '/ws/host' | '/ws/player' | '/ws/admin'): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}${path}`;
}

/** Parses an incoming message; returns null for anything that is not a JSON object with a string "type". */
export function parseMessage<T extends { type: string }>(data: unknown): T | null {
  if (typeof data !== 'string') return null;
  try {
    const value: unknown = JSON.parse(data);
    if (typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string') {
      return value as T;
    }
  } catch {
    // ignore malformed messages
  }
  return null;
}
