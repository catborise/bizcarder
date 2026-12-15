import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api/axios';
import { useNotification } from '../context/NotificationContext';
import { accountHeaders, normalizeAccountId } from '../utils/accountScope';
import { clearSyncItem, getPendingSync } from '../utils/offlineStore';

const formattedFields = new Set([
    'frontBlob',
    'backBlob',
    'logoBlob',
    'tags',
    'reminderDate',
    'newTagName',
    'showNewTagInput',
]);

function createCardPayload(data) {
    const payload = new FormData();
    for (const [key, value] of Object.entries(data)) {
        if (!formattedFields.has(key) && value != null) payload.append(key, value);
    }

    if (data.frontBlob) payload.append('frontImage', data.frontBlob, 'front.jpg');
    if (data.backBlob) payload.append('backImage', data.backBlob, 'back.jpg');
    if (data.logoBlob) payload.append('logoImage', data.logoBlob, 'logo.jpg');
    if (data.tags) payload.append('tags', JSON.stringify(data.tags));
    if (data.reminderDate) payload.append('reminderDate', data.reminderDate);
    return payload;
}

async function syncQueuedCards(accountId, isCurrent, notify) {
    const pending = await getPendingSync(accountId);
    if (!isCurrent() || !navigator.onLine || pending.length === 0) return;

    notify('app.sync.syncing', 'info', { count: pending.length });
    let syncedCount = 0;
    for (const item of pending) {
        if (!isCurrent() || !navigator.onLine) break;
        if (item.accountId !== accountId || item.type !== 'CREATE_CARD') continue;

        try {
            await api.post('/api/cards', createCardPayload(item.data), {
                headers: { 'Content-Type': 'multipart/form-data', ...accountHeaders(accountId) },
            });
            await clearSyncItem(item.id, accountId);
            syncedCount += 1;
        } catch (error) {
            console.error('Sync Error for item', item.id, error);
            if ([401, 403].includes(error.response?.status)) break;
        }
    }

    if (isCurrent() && syncedCount > 0) notify('app.sync.complete', 'success');
}

export function useOfflineCardSync(userId) {
    const accountId = normalizeAccountId(userId);
    const { t } = useTranslation('pages');
    const { showNotification } = useNotification();
    const [isOnline, setIsOnline] = useState(() => navigator.onLine);
    const accountRef = useRef(accountId);
    accountRef.current = accountId;
    const notifyRef = useRef(null);
    notifyRef.current = (key, kind, options) => showNotification(t(key, options), kind);
    const inFlight = useRef(null);

    useEffect(() => {
        let active = true;
        const isCurrent = () => active && Boolean(accountId) && accountRef.current === accountId;
        const sync = async () => {
            if (!isCurrent() || !navigator.onLine || inFlight.current?.scope === isCurrent) return;

            // Let a previous session settle before reading the current account's queue.
            if (inFlight.current) await inFlight.current.promise;
            if (!isCurrent() || !navigator.onLine || inFlight.current) return;

            const promise = syncQueuedCards(accountId, isCurrent, (...args) => notifyRef.current(...args)).catch(
                (error) => console.error('Offline card sync failed:', error),
            );
            inFlight.current = { scope: isCurrent, promise };
            try {
                await promise;
            } finally {
                inFlight.current = null;
            }
        };

        const handleOnline = () => {
            setIsOnline(true);
            void sync();
        };
        const handleOffline = () => setIsOnline(false);

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        void sync();

        return () => {
            active = false;
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, [accountId]);

    return isOnline;
}
