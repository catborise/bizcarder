import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/axios';
import Modal from '../shared/Modal';

function getTodayLocal() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function addDaysLocal(dateStr, days) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

/**
 * Decision-oriented Morning Briefing & Weekly Summary Report modal.
 * Provides 1-click triage actions (Done, Rollover to Tomorrow, Approve, Jump to Date)
 * and printable weekly analytics including rollover chain counts.
 */
export default function BriefingModal({
    isOpen,
    onClose,
    selectedDate,
    activeOwnerId,
    isOwner,
    canWrite,
    onSelectDate,
    onMutated,
    showNotification,
}) {
    const { t } = useTranslation(['pages', 'common']);
    const [tab, setTab] = useState('morning');
    const [briefing, setBriefing] = useState(null);
    const [loading, setLoading] = useState(false);
    const [actingId, setActingId] = useState(null);
    const seqRef = useRef(0);
    const contextKey = `${Boolean(isOpen)}|${selectedDate || ''}|${activeOwnerId ?? 'own'}`;
    const contextKeyRef = useRef(contextKey);
    contextKeyRef.current = contextKey;

    const headers = activeOwnerId ? { 'X-Agenda-Owner-Id': String(activeOwnerId) } : {};
    const tomorrowLocalStr = addDaysLocal(getTodayLocal(), 1);

    const fetchBriefing = useCallback(async () => {
        if (!isOpen || !selectedDate) return;
        const capturedContext = contextKeyRef.current;
        const seq = ++seqRef.current;
        setLoading(true);
        try {
            const res = await api.get('/api/agenda/briefing', {
                params: { date: selectedDate },
                headers: activeOwnerId ? { 'X-Agenda-Owner-Id': String(activeOwnerId) } : {},
            });
            if (seq !== seqRef.current || capturedContext !== contextKeyRef.current) return;
            setBriefing(res.data || null);
        } catch {
            if (seq !== seqRef.current || capturedContext !== contextKeyRef.current) return;
            setBriefing(null);
            showNotification?.(t('pages:agenda.briefing.loadFailed', 'Brifing raporu yüklenemedi.'), 'error');
        } finally {
            if (seq === seqRef.current && capturedContext === contextKeyRef.current) {
                setLoading(false);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, selectedDate, activeOwnerId]);

    useEffect(() => {
        setBriefing(null);
        fetchBriefing();
    }, [fetchBriefing]);

    const handleMarkDone = async (entryId) => {
        if (actingId) return;
        const capturedContext = contextKeyRef.current;
        setActingId(entryId);
        try {
            await api.patch(`/api/agenda/entries/${entryId}`, { status: 'done' }, { headers });
            if (capturedContext === contextKeyRef.current) {
                await fetchBriefing();
                onMutated?.();
            }
        } catch {
            showNotification?.(t('pages:agenda.entryUpdateError', 'Kayıt güncellenemedi.'), 'error');
        } finally {
            setActingId(null);
        }
    };

    const handleRolloverToTomorrow = async (entry) => {
        if (actingId) return;
        const capturedContext = contextKeyRef.current;
        const targetDate = tomorrowLocalStr;
        setActingId(entry.id);
        try {
            await api.post(
                '/api/agenda/entries/migrate-unfinished',
                {
                    fromDate: entry.date,
                    toDate: targetDate,
                    entryIds: [entry.id],
                },
                { headers },
            );
            if (capturedContext === contextKeyRef.current) {
                await fetchBriefing();
                onMutated?.();
            }
        } catch {
            showNotification?.(t('pages:agenda.entryUpdateError', 'Kayıt güncellenemedi.'), 'error');
        } finally {
            setActingId(null);
        }
    };

    const handleApprove = async (entry) => {
        if (actingId || !isOwner) return;
        const capturedContext = contextKeyRef.current;
        setActingId(entry.id);
        try {
            await api.post(
                `/api/agenda/entries/${entry.id}/decision`,
                { action: 'approve', expectedUpdatedAt: entry.updatedAt },
                { headers },
            );
            if (capturedContext === contextKeyRef.current) {
                await fetchBriefing();
                onMutated?.();
            }
        } catch {
            showNotification?.(t('pages:agenda.decisions.failed', 'Karar uygulanamadı.'), 'error');
        } finally {
            setActingId(null);
        }
    };

    const handlePrintReport = () => {
        if (typeof window === 'undefined') return;
        const reportEl = document.getElementById('agenda-briefing-printable');
        if (!reportEl) {
            window.print();
            return;
        }
        const win = window.open('', '_blank', 'width=900,height=700');
        if (!win) {
            window.print();
            return;
        }
        win.document.write(
            `<!doctype html><html><head><title>${t('pages:agenda.briefing.title', 'Sabah Brifingi & Haftalık Özet')}</title><style>body{font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#111827}button{display:none!important}</style></head><body>${reportEl.innerHTML}</body></html>`,
        );
        win.document.close();
        win.focus();
        win.print();
        win.close();
    };

    const morning = briefing?.morning;
    const weekly = briefing?.weekly;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={t('pages:agenda.briefing.title', '☀️ Sabah Brifingi & Haftalık Özet')}
            maxWidth="720px"
        >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                    }}
                >
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            onClick={() => setTab('morning')}
                            style={{
                                padding: '7px 14px',
                                borderRadius: '8px',
                                border:
                                    tab === 'morning'
                                        ? '1.5px solid var(--accent-primary)'
                                        : '1px solid var(--glass-border)',
                                background: tab === 'morning' ? 'rgba(59, 130, 246, 0.14)' : 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            ☀️ {t('pages:agenda.briefing.tabMorning', 'Sabah Brifingi')}
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab('weekly')}
                            style={{
                                padding: '7px 14px',
                                borderRadius: '8px',
                                border:
                                    tab === 'weekly'
                                        ? '1.5px solid var(--accent-primary)'
                                        : '1px solid var(--glass-border)',
                                background: tab === 'weekly' ? 'rgba(59, 130, 246, 0.14)' : 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            📊 {t('pages:agenda.briefing.tabWeekly', 'Haftalık Özet')}
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={handlePrintReport}
                        style={{
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--glass-bg)',
                            color: 'var(--text-primary)',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                        }}
                    >
                        🖨️ {t('pages:agenda.briefing.printBtn', 'Yazdır')}
                    </button>
                </div>

                {loading ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                        {t('common:loading', 'Yükleniyor...')}
                    </div>
                ) : !briefing ? null : (
                    <div
                        id="agenda-briefing-printable"
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '12px',
                            maxHeight: '480px',
                            overflowY: 'auto',
                        }}
                    >
                        {tab === 'morning' ? (
                            <>
                                <div
                                    style={{
                                        display: 'grid',
                                        gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                                        gap: '8px',
                                    }}
                                >
                                    {[
                                        {
                                            label: `${t('pages:agenda.briefing.kpiToday', 'Seçili Gün')} (${briefing.date})`,
                                            value: morning.todayCount,
                                            color: 'var(--accent-primary)',
                                        },
                                        {
                                            label: t('pages:agenda.briefing.kpiOverdue', 'Geciken'),
                                            value: morning.overdueCount,
                                            color: '#ef4444',
                                        },
                                        {
                                            label: t('pages:agenda.briefing.kpiUnconfirmed', 'Teyitsiz'),
                                            value: morning.unconfirmedCount,
                                            color: '#f59e0b',
                                        },
                                        {
                                            label: t('pages:agenda.briefing.kpiUpcoming', 'Yaklaşan Kritik'),
                                            value: morning.upcomingCritical.length,
                                            color: '#10b981',
                                        },
                                    ].map((kpi) => (
                                        <div
                                            key={kpi.label}
                                            style={{
                                                padding: '10px 12px',
                                                borderRadius: '10px',
                                                background: 'var(--glass-bg)',
                                                border: '1px solid var(--glass-border)',
                                            }}
                                        >
                                            <div
                                                style={{
                                                    fontSize: '0.72rem',
                                                    color: 'var(--text-tertiary)',
                                                    fontWeight: 600,
                                                }}
                                            >
                                                {kpi.label}
                                            </div>
                                            <div style={{ fontSize: '1.3rem', fontWeight: 800, color: kpi.color }}>
                                                {kpi.value}
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div>
                                    <div
                                        style={{
                                            fontSize: '0.84rem',
                                            fontWeight: 700,
                                            marginBottom: '6px',
                                            color: '#ef4444',
                                        }}
                                    >
                                        ⚠️ {t('pages:agenda.briefing.overdueSection', 'Geciken Açık İşler')} (
                                        {morning.overdueCount})
                                    </div>
                                    {morning.overdueEntries.length === 0 ? (
                                        <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)' }}>
                                            {t('pages:agenda.briefing.noOverdue', 'Geciken açık iş bulunmuyor.')}
                                        </div>
                                    ) : (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                            {morning.overdueEntries.map((entry) => (
                                                <div
                                                    key={entry.id}
                                                    style={{
                                                        padding: '8px 10px',
                                                        borderRadius: '8px',
                                                        background: 'var(--glass-bg)',
                                                        border: '1px solid rgba(239, 68, 68, 0.25)',
                                                        display: 'flex',
                                                        justifyContent: 'space-between',
                                                        alignItems: 'center',
                                                        gap: '8px',
                                                        flexWrap: 'wrap',
                                                    }}
                                                >
                                                    <div style={{ fontSize: '0.82rem' }}>
                                                        <strong style={{ color: '#ef4444' }}>{entry.date}</strong> ·{' '}
                                                        {entry.content}
                                                    </div>
                                                    <div style={{ display: 'flex', gap: '6px' }}>
                                                        {canWrite && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    disabled={actingId === entry.id}
                                                                    onClick={() => handleMarkDone(entry.id)}
                                                                    style={{
                                                                        padding: '4px 8px',
                                                                        borderRadius: '6px',
                                                                        border: 'none',
                                                                        background: '#10b981',
                                                                        color: '#fff',
                                                                        fontSize: '0.72rem',
                                                                        fontWeight: 700,
                                                                        cursor: 'pointer',
                                                                    }}
                                                                >
                                                                    ✓ {t('pages:agenda.briefing.doneBtn', 'Tamamla')}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={actingId === entry.id}
                                                                    title={tomorrowLocalStr}
                                                                    onClick={() => handleRolloverToTomorrow(entry)}
                                                                    style={{
                                                                        padding: '4px 8px',
                                                                        borderRadius: '6px',
                                                                        border: '1px solid var(--glass-border)',
                                                                        background: 'var(--bg-input)',
                                                                        color: 'var(--text-primary)',
                                                                        fontSize: '0.72rem',
                                                                        fontWeight: 600,
                                                                        cursor: 'pointer',
                                                                    }}
                                                                >
                                                                    ↪{' '}
                                                                    {t(
                                                                        'pages:agenda.briefing.moveTomorrowBtn',
                                                                        'Yarına Al',
                                                                    )}{' '}
                                                                    ({tomorrowLocalStr})
                                                                </button>
                                                            </>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                onSelectDate?.(entry.date);
                                                                onClose?.();
                                                            }}
                                                            style={{
                                                                padding: '4px 8px',
                                                                borderRadius: '6px',
                                                                border: '1px solid var(--glass-border)',
                                                                background: 'transparent',
                                                                color: 'var(--text-secondary)',
                                                                fontSize: '0.72rem',
                                                                cursor: 'pointer',
                                                            }}
                                                        >
                                                            →
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div>
                                    <div
                                        style={{
                                            fontSize: '0.84rem',
                                            fontWeight: 700,
                                            marginBottom: '6px',
                                            color: '#f59e0b',
                                        }}
                                    >
                                        ⏳{' '}
                                        {t('pages:agenda.briefing.unconfirmedSection', 'Teyitsiz / Onay Bekleyenler')} (
                                        {morning.unconfirmedCount})
                                    </div>
                                    {morning.unconfirmedEntries.length === 0 ? (
                                        <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)' }}>
                                            {t('pages:agenda.briefing.noUnconfirmed', 'Onay bekleyen kayıt yok.')}
                                        </div>
                                    ) : (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                            {morning.unconfirmedEntries.map((entry) => (
                                                <div
                                                    key={entry.id}
                                                    style={{
                                                        padding: '8px 10px',
                                                        borderRadius: '8px',
                                                        background: 'var(--glass-bg)',
                                                        border: '1px solid rgba(245, 158, 11, 0.25)',
                                                        display: 'flex',
                                                        justifyContent: 'space-between',
                                                        alignItems: 'center',
                                                        gap: '8px',
                                                        flexWrap: 'wrap',
                                                    }}
                                                >
                                                    <div style={{ fontSize: '0.82rem' }}>
                                                        <div>
                                                            <strong>{entry.date}</strong>
                                                            {entry.timeSlot ? ` ${entry.timeSlot}` : ''} ·{' '}
                                                            {entry.content}
                                                        </div>
                                                        {(entry.proposedDate || entry.proposedTimeSlot) && (
                                                            <div
                                                                style={{
                                                                    fontSize: '0.75rem',
                                                                    color: '#f59e0b',
                                                                    fontWeight: 600,
                                                                    marginTop: '2px',
                                                                }}
                                                            >
                                                                ↪ {t('pages:agenda.decisions.proposedSlot', 'Önerilen')}
                                                                : {entry.proposedDate || entry.date}{' '}
                                                                {entry.proposedTimeSlot || ''}
                                                            </div>
                                                        )}
                                                    </div>
                                                    {isOwner && (
                                                        <button
                                                            type="button"
                                                            disabled={actingId === entry.id}
                                                            onClick={() => handleApprove(entry)}
                                                            style={{
                                                                padding: '4px 10px',
                                                                borderRadius: '6px',
                                                                border: 'none',
                                                                background: '#10b981',
                                                                color: '#fff',
                                                                fontSize: '0.72rem',
                                                                fontWeight: 700,
                                                                cursor: 'pointer',
                                                            }}
                                                        >
                                                            ✅ {t('pages:agenda.decisions.approveBtn', 'Onayla')}
                                                        </button>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {(morning.todayEntries?.length > 0 || morning.upcomingCritical?.length > 0) && (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                        {morning.todayEntries?.length > 0 && (
                                            <div>
                                                <div
                                                    style={{
                                                        fontSize: '0.82rem',
                                                        fontWeight: 700,
                                                        marginBottom: '4px',
                                                        color: 'var(--accent-primary)',
                                                    }}
                                                >
                                                    📅 {t('pages:agenda.briefing.todaySection', 'Günün Programı')} (
                                                    {morning.todayCount})
                                                </div>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                    {morning.todayEntries.slice(0, 8).map((entry) => (
                                                        <div
                                                            key={entry.id}
                                                            style={{
                                                                fontSize: '0.78rem',
                                                                padding: '5px 8px',
                                                                borderRadius: '6px',
                                                                background: 'var(--glass-bg)',
                                                            }}
                                                        >
                                                            {entry.timeSlot ? `${entry.timeSlot} · ` : ''}
                                                            {entry.content}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {morning.upcomingCritical?.length > 0 && (
                                            <div>
                                                <div
                                                    style={{
                                                        fontSize: '0.82rem',
                                                        fontWeight: 700,
                                                        marginBottom: '4px',
                                                        color: '#10b981',
                                                    }}
                                                >
                                                    🔔{' '}
                                                    {t(
                                                        'pages:agenda.briefing.upcomingSection',
                                                        'Yaklaşan Kritik Randevular',
                                                    )}{' '}
                                                    ({morning.upcomingCritical.length})
                                                </div>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                    {morning.upcomingCritical.slice(0, 8).map((entry) => (
                                                        <div
                                                            key={entry.id}
                                                            style={{
                                                                fontSize: '0.78rem',
                                                                padding: '5px 8px',
                                                                borderRadius: '6px',
                                                                background: 'var(--glass-bg)',
                                                            }}
                                                        >
                                                            <strong>{entry.date}</strong>
                                                            {entry.timeSlot ? ` ${entry.timeSlot}` : ''} ·{' '}
                                                            {entry.content}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </>
                        ) : (
                            <>
                                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                    📅 {briefing.weekStart} — {briefing.weekEnd}
                                </div>

                                <div
                                    style={{
                                        display: 'grid',
                                        gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                                        gap: '8px',
                                    }}
                                >
                                    {[
                                        {
                                            label: t('pages:agenda.briefing.statTotal', 'Toplam'),
                                            value: weekly.stats.total,
                                        },
                                        {
                                            label: t('pages:agenda.briefing.statDone', 'Tamamlanan'),
                                            value: weekly.stats.done,
                                        },
                                        {
                                            label: t('pages:agenda.briefing.statOpen', 'Açık'),
                                            value: weekly.stats.open,
                                        },
                                        {
                                            label: t('pages:agenda.briefing.statMigrated', 'Devreden'),
                                            value: weekly.stats.migrated,
                                        },
                                        {
                                            label: t('pages:agenda.briefing.statRate', 'Tamamlanma'),
                                            value: `%${weekly.stats.completionRate}`,
                                        },
                                    ].map((s) => (
                                        <div
                                            key={s.label}
                                            style={{
                                                padding: '10px',
                                                borderRadius: '10px',
                                                background: 'var(--glass-bg)',
                                                border: '1px solid var(--glass-border)',
                                            }}
                                        >
                                            <div
                                                style={{
                                                    fontSize: '0.72rem',
                                                    color: 'var(--text-tertiary)',
                                                    fontWeight: 600,
                                                }}
                                            >
                                                {s.label}
                                            </div>
                                            <div
                                                style={{
                                                    fontSize: '1.15rem',
                                                    fontWeight: 800,
                                                    color: 'var(--text-primary)',
                                                }}
                                            >
                                                {s.value}
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div>
                                    <div style={{ fontSize: '0.84rem', fontWeight: 700, marginBottom: '6px' }}>
                                        📈 {t('pages:agenda.briefing.dailyBreakdownTitle', 'Günlük Dağılım')}
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                        {weekly.dailyBreakdown.map((d) => {
                                            const pct = d.total > 0 ? Math.round((d.done / d.total) * 100) : 0;
                                            return (
                                                <div
                                                    key={d.date}
                                                    style={{
                                                        display: 'grid',
                                                        gridTemplateColumns: '95px 1fr 75px',
                                                        alignItems: 'center',
                                                        gap: '8px',
                                                        fontSize: '0.76rem',
                                                    }}
                                                >
                                                    <span style={{ color: 'var(--text-secondary)' }}>{d.date}</span>
                                                    <div
                                                        style={{
                                                            height: '8px',
                                                            borderRadius: '999px',
                                                            background: 'var(--bg-input)',
                                                            overflow: 'hidden',
                                                        }}
                                                    >
                                                        <div
                                                            style={{
                                                                width: `${pct}%`,
                                                                height: '100%',
                                                                background: '#10b981',
                                                            }}
                                                        />
                                                    </div>
                                                    <span style={{ textAlign: 'right', color: 'var(--text-tertiary)' }}>
                                                        {d.done}/{d.total}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div>
                                    <div style={{ fontSize: '0.84rem', fontWeight: 700, marginBottom: '6px' }}>
                                        🔁 {t('pages:agenda.briefing.rolloverTitle', 'En Çok Devreden Görevler')}
                                    </div>
                                    {weekly.mostRolledOver.length === 0 ? (
                                        <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)' }}>
                                            {t('pages:agenda.briefing.noRollovers', 'Bu hafta devreden görev yok.')}
                                        </div>
                                    ) : (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                            {weekly.mostRolledOver.map((item) => (
                                                <div
                                                    key={item.id}
                                                    style={{
                                                        padding: '8px 10px',
                                                        borderRadius: '8px',
                                                        background: 'var(--glass-bg)',
                                                        border: '1px solid var(--glass-border)',
                                                        display: 'flex',
                                                        justifyContent: 'space-between',
                                                        alignItems: 'center',
                                                        gap: '8px',
                                                        fontSize: '0.8rem',
                                                    }}
                                                >
                                                    <span>
                                                        <strong>{item.date}</strong> · {item.content}
                                                    </span>
                                                    <span
                                                        style={{
                                                            padding: '2px 8px',
                                                            borderRadius: '999px',
                                                            background: 'rgba(245, 158, 11, 0.16)',
                                                            color: '#f59e0b',
                                                            fontWeight: 700,
                                                            fontSize: '0.72rem',
                                                            whiteSpace: 'nowrap',
                                                        }}
                                                    >
                                                        ↩{' '}
                                                        {t('pages:agenda.briefing.rolloverTimes', {
                                                            count: item.rolloverTruncated
                                                                ? `${item.rolloverCount}+`
                                                                : item.rolloverCount,
                                                            defaultValue: `${item.rolloverCount}${item.rolloverTruncated ? '+' : ''}x devir`,
                                                        })}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                )}
            </div>
        </Modal>
    );
}
