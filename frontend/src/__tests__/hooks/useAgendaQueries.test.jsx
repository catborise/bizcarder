import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agendaApi } from '../../api/agenda';
import { useAgendaPages } from '../../hooks/agenda/useAgendaPages';
import { useAgendaSearch } from '../../hooks/agenda/useAgendaSearch';

vi.mock('../../api/agenda', () => ({
    agendaApi: { getDay: vi.fn(), getYearOverview: vi.fn(), search: vi.fn() },
}));

const firstDate = '2026-11-24';
const secondDate = '2026-12-01';

function createContext() {
    const selectedDateRef = { current: firstDate };
    const effectiveOwnerIdRef = { current: 1 };
    const shared = {
        selectedDateRef,
        effectiveOwnerIdRef,
        delegatedOwner: (id) => (id === 1 ? undefined : id),
        showNotificationRef: { current: vi.fn() },
        tRef: { current: (key) => key },
    };
    return ({ date, owner }) => {
        selectedDateRef.current = date;
        effectiveOwnerIdRef.current = owner;
        return { ...shared, selectedDate: date, effectiveOwnerId: owner };
    };
}

afterEach(() => vi.resetAllMocks());

describe('agenda queries', () => {
    it('keeps the current day and owner when an earlier page request resolves last', async () => {
        const first = Promise.withResolvers();
        const second = Promise.withResolvers();
        agendaApi.getDay.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        agendaApi.getYearOverview.mockResolvedValue({ data: {} });
        const context = createContext();
        const setActiveOwnerId = vi.fn();
        const { result, rerender } = renderHook(
            (selection) =>
                useAgendaPages({
                    ...context(selection),
                    activeOwnerId: selection.owner === 1 ? null : selection.owner,
                    setActiveOwnerId,
                }),
            { initialProps: { date: firstDate, owner: 1 } },
        );

        rerender({ date: secondDate, owner: 2 });
        expect(agendaApi.getDay).toHaveBeenLastCalledWith(secondDate, { ownerId: 2 });
        await act(async () => second.resolve({ data: { entries: [{ id: 20 }] } }));
        await act(async () => first.resolve({ data: { entries: [{ id: 10 }] } }));

        expect(result.current.dayData).toMatchObject({
            requestedDate: secondDate,
            requestedOwnerId: 2,
            entries: [{ id: 20 }],
        });
        expect(result.current.isDayLoading).toBe(false);
    });

    it('drops search results from the previous owner even if the search is still pending', async () => {
        const first = Promise.withResolvers();
        agendaApi.search.mockReturnValueOnce(first.promise);
        const context = createContext();
        const { result, rerender } = renderHook((selection) => useAgendaSearch(context(selection)), {
            initialProps: { date: firstDate, owner: 1 },
        });

        let request;
        act(() => {
            request = result.current.executeSearch('özel not');
        });
        rerender({ date: firstDate, owner: 2 });
        await act(async () => {
            first.resolve({ data: { entries: [{ id: 10 }], pages: [{ id: 11 }] } });
            await request;
        });

        expect(result.current.searchResults).toBeNull();
        expect(result.current.searchPagesResults).toEqual([]);
    });
});
