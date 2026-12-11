import { useState } from 'react';
import AgendaEntryEditor from './AgendaEntryEditor';
import {
    FaCheck,
    FaTimes,
    FaTrash,
    FaLock,
    FaUserTag,
    FaClock,
    FaUserShield,
    FaEdit,
    FaExclamationTriangle,
    FaBell,
    FaChevronDown,
} from 'react-icons/fa';

export default function AgendaEntryRow({
    entry,
    conflictingEntryIds,
    ownerId,
    canWrite,
    isOwner,
    actorUserId,
    editingEntryId,
    onUpdateEntry,
    t,
    getEntryTypeIcon,
    localeCode,
    onOpenContactHistory,
    onRecordCallOutcome,
    activeCallOutcomeEntryId,
    setActiveCallOutcomeEntryId,
    resolvingCallMap,
    setResolvingCallMap,
    isMobile,
    onExportEntryIcs,
    onProposeEntry,
    proposingEntryId,
    setProposingEntryId,
    setProposeDraft,
    selectedDate,
    setEditingEntryId,
    handleStartEditEntry,
    onDeleteEntry,
    editDraft,
    setEditDraft,
    submittingEdit,
    setSubmittingEdit,
    handleSaveEditEntry,
    proposeDraft,
}) {
    const [hovered, setHovered] = useState(false);
    const isDone = entry.status === 'done';
    const isMigrated = entry.status === 'migrated';
    const isCancelled = entry.status === 'cancelled';
    const hasTimeConflict = conflictingEntryIds.has(entry.id);
    const createdByDelegate = entry.createdBy && Number(entry.createdBy.id) !== ownerId;
    const canEditOrDeleteThisEntry =
        canWrite && (isOwner || Number(entry.createdBy?.id || entry.createdByUserId) === actorUserId);
    const isEditing = editingEntryId === entry.id;

    return (
        <div
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onFocus={() => setHovered(true)}
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                padding: '9px 12px',
                borderRadius: '10px',
                border: hasTimeConflict
                    ? '1px solid var(--accent-error)'
                    : entry.isPrivate
                      ? '1px solid rgba(245, 158, 11, 0.4)'
                      : '1px solid var(--glass-border)',
                background: isDone
                    ? 'rgba(16, 185, 129, 0.06)'
                    : isMigrated
                      ? 'rgba(245, 158, 11, 0.06)'
                      : 'var(--glass-bg)',
                opacity: isCancelled ? 0.55 : 1,
            }}
        >
            <div
                style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: '10px',
                }}
            >
                {/* Left: Status Mark Buttons + Time + Content */}
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '10px',
                        flex: 1,
                    }}
                >
                    {canWrite && (
                        <button
                            type="button"
                            onClick={() =>
                                onUpdateEntry(entry.id, {
                                    status: isDone ? 'open' : 'done',
                                })
                            }
                            aria-label={
                                isDone
                                    ? t('agenda.markOpen', 'Açık işaretle')
                                    : t('agenda.markDone', 'Üstünü çiz / Tamamla')
                            }
                            title={
                                isDone
                                    ? t('agenda.markOpen', 'Açık işaretle')
                                    : t('agenda.markDone', 'Üstünü çiz / Tamamla (✓)')
                            }
                            style={{
                                width: '24px',
                                height: '24px',
                                borderRadius: '6px',
                                border: isDone ? 'none' : '2px solid var(--text-tertiary)',
                                background: isDone ? 'var(--accent-success)' : 'transparent',
                                color: '#ffffff',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                                marginTop: '2px',
                            }}
                        >
                            {isDone && <FaCheck size={11} />}
                        </button>
                    )}

                    <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                flexWrap: 'wrap',
                            }}
                        >
                            {getEntryTypeIcon(entry.entryType)}

                            {entry.timeSlot && (
                                <span
                                    className="agenda-time-tabular"
                                    style={{
                                        fontFamily: 'monospace',
                                        fontSize: '0.8rem',
                                        fontWeight: 700,
                                        minWidth: '54px',
                                        textAlign: 'center',
                                        padding: '2px 7px',
                                        borderRadius: '6px',
                                        background: 'var(--accent-primary-transparent)',
                                        color: 'var(--accent-primary)',
                                        flexShrink: 0,
                                    }}
                                >
                                    {entry.timeSlot}
                                    {entry.endTime ? `–${entry.endTime}` : ''}
                                </span>
                            )}

                            <span
                                style={{
                                    fontSize: '0.92rem',
                                    color: 'var(--text-primary)',
                                    textDecoration: isDone || isCancelled ? 'line-through' : 'none',
                                    fontWeight: isDone ? 400 : 500,
                                    wordBreak: 'break-word',
                                }}
                            >
                                {entry.content}
                            </span>
                        </div>

                        {/* Badges Row: Conflict, @Contacts, #Tags, Vekâleten, Migrated, Reminder, Private */}
                        <div
                            style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                gap: '6px',
                                marginTop: '6px',
                                alignItems: 'center',
                            }}
                        >
                            {hasTimeConflict && (
                                <span
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '2px 7px',
                                        borderRadius: '999px',
                                        background: 'var(--accent-error-transparent)',
                                        color: 'var(--accent-error)',
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    <FaExclamationTriangle size={9} />
                                    {t('agenda.timeConflictBadge', 'Saat Çakışması')}
                                </span>
                            )}

                            {entry.isPrivate && (
                                <span
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '2px 7px',
                                        borderRadius: '999px',
                                        background: 'rgba(245, 158, 11, 0.2)',
                                        color: 'var(--accent-warning)',
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    <FaLock size={9} />
                                    {t('agenda.privateBadge', 'Özel Not')}
                                </span>
                            )}

                            {entry.migratedFromEntryId && (
                                <span
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '2px 7px',
                                        borderRadius: '999px',
                                        background: 'rgba(245, 158, 11, 0.16)',
                                        color: 'var(--accent-warning)',
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    ↩ {t('agenda.rolledOverFromPrevBadge', 'Önceki Günden Devir')}
                                </span>
                            )}

                            {entry.approvalStatus && entry.approvalStatus !== 'none' && (
                                <span
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '2px 7px',
                                        borderRadius: '999px',
                                        background:
                                            entry.approvalStatus === 'approved'
                                                ? 'rgba(16, 185, 129, 0.16)'
                                                : entry.approvalStatus === 'rejected'
                                                  ? 'rgba(239, 68, 68, 0.14)'
                                                  : 'rgba(245, 158, 11, 0.16)',
                                        color:
                                            entry.approvalStatus === 'approved'
                                                ? '#10b981'
                                                : entry.approvalStatus === 'rejected'
                                                  ? '#ef4444'
                                                  : '#f59e0b',
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    {entry.approvalStatus === 'approved'
                                        ? `✅ ${t('agenda.decisions.badgeApproved', 'Onaylandı')}`
                                        : entry.approvalStatus === 'rejected'
                                          ? `❌ ${t('agenda.decisions.badgeRejected', 'Reddedildi')}`
                                          : `⏳ ${t('agenda.decisions.badgePending', 'Onay Bekliyor')}${
                                                entry.proposedTimeSlot || entry.proposedDate
                                                    ? ` (${entry.proposedDate || ''} ${entry.proposedTimeSlot || ''})`
                                                    : ''
                                            }`}
                                </span>
                            )}

                            {entry.reminderAt && (
                                <span
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '2px 7px',
                                        borderRadius: '999px',
                                        background: 'var(--accent-primary-transparent)',
                                        color: 'var(--accent-primary)',
                                        fontSize: '0.7rem',
                                        fontWeight: 600,
                                    }}
                                >
                                    <FaBell size={9} />
                                    {new Date(entry.reminderAt).toLocaleString(localeCode, {
                                        month: '2-digit',
                                        day: '2-digit',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                    })}
                                </span>
                            )}

                            {createdByDelegate && (
                                <span
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '2px 8px',
                                        borderRadius: '999px',
                                        background: 'rgba(59, 130, 246, 0.16)',
                                        color: 'var(--accent-primary)',
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    <FaUserShield size={10} />
                                    {t('agenda.createdByDelegate', 'Vekâleten')}:{' '}
                                    {entry.createdBy.displayName || entry.createdBy.username}
                                </span>
                            )}

                            {isMigrated && (
                                <span
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '2px 7px',
                                        borderRadius: '999px',
                                        background: 'rgba(245, 158, 11, 0.18)',
                                        color: 'var(--accent-warning)',
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    → {entry.migratedToDate || t('agenda.migratedLabel', 'Devredildi')}
                                </span>
                            )}

                            {(entry.contactLinks || []).map((link) => (
                                <button
                                    key={link.id || link.displayNameSnapshot}
                                    type="button"
                                    disabled={!link.cardId || link.isRestrictedContact}
                                    onClick={() =>
                                        link.cardId && !link.isRestrictedContact && onOpenContactHistory
                                            ? onOpenContactHistory(link.cardId, link.displayNameSnapshot, link.card)
                                            : null
                                    }
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '2px 8px',
                                        borderRadius: '999px',
                                        border: link.isRestrictedContact
                                            ? '1px solid var(--glass-border)'
                                            : '1px solid rgba(16, 185, 129, 0.35)',
                                        background: link.isRestrictedContact
                                            ? 'var(--glass-bg)'
                                            : 'rgba(16, 185, 129, 0.14)',
                                        color: link.isRestrictedContact
                                            ? 'var(--text-tertiary)'
                                            : 'var(--accent-success)',
                                        fontSize: '0.73rem',
                                        fontWeight: 600,
                                        cursor: link.cardId && !link.isRestrictedContact ? 'pointer' : 'default',
                                    }}
                                >
                                    <FaUserTag size={10} />
                                    {link.isRestrictedContact
                                        ? t('agenda.restrictedContactLabel', 'Kişi Erişime Kapalı')
                                        : `@${link.displayNameSnapshot}`}
                                </button>
                            ))}

                            {(entry.tags || []).map((tag) => (
                                <span
                                    key={tag.id || tag.name}
                                    style={{
                                        padding: '2px 7px',
                                        borderRadius: '999px',
                                        background: `${tag.color || '#3b82f6'}22`,
                                        color: tag.color || '#3b82f6',
                                        fontSize: '0.7rem',
                                        fontWeight: 600,
                                    }}
                                >
                                    #{tag.name}
                                </span>
                            ))}

                            {/* Persisted Call Outcome Badge (shown after resolving a call) */}
                            {entry.callOutcome && (
                                <span
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '2px 8px',
                                        borderRadius: '999px',
                                        background:
                                            entry.callOutcome === 'reached'
                                                ? 'rgba(16, 185, 129, 0.18)'
                                                : entry.callOutcome === 'callback_tomorrow'
                                                  ? 'rgba(245, 158, 11, 0.18)'
                                                  : 'var(--bg-card)',
                                        border:
                                            entry.callOutcome === 'no_answer'
                                                ? '1px solid var(--glass-border)'
                                                : 'none',
                                        color:
                                            entry.callOutcome === 'reached'
                                                ? 'var(--accent-success)'
                                                : entry.callOutcome === 'callback_tomorrow'
                                                  ? 'var(--accent-warning)'
                                                  : 'var(--text-secondary)',
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    {entry.callOutcome === 'reached'
                                        ? `📞✓ ${t('agenda.outcomeReachedBadge', 'Ulaşıldı')}`
                                        : entry.callOutcome === 'callback_tomorrow'
                                          ? `↻ ${t('agenda.outcomeCallbackBadge', 'Tekrar Arama Planlandı')}${entry.migratedToDate ? ` (${entry.migratedToDate})` : ''}`
                                          : `📞✗ ${t('agenda.outcomeNoAnswerBadge', 'Ulaşılamadı')}`}
                                </span>
                            )}

                            {/* P1 Group B: Collapsible 1-Tap Call Outcome & CRM InteractionLog Sync Trigger (Only on call entries) */}
                            {canWrite &&
                                entry.status === 'open' &&
                                entry.entryType === 'call' &&
                                onRecordCallOutcome && (
                                    <div
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                            flexWrap: 'wrap',
                                        }}
                                    >
                                        {activeCallOutcomeEntryId !== entry.id ? (
                                            <button
                                                type="button"
                                                onClick={() => setActiveCallOutcomeEntryId(entry.id)}
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '4px',
                                                    padding: '2px 8px',
                                                    borderRadius: '999px',
                                                    border: '1px solid rgba(16, 185, 129, 0.4)',
                                                    background: 'rgba(16, 185, 129, 0.1)',
                                                    color: 'var(--accent-success)',
                                                    fontSize: '0.7rem',
                                                    fontWeight: 700,
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                <span>📞 {t('agenda.callOutcomeTriggerBtn', 'Sonuç İşle')}</span>
                                                <FaChevronDown size={8} />
                                            </button>
                                        ) : (
                                            <>
                                                <button
                                                    type="button"
                                                    disabled={Boolean(resolvingCallMap[entry.id])}
                                                    onClick={async () => {
                                                        setResolvingCallMap((prev) => ({
                                                            ...prev,
                                                            [entry.id]: true,
                                                        }));
                                                        try {
                                                            await onRecordCallOutcome(entry.id, 'reached');
                                                            setActiveCallOutcomeEntryId((prev) =>
                                                                prev === entry.id ? null : prev,
                                                            );
                                                        } finally {
                                                            setResolvingCallMap((prev) => {
                                                                const next = { ...prev };
                                                                delete next[entry.id];
                                                                return next;
                                                            });
                                                        }
                                                    }}
                                                    title={t(
                                                        'agenda.outcomeReachedHint',
                                                        'Ulaşıldı işaretle ve kartvizit etkileşim geçmişine kaydet',
                                                    )}
                                                    style={{
                                                        padding: '2px 8px',
                                                        borderRadius: '999px',
                                                        border: '1px solid rgba(16, 185, 129, 0.45)',
                                                        background: 'rgba(16, 185, 129, 0.14)',
                                                        color: 'var(--accent-success)',
                                                        fontSize: '0.7rem',
                                                        fontWeight: 700,
                                                        cursor: resolvingCallMap[entry.id] ? 'not-allowed' : 'pointer',
                                                    }}
                                                >
                                                    📞✓ {t('agenda.outcomeReachedBtn', 'Ulaşıldı')}
                                                </button>

                                                <button
                                                    type="button"
                                                    disabled={Boolean(resolvingCallMap[entry.id])}
                                                    onClick={async () => {
                                                        setResolvingCallMap((prev) => ({
                                                            ...prev,
                                                            [entry.id]: true,
                                                        }));
                                                        try {
                                                            await onRecordCallOutcome(entry.id, 'no_answer');
                                                            setActiveCallOutcomeEntryId((prev) =>
                                                                prev === entry.id ? null : prev,
                                                            );
                                                        } finally {
                                                            setResolvingCallMap((prev) => {
                                                                const next = { ...prev };
                                                                delete next[entry.id];
                                                                return next;
                                                            });
                                                        }
                                                    }}
                                                    title={t(
                                                        'agenda.outcomeNoAnswerHint',
                                                        'Ulaşılamadı olarak tamamla ve etkileşim geçmişine kaydet',
                                                    )}
                                                    style={{
                                                        padding: '2px 8px',
                                                        borderRadius: '999px',
                                                        border: '1px solid var(--glass-border)',
                                                        background: 'var(--bg-card)',
                                                        color: 'var(--text-secondary)',
                                                        fontSize: '0.7rem',
                                                        fontWeight: 600,
                                                        cursor: resolvingCallMap[entry.id] ? 'not-allowed' : 'pointer',
                                                    }}
                                                >
                                                    📞✗ {t('agenda.outcomeNoAnswerBtn', 'Ulaşılamadı')}
                                                </button>

                                                <button
                                                    type="button"
                                                    disabled={Boolean(resolvingCallMap[entry.id])}
                                                    onClick={async () => {
                                                        setResolvingCallMap((prev) => ({
                                                            ...prev,
                                                            [entry.id]: true,
                                                        }));
                                                        try {
                                                            await onRecordCallOutcome(entry.id, 'callback_tomorrow');
                                                            setActiveCallOutcomeEntryId((prev) =>
                                                                prev === entry.id ? null : prev,
                                                            );
                                                        } finally {
                                                            setResolvingCallMap((prev) => {
                                                                const next = { ...prev };
                                                                delete next[entry.id];
                                                                return next;
                                                            });
                                                        }
                                                    }}
                                                    title={t(
                                                        'agenda.outcomeCallbackTomorrowHint',
                                                        'Yarına yeni geri arama kaydı aç ve etkileşim geçmişine kaydet',
                                                    )}
                                                    style={{
                                                        padding: '2px 8px',
                                                        borderRadius: '999px',
                                                        border: '1px solid rgba(245, 158, 11, 0.45)',
                                                        background: 'rgba(245, 158, 11, 0.14)',
                                                        color: 'var(--accent-warning)',
                                                        fontSize: '0.7rem',
                                                        fontWeight: 700,
                                                        cursor: resolvingCallMap[entry.id] ? 'not-allowed' : 'pointer',
                                                    }}
                                                >
                                                    ↻ {t('agenda.outcomeCallbackTomorrowBtn', 'Yarına Arama')}
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => setActiveCallOutcomeEntryId(null)}
                                                    aria-label={t('agenda.closeOutcomeMenuAria', 'Kapat')}
                                                    style={{
                                                        border: 'none',
                                                        background: 'transparent',
                                                        color: 'var(--text-tertiary)',
                                                        cursor: 'pointer',
                                                        fontSize: '0.75rem',
                                                        padding: '0 4px',
                                                    }}
                                                >
                                                    ×
                                                </button>
                                            </>
                                        )}
                                    </div>
                                )}
                        </div>
                    </div>
                </div>

                {/* Right: ICS Export, Edit/Reschedule, Quick Cancel & Delete Controls (Calm opacity until row hover/focus on desktop) */}
                <div
                    style={{
                        display: 'flex',
                        gap: '4px',
                        alignItems: 'center',
                        opacity: isMobile || hovered || isEditing ? 1 : 0.35,
                        transition: 'opacity 0.15s ease',
                    }}
                >
                    {entry.timeSlot && entry.status !== 'cancelled' && onExportEntryIcs && (
                        <button
                            type="button"
                            onClick={() => onExportEntryIcs(entry)}
                            title={t(
                                'agenda.exportSingleIcsHint',
                                'Randevuyu Outlook / Google / Apple Takvime aktar (.ics)',
                            )}
                            aria-label={t(
                                'agenda.exportSingleIcsHint',
                                'Randevuyu Outlook / Google / Apple Takvime aktar (.ics)',
                            )}
                            style={{
                                padding: '2px 6px',
                                borderRadius: '6px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--bg-card)',
                                color: 'var(--accent-primary)',
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            📅 .ics
                        </button>
                    )}

                    {canWrite && (
                        <>
                            {!canEditOrDeleteThisEntry && onProposeEntry && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (proposingEntryId === entry.id) {
                                            setProposingEntryId(null);
                                        } else {
                                            setProposingEntryId(entry.id);
                                            setProposeDraft({
                                                date: entry.proposedDate || entry.date || selectedDate,
                                                timeSlot: entry.proposedTimeSlot || entry.timeSlot || '',
                                                endTime: entry.proposedEndTime || entry.endTime || '',
                                                note: entry.approvalNote || '',
                                            });
                                        }
                                    }}
                                    title={t('agenda.decisions.proposeSlotBtn', 'Saat Öner / Onaya Gönder')}
                                    aria-label={t('agenda.decisions.proposeSlotBtn', 'Saat Öner / Onaya Gönder')}
                                    style={{
                                        border: 'none',
                                        background: 'transparent',
                                        color: proposingEntryId === entry.id ? '#f59e0b' : 'var(--text-tertiary)',
                                        cursor: 'pointer',
                                        padding: '4px',
                                        display: 'flex',
                                        alignItems: 'center',
                                    }}
                                >
                                    <FaClock size={12} />
                                </button>
                            )}

                            {canEditOrDeleteThisEntry && (
                                <button
                                    type="button"
                                    onClick={() => (isEditing ? setEditingEntryId(null) : handleStartEditEntry(entry))}
                                    title={t('agenda.editRescheduleEntry', 'Düzenle / Yeniden Planla')}
                                    aria-label={t('agenda.editRescheduleEntry', 'Düzenle / Yeniden Planla')}
                                    style={{
                                        border: 'none',
                                        background: 'transparent',
                                        color: isEditing ? 'var(--accent-primary)' : 'var(--text-tertiary)',
                                        cursor: 'pointer',
                                        padding: '4px',
                                    }}
                                >
                                    <FaEdit size={12} />
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={() =>
                                    onUpdateEntry(entry.id, {
                                        status: isCancelled ? 'open' : 'cancelled',
                                    })
                                }
                                title={t('agenda.cancelToggle', 'İptal işareti (✗)')}
                                style={{
                                    border: 'none',
                                    background: 'transparent',
                                    color: isCancelled ? 'var(--accent-warning)' : 'var(--text-tertiary)',
                                    cursor: 'pointer',
                                    padding: '4px',
                                }}
                            >
                                <FaTimes size={12} />
                            </button>

                            {canEditOrDeleteThisEntry && (
                                <button
                                    type="button"
                                    onClick={() => onDeleteEntry(entry.id)}
                                    title={t('agenda.deleteEntry', 'Kaydı Sil')}
                                    style={{
                                        border: 'none',
                                        background: 'transparent',
                                        color: 'var(--accent-error)',
                                        cursor: 'pointer',
                                        padding: '4px',
                                    }}
                                >
                                    <FaTrash size={12} />
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* P0-2: Inline Entry Edit & Reschedule Form */}
            {isEditing && (
                <AgendaEntryEditor
                    t={t}
                    editDraft={editDraft}
                    setEditDraft={setEditDraft}
                    setEditingEntryId={setEditingEntryId}
                    onProposeEntry={onProposeEntry}
                    submittingEdit={submittingEdit}
                    setSubmittingEdit={setSubmittingEdit}
                    entry={entry}
                    selectedDate={selectedDate}
                    handleSaveEditEntry={handleSaveEditEntry}
                />
            )}

            {proposingEntryId === entry.id && onProposeEntry && (
                <div
                    style={{
                        marginTop: '6px',
                        padding: '10px',
                        borderRadius: '8px',
                        background: 'var(--bg-input)',
                        border: '1px solid rgba(245, 158, 11, 0.35)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                    }}
                >
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <input
                            type="date"
                            value={proposeDraft.date}
                            onChange={(e) => setProposeDraft((p) => ({ ...p, date: e.target.value }))}
                            style={{
                                padding: '5px 8px',
                                borderRadius: '6px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                fontSize: '0.8rem',
                            }}
                        />
                        <input
                            type="time"
                            value={proposeDraft.timeSlot}
                            onChange={(e) => setProposeDraft((p) => ({ ...p, timeSlot: e.target.value }))}
                            style={{
                                padding: '5px 8px',
                                borderRadius: '6px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                fontSize: '0.8rem',
                            }}
                        />
                        <input
                            type="time"
                            value={proposeDraft.endTime}
                            onChange={(e) => setProposeDraft((p) => ({ ...p, endTime: e.target.value }))}
                            style={{
                                padding: '5px 8px',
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
                            value={proposeDraft.note}
                            onChange={(e) => setProposeDraft((p) => ({ ...p, note: e.target.value }))}
                            style={{
                                flex: 1,
                                minWidth: '120px',
                                padding: '5px 8px',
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
                            onClick={() => setProposingEntryId(null)}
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
                            {t('agenda.cancelEditBtn', 'Vazgeç')}
                        </button>
                        <button
                            type="button"
                            disabled={submittingEdit}
                            onClick={async () => {
                                setSubmittingEdit(true);
                                try {
                                    const ok = await onProposeEntry(entry.id, {
                                        proposedDate: proposeDraft.date || selectedDate,
                                        proposedTimeSlot: proposeDraft.timeSlot || null,
                                        proposedEndTime: proposeDraft.endTime || null,
                                        approvalNote: proposeDraft.note || undefined,
                                    });
                                    if (ok !== false) setProposingEntryId(null);
                                } finally {
                                    setSubmittingEdit(false);
                                }
                            }}
                            style={{
                                padding: '5px 12px',
                                borderRadius: '6px',
                                border: '1px solid rgba(245, 158, 11, 0.45)',
                                background: 'rgba(245, 158, 11, 0.14)',
                                color: '#f59e0b',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            ⏳ {t('agenda.decisions.proposeSlotBtn', 'Onaya Gönder')}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
