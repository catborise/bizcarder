import { normalizeAccountId } from './accountScope';

function draftKey(accountId) {
    const id = normalizeAccountId(accountId);
    return id === null ? null : `bizcard_draft:${id}`;
}

export function loadDraft(accountId) {
    const key = draftKey(accountId);
    if (!key) return null;
    try {
        const data = JSON.parse(localStorage.getItem(key) || 'null');
        return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
    } catch {
        return null;
    }
}

export function saveDraft(accountId, data) {
    const key = draftKey(accountId);
    if (!key) return;
    try {
        localStorage.setItem(key, JSON.stringify(data));
    } catch {
        // Storage may be unavailable or full.
    }
}

export function clearDraft(accountId) {
    const key = draftKey(accountId);
    if (!key) return;
    try {
        localStorage.removeItem(key);
    } catch {
        // Continue logout even if browser storage is unavailable.
    }
}
