import createClient, { type Middleware } from 'openapi-fetch';
import { useAuthStore } from '../store/auth';
import type { paths } from './generated';

/** Typed REST client (paths from `npm run gen:api`). Adds the bearer token, logs out on 401. */
export const api = createClient<paths>({ baseUrl: '' });

const LOGIN_PATH = '/api/auth/login';

const auth: Middleware = {
  onRequest({ request }) {
    const token = useAuthStore.getState().token;
    if (token) request.headers.set('Authorization', `Bearer ${token}`);
    return request;
  },
  onResponse({ request, response }) {
    // A wrong password on the login form is a 401 too: that is not an expired session.
    if (response.status === 401 && !new URL(request.url).pathname.endsWith(LOGIN_PATH)) {
      // ProtectedRoute sees the token disappear and redirects to /login.
      useAuthStore.getState().logout();
    }
    return response;
  },
};
api.use(auth);

/** Headers for the few calls outside `api` (endpoints not in the OpenAPI schema yet). */
export function authHeaders(): HeadersInit {
  const token = useAuthStore.getState().token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

interface ValidationIssue {
  loc?: (string | number)[];
  msg?: string;
}

/** Human-readable text of a FastAPI error body (`detail` is a string or a list of issues). */
export function errorText(error: unknown, fallback = 'Ошибка запроса'): string {
  const detail = (error as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const messages = (detail as ValidationIssue[]).map((d) => d.msg).filter(Boolean);
    if (messages.length) return messages.join('; ');
  }
  return fallback;
}

/** Field -> message map of a 422 body, for forms. */
export function fieldErrors(error: unknown): Record<string, string> {
  const detail = (error as { detail?: unknown } | null)?.detail;
  const result: Record<string, string> = {};
  if (Array.isArray(detail)) {
    for (const d of detail as ValidationIssue[]) {
      const field = d.loc?.[d.loc.length - 1];
      if (typeof field === 'string' && d.msg) result[field] = d.msg;
    }
  }
  return result;
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown) {
    super(errorText(body, `Ошибка ${status}`));
    this.status = status;
    this.body = body;
  }
}

/** Unwrap an openapi-fetch result: data, or throw ApiError (for TanStack Query). */
export async function unwrap<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await call;
  if (!response.ok) throw new ApiError(response.status, error);
  return data as T;
}

/**
 * Untyped JSON request with the session token, for generic screens (admin CRUD) that
 * pick the endpoint at runtime. Logs out on 401 like `api`; throws ApiError otherwise.
 */
export async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { ...(authHeaders() as Record<string, string>) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) useAuthStore.getState().logout();
  const text = await response.text();
  const parsed: unknown = text ? JSON.parse(text) : undefined;
  if (!response.ok) throw new ApiError(response.status, parsed);
  return parsed as T;
}
