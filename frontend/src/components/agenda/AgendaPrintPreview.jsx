import './agendaPrintSheet.css';

export default function AgendaPrintPreview({
    loadingPreview,
    t,
    previewRef,
    startDate,
    endDate,
    locale,
    rangeData,
    dayOfYear,
    weekOfYear,
    dateList,
    visibleEntries,
    pagesByDate,
    isOwner,
    includePrivate,
    statusBadge,
    includeContactPhones,
    includeBlankLines,
}) {
    return (
        <div
            style={{
                maxHeight: '460px',
                overflowY: 'auto',
                padding: '24px',
                borderRadius: '12px',
                background: '#ffffff',
                color: '#0f172a',
                border: '1px solid #cbd5e1',
                boxShadow: 'inset 0 2px 8px rgba(0,0,0,0.06)',
            }}
        >
            {loadingPreview ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                    {t('agenda.printPreviewLoading', 'A4 ajanda yaprağı hazırlanıyor...')}
                </div>
            ) : (
                <div ref={previewRef} className="agenda-print-sheet">
                    {/* Physical Planner Sheet Header */}
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-end',
                            borderBottom: '2px solid #0f172a',
                            paddingBottom: '10px',
                            marginBottom: '16px',
                        }}
                    >
                        <div>
                            <div
                                style={{
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.06em',
                                    color: '#475569',
                                }}
                            >
                                {t('agenda.printHeaderSubtitle', 'YÖNETİCİ ASİSTANI GÜNLÜK / HAFTALIK AJANDA FÖYÜ')}
                            </div>
                            <h2 style={{ margin: '4px 0 0', fontSize: '1.35rem', color: '#0f172a' }}>
                                {startDate === endDate
                                    ? new Date(`${startDate}T00:00:00`).toLocaleDateString(locale, {
                                          weekday: 'long',
                                          year: 'numeric',
                                          month: 'long',
                                          day: 'numeric',
                                      })
                                    : `${startDate} — ${endDate}`}
                            </h2>
                        </div>

                        <div style={{ textAlign: 'right', fontSize: '0.78rem', color: '#334155' }}>
                            <div>
                                <strong>{rangeData.owner?.displayName || rangeData.owner?.username || ''}</strong>
                            </div>
                            {startDate === endDate && (
                                <div>
                                    {t('agenda.dayOfYearLabel', 'Yılın Günü')}: <strong>{dayOfYear}</strong> •{' '}
                                    {t('agenda.weekOfYearLabel', 'Hafta')}: <strong>{weekOfYear}</strong>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Day-by-Day Print Content */}
                    {dateList.map((dStr) => {
                        const dayEntries = visibleEntries.filter((e) => e.date === dStr);
                        const dayPage = pagesByDate[dStr];
                        const hasFreeform = Boolean(dayPage?.freeformNotes && dayPage.freeformNotes.trim());
                        const hasPrivate = Boolean(
                            isOwner && includePrivate && dayPage?.privateNotes && dayPage.privateNotes.trim(),
                        );

                        if (dateList.length > 1 && dayEntries.length === 0 && !hasFreeform && !hasPrivate) {
                            return null;
                        }

                        return (
                            <div key={dStr} style={{ marginBottom: '18px' }}>
                                {dateList.length > 1 && (
                                    <div
                                        style={{
                                            fontWeight: 800,
                                            fontSize: '0.98rem',
                                            color: '#1e3a8a',
                                            background: '#f1f5f9',
                                            padding: '6px 10px',
                                            borderRadius: '6px',
                                            marginBottom: '8px',
                                        }}
                                    >
                                        {new Date(`${dStr}T00:00:00`).toLocaleDateString(locale, {
                                            weekday: 'long',
                                            year: 'numeric',
                                            month: 'long',
                                            day: 'numeric',
                                        })}
                                    </div>
                                )}

                                {dayEntries.length > 0 ? (
                                    <table
                                        style={{
                                            width: '100%',
                                            borderCollapse: 'collapse',
                                            marginBottom: '10px',
                                            fontSize: '0.86rem',
                                        }}
                                    >
                                        <thead>
                                            <tr>
                                                <th
                                                    style={{
                                                        width: '68px',
                                                        border: '1px solid #cbd5e1',
                                                        padding: '6px 8px',
                                                        background: '#f1f5f9',
                                                    }}
                                                >
                                                    {t('agenda.printColTime', 'Saat')}
                                                </th>
                                                <th
                                                    style={{
                                                        width: '54px',
                                                        border: '1px solid #cbd5e1',
                                                        padding: '6px 8px',
                                                        background: '#f1f5f9',
                                                        textAlign: 'center',
                                                    }}
                                                >
                                                    {t('agenda.printColStatus', 'Durum')}
                                                </th>
                                                <th
                                                    style={{
                                                        border: '1px solid #cbd5e1',
                                                        padding: '6px 8px',
                                                        background: '#f1f5f9',
                                                    }}
                                                >
                                                    {t('agenda.printColContent', 'Randevu / Telefon Notu / Görev')}
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {dayEntries.map((entry) => (
                                                <tr key={entry.id}>
                                                    <td
                                                        style={{
                                                            border: '1px solid #cbd5e1',
                                                            padding: '6px 8px',
                                                            fontFamily: 'monospace',
                                                            fontWeight: 700,
                                                        }}
                                                    >
                                                        {entry.timeSlot || '—'}
                                                    </td>
                                                    <td
                                                        style={{
                                                            border: '1px solid #cbd5e1',
                                                            padding: '6px 8px',
                                                            textAlign: 'center',
                                                            fontWeight: 700,
                                                        }}
                                                    >
                                                        {statusBadge(entry.status)}
                                                    </td>
                                                    <td
                                                        style={{
                                                            border: '1px solid #cbd5e1',
                                                            padding: '6px 8px',
                                                        }}
                                                    >
                                                        <span
                                                            style={{
                                                                textDecoration:
                                                                    entry.status === 'done' ||
                                                                    entry.status === 'cancelled'
                                                                        ? 'line-through'
                                                                        : 'none',
                                                            }}
                                                        >
                                                            {entry.content}
                                                        </span>
                                                        {(entry.contactLinks || []).map((link, idx) => {
                                                            const extra =
                                                                includeContactPhones && link.card
                                                                    ? [link.card.company, link.card.phone]
                                                                          .filter(Boolean)
                                                                          .join(' • ')
                                                                    : '';
                                                            return (
                                                                <span
                                                                    key={idx}
                                                                    style={{
                                                                        marginLeft: '8px',
                                                                        fontSize: '0.8rem',
                                                                        color: '#0f766e',
                                                                        fontWeight: 600,
                                                                    }}
                                                                >
                                                                    @{link.displayNameSnapshot}
                                                                    {extra ? ` (${extra})` : ''}
                                                                </span>
                                                            );
                                                        })}
                                                        {(entry.tags || []).map((tag, idx) => (
                                                            <span
                                                                key={idx}
                                                                style={{
                                                                    marginLeft: '6px',
                                                                    fontSize: '0.76rem',
                                                                    color: '#475569',
                                                                }}
                                                            >
                                                                #{tag.name}
                                                            </span>
                                                        ))}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                ) : (
                                    <div
                                        style={{
                                            border: '1px dashed #cbd5e1',
                                            borderRadius: '6px',
                                            color: '#64748b',
                                            fontSize: '0.84rem',
                                            marginBottom: '10px',
                                        }}
                                    >
                                        {t('agenda.emptyPageTitle', 'Bu ajanda yaprağında henüz kayıt yok.')}
                                    </div>
                                )}

                                {hasFreeform && (
                                    <div style={{ marginBottom: '10px' }}>
                                        <div
                                            style={{
                                                fontWeight: 700,
                                                fontSize: '0.84rem',
                                                marginBottom: '4px',
                                                color: '#0f172a',
                                            }}
                                        >
                                            {t('agenda.freeformNotepadTab', 'Günlük Serbest Not Sayfası')}:
                                        </div>
                                        <div
                                            className="lined-box"
                                            style={{
                                                fontSize: '0.88rem',
                                            }}
                                        >
                                            {dayPage.freeformNotes}
                                        </div>
                                    </div>
                                )}

                                {hasPrivate && (
                                    <div style={{ marginBottom: '10px' }}>
                                        <div
                                            style={{
                                                fontWeight: 700,
                                                fontSize: '0.84rem',
                                                marginBottom: '4px',
                                                color: '#b45309',
                                            }}
                                        >
                                            🔒 {t('agenda.privateNotepadTab', 'Özel Karalama (Gizli)')}:
                                        </div>
                                        <div
                                            className="lined-box"
                                            style={{
                                                border: '1px solid #fcd34d',

                                                fontSize: '0.88rem',
                                            }}
                                        >
                                            {dayPage.privateNotes}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {/* Blank Ruled Lines for Handwritten Notes */}
                    {includeBlankLines && (
                        <div style={{ marginTop: '14px' }}>
                            <div
                                style={{
                                    fontWeight: 700,
                                    fontSize: '0.82rem',
                                    color: '#475569',
                                    marginBottom: '4px',
                                }}
                            >
                                ✍️ {t('agenda.printBlankLinesTitle', 'Toplantı / El Yazısı Not Alanı')}:
                            </div>
                            {Array.from({ length: 6 }, (_, idx) => (
                                <div key={idx} className="blank-line" />
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
