const base = import.meta.env.VITE_API_URL || '';
export const API = base.endsWith('/api') ? base : `${base}/api`;
