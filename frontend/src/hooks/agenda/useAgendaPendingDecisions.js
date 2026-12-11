import { useState, useEffect, useCallback, useRef } from 'react';
import { agendaApi } from '../../api/agenda';

export function useAgendaPendingDecisions({ effectiveOwnerId, effectiveOwnerIdRef, delegatedOwner }) {
    const [result, setResult] = useState(null);
    const sequence = useRef(0);

    const fetchPendingDecisionsCount = useCallback(async () => {
        const ownerId = effectiveOwnerIdRef.current;
        if (!ownerId) return;
        const request = ++sequence.current;
        const stillCurrent = () =>
            request === sequence.current && Number(ownerId) === Number(effectiveOwnerIdRef.current);
        try {
            const { data } = await agendaApi.getDecisions({
                params: { status: 'pending_approval', limit: 1 },
                ownerId: delegatedOwner(ownerId),
            });
            if (stillCurrent()) setResult({ ownerId, count: data?.pendingCount ?? (data?.decisions || []).length });
        } catch {
            if (stillCurrent()) setResult({ ownerId, count: 0 });
        }
    }, [delegatedOwner, effectiveOwnerIdRef]);

    useEffect(() => {
        fetchPendingDecisionsCount();
        return () => {
            sequence.current += 1;
        };
    }, [effectiveOwnerId, fetchPendingDecisionsCount]);

    return {
        pendingDecisionsCount: result && Number(result.ownerId) === Number(effectiveOwnerId) ? result.count : 0,
        fetchPendingDecisionsCount,
    };
}
