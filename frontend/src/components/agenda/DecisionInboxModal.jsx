import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/axios';
import Modal from '../shared/Modal';

/**
 * Executive Decision Inbox modal for reviewing pending schedule proposals:
 * Approve, Reschedule (propose new date/time & approve), or Reject.
 */
export default function DecisionInboxModal({
    isOpen,
    onClose,
    activeOwnerId,
    isOwner,
    onDecisionApplied,
    showNotification,
}) {
    const { t } = useTranslation('pages');
    const [decisions, setDecisions] = useState([]);
    const [loading, setLoading] = useState(false);
    const [filter, setFilter] = useState('pending_approval');
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [actingId, setActingId] = useState(null);
    const [rescheduleId, setRescheduleId] = useState(null);
    const [rescheduleForm, setRescheduleForm] = useState({ date: '', timeSlot: '', endTime: '', note: '' });
    const requestSeqRef = useRef(0);

    const headers = activeOwnerId ? { 'X-Agenda-Owner-Id': String(activeOwnerId) } : {};

    const fetchDecisions = useCallback(async () => {
        if (!isOpen) return;
        const seq = ++requestSeqRef.current;
        setLoading(true);
        setDecisions([]);
        try {
            const res = await api.get('/api/agenda/decisions', {
                params: { status: filter, page, limit: 25 },
                headers: activeOwnerId ? { 'X-Agenda-Owner-Id': String(activeOwnerId) } : {},
            });
            if (seq !== requestSeqRef.current) return;
            setDecisions(res.data?.decisions || []);
            setTotalPages(Math.max(1, res.data?.totalPages || 1));
        } catch {
            if (seq !== requestSeqRef.current) return;
            setDecisions([]);
            showNotification?.(t('agenda.decisions.loadFailed', 'Karar kutusu yüklenemedi.'), 'error');
        } finally {
            if (seq === requestSeqRef.current) {
                setLoading(false);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, filter, page, activeOwnerId]);

    useEffect(() => {
        setPage(1);
    }, [filter, activeOwnerId]);

    useEffect(() => {
        fetchDecisions();
    }, [fetchDecisions]);

    const handleDecision = async (entry, payload) => {
        if (actingId) return;
        setActingId(entry.id);
        try {
            await api.post(
                `/api/agenda/entries/${entry.id}/decision`,
                { ...payload, expectedUpdatedAt: entry.updatedAt },
                { headers },
            );
            showNotification?.(t('agenda.decisions.applied', 'Karar kaydedildi.'), 'success');
            setRescheduleId(null);
            await fetchDecisions();
            onDecisionApplied?.();
        } catch {
            showNotification?.(t('agenda.decisions.failed', 'Karar uygulanamadı.'), 'error');
        } finally {
            setActingId(null);
        }
    };

    const openReschedule = (entry) => {
        setRescheduleId(entry.id);
        setRescheduleForm({
            date: entry.proposedDate || entry.date || '',
            timeSlot: entry.proposedTimeSlot || entry.timeSlot || '',
            endTime: entry.proposedEndTime || entry.endTime || '',
            note: entry.approvalNote || '',
        });
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={t('agenda.decisions.title', '📥 Yönetici Karar Kutusu')}
            maxWidth="660px"
        >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {[
                        { id: 'pending_approval', label: t('agenda.decisions.tabPending', '⏳ Bekleyenler') },
                        { id: 'approved', label: t('agenda.decisions.tabApproved', '✅ Onaylananlar') },
                        { id: 'rejected', label: t('agenda.decisions.tabRejected', '❌ Reddedilenler') },
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setFilter(tab.id)}
                            style={{
                                padding: '6px 12px',
                                borderRadius: '8px',
                                border:
                                    filter === tab.id
                                        ? '1.5px solid var(--accent-primary)'
                                        : '1px solid var(--glass-border)',
                                background: filter === tab.id ? 'rgba(59, 130, 246, 0.14)' : 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                fontSize: '0.8rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                {loading ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                        {t('common:loading', 'Yükleniyor...')}
                    </div>
                ) : decisions.length === 0 ? (
                    <div
                        style={{
                            padding: '24px',
                            textAlign: 'center',
                            borderRadius: '12px',
                            background: 'var(--glass-bg)',
                            border: '1px solid var(--glass-border)',
                            color: 'var(--text-secondary)',
                            fontSize: '0.86rem',
                        }}
                    >
                        {t('agenda.decisions.empty', 'Bu sekmede karar bekleyen kayıt bulunmuyor.')}
                    </div>
                ) : (
                    <div
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                            maxHeight: '420px',
                            overflowY: 'auto',
                        }}
                    >
                        {decisions.map((entry) => (
                            <div
                                key={entry.id}
                                style={{
                                    padding: '12px 14px',
                                    borderRadius: '12px',
                                    background: 'var(--glass-bg)',
                                    border: '1px solid var(--glass-border)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '8px',
                                }}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'flex-start',
                                        gap: '8px',
                                        flexWrap: 'wrap',
                                    }}
                                >
                                    <div>
                                        <div
                                            style={{
                                                fontWeight: 700,
                                                fontSize: '0.9rem',
                                                color: 'var(--text-primary)',
                                            }}
                                        >
                                            {entry.content}
                                        </div>
                                        <div
                                            style={{
                                                fontSize: '0.78rem',
                                                color: 'var(--text-secondary)',
                                                marginTop: '2px',
                                            }}
                                        >
                                            📅 {entry.date}
                                            {entry.timeSlot
                                                ? ` · 🕒 ${entry.timeSlot}${entry.endTime ? `–${entry.endTime}` : ''}`
                                                : ''}
                                            {entry.createdBy?.displayName ? ` · 👤 ${entry.createdBy.displayName}` : ''}
                                        </div>
                                        {(entry.proposedDate || entry.proposedTimeSlot || entry.proposedEndTime) && (
                                            <div
                                                style={{
                                                    marginTop: '4px',
                                                    fontSize: '0.78rem',
                                                    color: '#f59e0b',
                                                    fontWeight: 600,
                                                }}
                                            >
                                                ↪ {t('agenda.decisions.proposedSlot', 'Önerilen')}:{' '}
                                                {entry.proposedDate || entry.date}{' '}
                                                {entry.proposedTimeSlot
                                                    ? `· ${entry.proposedTimeSlot}${entry.proposedEndTime ? `–${entry.proposedEndTime}` : ''}`
                                                    : ''}
                                            </div>
                                        )}
                                        {entry.approvalNote && (
                                            <div
                                                style={{
                                                    marginTop: '4px',
                                                    fontSize: '0.78rem',
                                                    color: 'var(--text-tertiary)',
                                                    fontStyle: 'italic',
                                                }}
                                            >
                                                “{entry.approvalNote}”
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {isOwner && entry.approvalStatus === 'pending_approval' && (
                                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                                        <button
                                            type="button"
                                            disabled={actingId === entry.id}
                                            onClick={() => handleDecision(entry, { action: 'approve' })}
                                            style={{
                                                padding: '6px 12px',
                                                borderRadius: '8px',
                                                border: 'none',
                                                background: '#10b981',
                                                color: '#ffffff',
                                                fontWeight: 700,
                                                fontSize: '0.78rem',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            ✅ {t('agenda.decisions.approveBtn', 'Onayla')}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={actingId === entry.id}
                                            onClick={() =>
                                                rescheduleId === entry.id
                                                    ? setRescheduleId(null)
                                                    : openReschedule(entry)
                                            }
                                            style={{
                                                padding: '6px 12px',
                                                borderRadius: '8px',
                                                border: '1px solid var(--glass-border)',
                                                background: 'var(--bg-input)',
                                                color: 'var(--text-primary)',
                                                fontWeight: 600,
                                                fontSize: '0.78rem',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            🕒 {t('agenda.decisions.rescheduleBtn', 'Yeni Saat Öner')}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={actingId === entry.id}
                                            onClick={() => handleDecision(entry, { action: 'reject' })}
                                            style={{
                                                padding: '6px 12px',
                                                borderRadius: '8px',
                                                border: '1px solid rgba(239, 68, 68, 0.35)',
                                                background: 'rgba(239, 68, 68, 0.12)',
                                                color: '#ef4444',
                                                fontWeight: 600,
                                                fontSize: '0.78rem',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            ❌ {t('agenda.decisions.rejectBtn', 'Reddet')}
                                        </button>
                                    </div>
                                )}

                                {rescheduleId === entry.id && (
                                    <div
                                        style={{
                                            marginTop: '6px',
                                            padding: '10px',
                                            borderRadius: '10px',
                                            background: 'var(--bg-input)',
                                            border: '1px solid var(--glass-border)',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '8px',
                                        }}
                                    >
                                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                            <input
                                                type="date"
                                                value={rescheduleForm.date}
                                                onChange={(e) =>
                                                    setRescheduleForm((p) => ({ ...p, date: e.target.value }))
                                                }
                                                style={{
                                                    padding: '6px 8px',
                                                    borderRadius: '6px',
                                                    border: '1px solid var(--glass-border)',
                                                    background: 'var(--glass-bg)',
                                                    color: 'var(--text-primary)',
                                                    fontSize: '0.8rem',
                                                }}
                                            />
                                            <input
                                                type="time"
                                                aria-label={t('agenda.startTime', 'Başlangıç Saati')}
                                                value={rescheduleForm.timeSlot}
                                                onChange={(e) =>
                                                    setRescheduleForm((p) => ({ ...p, timeSlot: e.target.value }))
                                                }
                                                style={{
                                                    padding: '6px 8px',
                                                    borderRadius: '6px',
                                                    border: '1px solid var(--glass-border)',
                                                    background: 'var(--glass-bg)',
                                                    color: 'var(--text-primary)',
                                                    fontSize: '0.8rem',
                                                }}
                                            />
                                            <input
                                                type="time"
                                                aria-label={t('agenda.endTime', 'Bitiş Saati')}
                                                value={rescheduleForm.endTime}
                                                onChange={(e) =>
                                                    setRescheduleForm((p) => ({ ...p, endTime: e.target.value }))
                                                }
                                                style={{
                                                    padding: '6px 8px',
                                                    borderRadius: '6px',
                                                    border: '1px solid var(--glass-border)',
                                                    background: 'var(--glass-bg)',
                                                    color: 'var(--text-primary)',
                                                    fontSize: '0.8rem',
                                                }}
                                            />
                                            <input
                                                type="text"
                                                placeholder={t('agenda.decisions.notePlaceholder', 'Karar notu...')}
                                                value={rescheduleForm.note}
                                                onChange={(e) =>
                                                    setRescheduleForm((p) => ({ ...p, note: e.target.value }))
                                                }
                                                style={{
                                                    flex: 1,
                                                    minWidth: '140px',
                                                    padding: '6px 8px',
                                                    borderRadius: '6px',
                                                    border: '1px solid var(--glass-border)',
                                                    background: 'var(--glass-bg)',
                                                    color: 'var(--text-primary)',
                                                    fontSize: '0.8rem',
                                                }}
                                            />
                                        </div>
                                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                                            <button
                                                type="button"
                                                onClick={() => setRescheduleId(null)}
                                                style={{
                                                    padding: '5px 10px',
                                                    borderRadius: '6px',
                                                    border: '1px solid var(--glass-border)',
                                                    background: 'transparent',
                                                    color: 'var(--text-secondary)',
                                                    fontSize: '0.76rem',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                {t('common:cancel', 'İptal')}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={actingId === entry.id}
                                                onClick={() =>
                                                    handleDecision(entry, {
                                                        action: 'reschedule',
                                                        proposedDate: rescheduleForm.date || undefined,
                                                        proposedTimeSlot: rescheduleForm.timeSlot || null,
                                                        proposedEndTime: rescheduleForm.endTime || null,
                                                        approvalNote: rescheduleForm.note || undefined,
                                                    })
                                                }
                                                style={{
                                                    padding: '5px 12px',
                                                    borderRadius: '6px',
                                                    border: 'none',
                                                    background: 'var(--accent-primary)',
                                                    color: '#ffffff',
                                                    fontWeight: 700,
                                                    fontSize: '0.76rem',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                {t('agenda.decisions.applyRescheduleBtn', 'Saati Uygula ve Onayla')}
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}

                {totalPages > 1 && (
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            paddingTop: '4px',
                            fontSize: '0.78rem',
                            color: 'var(--text-secondary)',
                        }}
                    >
                        <button
                            type="button"
                            disabled={page <= 1 || loading}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                            style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                cursor: page <= 1 ? 'not-allowed' : 'pointer',
                            }}
                        >
                            ←
                        </button>
                        <span>
                            {page} / {totalPages}
                        </span>
                        <button
                            type="button"
                            disabled={page >= totalPages || loading}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                cursor: page >= totalPages ? 'not-allowed' : 'pointer',
                            }}
                        >
                            →
                        </button>
                    </div>
                )}
            </div>
        </Modal>
    );
}
