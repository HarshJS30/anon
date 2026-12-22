// In development the backend runs on its own port. In production the frontend
// and backend share one domain (Vercel rewrites /api and /socket.io to the
// backend service), so the default is same-origin. Either can be overridden.
const fallback = import.meta.env.DEV ? 'http://localhost:3000' : '';

export const API_URL = import.meta.env.VITE_API_URL ?? fallback;
export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? fallback;
