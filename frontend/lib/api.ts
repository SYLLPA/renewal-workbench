import type { ApiError, Role } from './types';

// Same origin by default: the API server also serves this app, so the API lives under /api.
// NEXT_PUBLIC_API_URL is only for split local development (`next dev` talks to a separate API process).
const BASE = (process.env.NEXT_PUBLIC_API_URL?.trim() || '/api').replace(/\/$/, '');

export async function api<T>(path: string, opts: { method?: string; role?: Role; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.role ? { 'X-Demo-Role': opts.role } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw { message: 'Cannot reach the server. If it was idle, the free tier may take up to a minute to wake up. Try again shortly.', status: 0 } satisfies ApiError;
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw {
      message: (Array.isArray(data?.message) ? data.message.join(' ') : data?.message) ?? `Request failed (${res.status}).`,
      errors: data?.errors,
      code: data?.code,
      status: res.status,
    } satisfies ApiError;
  }
  return data as T;
}

export function errMessage(e: unknown): string {
  return typeof e === 'object' && e && 'message' in e ? String((e as ApiError).message) : 'Something went wrong.';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-03" -> "Dec 3" (no Date object, so no time-zone drift). */
export function fmtDay(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}
export function fmtDayLong(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}
export const money = (n: number) => `$${Math.round(n / 1000)}k`;
export const moneyFull = (n: number) => `$${n.toLocaleString('en-US')}`;
