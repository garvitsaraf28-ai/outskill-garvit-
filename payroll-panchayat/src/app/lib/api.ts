// Thin fetch wrapper. Session cookie is HttpOnly (the app never sees it); the
// CSRF token lives in memory only and is sent on every state-changing request.
// Authenticated responses are never cached (the server sends no-store too).

let csrfToken = '';
export const setCsrfToken = (t: string) => { csrfToken = t; };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

function toLogin() {
  const here = window.location.pathname + window.location.search;
  if (!window.location.pathname.startsWith('/login')) window.location.assign(`/login?next=${encodeURIComponent(here)}`);
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
  let r: Response;
  try {
    r = await fetch(path, {
      method, headers, credentials: 'same-origin', cache: 'no-store', signal: opts.signal,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'network', 'You appear to be offline. Check your connection and try again.');
  }
  if (r.status === 401 && path !== '/api/session') {
    toLogin();
    throw new ApiError(401, 'unauthenticated', 'Please sign in again.');
  }
  const text = await r.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  // The portal was closed to employees while this page was open: show the closed screen.
  if (r.status === 403 && data?.error?.code === 'portal_closed' && window.location.pathname !== '/') window.location.assign('/');
  if (!r.ok) throw new ApiError(r.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Something went wrong. Please try again.', data?.error);
  return data as T;
}

export const get = <T = unknown>(path: string, signal?: AbortSignal) => api<T>(path, { signal });
export const post = <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const put = <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: 'PUT', body });
export const patch = <T = unknown>(path: string, body: unknown = {}) => api<T>(path, { method: 'PATCH', body });
export const del = <T = unknown>(path: string) => api<T>(path, { method: 'DELETE' });

export const qs = (params: Record<string, string | number | null | undefined | false>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '' && v !== false) u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : '';
};

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Something went wrong.');
