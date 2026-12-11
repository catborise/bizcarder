import { useState, useEffect, useCallback, useRef } from 'react';
import { agendaApi } from '../../api/agenda';

export function useAgendaPages({
    selectedDate,
    effectiveOwnerId,
    activeOwnerId,
    setActiveOwnerId,
    selectedDateRef,
    effectiveOwnerIdRef,
    delegatedOwner,
    showNotificationRef,
    tRef,
}) {
    const currentYear = selectedDate.slice(0, 4);
    const dayRequestSeqRef = useRef(0);
    const [dayData, setDayData] = useState(null);
    const [isDayLoading, setIsDayLoading] = useState(false);
    const [versionConflict, setVersionConflict] = useState(null);
    const [yearOverview, setYearOverview] = useState(null);

    useEffect(() => {
        setVersionConflict(null);
    }, [selectedDate, effectiveOwnerId]);

    const fetchDailyPage = useCallback(
        async (overrideDate, overrideOwnerId) => {
            const requestedDate =
                typeof overrideDate === 'string' ? overrideDate : selectedDateRef.current || selectedDate;
            const requestedOwnerId =
                overrideOwnerId !== undefined ? overrideOwnerId : effectiveOwnerIdRef.current || effectiveOwnerId;
            const isCurrentDay = () =>
                requestedDate === selectedDateRef.current &&
                Number(requestedOwnerId) === Number(effectiveOwnerIdRef.current);
            if (!isCurrentDay()) return;
            const seq = ++dayRequestSeqRef.current;
            setIsDayLoading(true);
            try {
                const res = await agendaApi.getDay(requestedDate, { ownerId: delegatedOwner(requestedOwnerId) });
                if (
                    seq === dayRequestSeqRef.current &&
                    requestedDate === selectedDateRef.current &&
                    Number(requestedOwnerId) === Number(effectiveOwnerIdRef.current)
                ) {
                    setDayData({
                        ...res.data,
                        requestedDate,
                        requestedOwnerId,
                    });
                }
            } catch (err) {
                if (seq === dayRequestSeqRef.current && isCurrentDay()) {
                    console.error('Agenda day fetch error:', err);
                    if (err.response?.status === 403 && activeOwnerId !== null) {
                        setActiveOwnerId(null);
                    }
                    showNotificationRef.current(
                        tRef.current('agenda.loadDayError', 'Ajanda sayfası yüklenemedi.'),
                        'error',
                    );
                }
            } finally {
                if (seq === dayRequestSeqRef.current && isCurrentDay()) {
                    setIsDayLoading(false);
                }
            }
        },
        [
            selectedDate,
            effectiveOwnerId,
            activeOwnerId,
            delegatedOwner,
            selectedDateRef,
            effectiveOwnerIdRef,
            setActiveOwnerId,
            showNotificationRef,
            tRef,
        ],
    );

    const yearRequestSeqRef = useRef(0);

    const fetchYearOverview = useCallback(
        async (overrideYear, overrideOwnerId) => {
            const requestedYear =
                typeof overrideYear === 'string' && overrideYear
                    ? overrideYear
                    : selectedDateRef.current
                      ? selectedDateRef.current.slice(0, 4)
                      : currentYear;
            const requestedOwnerId =
                overrideOwnerId !== undefined ? overrideOwnerId : effectiveOwnerIdRef.current || effectiveOwnerId;
            if (
                requestedYear !== selectedDateRef.current.slice(0, 4) ||
                Number(requestedOwnerId) !== Number(effectiveOwnerIdRef.current)
            )
                return;
            const seq = ++yearRequestSeqRef.current;
            try {
                const res = await agendaApi.getYearOverview(requestedYear, {
                    ownerId: delegatedOwner(requestedOwnerId),
                });
                if (
                    seq === yearRequestSeqRef.current &&
                    requestedYear === selectedDateRef.current.slice(0, 4) &&
                    Number(requestedOwnerId) === Number(effectiveOwnerIdRef.current)
                ) {
                    setYearOverview({ ownerId: requestedOwnerId, year: requestedYear, data: res.data });
                }
            } catch (err) {
                console.error('Agenda year overview fetch error:', err);
            }
        },
        [currentYear, effectiveOwnerId, delegatedOwner, effectiveOwnerIdRef, selectedDateRef],
    );

    useEffect(() => {
        fetchDailyPage();
    }, [fetchDailyPage]);

    useEffect(() => {
        fetchYearOverview();
    }, [fetchYearOverview]);

    const activeYearOverview =
        yearOverview?.year === currentYear && Number(yearOverview.ownerId) === Number(effectiveOwnerId)
            ? yearOverview.data
            : null;

    return {
        dayData,
        setDayData,
        isDayLoading,
        versionConflict,
        setVersionConflict,
        yearOverview: activeYearOverview,
        fetchDailyPage,
        fetchYearOverview,
    };
}
