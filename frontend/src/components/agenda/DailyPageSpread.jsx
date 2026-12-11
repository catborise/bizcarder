import { getNextBusinessDay } from '../../utils/agendaDates';
import AgendaEntryRow from './AgendaEntryRow';
import AgendaRolloverSelector from './AgendaRolloverSelector';
import AgendaNotepad from './AgendaNotepad';
import { useState, useEffect, useRef, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
    FaArrowRight,
    FaClock,
    FaPhoneAlt,
    FaCheckSquare,
    FaStickyNote,
    FaExclamationTriangle,
    FaSlidersH,
} from 'react-icons/fa';

function timeToMinutes(timeStr) {
    if (!timeStr || typeof timeStr !== 'string') return null;
    const parts = timeStr.split(':');
    if (parts.length < 2) return null;
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
}

function toDatetimeLocalValue(isoOrDate) {
    if (!isoOrDate) return '';
    const d = new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '';
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

const DailyPageSpread = ({
    selectedDate,
    page,
    entries = [],
    access,
    isLoading = false,
    isMobile = false,
    notepadFocusRequest = null,
    versionConflict = null,
    onResolveVersionConflict,
    onUpdateEntry,
    onProposeEntry,
    onDeleteEntry,
    onMigrateUnfinished,
    onSavePageNotes,
    onOpenContactHistory,
    onRecordCallOutcome,
    onExportEntryIcs,
}) => {
    const { t, i18n } = useTranslation('pages');
    const isOwner = Boolean(access?.isOwner);
    const canWrite = Boolean(page) && (isOwner || access?.permission === 'write');
    const actorUserId = Number(access?.actorUserId);
    const ownerId = Number(access?.ownerId);
    const localeCode = (i18n.language || 'tr').startsWith('tr') ? 'tr-TR' : 'en-US';

    const [mobilePageTab, setMobilePageTab] = useState('left'); // 'left' | 'right'
    const [filterTab, setFilterTab] = useState('all');
    const [rightTab, setRightTab] = useState('shared'); // 'shared' | 'private'
    const [freeformNotes, setFreeformNotes] = useState(page?.freeformNotes || '');
    const [privateNotes, setPrivateNotes] = useState(page?.privateNotes || '');
    const [savingNotes, setSavingNotes] = useState(false);
    const [notesDirty, setNotesDirty] = useState(false);
    const [resolvingCallMap, setResolvingCallMap] = useState({});
    const [activeCallOutcomeEntryId, setActiveCallOutcomeEntryId] = useState(null);

    // P0-2: Inline entry editing / rescheduling state
    const [editingEntryId, setEditingEntryId] = useState(null);
    const [submittingEdit, setSubmittingEdit] = useState(false);
    const [proposingEntryId, setProposingEntryId] = useState(null);
    const [proposeDraft, setProposeDraft] = useState({ date: '', timeSlot: '', endTime: '', note: '' });
    const [editDraft, setEditDraft] = useState({
        date: '',
        timeSlot: '',
        endTime: '',
        entryType: 'schedule',
        content: '',
        reminderAt: '',
        initialReminderAt: '',
    });

    // P0-3: Selective end-of-day rollover panel state
    const [showSelectiveRollover, setShowSelectiveRollover] = useState(false);
    const [submittingRollover, setSubmittingRollover] = useState(false);
    const [rolloverSelectedIds, setRolloverSelectedIds] = useState([]);
    const [rolloverTargetDate, setRolloverTargetDate] = useState('');
    const [clearScheduleTimes, setClearScheduleTimes] = useState(true);

    // P0-4: Per-context (ownerId:date) unsaved draft preservation with baseVersion & revision tracking
    const draftsByContextRef = useRef({});
    const draftRevisionRef = useRef(0);
    const savingMutexRef = useRef(false);
    const lastSyncedKeyRef = useRef('');
    const contextKey = `${ownerId}:${selectedDate}`;

    useEffect(() => {
        if (!isOwner && rightTab === 'private') {
            setRightTab('shared');
        }
    }, [isOwner, rightTab]);

    useEffect(() => {
        if (!notepadFocusRequest) return;
        if (notepadFocusRequest.filterTab) {
            setFilterTab(notepadFocusRequest.filterTab);
        }
        if (notepadFocusRequest.pageTab === 'left') {
            setMobilePageTab('left');
            return;
        }
        setMobilePageTab('right');
        setRightTab(notepadFocusRequest.tab === 'private' && isOwner ? 'private' : 'shared');
    }, [notepadFocusRequest, isOwner]);

    // When page data arrives or date/owner changes, restore either unsaved draft for this context or server page
    useEffect(() => {
        const savedDraft = draftsByContextRef.current[contextKey];
        const syncKey = `${selectedDate}:${ownerId}:${page?.id || 'new'}:${page?.version || 1}`;
        if (savedDraft && savedDraft.dirty) {
            setFreeformNotes(savedDraft.freeformNotes);
            setPrivateNotes(savedDraft.privateNotes);
            setNotesDirty(true);
        } else if (lastSyncedKeyRef.current !== syncKey) {
            setFreeformNotes(page?.freeformNotes || '');
            setPrivateNotes(page?.privateNotes || '');
            setNotesDirty(false);
            lastSyncedKeyRef.current = syncKey;
        }
    }, [contextKey, selectedDate, ownerId, page?.id, page?.version, page?.freeformNotes, page?.privateNotes]);

    useEffect(() => {
        setEditingEntryId(null);
        setShowSelectiveRollover(false);
        setActiveCallOutcomeEntryId(null);
    }, [selectedDate, ownerId]);

    // P0-2: Compute overlapping open timed entries on the current day
    const conflictingEntryIds = useMemo(() => {
        const timedOpen = entries
            .filter((e) => e.status === 'open' && e.timeSlot)
            .map((e) => {
                const startMin = timeToMinutes(e.timeSlot);
                const endMinRaw = timeToMinutes(e.endTime);
                const endMin = endMinRaw !== null && endMinRaw > startMin ? endMinRaw : startMin + 30;
                return { id: e.id, startMin, endMin };
            })
            .filter((e) => e.startMin !== null);

        const conflicts = new Set();
        for (let i = 0; i < timedOpen.length; i++) {
            for (let j = i + 1; j < timedOpen.length; j++) {
                const a = timedOpen[i];
                const b = timedOpen[j];
                if (a.startMin < b.endMin && b.startMin < a.endMin) {
                    conflicts.add(a.id);
                    conflicts.add(b.id);
                }
            }
        }
        return conflicts;
    }, [entries]);

    const openEntries = useMemo(() => entries.filter((e) => e.status === 'open'), [entries]);
    const openCount = openEntries.length;

    const handleOpenSelectiveRollover = () => {
        if (!showSelectiveRollover) {
            // Default: select only tasks, follow_ups, calls, notes without timeSlot; leave timed appointments unchecked
            const defaultIds = openEntries.filter((e) => e.entryType !== 'schedule' && !e.timeSlot).map((e) => e.id);
            setRolloverSelectedIds(defaultIds);
            setRolloverTargetDate(getNextBusinessDay(selectedDate));
            setClearScheduleTimes(true);
        }
        setShowSelectiveRollover((prev) => !prev);
    };

    const handleConfirmSelectiveRollover = async () => {
        if (rolloverSelectedIds.length === 0 || submittingRollover) return;
        setSubmittingRollover(true);
        try {
            const ok = await onMigrateUnfinished({
                toDate: rolloverTargetDate || undefined,
                entryIds: rolloverSelectedIds,
                clearScheduleTimes,
            });
            if (ok !== false) {
                setShowSelectiveRollover(false);
            }
        } finally {
            setSubmittingRollover(false);
        }
    };

    const handleStartEditEntry = (entry) => {
        const initialRem = toDatetimeLocalValue(entry.reminderAt);
        setEditingEntryId(entry.id);
        setEditDraft({
            date: entry.date || selectedDate,
            timeSlot: entry.timeSlot || '',
            endTime: entry.endTime || '',
            entryType: entry.entryType || (entry.timeSlot ? 'schedule' : 'note'),
            content: entry.content || '',
            reminderAt: initialRem,
            initialReminderAt: initialRem,
        });
    };

    const handleSaveEditEntry = async (entryId) => {
        if (!editDraft.content.trim() || submittingEdit) return;
        if (editDraft.timeSlot && editDraft.endTime && editDraft.endTime < editDraft.timeSlot) {
            return;
        }
        setSubmittingEdit(true);
        try {
            const updates = {
                date: editDraft.date || selectedDate,
                timeSlot: editDraft.timeSlot || null,
                endTime: editDraft.endTime || null,
                entryType: editDraft.entryType,
                content: editDraft.content.trim(),
            };
            if (editDraft.reminderAt !== editDraft.initialReminderAt) {
                updates.reminderAt = editDraft.reminderAt ? new Date(editDraft.reminderAt).toISOString() : null;
            }
            const ok = await onUpdateEntry(entryId, updates);
            if (ok !== false) {
                setEditingEntryId(null);
            }
        } finally {
            setSubmittingEdit(false);
        }
    };

    const filteredEntries = entries.filter((entry) => {
        if (filterTab === 'schedule') return Boolean(entry.timeSlot) || entry.entryType === 'schedule';
        if (filterTab === 'call') return entry.entryType === 'call' || entry.entryType === 'note';
        if (filterTab === 'task') return entry.entryType === 'task' || entry.entryType === 'follow_up';
        return true;
    });

    const handleSaveNotes = async (overrideVersion) => {
        if (isLoading || !page || !canWrite || (!notesDirty && overrideVersion === undefined) || savingMutexRef.current)
            return;
        savingMutexRef.current = true;
        setSavingNotes(true);
        const targetDate = selectedDate;
        const targetOwnerId = ownerId;
        const targetKey = `${targetOwnerId}:${targetDate}`;
        try {
            const savedDraft = draftsByContextRef.current[targetKey];
            const sentRev = savedDraft?.rev ?? draftRevisionRef.current;
            const baseVersion =
                savedDraft && savedDraft.baseVersion !== undefined
                    ? savedDraft.baseVersion
                    : page?.id
                      ? page.version
                      : undefined;
            const versionToSend = overrideVersion !== undefined ? overrideVersion : baseVersion;
            const ok = await onSavePageNotes(
                {
                    freeformNotes,
                    ...(isOwner ? { privateNotes } : {}),
                    version: versionToSend,
                },
                targetDate,
                targetOwnerId,
            );
            if (ok !== false) {
                const currentDraft = draftsByContextRef.current[targetKey];
                const newServerVersion =
                    typeof ok === 'object' && ok?.version ? ok.version : (versionToSend || page?.version || 1) + 1;
                if (!currentDraft || currentDraft.rev === sentRev) {
                    delete draftsByContextRef.current[targetKey];
                    setNotesDirty(false);
                } else {
                    // User kept typing while save was in-flight: preserve new characters and update baseVersion!
                    draftsByContextRef.current[targetKey] = {
                        ...currentDraft,
                        baseVersion: newServerVersion,
                    };
                }
            }
        } finally {
            savingMutexRef.current = false;
            setSavingNotes(false);
        }
    };

    const getEntryTypeIcon = (type) => {
        if (type === 'schedule') return <FaClock size={12} color="var(--accent-primary)" />;
        if (type === 'call') return <FaPhoneAlt size={12} color="var(--accent-success)" />;
        if (type === 'task' || type === 'follow_up') return <FaCheckSquare size={12} color="var(--accent-warning)" />;
        return <FaStickyNote size={12} color="var(--text-secondary)" />;
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {/* Mobile-Friendly Segmented Switcher: Left Page (Schedule) <-> Right Page (Notepad) */}
            {isMobile && (
                <div
                    role="tablist"
                    aria-label={t('agenda.mobilePageSwitcherAria', 'Ajanda Sayfa Görünümü Seçimi')}
                    style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: '6px',
                        padding: '5px',
                        borderRadius: '12px',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--glass-border)',
                        boxShadow: 'var(--glass-shadow)',
                    }}
                >
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mobilePageTab === 'left'}
                        onClick={() => setMobilePageTab('left')}
                        style={{
                            minHeight: '42px',
                            borderRadius: '9px',
                            border:
                                mobilePageTab === 'left' ? '1px solid var(--accent-primary)' : '1px solid transparent',
                            background: mobilePageTab === 'left' ? 'var(--accent-primary-transparent)' : 'transparent',
                            color: mobilePageTab === 'left' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            fontWeight: 700,
                            fontSize: '0.84rem',
                            cursor: 'pointer',
                        }}
                    >
                        📋 {t('agenda.mobileTabSchedule', 'Günlük Program')} ({entries.length})
                    </button>

                    <button
                        type="button"
                        role="tab"
                        aria-selected={mobilePageTab === 'right'}
                        onClick={() => setMobilePageTab('right')}
                        style={{
                            minHeight: '42px',
                            borderRadius: '9px',
                            border:
                                mobilePageTab === 'right' ? '1px solid var(--accent-primary)' : '1px solid transparent',
                            background: mobilePageTab === 'right' ? 'var(--accent-primary-transparent)' : 'transparent',
                            color: mobilePageTab === 'right' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            fontWeight: 700,
                            fontSize: '0.84rem',
                            cursor: 'pointer',
                        }}
                    >
                        📝 {t('agenda.mobileTabNotepad', 'Not Defteri')}
                        {freeformNotes?.trim() || privateNotes?.trim() ? ' •' : ''}
                    </button>
                </div>
            )}

            <div
                className="agenda-spread-grid"
                style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
                    gap: isMobile ? '12px' : '16px',
                    alignItems: 'stretch',
                }}
            >
                {/* LEFT PAGE: Daily Schedule, Phone Notes & Tasks */}
                <section
                    className="agenda-page-left"
                    aria-label={t('agenda.leftPageTitle', 'Sol Sayfa: Günlük Program ve Kayıtlar')}
                    style={{
                        background: 'var(--bg-card)',
                        border: '1px solid var(--glass-border)',
                        borderRadius: isMobile ? '14px' : '16px 6px 6px 16px',
                        padding: isMobile ? '14px' : '18px',
                        boxShadow: 'var(--glass-shadow)',
                        display: isMobile && mobilePageTab !== 'left' ? 'none' : 'flex',
                        flexDirection: 'column',
                        minHeight: isMobile ? '360px' : '520px',
                    }}
                >
                    {/* Left Page Header & Filter Tabs */}
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '10px',
                            paddingBottom: '12px',
                            marginBottom: '12px',
                            borderBottom: '2px solid var(--glass-border)',
                        }}
                    >
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                            {[
                                { key: 'all', label: `${t('agenda.tabAll', 'Tümü')} (${entries.length})` },
                                { key: 'schedule', label: t('agenda.tabSchedule', 'Saatli Program') },
                                { key: 'call', label: t('agenda.tabCalls', 'Telefon & Not') },
                                { key: 'task', label: t('agenda.tabTasks', 'Yapılacaklar') },
                            ].map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    className="agenda-tab-btn"
                                    onClick={() => setFilterTab(tab.key)}
                                    style={{
                                        padding: '6px 12px',
                                        borderRadius: '8px',
                                        border:
                                            filterTab === tab.key
                                                ? '1px solid var(--accent-primary)'
                                                : '1px solid var(--glass-border)',
                                        background:
                                            filterTab === tab.key ? 'var(--accent-primary-transparent)' : 'transparent',
                                        color:
                                            filterTab === tab.key ? 'var(--accent-primary)' : 'var(--text-secondary)',
                                        fontSize: '0.8rem',
                                        fontWeight: filterTab === tab.key ? 700 : 500,
                                        cursor: 'pointer',
                                    }}
                                >
                                    {tab.label}
                                </button>
                            ))}

                            {conflictingEntryIds.size > 0 && (
                                <span
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '4px 9px',
                                        borderRadius: '999px',
                                        background: 'var(--accent-error-transparent)',
                                        color: 'var(--accent-error)',
                                        fontSize: '0.73rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    <FaExclamationTriangle size={11} />
                                    {t('agenda.timeConflictHeaderBadge', 'Saat Çakışması')} ({conflictingEntryIds.size})
                                </span>
                            )}
                        </div>

                        {canWrite && openCount > 0 && (
                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    className="agenda-btn"
                                    onClick={() => onMigrateUnfinished()}
                                    title={t(
                                        'agenda.migrateTooltip',
                                        'Bugün tamamlanmayan açık maddeleri tek tıkla ertesi günün sayfasına aktarır',
                                    )}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '6px 12px',
                                        borderRadius: '8px',
                                        border: '1px solid var(--accent-warning)',
                                        background: 'rgba(245, 158, 11, 0.14)',
                                        color: 'var(--accent-warning)',
                                        fontSize: '0.78rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    <FaArrowRight size={11} />
                                    <span>
                                        {t('agenda.migrateBtn', 'Açıkları Yarına Devret')} ({openCount})
                                    </span>
                                </button>

                                <button
                                    type="button"
                                    className="agenda-btn"
                                    onClick={handleOpenSelectiveRollover}
                                    title={t(
                                        'agenda.selectiveMigrateTooltip',
                                        'Görevleri ve saatli randevuları seçerek istediğiniz güne devredin',
                                    )}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                        padding: '6px 10px',
                                        borderRadius: '8px',
                                        border: showSelectiveRollover
                                            ? '1px solid var(--accent-primary)'
                                            : '1px solid var(--glass-border)',
                                        background: showSelectiveRollover
                                            ? 'var(--accent-primary-transparent)'
                                            : 'var(--glass-bg)',
                                        color: showSelectiveRollover
                                            ? 'var(--accent-primary)'
                                            : 'var(--text-secondary)',
                                        fontSize: '0.76rem',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                    }}
                                >
                                    <FaSlidersH size={11} />
                                    <span>{t('agenda.selectiveMigrateBtn', 'Seçerek Devret')}</span>
                                </button>
                            </div>
                        )}
                    </div>

                    {/* P0-3: Selective End-of-Day Rollover Panel */}
                    {showSelectiveRollover && canWrite && openCount > 0 && (
                        <AgendaRolloverSelector
                            t={t}
                            setShowSelectiveRollover={setShowSelectiveRollover}
                            rolloverTargetDate={rolloverTargetDate}
                            selectedDate={selectedDate}
                            setRolloverTargetDate={setRolloverTargetDate}
                            clearScheduleTimes={clearScheduleTimes}
                            setClearScheduleTimes={setClearScheduleTimes}
                            openEntries={openEntries}
                            rolloverSelectedIds={rolloverSelectedIds}
                            setRolloverSelectedIds={setRolloverSelectedIds}
                            handleConfirmSelectiveRollover={handleConfirmSelectiveRollover}
                        />
                    )}

                    {/* Entries List */}
                    <div
                        style={{
                            flex: 1,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            opacity: isLoading ? 0.55 : 1,
                            transition: 'opacity 0.15s ease',
                        }}
                    >
                        {filteredEntries.length === 0 ? (
                            <div
                                style={{
                                    flex: 1,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: 'var(--text-tertiary)',
                                    padding: '36px 16px',
                                    textAlign: 'center',
                                    border: '1px dashed var(--glass-border)',
                                    borderRadius: '12px',
                                }}
                            >
                                <p style={{ margin: 0, fontSize: '0.92rem', fontWeight: 600 }}>
                                    {isLoading
                                        ? t('agenda.loadingDayPage', 'Ajanda yaprağı yükleniyor...')
                                        : t('agenda.emptyPageTitle', 'Bu ajanda yaprağında henüz kayıt yok.')}
                                </p>
                                <p style={{ margin: '6px 0 0', fontSize: '0.8rem' }}>
                                    {t(
                                        'agenda.emptyPageHint',
                                        'Yukarıdaki satıra doğrudan saat, @Kişi veya telefon notu yazıp Enter tuşuna basın.',
                                    )}
                                </p>
                            </div>
                        ) : (
                            filteredEntries.map((entry) => (
                                <AgendaEntryRow
                                    key={entry.id}
                                    entry={entry}
                                    conflictingEntryIds={conflictingEntryIds}
                                    ownerId={ownerId}
                                    canWrite={canWrite}
                                    isOwner={isOwner}
                                    actorUserId={actorUserId}
                                    editingEntryId={editingEntryId}
                                    onUpdateEntry={onUpdateEntry}
                                    t={t}
                                    getEntryTypeIcon={getEntryTypeIcon}
                                    localeCode={localeCode}
                                    onOpenContactHistory={onOpenContactHistory}
                                    onRecordCallOutcome={onRecordCallOutcome}
                                    activeCallOutcomeEntryId={activeCallOutcomeEntryId}
                                    setActiveCallOutcomeEntryId={setActiveCallOutcomeEntryId}
                                    resolvingCallMap={resolvingCallMap}
                                    setResolvingCallMap={setResolvingCallMap}
                                    isMobile={isMobile}
                                    onExportEntryIcs={onExportEntryIcs}
                                    onProposeEntry={onProposeEntry}
                                    proposingEntryId={proposingEntryId}
                                    setProposingEntryId={setProposingEntryId}
                                    setProposeDraft={setProposeDraft}
                                    selectedDate={selectedDate}
                                    setEditingEntryId={setEditingEntryId}
                                    handleStartEditEntry={handleStartEditEntry}
                                    onDeleteEntry={onDeleteEntry}
                                    editDraft={editDraft}
                                    setEditDraft={setEditDraft}
                                    submittingEdit={submittingEdit}
                                    setSubmittingEdit={setSubmittingEdit}
                                    handleSaveEditEntry={handleSaveEditEntry}
                                    proposeDraft={proposeDraft}
                                />
                            ))
                        )}
                    </div>
                </section>

                {/* RIGHT PAGE: Lined Freeform Notepad & Owner-Only Private Scratchpad */}
                <AgendaNotepad
                    t={t}
                    isMobile={isMobile}
                    mobilePageTab={mobilePageTab}
                    setRightTab={setRightTab}
                    rightTab={rightTab}
                    isOwner={isOwner}
                    canWrite={canWrite}
                    handleSaveNotes={handleSaveNotes}
                    notesDirty={notesDirty}
                    savingNotes={savingNotes}
                    versionConflict={versionConflict}
                    draftsByContextRef={draftsByContextRef}
                    contextKey={contextKey}
                    setFreeformNotes={setFreeformNotes}
                    setPrivateNotes={setPrivateNotes}
                    setNotesDirty={setNotesDirty}
                    onResolveVersionConflict={onResolveVersionConflict}
                    privateNotes={privateNotes}
                    draftRevisionRef={draftRevisionRef}
                    freeformNotes={freeformNotes}
                    page={page}
                />
            </div>
        </div>
    );
};

export default DailyPageSpread;
