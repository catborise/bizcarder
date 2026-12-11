import { useState, useEffect, useCallback, useRef } from 'react';
import { agendaApi } from '../../api/agenda';

const emptyDelegations = { outgoing: [], incoming: [], colleagues: [] };

export function useAgendaDelegations(userId) {
    const [result, setResult] = useState(null);
    const userIdRef = useRef(userId);
    const sequence = useRef(0);
    userIdRef.current = userId;

    const fetchDelegations = useCallback(async () => {
        if (!userId || userId !== userIdRef.current) return;
        const request = ++sequence.current;
        try {
            const { data } = await agendaApi.getDelegations();
            if (request === sequence.current && userId === userIdRef.current) setResult({ userId, data });
        } catch (error) {
            if (request === sequence.current && userId === userIdRef.current)
                console.error('Delegations fetch error:', error);
        }
    }, [userId]);

    useEffect(() => {
        fetchDelegations();
        return () => {
            sequence.current += 1;
        };
    }, [fetchDelegations]);

    return {
        delegationsData: result?.userId === userId ? result?.data || emptyDelegations : emptyDelegations,
        fetchDelegations,
    };
}
