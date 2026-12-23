const BASE = import.meta.env.VITE_API_URL || '';

function getToken(): string {
  return localStorage.getItem('inv_token') || '';
}

export function setToken(token: string) {
  localStorage.setItem('inv_token', token);
}

export function clearToken() {
  localStorage.removeItem('inv_token');
}

export function isLoggedIn(): boolean {
  return !!getToken();
}

/** Error thrown by API calls. `status` is the HTTP status (0 = network failure). */
export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

interface ReqOptions {
  /** On 401, throw instead of redirecting to /login (caller handles it). */
  noAuthRedirect?: boolean;
}

async function req<T>(method: string, path: string, body?: unknown, opts: ReqOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${getToken()}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Could not reach the server. Check the internet connection and try again.', 0);
  }

  if (res.status === 204) return undefined as T;

  // Anything that is not JSON came from something in front of the app
  // (proxy / Cloudflare error page, expired access session) — not from the API.
  const contentType = res.headers.get('content-type') || '';
  let data: any = null;
  if (contentType.includes('application/json')) {
    try { data = await res.json(); } catch { data = null; }
  }

  if (res.status === 401) {
    if (opts.noAuthRedirect) {
      throw new ApiError(data?.error || 'Unauthorised', 401);
    }
    clearToken();
    window.location.href = '/login';
    throw new ApiError('Unauthorised', 401);
  }

  if (data === null) {
    throw new ApiError(
      `The server did not respond correctly (status ${res.status}). Please wait a moment and try again — if it keeps happening, reload the page.`,
      res.status
    );
  }
  if (!res.ok) throw new ApiError(data.error || 'Request failed', res.status, data.code);
  return data;
}

export const api = {
  login: (email: string, password: string) =>
    req<{ token: string; user: { id: string; email: string; name: string } }>(
      'POST', '/api/auth/login', { email, password }, { noAuthRedirect: true }
    ),
  me: () => req<{ user: unknown }>('GET', '/api/auth/me'),
  getInvoices: () => req<any[]>('GET', '/api/invoices'),
  getInvoice: (id: string) => req<any>('GET', `/api/invoices/${id}`),
  createInvoice: (data: unknown) => req<any>('POST', '/api/invoices', data, { noAuthRedirect: true }),
  updateInvoice: (id: string, data: unknown) => req<any>('PUT', `/api/invoices/${id}`, data, { noAuthRedirect: true }),
  deleteInvoice: (id: string) => req<void>('DELETE', `/api/invoices/${id}`),
  nextNumber: () => req<{ next: string }>('GET', '/api/invoices/meta/next-number'),
};
