const API_BASE = '/api';

export function getToken(): string {
  return localStorage.getItem('nextube_token') || '';
}
export function setToken(token: string) {
  if (token) localStorage.setItem('nextube_token', token);
  else localStorage.removeItem('nextube_token');
}

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string>),
  };
  if (token && !headers.Authorization) headers.Authorization = `Bearer ${token}`;
  if (init.body && typeof init.body === 'string' && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export async function uploadVideoResumable(
  file: File,
  meta: { title: string; description: string; category: string; visibility: string; isShort: boolean; tags: string[] },
  onProgress: (pct: number) => void,
): Promise<{ videoId: string }> {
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
    const res = await fetch(`${API_BASE}/uploads/${init.sessionId}/chunk`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${getToken()}` },
      body: slice,
    });
    if (!res.ok) throw new Error('Chunk upload failed');
    offset += slice.size;
    onProgress(Math.min(100, Math.round((offset / file.size) * 100)));
  }
  await api(`/uploads/${init.sessionId}/complete`, { method: 'POST' });
  return { videoId: init.videoId };
}
