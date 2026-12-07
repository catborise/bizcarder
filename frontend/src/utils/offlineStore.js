import Dexie from 'dexie';

export const db = new Dexie('BizCardOfflineDB');
db.version(1).stores({
    cards: 'id, firstName, lastName, company, email, phone, city',
    pendingSync: '++id, type, data, timestamp',
});
// Discard unscoped read caches. Preserve legacy queued edits without an accountId;
// they remain quarantined and are never sent using a newly authenticated account.
db.version(2).stores({ cards: null });
db.version(3).stores({
    cards: '[accountId+id], accountId',
    pendingSync: '++id, accountId, timestamp',
});

const account = (id) => (Number.isSafeInteger(Number(id)) && Number(id) > 0 ? Number(id) : null);

export const saveCardsToOffline = async (cards, userId) => {
    const accountId = account(userId);
    if (!accountId) return;
    try {
        await db.transaction('rw', db.cards, async () => {
            await db.cards.where('accountId').equals(accountId).delete();
            await db.cards.bulkAdd(cards.map((card) => ({ ...card, accountId })));
        });
    } catch (err) {
        console.error('Dexie Error (Save):', err);
    }
};

export const clearOfflineStore = async (userId) => {
    if (typeof indexedDB === 'undefined') return;
    const accountId = account(userId);
    await db.transaction('rw', db.cards, db.pendingSync, async () => {
        for (const table of [db.cards, db.pendingSync]) {
            if (accountId) await table.where('accountId').equals(accountId).delete();
            else await table.clear();
        }
    });
};

export const getOfflineCards = async (userId) => {
    const accountId = account(userId);
    if (!accountId) return [];
    try {
        return await db.cards.where('accountId').equals(accountId).toArray();
    } catch {
        return [];
    }
};

export const queueForSync = async (type, data, userId) => {
    const accountId = account(userId);
    if (!accountId) throw new Error('An authenticated account is required for offline changes.');
    // Let callers report storage failures instead of claiming the card was queued.
    await db.pendingSync.add({ accountId, type, data, timestamp: Date.now() });
};

export const clearSyncItem = async (id, userId) => {
    const accountId = account(userId);
    if (!accountId) return;
    await db.transaction('rw', db.pendingSync, async () => {
        const item = await db.pendingSync.get(id);
        if (item?.accountId === accountId) await db.pendingSync.delete(id);
    });
};

export const getPendingSync = async (userId) => {
    const accountId = account(userId);
    if (!accountId) return [];
    try {
        return await db.pendingSync.where('accountId').equals(accountId).toArray();
    } catch {
        return [];
    }
};
