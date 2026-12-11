import { useCallback, useEffect, useRef, useState } from 'react';
import { agendaApi } from '../../api/agenda';

export function useAgendaDecisions({ isOpen, activeOwnerId, onError }) {
    const [filter, setFilter] = useState('pending_approval');
    const [page, setPage] = useState(1);
    const [refreshVersion, setRefreshVersion] = useState(0);
    const refreshDecisions = useCallback(() => setRefreshVersion((version) => version + 1), []);
    const [result, setResult] = useState(null);
    const request = useRef(0);
    const errorRef = useRef(onError);
    errorRef.current = onError;
    const scope = isOpen ? JSON.stringify([activeOwnerId, filter, page]) : null;
    const scopeRef = useRef(scope);
    scopeRef.current = scope;

    const fetchDecisions = useCallback(async () => {
        if (!scope || scope !== scopeRef.current) return;
        const sequence = ++request.current;
        const isCurrent = () => sequence === request.current && scope === scopeRef.current;
        setResult(null);
        try {
            const { data } = await agendaApi.getDecisions({
                params: { status: filter, page, limit: 25 },
                ownerId: activeOwnerId,
            });
            if (isCurrent())
                setResult({ scope, decisions: data?.decisions || [], totalPages: Math.max(1, data?.totalPages || 1) });
        } catch {
            if (isCurrent()) {
                setResult({ scope, decisions: [], totalPages: 1 });
                errorRef.current?.();
            }
        }
    }, [scope, filter, page, activeOwnerId]);

    useEffect(() => {
        setPage(1);
    }, [filter, activeOwnerId]);

    useEffect(() => {
        fetchDecisions();
        return () => {
            request.current += 1;
        };
    }, [fetchDecisions, refreshVersion]);

    const current = result?.scope === scope ? result : null;
    return {
        decisions: current?.decisions || [],
        loading: Boolean(scope && !current),
        filter,
        setFilter,
        page,
        setPage,
        totalPages: current?.totalPages || 1,
        refreshDecisions,
    };
}
