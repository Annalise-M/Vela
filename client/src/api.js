const base = import.meta.env.VITE_API_URL || '';
export const API = base.endsWith('/api') ? base : `${base}/api`;

// Fetch wrapper that always includes credentials for session cookies
export function apiFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    credentials: 'include',
  });
}
