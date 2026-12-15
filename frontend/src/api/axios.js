import axios from 'axios';
import { ACCOUNT_HEADER } from '../utils/accountScope';

// Vite environment variable'dan API URL'ini al, yoksa localhost varsay
export const API_URL = import.meta.env.VITE_API_URL || window.location.origin;

const api = axios.create({
    baseURL: API_URL,
    withCredentials: true, // Cookie'leri (Session ID) gönder
});

const SAFE_METHODS = new Set(['get', 'head', 'options']);

// Read CSRF token from cookie and send it as a header on state-changing requests
api.interceptors.request.use((config) => {
    const method = (config.method || 'get').toLowerCase();
    if (!SAFE_METHODS.has(method)) {
        const match = document.cookie.match(/(?:^|;\s*)csrf-token=([^;]+)/);
        if (match) {
            config.headers['X-CSRF-Token'] = decodeURIComponent(match[1]);
        }
    }
    return config;
});

api.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response?.status === 401 && !String(error.config?.url).startsWith('/auth/')) {
            const headers = error.config?.headers;
            const accountId = headers?.get?.(ACCOUNT_HEADER) ?? headers?.[ACCOUNT_HEADER];
            window.dispatchEvent(new CustomEvent('auth-expired', { detail: { accountId } }));
        }
        return Promise.reject(error);
    },
);

export default api;
