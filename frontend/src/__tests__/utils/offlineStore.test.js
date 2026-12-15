import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import {
    db,
    saveCardsToOffline,
    getOfflineCards,
    queueForSync,
    getPendingSync,
    clearSyncItem,
    clearOfflineStore,
} from '../../utils/offlineStore';

describe('offlineStore (Dexie / IndexedDB)', () => {
    beforeEach(async () => {
        await Promise.all([db.cards.clear(), db.pendingSync.clear()]);
    });

    afterAll(async () => {
        await Promise.all([db.cards.clear(), db.pendingSync.clear()]);
        await db.close();
    });

    it('saves and retrieves offline cards, replacing previous snapshot', async () => {
        await saveCardsToOffline(
            [
                { id: 1, firstName: 'Ali', lastName: 'Yilmaz', company: 'Acme', email: 'ali@acme.com' },
                { id: 2, firstName: 'Ayse', lastName: 'Kaya', company: 'Beta', email: 'ayse@beta.com' },
            ],
            1,
        );

        let cards = await getOfflineCards(1);
        expect(cards).toHaveLength(2);
        expect(cards.map((c) => c.id)).toEqual([1, 2]);

        // Overwrite with new snapshot
        await saveCardsToOffline([{ id: 3, firstName: 'Can', lastName: 'Demir' }], 1);
        cards = await getOfflineCards(1);
        expect(cards).toHaveLength(1);
        expect(cards[0].id).toBe(3);
    });

    it('queues pending sync actions and removes individual items by id', async () => {
        await queueForSync('CREATE_CARD', { firstName: 'Offline', lastName: 'One' }, 1);
        await queueForSync('CREATE_CARD', { firstName: 'Offline', lastName: 'Two' }, 1);

        let pending = await getPendingSync(1);
        expect(pending).toHaveLength(2);
        expect(pending[0].type).toBe('CREATE_CARD');
        expect(pending[0].data.firstName).toBe('Offline');
        expect(typeof pending[0].timestamp).toBe('number');

        await clearSyncItem(pending[0].id, 1);

        pending = await getPendingSync(1);
        expect(pending).toHaveLength(1);
        expect(pending[0].data.lastName).toBe('Two');
    });

    it('clearOfflineStore wipes both cached cards and pendingSync queue (PII cleanup on logout)', async () => {
        await saveCardsToOffline([{ id: 10, firstName: 'Secret', lastName: 'Contact' }], 1);
        await queueForSync('CREATE_CARD', { firstName: 'Queued', lastName: 'PII' }, 1);

        await clearOfflineStore(1);

        expect(await getOfflineCards(1)).toEqual([]);
        expect(await getPendingSync(1)).toEqual([]);
    });

    it('isolates overlapping card IDs, queues and deletes between accounts', async () => {
        await saveCardsToOffline([{ id: 1, firstName: 'Alice private' }], 1);
        await saveCardsToOffline([{ id: 1, firstName: 'Bob private' }], 2);
        await queueForSync('CREATE_CARD', { firstName: 'Alice queued' }, 1);
        await queueForSync('CREATE_CARD', { firstName: 'Bob queued' }, 2);
        expect((await getOfflineCards(1))[0].firstName).toBe('Alice private');
        expect((await getOfflineCards(2))[0].firstName).toBe('Bob private');
        const [aliceItem] = await getPendingSync(1);
        await clearSyncItem(aliceItem.id, 2);
        expect(await getPendingSync(1)).toHaveLength(1);
        await clearOfflineStore(1);
        expect(await getOfflineCards(1)).toEqual([]);
        expect(await getPendingSync(1)).toEqual([]);
        expect(await getOfflineCards(2)).toHaveLength(1);
        expect(await getPendingSync(2)).toHaveLength(1);
    });

    it('does not read or queue records without an authenticated account', async () => {
        await saveCardsToOffline([{ id: 1 }], 1);
        expect(await getOfflineCards()).toEqual([]);
        expect(await getPendingSync()).toEqual([]);
        await expect(queueForSync('CREATE_CARD', {})).rejects.toThrow();
        await expect(queueForSync('CREATE_CARD', {}, true)).rejects.toThrow();
        await clearOfflineStore();
        await clearOfflineStore(true);
        expect(await getOfflineCards('001')).toHaveLength(1);
    });

    it('discards legacy read caches and quarantines unscoped pending edits on upgrade', async () => {
        await db.delete();
        const legacy = new Dexie(db.name);
        legacy.version(1).stores({
            cards: 'id, firstName, lastName, company, email, phone, city',
            pendingSync: '++id, type, data, timestamp',
        });
        await legacy.table('cards').add({ id: 1, firstName: 'Unknown account' });
        await legacy.table('pendingSync').add({ type: 'CREATE_CARD', data: { firstName: 'Unknown account' } });
        legacy.close();
        await db.open();
        expect(await db.pendingSync.count()).toBe(1);
        expect(await getOfflineCards(1)).toEqual([]);
        expect(await getPendingSync(1)).toEqual([]);
        await saveCardsToOffline([{ id: 1, firstName: 'Known account' }], 1);
        expect(await getOfflineCards(1)).toHaveLength(1);
    });
});
