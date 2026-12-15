import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import api from '../../api/axios';
import { useContactsList } from '../../hooks/cards/useContactsList';
import useCardOcr from '../../hooks/useCardOcr';
import { getOfflineCards, saveCardsToOffline } from '../../utils/offlineStore';

vi.mock('../../api/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../utils/offlineStore', () => ({
    saveCardsToOffline: vi.fn(),
    getOfflineCards: vi.fn().mockResolvedValue([]),
}));

const t = (key) => key;
const showNotification = vi.fn();

beforeEach(() => vi.clearAllMocks());

it('keeps the newer contact results when the unfiltered request finishes last', async () => {
    const first = Promise.withResolvers();
    const filtered = Promise.withResolvers();
    api.get.mockImplementation((url, options) => {
        if (url !== '/api/cards') return Promise.resolve({ data: [] });
        return options.params.tagId ? filtered.promise : first.promise;
    });
    const { result } = renderHook(() => useContactsList({ search: '', accountId: 1, t, showNotification }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/cards', expect.any(Object)));

    act(() => result.current.setAdvancedFilters((filters) => ({ ...filters, tagId: '2' })));
    await waitFor(() =>
        expect(api.get).toHaveBeenLastCalledWith('/api/cards', {
            params: expect.objectContaining({ tagId: '2' }),
            headers: { 'X-Offline-Owner-Id': '1' },
        }),
    );
    await act(async () => filtered.resolve({ data: { cards: [{ id: 2 }] } }));
    await act(async () => first.resolve({ data: { cards: [{ id: 1 }] } }));

    expect(result.current.cards).toEqual([{ id: 2 }]);
    expect(result.current.loading).toBe(false);
});

it('hides the previous account’s cards while loading the new account’s offline cache', async () => {
    const cache = Promise.withResolvers();
    api.get.mockImplementation((url, options) => {
        if (url !== '/api/cards') return Promise.resolve({ data: [] });
        if (options.headers['X-Offline-Owner-Id'] === '1') return Promise.resolve({ data: { cards: [{ id: 1 }] } });
        return Promise.reject(new Error('offline'));
    });
    getOfflineCards.mockReturnValueOnce(cache.promise);
    const { result, rerender } = renderHook(
        ({ accountId }) => useContactsList({ search: '', accountId, t, showNotification }),
        { initialProps: { accountId: 1 } },
    );

    await waitFor(() => expect(result.current.cards).toEqual([{ id: 1 }]));
    expect(saveCardsToOffline).toHaveBeenCalledExactlyOnceWith([{ id: 1 }], 1);
    rerender({ accountId: 2 });
    expect(result.current.cards).toEqual([]);
    await waitFor(() => expect(getOfflineCards).toHaveBeenCalledExactlyOnceWith(2));
    await act(async () => cache.resolve([{ id: 2 }]));

    expect(result.current.cards).toEqual([{ id: 2 }]);
});

it('ignores an earlier scan after resetting OCR without clearing an active scan when resetting boundaries', async () => {
    const first = Promise.withResolvers();
    const second = Promise.withResolvers();
    api.post.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useCardOcr({ user: { aiOcrEnabled: true }, t, showNotification }));
    const file = new Blob(['image']);

    act(() => {
        void result.current.performOCR(file);
    });
    act(() => result.current.resetOcr());
    act(() => {
        void result.current.performOCR(file);
    });
    act(() => result.current.resetBoundary());
    await act(async () => second.resolve({ data: { firstName: 'New' } }));
    await act(async () => first.resolve({ data: { firstName: 'Old' } }));

    expect(result.current.ocrResults).toEqual({ firstName: 'New' });
    expect(result.current.showOcrConfirm).toBe(true);
    expect(result.current.ocrLoading).toBe(false);
});
