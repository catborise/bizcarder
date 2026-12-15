export const ACCOUNT_HEADER = 'X-Offline-Owner-Id';

export function normalizeAccountId(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function accountHeaders(accountId) {
    const id = normalizeAccountId(accountId);
    if (id === null) throw new Error('An authenticated account is required for card data.');
    return { [ACCOUNT_HEADER]: String(id) };
}
