import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api, { API_URL } from '../../api/axios';
import Modal from '../shared/Modal';

function addDaysLocal(dateStr, days) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

/**
 * Corporate Calendar Integration modal:
 * 1. Free / Busy availability blocks (08:00-19:00)
 * 2. Revocable WebCal (.ics) subscription link for Outlook / Google / Apple Calendar
 */
export default function CalendarIntegrationModal({
    isOpen,
    onClose,
    selectedDate,
    activeOwnerId,
    isOwner,
    showNotification,
}) {
    const { t } = useTranslation(['pages', 'common']);
    const [tab, setTab] = useState('freebusy');
    const [rangeDays, setRangeDays] = useState(5);
    const [freeBusyDays, setFreeBusyDays] = useState([]);
    const [loadingFb, setLoadingFb] = useState(false);

    const [feedEnabled, setFeedEnabled] = useState(false);
    const [feedStatusKnown, setFeedStatusKnown] = useState(false);
    const [feedStatusError, setFeedStatusError] = useState(false);
    const [generatedUrl, setGeneratedUrl] = useState('');
    const [loadingFeed, setLoadingFeed] = useState(false);

    const fbSeqRef = useRef(0);
    const feedSeqRef = useRef(0);
    const feedMutationEpochRef = useRef(0);

    const headers = activeOwnerId ? { 'X-Agenda-Owner-Id': String(activeOwnerId) } : {};

    const fetchFreeBusy = useCallback(async () => {
        if (!isOpen || !selectedDate) return;
        const seq = ++fbSeqRef.current;
        setLoadingFb(true);
        setFreeBusyDays([]);
        try {
            const endDate = addDaysLocal(selectedDate, rangeDays - 1);
            const res = await api.get('/api/agenda/free-busy', {
                params: { startDate: selectedDate, endDate },
                headers: activeOwnerId ? { 'X-Agenda-Owner-Id': String(activeOwnerId) } : {},
            });
            if (seq !== fbSeqRef.current) return;
            setFreeBusyDays(res.data?.days || []);
        } catch {
            if (seq !== fbSeqRef.current) return;
            setFreeBusyDays([]);
            showNotification?.(
                t('pages:agenda.calendar.freeBusyLoadFailed', 'Müsait/meşgul bilgisi yüklenemedi.'),
                'error',
            );
        } finally {
            if (seq === fbSeqRef.current) {
                setLoadingFb(false);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, selectedDate, rangeDays, activeOwnerId]);

    const fetchFeedStatus = useCallback(async () => {
        if (!isOpen || !isOwner) return;
        const seq = ++feedSeqRef.current;
        const mutationEpochAtStart = feedMutationEpochRef.current;
        setFeedStatusKnown(false);
        setFeedStatusError(false);
        try {
            const res = await api.get('/api/agenda/calendar-feed');
            if (seq !== feedSeqRef.current || mutationEpochAtStart !== feedMutationEpochRef.current) return;
            setFeedEnabled(Boolean(res.data?.enabled));
            setFeedStatusKnown(true);
        } catch {
            if (seq !== feedSeqRef.current || mutationEpochAtStart !== feedMutationEpochRef.current) return;
            setFeedStatusError(true);
            setFeedStatusKnown(false);
        }
    }, [isOpen, isOwner]);

    useEffect(() => {
        if (tab === 'freebusy') {
            fetchFreeBusy();
        } else {
            fetchFeedStatus();
        }
    }, [tab, fetchFreeBusy, fetchFeedStatus]);

    const handleGenerateFeed = async () => {
        if (loadingFeed || !feedStatusKnown) return;
        setLoadingFeed(true);
        feedMutationEpochRef.current += 1;
        try {
            const res = await api.post('/api/agenda/calendar-feed', {}, { headers });
            const baseOrigin =
                API_URL && /^https?:\/\//i.test(API_URL)
                    ? API_URL.replace(/\/$/, '')
                    : typeof window !== 'undefined'
                      ? window.location.origin
                      : '';
            const fullUrl = `${baseOrigin}${res.data.feedPath}`;
            setGeneratedUrl(fullUrl);
            setFeedEnabled(true);
            showNotification?.(
                t('pages:agenda.calendar.feedGenerated', 'Takvim abonelik bağlantısı oluşturuldu.'),
                'success',
            );
        } catch {
            showNotification?.(t('pages:agenda.calendar.feedFailed', 'Takvim bağlantısı oluşturulamadı.'), 'error');
        } finally {
            setLoadingFeed(false);
        }
    };

    const handleRevokeFeed = async () => {
        if (loadingFeed || !feedStatusKnown) return;
        setLoadingFeed(true);
        feedMutationEpochRef.current += 1;
        try {
            await api.delete('/api/agenda/calendar-feed', { headers });
            setFeedEnabled(false);
            setGeneratedUrl('');
            showNotification?.(
                t('pages:agenda.calendar.feedRevoked', 'Takvim abonelik bağlantısı iptal edildi.'),
                'info',
            );
        } catch {
            showNotification?.(t('pages:agenda.calendar.feedFailed', 'İşlem başarısız.'), 'error');
        } finally {
            setLoadingFeed(false);
        }
    };

    const handleCopyUrl = async () => {
        if (!generatedUrl) return;
        try {
            await navigator.clipboard.writeText(generatedUrl);
            showNotification?.(t('pages:agenda.calendar.copied', 'Bağlantı panoya kopyalandı.'), 'success');
        } catch {
            showNotification?.(t('pages:agenda.calendar.copyFailed', 'Kopyalama başarısız.'), 'error');
        }
    };

    const webcalUrl = generatedUrl ? generatedUrl.replace(/^https?:\/\//i, 'webcal://') : '';
    const googleCidUrl = webcalUrl ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}` : '';
    const minutesShort = t('pages:agenda.calendar.minutesShort', 'dk');

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={t('pages:agenda.calendar.title', '📆 Kurumsal Takvim & Müsait/Meşgul')}
            maxWidth="660px"
        >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                        type="button"
                        onClick={() => setTab('freebusy')}
                        style={{
                            padding: '7px 14px',
                            borderRadius: '8px',
                            border:
                                tab === 'freebusy'
                                    ? '1.5px solid var(--accent-primary)'
                                    : '1px solid var(--glass-border)',
                            background: tab === 'freebusy' ? 'rgba(59, 130, 246, 0.14)' : 'var(--glass-bg)',
                            color: 'var(--text-primary)',
                            fontSize: '0.82rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                        }}
                    >
                        📊 {t('pages:agenda.calendar.tabFreeBusy', 'Müsait / Meşgul')}
                    </button>
                    <button
                        type="button"
                        onClick={() => setTab('webcal')}
                        style={{
                            padding: '7px 14px',
                            borderRadius: '8px',
                            border:
                                tab === 'webcal'
                                    ? '1.5px solid var(--accent-primary)'
                                    : '1px solid var(--glass-border)',
                            background: tab === 'webcal' ? 'rgba(59, 130, 246, 0.14)' : 'var(--glass-bg)',
                            color: 'var(--text-primary)',
                            fontSize: '0.82rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                        }}
                    >
                        🔗 {t('pages:agenda.calendar.tabWebCal', 'Outlook / Google Aboneliği')}
                    </button>
                </div>

                {tab === 'freebusy' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                            {[1, 5, 7].map((d) => (
                                <button
                                    key={d}
                                    type="button"
                                    onClick={() => setRangeDays(d)}
                                    style={{
                                        padding: '4px 10px',
                                        borderRadius: '6px',
                                        border:
                                            rangeDays === d
                                                ? '1px solid var(--accent-primary)'
                                                : '1px solid var(--glass-border)',
                                        background:
                                            rangeDays === d ? 'var(--accent-primary-transparent)' : 'transparent',
                                        color: 'var(--text-primary)',
                                        fontSize: '0.76rem',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                    }}
                                >
                                    {d === 1
                                        ? t('pages:agenda.calendar.range1Day', 'Seçili Gün')
                                        : t('pages:agenda.calendar.rangeNDays', { count: d, defaultValue: `${d} Gün` })}
                                </button>
                            ))}
                        </div>

                        {loadingFb ? (
                            <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                                {t('common:loading', 'Yükleniyor...')}
                            </div>
                        ) : (
                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '10px',
                                    maxHeight: '400px',
                                    overflowY: 'auto',
                                }}
                            >
                                {freeBusyDays.map((day) => (
                                    <div
                                        key={day.date}
                                        style={{
                                            padding: '10px 12px',
                                            borderRadius: '10px',
                                            background: 'var(--glass-bg)',
                                            border: '1px solid var(--glass-border)',
                                        }}
                                    >
                                        <div
                                            style={{
                                                fontWeight: 700,
                                                fontSize: '0.84rem',
                                                marginBottom: '6px',
                                                color: 'var(--text-primary)',
                                            }}
                                        >
                                            📅 {day.date}
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                            {day.busyBlocks.length > 0 && (
                                                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                                    {day.busyBlocks.map((b, idx) => (
                                                        <span
                                                            key={`${day.date}-b-${idx}`}
                                                            style={{
                                                                padding: '3px 8px',
                                                                borderRadius: '6px',
                                                                background: 'rgba(239, 68, 68, 0.14)',
                                                                border: '1px solid rgba(239, 68, 68, 0.3)',
                                                                color: '#ef4444',
                                                                fontSize: '0.75rem',
                                                                fontWeight: 600,
                                                            }}
                                                        >
                                                            🔴 {b.startTime}–{b.endTime}{' '}
                                                            {b.isPrivate && !b.title
                                                                ? t(
                                                                      'pages:agenda.calendar.busyPrivate',
                                                                      'Meşgul (Özel)',
                                                                  )
                                                                : b.title || t('pages:agenda.calendar.busy', 'Meşgul')}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                                {day.freeBlocks.length === 0 ? (
                                                    <span
                                                        style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}
                                                    >
                                                        {t(
                                                            'pages:agenda.calendar.noFreeSlots',
                                                            '08:00–19:00 arası boş aralık yok',
                                                        )}
                                                    </span>
                                                ) : (
                                                    day.freeBlocks.map((f, idx) => (
                                                        <span
                                                            key={`${day.date}-f-${idx}`}
                                                            style={{
                                                                padding: '3px 8px',
                                                                borderRadius: '6px',
                                                                background: 'rgba(16, 185, 129, 0.14)',
                                                                border: '1px solid rgba(16, 185, 129, 0.3)',
                                                                color: '#10b981',
                                                                fontSize: '0.75rem',
                                                                fontWeight: 600,
                                                            }}
                                                        >
                                                            🟢 {f.startTime}–{f.endTime} ({f.durationMinutes}{' '}
                                                            {minutesShort})
                                                        </span>
                                                    ))
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                ) : !isOwner ? (
                    <div
                        style={{
                            padding: '18px',
                            borderRadius: '12px',
                            background: 'var(--glass-bg)',
                            border: '1px solid var(--glass-border)',
                            color: 'var(--text-secondary)',
                            fontSize: '0.84rem',
                        }}
                    >
                        {t(
                            'pages:agenda.calendar.ownerOnlyFeedNote',
                            'WebCal takvim abonelik bağlantısı yalnızca ajanda sahibi tarafından yönetilebilir.',
                        )}
                    </div>
                ) : (
                    <div
                        style={{
                            padding: '14px',
                            borderRadius: '12px',
                            background: 'var(--glass-bg)',
                            border: '1px solid var(--glass-border)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                        }}
                    >
                        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                            {t(
                                'pages:agenda.calendar.webcalDescription',
                                'Outlook, Google Calendar veya Apple Calendar üzerinden ajandanıza otomatik güncellenen salt-okunur (.ics) abonelik ekleyebilirsiniz. Özel (🔒) kayıtlarınız yalnızca "Meşgul (Özel)" olarak görünür.',
                            )}
                        </p>

                        {feedStatusError && (
                            <div
                                style={{
                                    padding: '10px',
                                    borderRadius: '8px',
                                    background: 'rgba(239, 68, 68, 0.12)',
                                    border: '1px solid rgba(239, 68, 68, 0.3)',
                                    color: '#ef4444',
                                    fontSize: '0.8rem',
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: '8px',
                                }}
                            >
                                <span>{t('pages:agenda.calendar.feedStatusError', 'Abonelik durumu alınamadı.')}</span>
                                <button
                                    type="button"
                                    onClick={fetchFeedStatus}
                                    style={{
                                        padding: '4px 10px',
                                        borderRadius: '6px',
                                        border: '1px solid rgba(239, 68, 68, 0.4)',
                                        background: 'transparent',
                                        color: '#ef4444',
                                        fontWeight: 700,
                                        fontSize: '0.75rem',
                                        cursor: 'pointer',
                                    }}
                                >
                                    {t('common:retry', 'Tekrar Dene')}
                                </button>
                            </div>
                        )}

                        {generatedUrl && (
                            <div
                                style={{
                                    padding: '10px',
                                    borderRadius: '8px',
                                    background: 'var(--bg-input)',
                                    border: '1px solid var(--glass-border)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '8px',
                                }}
                            >
                                <input
                                    type="text"
                                    readOnly
                                    value={generatedUrl}
                                    style={{
                                        width: '100%',
                                        padding: '6px 8px',
                                        borderRadius: '6px',
                                        border: '1px solid var(--glass-border)',
                                        background: 'var(--glass-bg)',
                                        color: 'var(--text-primary)',
                                        fontSize: '0.78rem',
                                    }}
                                />
                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                    <button
                                        type="button"
                                        onClick={handleCopyUrl}
                                        style={{
                                            padding: '6px 12px',
                                            borderRadius: '8px',
                                            border: 'none',
                                            background: 'var(--accent-primary)',
                                            color: '#ffffff',
                                            fontWeight: 700,
                                            fontSize: '0.78rem',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        📋 {t('pages:agenda.calendar.copyLinkBtn', 'Bağlantıyı Kopyala')}
                                    </button>
                                    {googleCidUrl && (
                                        <a
                                            href={googleCidUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            style={{
                                                padding: '6px 12px',
                                                borderRadius: '8px',
                                                border: '1px solid var(--glass-border)',
                                                background: 'var(--glass-bg)',
                                                color: 'var(--text-primary)',
                                                fontWeight: 600,
                                                fontSize: '0.78rem',
                                                textDecoration: 'none',
                                            }}
                                        >
                                            🌐 {t('pages:agenda.calendar.openGoogleBtn', "Google Calendar'a Ekle")}
                                        </a>
                                    )}
                                </div>
                            </div>
                        )}

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                disabled={loadingFeed || !feedStatusKnown}
                                onClick={handleGenerateFeed}
                                style={{
                                    padding: '8px 14px',
                                    borderRadius: '8px',
                                    border: 'none',
                                    background: 'var(--accent-primary)',
                                    color: '#ffffff',
                                    fontWeight: 700,
                                    fontSize: '0.82rem',
                                    cursor: loadingFeed || !feedStatusKnown ? 'not-allowed' : 'pointer',
                                    opacity: loadingFeed || !feedStatusKnown ? 0.6 : 1,
                                }}
                            >
                                {!feedStatusKnown && !feedStatusError
                                    ? t('common:loading', 'Yükleniyor...')
                                    : feedEnabled
                                      ? t('pages:agenda.calendar.regenerateFeedBtn', 'Yeni Abonelik Bağlantısı Üret')
                                      : t('pages:agenda.calendar.generateFeedBtn', 'Abonelik Bağlantısı Oluştur')}
                            </button>

                            {feedEnabled && feedStatusKnown && (
                                <button
                                    type="button"
                                    disabled={loadingFeed}
                                    onClick={handleRevokeFeed}
                                    style={{
                                        padding: '8px 14px',
                                        borderRadius: '8px',
                                        border: '1px solid rgba(239, 68, 68, 0.35)',
                                        background: 'rgba(239, 68, 68, 0.12)',
                                        color: '#ef4444',
                                        fontWeight: 600,
                                        fontSize: '0.82rem',
                                        cursor: 'pointer',
                                    }}
                                >
                                    {t('pages:agenda.calendar.revokeFeedBtn', 'Aboneliği İptal Et')}
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
}
