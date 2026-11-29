import type { ApiError } from '@chickaa/contracts';
import { cacheGet, cachePut, isCacheable } from '../offline/cache.ts';
import { staleness } from '../offline/staleness.ts';
import { serverStatus } from './serverStatus.ts';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
    readonly details: unknown = undefined,
  ) {
    super(message);
  }
  get isNetwork() {
    return this.status === 0;
  }
}

/**
 * Typed fetch wrapper: same origin, cookie session, CSRF header on writes.
 * Requests that take a while flag the server as "waking up" so the UI can say so
 * (the free host sleeps after 15 idle minutes).
 */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set('Accept', 'application/json');
  const method = (rest.method ?? 'GET').toUpperCase();
  if (method !== 'GET') headers.set('X-Requested-With', 'chickaa');
  if (json !== undefined) headers.set('Content-Type', 'application/json');

  // Changes always need the server (decision D2): fail fast and clearly when offline.
  if (method !== 'GET' && !navigator.onLine) {
    throw new ApiRequestError(0, 'OFFLINE', 'You’re offline. Changes need a connection.');
  }
  const cacheable = method === 'GET' && isCacheable(path);
  // If we already have a copy, ask "has it changed?": an unchanged reply is an empty 304, which
  // saves the server rebuilding big lists and the phone downloading them again (run 3, O4).
  const saved = cacheable ? await cacheGet<T>(path) : null;
  if (saved?.etag) headers.set('If-None-Match', saved.etag);

  const done = serverStatus.track();
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      ...rest,
      method,
      headers,
      credentials: 'same-origin',
      // Our own per-user copy does the caching (wiped on logout); never the shared HTTP cache.
      cache: 'no-store',
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    // Offline (or server unreachable): show the last copy we saved, if any (read-only).
    if (saved) {
      staleness.servedFromCache(saved.savedAt);
      return saved.data;
    }
    throw new ApiRequestError(
      0,
      'NETWORK',
      navigator.onLine ? 'Couldn’t reach the server. Check your connection and try again.' : 'You’re offline.',
    );
  } finally {
    done();
  }

  if (res.status === 304 && saved) {
    void cachePut(path, saved.data, saved.etag); // still current: refresh its "last updated" time
    return saved.data;
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null;
    const details = body?.error.details as { fields?: Record<string, string> } | undefined;
    throw new ApiRequestError(
      res.status,
      body?.error.code ?? 'HTTP',
      body?.error.message ?? `Request failed (${res.status})`,
      details?.fields ?? {},
      body?.error.details,
    );
  }
  const data = (await res.json()) as T;
  if (cacheable) void cachePut(path, data, res.headers.get('ETag'));
  return data;
}

export const post = <T>(path: string, json: unknown = {}) => api<T>(path, { method: 'POST', json });
export const patch = <T>(path: string, json: unknown) => api<T>(path, { method: 'PATCH', json });
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' });

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong';
}
