import { act, renderHook, waitFor } from '@testing-library/react';
import api from '../../api/axios';
import { useOfflineCardSync } from '../../hooks/useOfflineCardSync';
import { clearSyncItem, getPendingSync } from '../../utils/offlineStore';

vi.mock('../../api/axios', () => ({ default: { post: vi.fn() } }));
vi.mock('../../utils/offlineStore', () => ({ clearSyncItem: vi.fn(), getPendingSync: vi.fn() }));
vi.mock('../../context/NotificationContext', () => ({
    useNotification: () => ({ showNotification: vi.fn() }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }) }));

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    api.post.mockResolvedValue({});
    clearSyncItem.mockResolvedValue(undefined);
});

afterEach(() => vi.restoreAllMocks());

it('coalesces online events while reading the queue and sends each field once', async () => {
    const pending = Promise.withResolvers();
    getPendingSync.mockReturnValue(pending.promise);
    renderHook(() => useOfflineCardSync(1));
    act(() => window.dispatchEvent(new Event('online')));

    expect(getPendingSync).toHaveBeenCalledExactlyOnceWith(1);
    await act(async () =>
        pending.resolve([
            { id: 3, type: 'CREATE_CARD', data: { firstName: 'unknown owner' } },
            { id: 5, accountId: 2, type: 'CREATE_CARD', data: { firstName: 'different owner' } },
            {
                id: 4,
                accountId: 1,
                type: 'CREATE_CARD',
                data: {
                    firstName: 'Test',
                    frontBlob: new Blob(['image'], { type: 'image/jpeg' }),
                    tags: [3],
                    reminderDate: '2026-12-15',
                    showNewTagInput: true,
                },
            },
        ]),
    );

    expect(api.post).toHaveBeenCalledTimes(1);
    const [path, payload, config] = api.post.mock.calls[0];
    expect(path).toBe('/api/cards');
    expect(config.headers['X-Offline-Owner-Id']).toBe('1');
    expect(payload.getAll('tags')).toEqual(['[3]']);
    expect(payload.getAll('reminderDate')).toEqual(['2026-12-15']);
    expect(payload.get('frontImage').name).toBe('front.jpg');
    expect(payload.has('showNewTagInput')).toBe(false);
    expect(clearSyncItem).toHaveBeenCalledExactlyOnceWith(4, 1);
});

it('finishes the in-flight upload for its owner and starts the new account without sending remaining old items', async () => {
    const upload = Promise.withResolvers();
    getPendingSync.mockImplementation(async (accountId) =>
        (accountId === 1 ? [11, 12] : [21]).map((id) => ({
            id,
            accountId,
            type: 'CREATE_CARD',
            data: { firstName: String(id) },
        })),
    );
    api.post.mockReturnValueOnce(upload.promise);
    const { rerender } = renderHook(({ accountId }) => useOfflineCardSync(accountId), {
        initialProps: { accountId: 1 },
    });
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    rerender({ accountId: 2 });

    await act(async () => upload.resolve({}));

    expect(
        api.post.mock.calls.map(([, payload, options]) => [
            payload.get('firstName'),
            options.headers['X-Offline-Owner-Id'],
        ]),
    ).toEqual([
        ['11', '1'],
        ['21', '2'],
    ]);
    expect(clearSyncItem.mock.calls).toEqual([
        [11, 1],
        [21, 2],
    ]);
});
