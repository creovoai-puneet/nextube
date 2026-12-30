const API_URL_KEY = 'nextube_api_url';
const TOKEN_KEY = 'nextube_token';

export class ApiError extends Error {
  status?: number;
  code?: string;
  constructor(message: string, opts?: { status?: number; code?: string }) {
    super(message);
    this.name = 'ApiError';
    this.status = opts?.status;
    this.code = opts?.code;
  }
}

export function normalizeApiBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('/')) {
    return '';
  }
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

const DEFAULT_PROD_API_URL = 'https://nextube-api.onrender.com';

export function getConfiguredApiUrl(): string {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(API_URL_KEY) || '' : '';
  if (saved.trim()) return normalizeApiBase(saved);
  const envBase = (import.meta.env?.VITE_API_BASE || '').trim();
  if (envBase) return normalizeApiBase(envBase);
  if (typeof window !== 'undefined') {
    const h = window.location.hostname;
    if (h.endsWith('.cloud.run') || h.endsWith('.run.app')) {
      return '/api';
    }
    if (h.endsWith('.github.io')) {
      return normalizeApiBase(DEFAULT_PROD_API_URL);
    }
  }
  return '';
}

export function getRawSavedApiUrl(): string {
  return typeof localStorage !== 'undefined' ? localStorage.getItem(API_URL_KEY) || '' : '';
}

export function setConfiguredApiUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    localStorage.removeItem(API_URL_KEY);
    return '';
  }
  const normalized = normalizeApiBase(trimmed);
  if (!normalized) {
    throw new Error('Enter a valid http:// or https:// backend URL (for example, https://your-worker.workers.dev).');
  }
  localStorage.setItem(API_URL_KEY, trimmed);
  return normalized;
}

export function isStaticPreviewHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (getConfiguredApiUrl()) return false;
  return window.location.hostname.endsWith('.github.io');
}

export function getApiBase(): string {
  const configured = getConfiguredApiUrl();
  if (configured) return configured;
  if (isStaticPreviewHost()) return '';
  return '/api';
}

export function apiUrl(path: string): string {
  const base = getApiBase();
  return base ? `${base}${path}` : path;
}

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token: string) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

const NO_BACKEND_MSG =
  'No live backend API is connected to this static GitHub Pages preview. Configure a deployed backend URL below (or run backend/ locally) to enable Sign In, uploads, and live feeds.';

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const base = getApiBase();
  if (!base) {
    throw new ApiError(NO_BACKEND_MSG, { code: 'NO_BACKEND' });
  }
  const token = getToken();
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string>),
  };
  if (token && !headers.Authorization) headers.Authorization = `Bearer ${token}`;
  if (init.body && typeof init.body === 'string' && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, { ...init, headers });
  } catch {
    throw new ApiError('Unable to reach the backend API. Verify the server URL, HTTPS, and CORS settings.', {
      code: 'NETWORK_ERROR',
    });
  }
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => ({}))
    : {};
  if (!res.ok) {
    if (res.status === 405 || (res.status === 404 && !contentType.includes('application/json'))) {
      throw new ApiError(
        `This host does not provide a live NEXTUBE API endpoint (HTTP ${res.status}). Configure your deployed backend URL below or run backend/ locally.`,
        { status: res.status, code: 'STATIC_HOST_API' },
      );
    }
    throw new ApiError(data.error || `Request failed (${res.status})`, { status: res.status });
  }
  return data as T;
}

export async function uploadVideoResumable(
  file: File,
  meta: { title: string; description: string; category: string; visibility: string; isShort: boolean; tags: string[] },
  onProgress: (pct: number) => void,
): Promise<{ videoId: string }> {
  const base = getApiBase();
  if (!base) {
    throw new ApiError(NO_BACKEND_MSG, { code: 'NO_BACKEND' });
  }
  const init = await api<{ sessionId: string; videoId: string; chunkSizeRecommended: number }>('/uploads/init', {
    method: 'POST',
    body: JSON.stringify({
      title: meta.title,
      description: meta.description,
      category: meta.category,
      visibility: meta.visibility,
      isShort: meta.isShort,
      tags: meta.tags,
      filename: file.name,
      mimeType: file.type || 'video/mp4',
      totalBytes: file.size,
    }),
  });
  const chunkSize = init.chunkSizeRecommended || 2 * 1024 * 1024;
  let offset = 0;
  while (offset < file.size) {
    const slice = file.slice(offset, offset + chunkSize);
    const res = await fetch(`${base}/uploads/${init.sessionId}/chunk`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${getToken()}` },
      body: slice,
    });
    if (!res.ok) throw new Error(`Chunk upload failed (${res.status})`);
    offset += slice.size;
    onProgress(Math.min(100, Math.round((offset / file.size) * 100)));
  }
  await api(`/uploads/${init.sessionId}/complete`, { method: 'POST' });
  return { videoId: init.videoId };
}
