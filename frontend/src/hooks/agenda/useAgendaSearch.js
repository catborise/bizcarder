import { useState, useEffect, useCallback, useRef } from 'react';
import { agendaApi } from '../../api/agenda';

function periodKey(date, range) {
    if (range === 'month') return date.slice(0, 7);
    if (range === 'year') return date.slice(0, 4);
    return '';
}

export function useAgendaSearch({
    selectedDate,
    effectiveOwnerId,
    selectedDateRef,
    effectiveOwnerIdRef,
    delegatedOwner,
}) {
    // Search state
    const [searchQuery, setSearchQuery] = useState('');
    const [result, setResult] = useState(null);
    const searchRequestSeqRef = useRef(0);

    const clearSearchResults = useCallback(() => {
        searchRequestSeqRef.current += 1;
        setResult(null);
    }, []);

    useEffect(() => {
        clearSearchResults();
        return () => {
            searchRequestSeqRef.current += 1;
        };
    }, [effectiveOwnerId, clearSearchResults]);

    const [searchStatusFilter, setSearchStatusFilter] = useState('');
    const [searchDateRange, setSearchDateRange] = useState('all');

    const executeSearch = useCallback(
        async (
            queryText,
            statusVal = searchStatusFilter,
            rangeVal = searchDateRange,
            baseDate = selectedDateRef.current,
        ) => {
            if (!queryText.trim()) {
                clearSearchResults();
                return;
            }
            const seq = ++searchRequestSeqRef.current;
            const requestedOwnerId = effectiveOwnerIdRef.current;
            const targetBaseDate = baseDate || selectedDateRef.current;
            const scope = { ownerId: requestedOwnerId, range: rangeVal, key: periodKey(targetBaseDate, rangeVal) };
            setResult({ ...scope, status: 'loading' });
            const isCurrent = () =>
                seq === searchRequestSeqRef.current &&
                Number(requestedOwnerId) === Number(effectiveOwnerIdRef.current) &&
                scope.key === periodKey(selectedDateRef.current, rangeVal);
            try {
                const params = new URLSearchParams();
                params.set('q', queryText.trim());
                if (statusVal) {
                    params.set('status', statusVal);
                }
                if (rangeVal === 'month') {
                    const [yr, mo] = targetBaseDate.split('-').map(Number);
                    const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
                    params.set('fromDate', `${targetBaseDate.slice(0, 7)}-01`);
                    params.set('toDate', `${targetBaseDate.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`);
                } else if (rangeVal === 'year') {
                    params.set('fromDate', `${targetBaseDate.slice(0, 4)}-01-01`);
                    params.set('toDate', `${targetBaseDate.slice(0, 4)}-12-31`);
                }
                const res = await agendaApi.search({ params, ownerId: delegatedOwner(requestedOwnerId) });
                if (isCurrent()) {
                    setResult({
                        ...scope,
                        status: 'success',
                        entries: res.data.entries || [],
                        pages: res.data.pages || [],
                    });
                }
            } catch {
                if (isCurrent()) {
                    setResult({ ...scope, status: 'error' });
                }
            }
        },
        [searchStatusFilter, searchDateRange, delegatedOwner, selectedDateRef, effectiveOwnerIdRef, clearSearchResults],
    );

    const searchOpen = Boolean(result && result.ownerId === effectiveOwnerId);
    const selectedMonthKey = selectedDate.slice(0, 7);
    const selectedYearKey = selectedDate.slice(0, 4);
    const prevPeriodRef = useRef({ month: selectedMonthKey, year: selectedYearKey });

    useEffect(() => {
        const prev = prevPeriodRef.current;
        const monthChanged = prev.month !== selectedMonthKey;
        const yearChanged = prev.year !== selectedYearKey;
        prevPeriodRef.current = { month: selectedMonthKey, year: selectedYearKey };

        if (!searchOpen || !searchQuery.trim()) return;
        if ((searchDateRange === 'month' && monthChanged) || (searchDateRange === 'year' && yearChanged)) {
            executeSearch(searchQuery, searchStatusFilter, searchDateRange, selectedDate);
        }
    }, [
        searchOpen,
        selectedMonthKey,
        selectedYearKey,
        selectedDate,
        searchDateRange,
        searchQuery,
        searchStatusFilter,
        executeSearch,
    ]);

    const handleSearch = async (e) => {
        e.preventDefault();
        await executeSearch(searchQuery, searchStatusFilter, searchDateRange, selectedDate);
    };

    const matches =
        searchOpen && result.range === searchDateRange && result.key === periodKey(selectedDate, searchDateRange);
    const searchLoading = searchOpen && (!matches || result.status === 'loading');
    const searchFailed = matches && result.status === 'error';
    const searchResults = matches ? (result.entries ?? null) : null;
    const searchPagesResults = matches ? (result.pages ?? []) : [];

    return {
        searchQuery,
        setSearchQuery,
        searchOpen,
        searchLoading,
        searchFailed,
        searchResults,
        searchPagesResults,
        searchStatusFilter,
        setSearchStatusFilter,
        searchDateRange,
        setSearchDateRange,
        executeSearch,
        clearSearchResults,
        handleSearch,
    };
}
