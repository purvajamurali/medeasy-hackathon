export class ApiError extends Error {
  constructor(status, body) {
    super((body && body.error) || `Request failed (${status})`);
    this.status = status;
    this.body = body || {};
  }
}

async function request(method, url, body, contentType) {
  // contentType set => body is sent as-is (e.g. a WAV Blob); otherwise as JSON.
  const raw = contentType !== undefined;
  const res = await fetch(`/api${url}`, {
    method,
    credentials: 'same-origin',
    headers: raw ? { 'Content-Type': contentType } : body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.status === 401 && !url.startsWith('/auth/')) {
    window.dispatchEvent(new CustomEvent('medeasy:unauthorized'));
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const api = {
  get: (u) => request('GET', u),
  post: (u, b = {}) => request('POST', u, b),
  put: (u, b = {}) => request('PUT', u, b),
  postAudio: (u, wavBlob) => request('POST', u, wavBlob, 'audio/wav'),
};
