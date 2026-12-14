import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../api/axios';
import { saveCardsToOffline, getOfflineCards } from '../../utils/offlineStore';

const emptyFilters = {
    cardId: '',
    tagId: '',
    city: '',
    hasReminder: false,
    leadStatus: '',
    source: '',
    dateStart: '',
    dateEnd: '',
};

export function useContactsList({ search, userId, checkAuth, t, showNotification }) {
    const [cards, setCards] = useState([]);
    const [expandedCardId, setExpandedCardId] = useState(() => {
        const cid = new URLSearchParams(search).get('cardId');
        return cid ? Number(cid) : null;
    });

    const [searchTerm, setSearchTerm] = useState(() => new URLSearchParams(search).get('search') || '');
    const [sortOption, setSortOption] = useState(() => new URLSearchParams(search).get('sort') || 'newest');
    const [advancedFilters, setAdvancedFilters] = useState(() => {
        const params = new URLSearchParams(search);
        return {
            ...emptyFilters,
            cardId: params.get('cardId') || '',
            tagId: params.get('tagId') || '',
            hasReminder: params.get('filter') === 'reminders',
        };
    });

    useEffect(() => {
        const params = new URLSearchParams(search);
        const urlSearch = params.get('search');
        const urlSort = params.get('sort');
        const urlTagId = params.get('tagId');
        const urlCardId = params.get('cardId');
        const urlReminders = params.get('filter') === 'reminders';

        if (urlSearch !== null) setSearchTerm(urlSearch);
        if (urlSort) setSortOption(urlSort);
        if (urlCardId) setExpandedCardId(Number(urlCardId));
        if (urlTagId !== null || urlCardId !== null || params.has('filter')) {
            setAdvancedFilters((prev) => ({
                ...prev,
                ...(urlCardId !== null ? { cardId: urlCardId } : {}),
                ...(urlTagId !== null ? { tagId: urlTagId } : {}),
                ...(params.has('filter') ? { hasReminder: urlReminders } : {}),
            }));
        }
    }, [search]);

    const [pagination, setPagination] = useState({
        totalItems: 0,
        totalPages: 1,
        currentPage: 1,
        limit: 20,
    });

    const [availableTags, setAvailableTags] = useState([]);
    const [availableCities, setAvailableCities] = useState([]);

    const hasActiveFilters = Boolean(
        searchTerm ||
        advancedFilters.cardId ||
        advancedFilters.tagId ||
        advancedFilters.city ||
        advancedFilters.hasReminder ||
        advancedFilters.leadStatus ||
        advancedFilters.source ||
        advancedFilters.dateStart ||
        advancedFilters.dateEnd,
    );

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const requestSequence = useRef(0);
    const requestContext = useRef(null);
    const context = JSON.stringify([userId, searchTerm, sortOption, advancedFilters]);
    requestContext.current = context;

    const fetchCards = async (page = 1) => {
        if (context !== requestContext.current) return;
        const sequence = ++requestSequence.current;
        const isCurrent = () => sequence === requestSequence.current && context === requestContext.current;
        setLoading(true);
        setError(null);
        try {
            const params = {
                page,
                limit: pagination.limit,
                search: searchTerm,
                sort: sortOption,
                cardId: advancedFilters.cardId || undefined,
                tagId: advancedFilters.tagId,
                city: advancedFilters.city,
                hasReminder: advancedFilters.hasReminder,
                leadStatus: advancedFilters.leadStatus,
                source: advancedFilters.source,
                dateStart: advancedFilters.dateStart,
                dateEnd: advancedFilters.dateEnd,
            };

            const res = await api.get('/api/cards', { params });
            if (!isCurrent()) return;

            if (res.data && Array.isArray(res.data.cards)) {
                setCards(res.data.cards);
                if (res.data.pagination) setPagination(res.data.pagination);
                if (page === 1 && !hasActiveFilters) {
                    await saveCardsToOffline(res.data.cards, userId);
                }
            } else {
                setCards([]);
                setError(t('cards:contacts.error.unexpectedFormat'));
            }
        } catch (err) {
            if (!isCurrent()) return;
            if (err.response) {
                setCards([]);
                setError(t('cards:contacts.error.loadFailedNoCache'));
                if ([401, 403].includes(err.response.status)) await checkAuth?.();
                return;
            }
            const cachedCards = await getOfflineCards(userId);
            if (!isCurrent()) return;
            if (cachedCards.length > 0) {
                setCards(cachedCards);
                showNotification(t('cards:contacts.notify.offlineMode'), 'info');
            } else {
                setError(t('cards:contacts.error.loadFailedNoCache'));
            }
        } finally {
            if (isCurrent()) setLoading(false);
        }
    };

    const latestList = useRef(null);
    latestList.current = { fetchCards, page: pagination.currentPage };
    const reloadCards = useCallback((page) => {
        const list = latestList.current;
        return list.fetchCards(page ?? list.page);
    }, []);

    useEffect(() => {
        let active = true;
        async function fetchAvailableFilters() {
            try {
                const [tagsRes, citiesRes] = await Promise.all([api.get('/api/tags'), api.get('/api/cards/cities')]);
                if (!active) return;
                setAvailableTags(tagsRes.data);
                setAvailableCities(citiesRes.data);
            } catch (error) {
                if (active) console.error('Filtreler yüklenemedi:', error);
            }
        }
        fetchAvailableFilters();
        return () => {
            active = false;
        };
    }, [userId]);

    useEffect(() => {
        const delayDebounceFn = setTimeout(
            () => {
                fetchCards(1);
            },
            searchTerm ? 500 : 0,
        );

        return () => {
            clearTimeout(delayDebounceFn);
            requestSequence.current += 1;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [context]);

    const clearFilters = () => {
        setSearchTerm('');
        setAdvancedFilters(emptyFilters);
    };

    return {
        cards,
        expandedCardId,
        setExpandedCardId,
        searchTerm,
        setSearchTerm,
        sortOption,
        setSortOption,
        advancedFilters,
        setAdvancedFilters,
        pagination,
        availableTags,
        availableCities,
        loading,
        error,
        fetchCards,
        reloadCards,
        hasActiveFilters,
        clearFilters,
    };
}
