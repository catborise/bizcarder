import { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import MonthIndexTabs from './MonthIndexTabs';
import QuickEntryBar from './QuickEntryBar';
import DailyPageSpread from './DailyPageSpread';
import DelegationModal from './DelegationModal';
import AgendaShareModal from './AgendaShareModal';
import AgendaPrintModal from './AgendaPrintModal';
import AgendaShortcutsModal from './AgendaShortcutsModal';
import AgendaAuditLogModal from './AgendaAuditLogModal';
import DecisionInboxModal from './DecisionInboxModal';
import CalendarIntegrationModal from './CalendarIntegrationModal';
import BriefingModal from './BriefingModal';
import './agenda.css';
import {
    FaChevronLeft,
    FaChevronRight,
    FaUserShield,
    FaShareAlt,
    FaPrint,
    FaSearch,
    FaTimes,
    FaCalendarDay,
    FaCalendarAlt,
    FaBell,
    FaCheck,
    FaPlus,
    FaUndo,
    FaClock,
    FaPhoneAlt,
    FaCheckSquare,
    FaLock,
    FaStickyNote,
    FaChevronDown,
    FaChevronUp,
    FaHistory,
    FaQuestionCircle,
    FaInbox,
    FaSun,
    FaChartBar,
} from 'react-icons/fa';

function getTodayLocal() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function shiftDateString(dateStr, deltaDays) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + deltaDays);
    return d.toISOString().slice(0, 10);
}

const AgendaWorkspace = () => {
    const { t, i18n } = useTranslation('pages');
    const { user } = useAuth();
    const { showNotification } = useNotification();
    const quickInputRef = useRef(null);
    const searchInputRef = useRef(null);
    const mobileSearchInputRef = useRef(null);
    const undoTimerRef = useRef(null);
    const undoMigrateTimerRef = useRef(null);
    const dayRequestSeqRef = useRef(0);
    const searchRequestSeqRef = useRef(0);

    const [selectedDate, setSelectedDate] = useState(getTodayLocal);
    const [activeOwnerId, setActiveOwnerId] = useState(null); // null => own agenda (user.id)
    const [dayData, setDayData] = useState(null);
    const [isDayLoading, setIsDayLoading] = useState(false);
    const [versionConflict, setVersionConflict] = useState(null);
    const [yearOverview, setYearOverview] = useState(null);
    const [contacts, setContacts] = useState([]);
    const [tags, setTags] = useState([]);
    const [delegationsData, setDelegationsData] = useState({ outgoing: [], incoming: [], colleagues: [] });
    const [shares, setShares] = useState([]);

    const [showDelegationModal, setShowDelegationModal] = useState(false);
    const [showShareModal, setShowShareModal] = useState(false);
    const [showPrintModal, setShowPrintModal] = useState(false);
    const [showShortcutsModal, setShowShortcutsModal] = useState(false);
    const [showAuditModal, setShowAuditModal] = useState(false);
    const [showDecisionModal, setShowDecisionModal] = useState(false);
    const [showCalendarModal, setShowCalendarModal] = useState(false);
    const [showBriefingModal, setShowBriefingModal] = useState(false);
    const [pendingDecisionsCount, setPendingDecisionsCount] = useState(0);
    const [showMobileSearch, setShowMobileSearch] = useState(false);
    const [showRemindersDrawer, setShowRemindersDrawer] = useState(false);
    const [showMorningSummaryPills, setShowMorningSummaryPills] = useState(() => {
        try {
            return localStorage.getItem('crm_agenda_summary_collapsed') !== 'true';
        } catch {
            return true;
        }
    });
    const [isMobile, setIsMobile] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 768 : false));

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const handleResize = () => setIsMobile(window.innerWidth <= 768);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // Search state
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState(null);
    const [searchPagesResults, setSearchPagesResults] = useState([]);
    const [searchStatusFilter, setSearchStatusFilter] = useState('');
    const [searchDateRange, setSearchDateRange] = useState('all');
    const [notepadFocusRequest, setNotepadFocusRequest] = useState(null);
    const [nowHhMm, setNowHhMm] = useState(() => new Date().toTimeString().slice(0, 5));

    // 8-second soft-delete Undo banner state & 10-second Rollover Undo banner state
    const [undoDeleteState, setUndoDeleteState] = useState(null);
    const [restoringUndo, setRestoringUndo] = useState(false);
    const [undoMigrateState, setUndoMigrateState] = useState(null);
    const [restoringMigrateUndo, setRestoringMigrateUndo] = useState(false);
    const [prefillRequest, setPrefillRequest] = useState(null);

    // Contact history drawer state
    const [contactDrawer, setContactDrawer] = useState(null); // { cardId, displayName, card, entries }

    const effectiveOwnerId = activeOwnerId || user?.id;
    const currentYear = selectedDate.slice(0, 4);

    // Refs to prevent stale blur-save or out-of-order responses from overwriting newly selected date/owner
    const selectedDateRef = useRef(selectedDate);
    const effectiveOwnerIdRef = useRef(effectiveOwnerId);
    const showNotificationRef = useRef(showNotification);
    const tRef = useRef(t);
    selectedDateRef.current = selectedDate;
    effectiveOwnerIdRef.current = effectiveOwnerId;
    showNotificationRef.current = showNotification;
    tRef.current = t;

    const buildHeadersForOwner = useCallback(
        (targetOwnerId) => {
            const ownerToUse = targetOwnerId || effectiveOwnerId;
            if (ownerToUse && user?.id && Number(ownerToUse) !== Number(user.id)) {
                return { 'X-Agenda-Owner-Id': String(ownerToUse) };
            }
            return {};
        },
        [effectiveOwnerId, user?.id],
    );

    useEffect(() => {
        setVersionConflict(null);
    }, [selectedDate, effectiveOwnerId]);

    useEffect(() => {
        if (undoTimerRef.current) {
            clearTimeout(undoTimerRef.current);
            undoTimerRef.current = null;
        }
        if (undoMigrateTimerRef.current) {
            clearTimeout(undoMigrateTimerRef.current);
            undoMigrateTimerRef.current = null;
        }
        setUndoDeleteState(null);
        setRestoringUndo(false);
        setUndoMigrateState(null);
        setRestoringMigrateUndo(false);
        searchRequestSeqRef.current += 1;
        setSearchResults(null);
        setSearchPagesResults([]);
    }, [effectiveOwnerId]);

    useEffect(() => {
        try {
            const rawPrefill =
                typeof window !== 'undefined' && window.sessionStorage
                    ? window.sessionStorage.getItem('agenda_prefill_draft')
                    : null;
            const historyPrefill = typeof window !== 'undefined' ? window.history?.state?.usr?.agendaPrefill : null;
            const parsed = rawPrefill ? JSON.parse(rawPrefill) : historyPrefill;
            if (rawPrefill && window.sessionStorage) {
                window.sessionStorage.removeItem('agenda_prefill_draft');
            }
            if (historyPrefill && window.history?.replaceState) {
                const nextUsr = { ...(window.history.state?.usr || {}) };
                delete nextUsr.agendaPrefill;
                window.history.replaceState({ ...(window.history.state || {}), usr: nextUsr }, '');
            }
            if (parsed) {
                if (parsed.selectedDate) setSelectedDate(parsed.selectedDate);
                if (parsed.activeOwnerId !== undefined) {
                    setActiveOwnerId(parsed.activeOwnerId ? Number(parsed.activeOwnerId) : null);
                }
                setPrefillRequest({
                    seq: Date.now(),
                    contact: parsed.contact || null,
                    content: parsed.content || '',
                    timeSlot: parsed.timeSlot || '',
                    entryType: parsed.entryType || 'auto',
                });
            }
        } catch {
            // ignore storage errors
        }
    }, []);

    useEffect(() => {
        const intervalId = setInterval(() => {
            setNowHhMm(new Date().toTimeString().slice(0, 5));
        }, 30000);
        return () => {
            clearInterval(intervalId);
            if (undoTimerRef.current) {
                clearTimeout(undoTimerRef.current);
            }
            if (undoMigrateTimerRef.current) {
                clearTimeout(undoMigrateTimerRef.current);
            }
        };
    }, []);

    const fetchDailyPage = useCallback(
        async (overrideDate, overrideOwnerId) => {
            const seq = ++dayRequestSeqRef.current;
            const requestedDate =
                typeof overrideDate === 'string' ? overrideDate : selectedDateRef.current || selectedDate;
            const requestedOwnerId =
                overrideOwnerId !== undefined ? overrideOwnerId : effectiveOwnerIdRef.current || effectiveOwnerId;
            setIsDayLoading(true);
            try {
                const res = await api.get(`/api/agenda/day/${requestedDate}`, {
                    headers: buildHeadersForOwner(requestedOwnerId),
                });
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
                if (seq === dayRequestSeqRef.current) {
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
                if (seq === dayRequestSeqRef.current) {
                    setIsDayLoading(false);
                }
            }
        },
        [selectedDate, effectiveOwnerId, activeOwnerId, buildHeadersForOwner],
    );

    const yearRequestSeqRef = useRef(0);

    const fetchYearOverview = useCallback(
        async (overrideYear, overrideOwnerId) => {
            const seq = ++yearRequestSeqRef.current;
            const requestedYear =
                typeof overrideYear === 'string' && overrideYear
                    ? overrideYear
                    : selectedDateRef.current
                      ? selectedDateRef.current.slice(0, 4)
                      : currentYear;
            const requestedOwnerId =
                overrideOwnerId !== undefined ? overrideOwnerId : effectiveOwnerIdRef.current || effectiveOwnerId;
            try {
                const res = await api.get(`/api/agenda/year-overview/${requestedYear}`, {
                    headers: buildHeadersForOwner(requestedOwnerId),
                });
                if (
                    seq === yearRequestSeqRef.current &&
                    requestedYear === selectedDateRef.current.slice(0, 4) &&
                    Number(requestedOwnerId) === Number(effectiveOwnerIdRef.current)
                ) {
                    setYearOverview(res.data);
                }
            } catch (err) {
                console.error('Agenda year overview fetch error:', err);
            }
        },
        [currentYear, effectiveOwnerId, buildHeadersForOwner],
    );

    const fetchDelegations = useCallback(async () => {
        try {
            const res = await api.get('/api/agenda/delegations');
            setDelegationsData(res.data);
        } catch (err) {
            console.error('Delegations fetch error:', err);
        }
    }, []);

    const fetchFihristAndTags = useCallback(async () => {
        try {
            const [cardsRes, tagsRes] = await Promise.all([api.get('/api/cards?limit=100'), api.get('/api/tags')]);
            setContacts(
                Array.isArray(cardsRes.data?.cards)
                    ? cardsRes.data.cards
                    : Array.isArray(cardsRes.data)
                      ? cardsRes.data
                      : [],
            );
            setTags(Array.isArray(tagsRes.data) ? tagsRes.data : []);
        } catch (err) {
            console.error('Fihrist/tags fetch error:', err);
        }
    }, []);

    useEffect(() => {
        fetchDailyPage();
    }, [fetchDailyPage]);

    useEffect(() => {
        fetchYearOverview();
    }, [fetchYearOverview]);

    useEffect(() => {
        fetchDelegations();
        fetchFihristAndTags();
    }, [fetchDelegations, fetchFihristAndTags]);

    // Input-safe & modal-safe keyboard navigation (Ctrl/Cmd+K for search, ← / → to flip pages, N to focus quick entry, Esc to close drawer/search)
    useEffect(() => {
        const handleKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
                if (showDelegationModal || showShareModal || showPrintModal) return;
                e.preventDefault();
                if (isMobile) {
                    setShowMobileSearch(true);
                    setTimeout(() => mobileSearchInputRef.current?.focus(), 20);
                } else {
                    searchInputRef.current?.focus();
                    searchInputRef.current?.select?.();
                }
                return;
            }

            if (e.key === 'Escape' && contactDrawer) {
                e.preventDefault();
                setContactDrawer(null);
                return;
            }
            if (e.key === 'Escape' && searchResults !== null) {
                e.preventDefault();
                searchRequestSeqRef.current += 1;
                setSearchResults(null);
                setSearchPagesResults([]);
                return;
            }

            if (
                showDelegationModal ||
                showShareModal ||
                showPrintModal ||
                showShortcutsModal ||
                showAuditModal ||
                contactDrawer
            )
                return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;

            const tag = document.activeElement?.tagName?.toLowerCase();
            const role = document.activeElement?.getAttribute?.('role');
            const isEditable =
                tag === 'input' ||
                tag === 'textarea' ||
                tag === 'select' ||
                tag === 'button' ||
                role === 'tab' ||
                document.activeElement?.isContentEditable;

            if (isEditable) return;

            if (e.key === '?') {
                e.preventDefault();
                setShowShortcutsModal(true);
                return;
            }

            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setSelectedDate((prev) => shiftDateString(prev, -1));
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                setSelectedDate((prev) => shiftDateString(prev, 1));
            } else if (e.key === 'n' || e.key === 'N') {
                e.preventDefault();
                quickInputRef.current?.focus();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [
        showDelegationModal,
        showShareModal,
        showPrintModal,
        showShortcutsModal,
        showAuditModal,
        contactDrawer,
        isMobile,
        searchResults,
    ]);

    const handleCreateEntry = async (payload) => {
        const targetDate = selectedDate;
        const targetOwnerId = effectiveOwnerId;
        try {
            await api.post(
                '/api/agenda/entries',
                {
                    ...payload,
                    date: targetDate,
                },
                { headers: buildHeadersForOwner(targetOwnerId) },
            );
            if (
                targetDate === selectedDateRef.current &&
                Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)
            ) {
                await Promise.all([fetchDailyPage(), fetchYearOverview(), fetchPendingDecisionsCount()]);
            } else {
                fetchYearOverview();
            }
            return true;
        } catch {
            showNotification(t('agenda.entryCreateError', 'Kayıt eklenemedi.'), 'error');
            return false;
        }
    };

    const handleUpdateEntry = async (entryId, updates) => {
        const targetDate = selectedDate;
        const targetOwnerId = effectiveOwnerId;
        try {
            await api.patch(`/api/agenda/entries/${entryId}`, updates, {
                headers: buildHeadersForOwner(targetOwnerId),
            });
            if (
                targetDate === selectedDateRef.current &&
                Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)
            ) {
                await Promise.all([fetchDailyPage(), fetchYearOverview(), fetchPendingDecisionsCount()]);
            } else {
                fetchYearOverview();
            }
            return true;
        } catch {
            showNotification(t('agenda.entryUpdateError', 'Kayıt güncellenemedi.'), 'error');
            return false;
        }
    };

    const fetchPendingDecisionsCount = useCallback(async () => {
        try {
            const res = await api.get('/api/agenda/decisions', {
                params: { status: 'pending_approval', limit: 1 },
                headers: buildHeadersForOwner(effectiveOwnerIdRef.current),
            });
            setPendingDecisionsCount(res.data?.pendingCount ?? (res.data?.decisions || []).length);
        } catch {
            setPendingDecisionsCount(0);
        }
    }, [buildHeadersForOwner]);

    useEffect(() => {
        fetchPendingDecisionsCount();
    }, [fetchPendingDecisionsCount, activeOwnerId]);

    const handleProposeEntry = async (entryId, proposal) => {
        const targetOwnerId = effectiveOwnerId;
        try {
            await api.post(`/api/agenda/entries/${entryId}/propose`, proposal, {
                headers: buildHeadersForOwner(targetOwnerId),
            });
            showNotification(t('agenda.decisions.proposalSubmitted', 'Öneri onay kutusuna gönderildi.'), 'success');
            await Promise.all([fetchDailyPage(), fetchPendingDecisionsCount()]);
            return true;
        } catch {
            showNotification(t('agenda.entryUpdateError', 'Kayıt güncellenemedi.'), 'error');
            return false;
        }
    };

    const handleDeleteEntry = async (entryId) => {
        const targetDate = selectedDate;
        const targetOwnerId = effectiveOwnerId;
        const currentEntries = dayData?.entries || [];
        const deletedEntry = currentEntries.find((e) => Number(e.id) === Number(entryId));
        try {
            await api.delete(`/api/agenda/entries/${entryId}`, {
                headers: buildHeadersForOwner(targetOwnerId),
            });
            if (Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)) {
                if (undoTimerRef.current) {
                    clearTimeout(undoTimerRef.current);
                }
                setUndoDeleteState({
                    id: entryId,
                    content: deletedEntry?.content || '',
                    timeSlot: deletedEntry?.timeSlot || null,
                    date: targetDate,
                    ownerId: targetOwnerId,
                });
                undoTimerRef.current = setTimeout(() => {
                    setUndoDeleteState(null);
                    undoTimerRef.current = null;
                }, 8000);
            }

            if (
                targetDate === selectedDateRef.current &&
                Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)
            ) {
                await Promise.all([fetchDailyPage(targetDate, targetOwnerId), fetchYearOverview()]);
            } else {
                fetchYearOverview();
            }
            return true;
        } catch {
            showNotification(t('agenda.entryDeleteError', 'Bu kaydı silme yetkiniz yok.'), 'error');
            return false;
        }
    };

    const handleRestoreDeletedEntry = async () => {
        if (!undoDeleteState || restoringUndo) return;
        const { id: entryId, date: targetDate, ownerId: targetOwnerId } = undoDeleteState;
        if (undoTimerRef.current) {
            clearTimeout(undoTimerRef.current);
            undoTimerRef.current = null;
        }
        setRestoringUndo(true);
        try {
            await api.post(
                `/api/agenda/entries/${entryId}/restore`,
                {},
                { headers: buildHeadersForOwner(targetOwnerId) },
            );
            if (Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)) {
                setUndoDeleteState((prev) => (prev && prev.id === entryId ? null : prev));
            }
            showNotification(t('agenda.entryRestoredSuccess', 'Silinen ajanda kaydı geri yüklendi.'), 'success');
            if (
                targetDate === selectedDateRef.current &&
                Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)
            ) {
                await Promise.all([fetchDailyPage(targetDate, targetOwnerId), fetchYearOverview()]);
            } else {
                fetchYearOverview();
            }
        } catch {
            showNotification(t('agenda.entryRestoreError', 'Kayıt geri yüklenemedi.'), 'error');
            if (Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)) {
                undoTimerRef.current = setTimeout(() => {
                    setUndoDeleteState((prev) => (prev && prev.id === entryId ? null : prev));
                    undoTimerRef.current = null;
                }, 8000);
            }
        } finally {
            setRestoringUndo(false);
        }
    };

    const handleMigrateUnfinished = async (options = {}) => {
        const targetDate = selectedDate;
        const targetOwnerId = effectiveOwnerId;
        try {
            const payload = {
                fromDate: targetDate,
                ...(options?.toDate ? { toDate: options.toDate } : {}),
                ...(Array.isArray(options?.entryIds) ? { entryIds: options.entryIds } : {}),
                ...(options?.clearScheduleTimes !== undefined
                    ? { clearScheduleTimes: options.clearScheduleTimes }
                    : {}),
            };
            const res = await api.post('/api/agenda/entries/migrate-unfinished', payload, {
                headers: buildHeadersForOwner(targetOwnerId),
            });
            showNotification(
                t('agenda.migratedSuccess', {
                    defaultValue: `${res.data.migratedCount} açık kayıt ${res.data.toDate} sayfasına devredildi.`,
                    count: res.data.migratedCount,
                    toDate: res.data.toDate,
                }),
                'success',
            );
            if (
                res.data?.migratedCount > 0 &&
                typeof res.data?.undoToken === 'string' &&
                res.data.undoToken &&
                Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)
            ) {
                if (undoMigrateTimerRef.current) {
                    clearTimeout(undoMigrateTimerRef.current);
                }
                const batchKey = res.data.undoToken;
                setUndoMigrateState({
                    batchKey,
                    undoToken: res.data.undoToken,
                    fromDate: res.data.fromDate || targetDate,
                    toDate: res.data.toDate,
                    migratedCount: res.data.migratedCount,
                    ownerId: targetOwnerId,
                });
                undoMigrateTimerRef.current = setTimeout(() => {
                    setUndoMigrateState((prev) => (prev && prev.batchKey === batchKey ? null : prev));
                    undoMigrateTimerRef.current = null;
                }, 10000);
            }
            if (
                targetDate === selectedDateRef.current &&
                Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)
            ) {
                await Promise.all([fetchDailyPage(), fetchYearOverview()]);
            } else if (Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)) {
                fetchYearOverview();
            }
            return true;
        } catch {
            showNotification(t('agenda.migrateError', 'Yarına devretme işlemi başarısız.'), 'error');
            return false;
        }
    };

    const handleUndoMigrate = async () => {
        if (!undoMigrateState || restoringMigrateUndo) return;
        const { batchKey, undoToken, ownerId: targetOwnerId } = undoMigrateState;
        if (undoMigrateTimerRef.current) {
            clearTimeout(undoMigrateTimerRef.current);
            undoMigrateTimerRef.current = null;
        }
        setRestoringMigrateUndo(true);
        try {
            await api.post(
                '/api/agenda/entries/undo-migrate',
                {
                    undoToken,
                },
                { headers: buildHeadersForOwner(targetOwnerId) },
            );
            if (Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)) {
                setUndoMigrateState((prev) => (prev && prev.batchKey === batchKey ? null : prev));
            }
            showNotification(
                t('agenda.migrateUndoneSuccess', 'Devir işlemi geri alındı; kayıtlar tekrar açık duruma getirildi.'),
                'success',
            );
            if (Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)) {
                await Promise.all([fetchDailyPage(selectedDateRef.current, targetOwnerId), fetchYearOverview()]);
            }
        } catch {
            showNotification(t('agenda.migrateUndoError', 'Devir işlemi geri alınamadı.'), 'error');
            if (Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)) {
                undoMigrateTimerRef.current = setTimeout(() => {
                    setUndoMigrateState((prev) => (prev && prev.batchKey === batchKey ? null : prev));
                    undoMigrateTimerRef.current = null;
                }, 10000);
            }
        } finally {
            setRestoringMigrateUndo(false);
        }
    };

    const handleSavePageNotes = async (notesPayload, targetDate = selectedDate, targetOwnerId = effectiveOwnerId) => {
        try {
            const res = await api.put(`/api/agenda/day/${targetDate}/notes`, notesPayload, {
                headers: buildHeadersForOwner(targetOwnerId),
            });
            // Only update active dayData state if user is still viewing the same date and agenda owner
            if (
                targetDate === selectedDateRef.current &&
                Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)
            ) {
                setDayData((prev) => (prev ? { ...prev, page: res.data.page } : prev));
                setVersionConflict(null);
            }
            fetchYearOverview();
            return res.data.page || true;
        } catch (err) {
            if (err.response?.status === 409) {
                if (
                    targetDate === selectedDateRef.current &&
                    Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)
                ) {
                    setVersionConflict({
                        currentVersion: err.response.data?.currentVersion,
                        currentPage: err.response.data?.currentPage || null,
                    });
                }
                showNotification(
                    t(
                        'agenda.versionConflictError',
                        'Bu sayfa başka bir sekmede güncellendi. Sağ sayfadaki kurtarma seçeneklerinden birini seçin.',
                    ),
                    'warning',
                );
            } else {
                showNotification(t('agenda.notesSaveError', 'Not sayfası kaydedilemedi.'), 'error');
            }
            return false;
        }
    };

    const executeSearch = useCallback(
        async (
            queryText,
            statusVal = searchStatusFilter,
            rangeVal = searchDateRange,
            baseDate = selectedDateRef.current,
        ) => {
            if (!queryText.trim()) {
                searchRequestSeqRef.current += 1;
                setSearchResults(null);
                setSearchPagesResults([]);
                return;
            }
            const seq = ++searchRequestSeqRef.current;
            const requestedOwnerId = effectiveOwnerIdRef.current;
            const targetBaseDate = baseDate || selectedDateRef.current;
            try {
                const params = new URLSearchParams();
                params.set('q', queryText.trim());
                if (statusVal) {
                    params.set('status', statusVal);
                }
                if (rangeVal === 'month') {
                    const [yr, mo] = targetBaseDate.split('-').map(Number);
                    const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
                    params.set('fromDate', `${targetBaseDate.slice(0, 7)}-01`);
                    params.set('toDate', `${targetBaseDate.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`);
                } else if (rangeVal === 'year') {
                    params.set('fromDate', `${targetBaseDate.slice(0, 4)}-01-01`);
                    params.set('toDate', `${targetBaseDate.slice(0, 4)}-12-31`);
                }
                const res = await api.get(`/api/agenda/search?${params.toString()}`, {
                    headers: buildHeadersForOwner(requestedOwnerId),
                });
                if (
                    seq !== searchRequestSeqRef.current ||
                    Number(requestedOwnerId) !== Number(effectiveOwnerIdRef.current)
                ) {
                    return;
                }
                setSearchResults(res.data.entries || []);
                setSearchPagesResults(res.data.pages || []);
            } catch {
                if (seq === searchRequestSeqRef.current) {
                    showNotificationRef.current(tRef.current('agenda.searchError', 'Arama yapılamadı.'), 'error');
                }
            }
        },
        [searchStatusFilter, searchDateRange, buildHeadersForOwner],
    );

    const selectedMonthKey = selectedDate.slice(0, 7);
    const selectedYearKey = selectedDate.slice(0, 4);
    const prevPeriodRef = useRef({ month: selectedMonthKey, year: selectedYearKey });

    useEffect(() => {
        const prev = prevPeriodRef.current;
        const monthChanged = prev.month !== selectedMonthKey;
        const yearChanged = prev.year !== selectedYearKey;
        prevPeriodRef.current = { month: selectedMonthKey, year: selectedYearKey };

        if (searchResults === null || !searchQuery.trim()) return;
        if ((searchDateRange === 'month' && monthChanged) || (searchDateRange === 'year' && yearChanged)) {
            executeSearch(searchQuery, searchStatusFilter, searchDateRange, selectedDate);
        }
    }, [
        selectedMonthKey,
        selectedYearKey,
        selectedDate,
        searchDateRange,
        searchResults,
        searchQuery,
        searchStatusFilter,
        executeSearch,
    ]);

    const handleSearch = async (e) => {
        e.preventDefault();
        await executeSearch(searchQuery, searchStatusFilter, searchDateRange, selectedDate);
    };

    const handleOpenContactHistory = async (cardId, displayName, card) => {
        try {
            const res = await api.get(`/api/agenda/contact/${cardId}`, {
                headers: buildHeadersForOwner(effectiveOwnerId),
            });
            setContactDrawer({
                cardId,
                displayName,
                card,
                entries: res.data.entries || [],
            });
        } catch {
            showNotification(t('agenda.contactHistoryError', 'Kişi ajanda geçmişi yüklenemedi.'), 'error');
        }
    };

    const handleRecordCallOutcome = async (entryId, outcome) => {
        const targetDate = selectedDate;
        const targetOwnerId = effectiveOwnerId;
        try {
            const res = await api.post(
                `/api/agenda/entries/${entryId}/call-outcome`,
                { outcome },
                { headers: buildHeadersForOwner(targetOwnerId) },
            );
            const crmStatus = res.data?.crmLogStatus;
            if (crmStatus === 'logged') {
                showNotification(
                    t(
                        'agenda.callOutcomeLoggedSuccess',
                        'Görüşme sonucu ajandaya ve kartvizit etkileşim geçmişine işlendi.',
                    ),
                    'success',
                );
            } else if (crmStatus === 'skipped_private') {
                showNotification(
                    t(
                        'agenda.callOutcomePrivateSuccess',
                        '🔒 Özel kayıt tamamlandı (Gizlilik nedeniyle kartvizit geçmişine yazılmadı).',
                    ),
                    'info',
                );
            } else if (crmStatus === 'skipped_no_card_access') {
                showNotification(
                    t(
                        'agenda.callOutcomeNoCardAccessSuccess',
                        'Ajanda kaydı tamamlandı (Kartvizit yetkisi olmadığı için CRM günlüğü atlandı).',
                    ),
                    'info',
                );
            } else {
                showNotification(t('agenda.callOutcomeDoneSuccess', 'Görüşme sonucu ajandaya işlendi.'), 'success');
            }

            if (
                targetDate === selectedDateRef.current &&
                Number(targetOwnerId) === Number(effectiveOwnerIdRef.current)
            ) {
                await Promise.all([fetchDailyPage(targetDate, targetOwnerId), fetchYearOverview()]);
            } else {
                fetchYearOverview();
            }
            return true;
        } catch {
            showNotification(t('agenda.callOutcomeError', 'Görüşme sonucu kaydedilemedi.'), 'error');
            return false;
        }
    };

    const handleExportEntryIcs = async (entry) => {
        if (!entry?.id) return;
        try {
            const res = await api.get(`/api/agenda/export/ics?entryId=${encodeURIComponent(entry.id)}`, {
                headers: buildHeadersForOwner(effectiveOwnerId),
                responseType: 'blob',
            });
            const blobUrl = window.URL.createObjectURL(new Blob([res.data], { type: 'text/calendar;charset=utf-8' }));
            const link = document.createElement('a');
            link.href = blobUrl;
            link.setAttribute('download', `ajanda_${entry.date || selectedDate}_${entry.id}.ics`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(blobUrl);
        } catch {
            showNotification(t('agenda.icsDownloadError', 'Takvim (.ics) dosyası oluşturulamadı.'), 'error');
        }
    };

    const handleCreateDelegation = async (payload) => {
        try {
            await api.post('/api/agenda/delegations', payload);
            showNotification(t('agenda.delegationCreated', 'Vekil sekreter görevlendirmesi tanımlandı.'), 'success');
            fetchDelegations();
        } catch {
            showNotification(t('agenda.delegationCreateError', 'Vekâlet tanımlanamadı.'), 'error');
        }
    };

    const handleRevokeDelegation = async (id) => {
        try {
            await api.delete(`/api/agenda/delegations/${id}`);
            showNotification(t('agenda.delegationRevoked', 'Vekâlet sonlandırıldı.'), 'info');
            fetchDelegations();
        } catch {
            showNotification(t('agenda.delegationRevokeError', 'Vekâlet sonlandırılamadı.'), 'error');
        }
    };

    const handleOpenShareModal = async () => {
        setShowShareModal(true);
        try {
            const res = await api.get('/api/agenda/shares');
            setShares(res.data.outgoing || []);
        } catch {
            setShares([]);
        }
    };

    const handleCreateShare = async (payload) => {
        try {
            const res = await api.post('/api/agenda/shares', payload);
            showNotification(t('agenda.shareCreated', 'Paylaşım bağlantısı oluşturuldu.'), 'success');
            try {
                const listRes = await api.get('/api/agenda/shares');
                setShares(listRes.data.outgoing || []);
            } catch {
                // Keep one-time share token even if list refresh fails
            }
            return res.data;
        } catch {
            showNotification(t('agenda.shareCreateError', 'Paylaşım bağlantısı oluşturulamadı.'), 'error');
            return null;
        }
    };

    const handleRevokeShare = async (id) => {
        try {
            await api.delete(`/api/agenda/shares/${id}`);
            setShares((prev) => prev.map((s) => (s.id === id ? { ...s, isActive: false } : s)));
            showNotification(t('agenda.shareRevoked', 'Paylaşım bağlantısı iptal edildi.'), 'info');
        } catch {
            showNotification(t('agenda.shareRevokeError', 'Paylaşım iptal edilemedi.'), 'error');
        }
    };

    const isContextMatched = Boolean(
        dayData &&
        dayData.requestedDate === selectedDate &&
        Number(dayData.requestedOwnerId) === Number(effectiveOwnerId),
    );
    const activePage = isContextMatched ? dayData?.page : null;
    const activeEntries = isContextMatched ? dayData?.entries || [] : [];
    const dueReminders = isContextMatched ? dayData?.dueReminders || [] : [];
    const activeAccess = isContextMatched ? dayData?.access : null;

    const isOwner = activeAccess ? activeAccess.isOwner : !activeOwnerId || Number(activeOwnerId) === Number(user?.id);
    const canWrite = activeAccess ? isOwner || activeAccess.permission === 'write' : false;

    const handleSnoozeReminder10Min = async (entryId) => {
        const snoozeDate = new Date(Date.now() + 10 * 60 * 1000).toISOString();
        await handleUpdateEntry(entryId, { reminderAt: snoozeDate });
    };

    const handlePostponeReminderTomorrow = async (entryId) => {
        const tomorrowStr = shiftDateString(getTodayLocal(), 1);
        const tomorrowNineAm = new Date(`${tomorrowStr}T09:00:00`).toISOString();
        await handleUpdateEntry(entryId, { reminderAt: tomorrowNineAm });
    };

    const formattedHumanDate = new Date(`${selectedDate}T00:00:00`).toLocaleDateString(
        (i18n.language || 'tr').startsWith('tr') ? 'tr-TR' : 'en-US',
        { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' },
    );

    const isTodaySelected = selectedDate === getTodayLocal();
    const openTimedAppointments = activeEntries
        .filter((e) => e.status === 'open' && (e.entryType === 'schedule' || Boolean(e.timeSlot)))
        .sort((a, b) => String(a.timeSlot || '99:99').localeCompare(String(b.timeSlot || '99:99')));
    const nextAppointment = openTimedAppointments.find((e) => !e.timeSlot || e.timeSlot >= nowHhMm) || null;
    const openCallEntries = activeEntries.filter((e) => e.status === 'open' && e.entryType === 'call');
    const openTaskEntries = activeEntries.filter(
        (e) => e.status === 'open' && (e.entryType === 'task' || e.entryType === 'follow_up'),
    );
    const showMorningSummaryStrip =
        isTodaySelected &&
        (openTimedAppointments.length > 0 || openCallEntries.length > 0 || openTaskEntries.length > 0);

    return (
        <div style={{ maxWidth: '1380px', margin: '0 auto', padding: '18px 20px 60px' }}>
            {/* Substitute (Vekâlet) Active Banner */}
            {dayData?.access?.isDelegate && (
                <div
                    role="status"
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px',
                        padding: '12px 16px',
                        marginBottom: '14px',
                        borderRadius: '12px',
                        background: 'rgba(245, 158, 11, 0.16)',
                        border: '1px solid var(--accent-warning)',
                        color: 'var(--text-primary)',
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <FaUserShield color="var(--accent-warning)" size={18} />
                        <span>
                            <strong>
                                {t('agenda.substituteBannerPrefix', 'Vekâlet Modu')}:{' '}
                                {dayData.owner?.displayName || dayData.owner?.username}
                            </strong>{' '}
                            (
                            {dayData.access.permission === 'write'
                                ? t('agenda.permWrite', 'Not Ekleme & Durum Güncelleme')
                                : t('agenda.permRead', 'Sadece Görüntüleme')}
                            )
                        </span>
                        {dayData.access.handoverNote && (
                            <span
                                style={{
                                    padding: '3px 10px',
                                    borderRadius: '999px',
                                    background: 'var(--bg-card)',
                                    fontSize: '0.8rem',
                                }}
                            >
                                📌 {dayData.access.handoverNote}
                            </span>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => setActiveOwnerId(null)}
                        style={{
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-card)',
                            color: 'var(--text-primary)',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                        }}
                    >
                        {t('agenda.backToMyAgenda', 'Kendi Ajandama Dön')}
                    </button>
                </div>
            )}

            {/* Top Agenda Desk Header */}
            <header
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: isMobile ? '8px' : '10px',
                    padding: isMobile ? '10px 12px' : '12px 16px',
                    borderRadius: '16px',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--glass-border)',
                    boxShadow: 'var(--glass-shadow)',
                    marginBottom: '12px',
                }}
            >
                {/* Band 1: Date Title + Date Flipper + Active Agenda Switcher + Subtle Utility Icons */}
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: isMobile ? '8px' : '12px',
                        paddingBottom: isMobile ? '8px' : '10px',
                        borderBottom: '1px solid var(--glass-border)',
                    }}
                >
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: isMobile ? '8px' : '12px',
                            flexWrap: 'wrap',
                            minWidth: 0,
                        }}
                    >
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                fontSize: isMobile ? '0.96rem' : '1.08rem',
                                fontWeight: 800,
                                letterSpacing: '-0.01em',
                                color: 'var(--text-primary)',
                            }}
                        >
                            <span>{formattedHumanDate}</span>
                            {isTodaySelected && (
                                <span
                                    style={{
                                        padding: '2px 8px',
                                        borderRadius: '999px',
                                        background: 'var(--accent-primary-transparent)',
                                        border: '1px solid var(--accent-primary)',
                                        color: 'var(--accent-primary)',
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    {t('agenda.todayBtn', 'Bugün')}
                                </span>
                            )}
                        </div>

                        {/* Segmented Date Flipper + Today */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '2px',
                                    padding: '2px',
                                    borderRadius: '10px',
                                    border: '1px solid var(--glass-border)',
                                    background: 'var(--bg-input)',
                                }}
                            >
                                <button
                                    type="button"
                                    className="agenda-icon-btn"
                                    onClick={() => setSelectedDate((prev) => shiftDateString(prev, -1))}
                                    aria-label={t('agenda.prevDay', 'Önceki Gün')}
                                    title={t('agenda.prevDayHint', 'Önceki Gün (←)')}
                                    style={{
                                        minWidth: isMobile ? '34px' : '30px',
                                        minHeight: isMobile ? '34px' : '30px',
                                        padding: '6px 8px',
                                        borderRadius: '8px',
                                        border: 'none',
                                        background: 'var(--glass-bg)',
                                        color: 'var(--text-primary)',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <FaChevronLeft size={12} />
                                </button>

                                <input
                                    type="date"
                                    value={selectedDate}
                                    onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                                    aria-label={t('agenda.datePickerAria', 'Ajanda Tarihi')}
                                    style={{
                                        minHeight: isMobile ? '34px' : '30px',
                                        padding: isMobile ? '4px 6px' : '4px 8px',
                                        borderRadius: '7px',
                                        border: 'none',
                                        background: 'transparent',
                                        color: 'var(--text-primary)',
                                        fontWeight: 700,
                                        fontSize: isMobile ? '0.8rem' : '0.84rem',
                                    }}
                                />

                                <button
                                    type="button"
                                    className="agenda-icon-btn"
                                    onClick={() => setSelectedDate((prev) => shiftDateString(prev, 1))}
                                    aria-label={t('agenda.nextDay', 'Sonraki Gün')}
                                    title={t('agenda.nextDayHint', 'Sonraki Gün (→)')}
                                    style={{
                                        minWidth: isMobile ? '34px' : '30px',
                                        minHeight: isMobile ? '34px' : '30px',
                                        padding: '6px 8px',
                                        borderRadius: '8px',
                                        border: 'none',
                                        background: 'var(--glass-bg)',
                                        color: 'var(--text-primary)',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <FaChevronRight size={12} />
                                </button>
                            </div>

                            <button
                                type="button"
                                className="agenda-btn"
                                onClick={() => setSelectedDate(getTodayLocal())}
                                aria-label={t('agenda.todayBtn', 'Bugün')}
                                title={t('agenda.todayBtn', 'Bugün')}
                                style={{
                                    minWidth: isMobile ? '36px' : undefined,
                                    minHeight: isMobile ? '36px' : '34px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '5px',
                                    padding: isMobile ? '8px' : '6px 10px',
                                    borderRadius: '9px',
                                    border: '1px solid var(--accent-primary)',
                                    background: 'var(--accent-primary-transparent)',
                                    color: 'var(--accent-primary)',
                                    fontWeight: 700,
                                    fontSize: '0.8rem',
                                    whiteSpace: 'nowrap',
                                    cursor: 'pointer',
                                }}
                            >
                                <FaCalendarDay size={12} />
                                {!isMobile && <span>{t('agenda.todayBtn', 'Bugün')}</span>}
                            </button>
                        </div>

                        {delegationsData.incoming?.filter((d) => d.isCurrentlyActive).length > 0 && (
                            <select
                                aria-label={t('agenda.switchAgendaAria', 'Aktif Ajanda Seçimi')}
                                value={activeOwnerId || ''}
                                onChange={(e) => setActiveOwnerId(e.target.value ? Number(e.target.value) : null)}
                                style={{
                                    padding: '5px 10px',
                                    borderRadius: '8px',
                                    border: '1px solid var(--accent-warning)',
                                    background: 'var(--bg-input)',
                                    color: 'var(--text-primary)',
                                    fontWeight: 700,
                                    fontSize: '0.8rem',
                                }}
                            >
                                <option value="">📓 {t('agenda.myOwnAgendaOption', 'Kendi Ajandam')}</option>
                                {delegationsData.incoming
                                    .filter((d) => d.isCurrentlyActive)
                                    .map((d) => (
                                        <option key={d.id} value={d.principalUserId}>
                                            🤝 {t('agenda.substitutePrefix', 'Vekâlet')}:{' '}
                                            {d.principal?.displayName || d.principal?.username}
                                        </option>
                                    ))}
                            </select>
                        )}
                    </div>

                    {/* Secondary Utility Icons */}
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px',
                            borderRadius: '10px',
                            background: 'var(--glass-bg)',
                            border: '1px solid var(--glass-border)',
                        }}
                    >
                        {isOwner && (
                            <>
                                <button
                                    type="button"
                                    className="agenda-icon-btn"
                                    onClick={handleOpenShareModal}
                                    aria-label={t('agenda.sharePageBtn', 'Sayfayı Paylaş')}
                                    title={t('agenda.sharePageBtn', 'Sayfayı Paylaş')}
                                    style={{
                                        minWidth: isMobile ? '34px' : '32px',
                                        minHeight: isMobile ? '34px' : '30px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        padding: '6px',
                                        borderRadius: '7px',
                                        border: 'none',
                                        background: 'transparent',
                                        color: 'var(--text-primary)',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <FaShareAlt size={13} color="var(--accent-success)" />
                                </button>

                                <button
                                    type="button"
                                    className="agenda-icon-btn"
                                    onClick={() => setShowAuditModal(true)}
                                    aria-label={t('agenda.auditLogsBtn', 'İşlem Geçmişi')}
                                    title={t('agenda.auditLogsBtnHint', 'Ajanda İşlem Geçmişi & Denetim İzi')}
                                    style={{
                                        minWidth: isMobile ? '34px' : '32px',
                                        minHeight: isMobile ? '34px' : '30px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        padding: '6px',
                                        borderRadius: '7px',
                                        border: 'none',
                                        background: 'transparent',
                                        color: 'var(--text-secondary)',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <FaHistory size={13} />
                                </button>
                            </>
                        )}

                        <button
                            type="button"
                            className="agenda-icon-btn"
                            onClick={() => setShowShortcutsModal(true)}
                            aria-label={t('agenda.shortcutsGuideBtn', 'Kısayol Rehberi')}
                            title={t('agenda.shortcutsGuideBtnHint', 'Hızlı Giriş Sözdizimi & Klavye Kısayolları (?)')}
                            style={{
                                minWidth: isMobile ? '34px' : '32px',
                                minHeight: isMobile ? '34px' : '30px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '6px',
                                borderRadius: '7px',
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--text-secondary)',
                                cursor: 'pointer',
                            }}
                        >
                            <FaQuestionCircle size={14} />
                        </button>
                    </div>
                </div>

                {/* Band 2: Wide Search Bar + Primary Module Buttons */}
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: isMobile ? '6px' : '12px',
                    }}
                >
                    {isMobile ? (
                        <button
                            type="button"
                            onClick={() => setShowMobileSearch((v) => !v)}
                            aria-label={t('agenda.searchBtnAria', 'Ajandada Ara')}
                            title={t('agenda.searchBtnAria', 'Ajandada Ara')}
                            style={{
                                minWidth: '38px',
                                minHeight: '38px',
                                padding: '8px',
                                borderRadius: '9px',
                                border: showMobileSearch
                                    ? '1px solid var(--accent-primary)'
                                    : '1px solid var(--glass-border)',
                                background: showMobileSearch ? 'var(--accent-primary-transparent)' : 'var(--glass-bg)',
                                color: showMobileSearch ? 'var(--accent-primary)' : 'var(--text-primary)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                            }}
                        >
                            <FaSearch size={13} />
                        </button>
                    ) : (
                        <form
                            onSubmit={handleSearch}
                            className="agenda-search-pill"
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                flex: '1 1 260px',
                                maxWidth: '460px',
                                minWidth: '200px',
                                padding: '3px 4px 3px 12px',
                                borderRadius: '10px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--bg-input)',
                            }}
                        >
                            <input
                                ref={searchInputRef}
                                type="search"
                                value={searchQuery}
                                onChange={(e) => {
                                    setSearchQuery(e.target.value);
                                    if (!e.target.value.trim()) {
                                        searchRequestSeqRef.current += 1;
                                        setSearchResults(null);
                                        setSearchPagesResults([]);
                                    }
                                }}
                                placeholder={t('agenda.searchPlaceholderShortcut', 'Ajandada ara... (Ctrl+K)')}
                                style={{
                                    flex: 1,
                                    minWidth: 0,
                                    padding: '6px 0',
                                    border: 'none',
                                    outline: 'none',
                                    background: 'transparent',
                                    color: 'var(--text-primary)',
                                    fontSize: '0.84rem',
                                }}
                            />
                            <button
                                type="submit"
                                aria-label={t('agenda.searchBtnAria', 'Ajandada Ara')}
                                style={{
                                    minWidth: '30px',
                                    minHeight: '30px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    padding: '6px 9px',
                                    borderRadius: '7px',
                                    border: 'none',
                                    background: 'var(--glass-bg)',
                                    color: 'var(--text-primary)',
                                    cursor: 'pointer',
                                }}
                            >
                                <FaSearch size={12} />
                            </button>
                        </form>
                    )}

                    {/* Right: Primary Module Buttons */}
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: isMobile ? '6px' : '8px',
                            flexWrap: 'wrap',
                            justifyContent: 'flex-end',
                        }}
                    >
                        <button
                            type="button"
                            className="agenda-btn"
                            onClick={() => setShowDecisionModal(true)}
                            aria-label={t('agenda.decisions.btn', 'Karar Kutusu')}
                            title={t('agenda.decisions.title', 'Yönetici Karar Kutusu')}
                            style={{
                                position: 'relative',
                                minHeight: isMobile ? '38px' : '34px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: isMobile ? '8px' : '6px 10px',
                                borderRadius: '9px',
                                border:
                                    pendingDecisionsCount > 0
                                        ? '1px solid rgba(245, 158, 11, 0.5)'
                                        : '1px solid var(--glass-border)',
                                background: pendingDecisionsCount > 0 ? 'rgba(245, 158, 11, 0.14)' : 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                                cursor: 'pointer',
                            }}
                        >
                            <FaInbox size={13} color="var(--accent-warning)" />
                            {!isMobile && <span>{t('agenda.decisions.btn', 'Karar Kutusu')}</span>}
                            {pendingDecisionsCount > 0 && (
                                <span
                                    style={{
                                        padding: '1px 6px',
                                        borderRadius: '999px',
                                        background: '#f59e0b',
                                        color: '#111827',
                                        fontSize: '0.7rem',
                                        fontWeight: 800,
                                    }}
                                >
                                    {pendingDecisionsCount}
                                </span>
                            )}
                        </button>

                        <button
                            type="button"
                            className="agenda-btn"
                            onClick={() => setShowBriefingModal(true)}
                            aria-label={t('agenda.briefing.btn', 'Sabah Brifingi')}
                            title={t('agenda.briefing.title', 'Sabah Brifingi & Haftalık Özet')}
                            style={{
                                minHeight: isMobile ? '38px' : '34px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: isMobile ? '8px' : '6px 10px',
                                borderRadius: '9px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                                cursor: 'pointer',
                            }}
                        >
                            <FaSun size={13} color="var(--accent-warning)" />
                            {!isMobile && <span>{t('agenda.briefing.btn', 'Brifing')}</span>}
                        </button>

                        <button
                            type="button"
                            className="agenda-btn"
                            onClick={() => setShowCalendarModal(true)}
                            aria-label={t('agenda.calendar.btn', 'Takvim / Müsaitlik')}
                            title={t('agenda.calendar.title', 'Kurumsal Takvim & Müsait/Meşgul')}
                            style={{
                                minHeight: isMobile ? '38px' : '34px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: isMobile ? '8px' : '6px 10px',
                                borderRadius: '9px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                                cursor: 'pointer',
                            }}
                        >
                            <FaCalendarAlt size={13} color="var(--accent-primary)" />
                            {!isMobile && <span>{t('agenda.calendar.btn', 'Takvim')}</span>}
                        </button>

                        {isOwner && (
                            <button
                                type="button"
                                className="agenda-btn"
                                onClick={() => setShowDelegationModal(true)}
                                aria-label={t('agenda.delegationBtn', 'Vekâlet / İzin')}
                                title={t('agenda.delegationBtn', 'Vekâlet / İzin')}
                                style={{
                                    minWidth: isMobile ? '38px' : undefined,
                                    minHeight: isMobile ? '38px' : '34px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '6px',
                                    padding: isMobile ? '8px' : '6px 10px',
                                    borderRadius: '9px',
                                    border: '1px solid var(--glass-border)',
                                    background: 'var(--glass-bg)',
                                    color: 'var(--text-primary)',
                                    fontSize: '0.8rem',
                                    fontWeight: 600,
                                    whiteSpace: 'nowrap',
                                    cursor: 'pointer',
                                }}
                            >
                                <FaUserShield size={13} color="var(--accent-warning)" />
                                {!isMobile && <span>{t('agenda.delegationBtn', 'Vekâlet / İzin')}</span>}
                            </button>
                        )}

                        <button
                            type="button"
                            className="agenda-btn"
                            onClick={() => setShowPrintModal(true)}
                            aria-label={t('agenda.printSheetBtn', 'Yazdır / PDF')}
                            title={t('agenda.printSheetBtn', 'Yazdır / PDF')}
                            style={{
                                minWidth: isMobile ? '38px' : undefined,
                                minHeight: isMobile ? '38px' : '34px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '6px',
                                padding: isMobile ? '8px' : '6px 10px',
                                borderRadius: '9px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                                cursor: 'pointer',
                            }}
                        >
                            <FaPrint size={13} color="var(--accent-primary)" />
                            {!isMobile && <span>{t('agenda.printSheetBtn', 'Yazdır / PDF')}</span>}
                        </button>
                    </div>
                </div>

                {/* Collapsible Mobile Search Input Row */}
                {isMobile && showMobileSearch && (
                    <form
                        onSubmit={handleSearch}
                        style={{ display: 'flex', width: '100%', alignItems: 'center', gap: '6px', marginTop: '4px' }}
                    >
                        <input
                            ref={mobileSearchInputRef}
                            type="search"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                if (!e.target.value.trim()) {
                                    searchRequestSeqRef.current += 1;
                                    setSearchResults(null);
                                    setSearchPagesResults([]);
                                }
                            }}
                            placeholder={t('agenda.searchPlaceholder', 'Ajandada ara...')}
                            style={{
                                flex: 1,
                                minHeight: '38px',
                                padding: '7px 11px',
                                borderRadius: '9px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--bg-input)',
                                color: 'var(--text-primary)',
                                fontSize: '0.85rem',
                            }}
                        />
                        <button
                            type="submit"
                            aria-label={t('agenda.searchBtnAria', 'Ajandada Ara')}
                            style={{
                                minHeight: '38px',
                                padding: '8px 12px',
                                borderRadius: '9px',
                                border: '1px solid var(--accent-primary)',
                                background: 'var(--accent-primary)',
                                color: '#ffffff',
                                cursor: 'pointer',
                            }}
                        >
                            <FaSearch size={12} />
                        </button>
                    </form>
                )}
            </header>

            {/* Search Results Overlay Strip (Entries + Right-Page Freeform/Private Notes + Filters) */}
            {searchResults !== null && (
                <div
                    role="region"
                    aria-label={t('agenda.searchResultsTitle', 'Ajanda Arama Sonuçları')}
                    style={{
                        padding: '12px 16px',
                        marginBottom: '14px',
                        borderRadius: '12px',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--accent-primary)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                    }}
                >
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '8px',
                        }}
                    >
                        <strong style={{ fontSize: '0.86rem' }}>
                            {t('agenda.searchResultsTitle', 'Ajanda Arama Sonuçları')} (
                            {searchResults.length + searchPagesResults.length})
                        </strong>

                        {/* Status & Date Range Filter Controls */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <select
                                aria-label={t('agenda.searchStatusFilterAria', 'Arama Durum Filtresi')}
                                value={searchStatusFilter}
                                onChange={(e) => {
                                    const nextStatus = e.target.value;
                                    setSearchStatusFilter(nextStatus);
                                    executeSearch(searchQuery, nextStatus, searchDateRange);
                                }}
                                style={{
                                    padding: '4px 8px',
                                    borderRadius: '7px',
                                    border: '1px solid var(--glass-border)',
                                    background: 'var(--bg-input)',
                                    color: 'var(--text-primary)',
                                    fontSize: '0.76rem',
                                }}
                            >
                                <option value="">{t('agenda.searchFilterAllStatuses', 'Tüm Durumlar')}</option>
                                <option value="open">{t('agenda.searchFilterOpen', 'Sadece Açık')}</option>
                                <option value="done">{t('agenda.searchFilterDone', 'Tamamlanan')}</option>
                                <option value="migrated">{t('agenda.searchFilterMigrated', 'Devredilen')}</option>
                            </select>

                            <select
                                aria-label={t('agenda.searchDateFilterAria', 'Arama Tarih Aralığı')}
                                value={searchDateRange}
                                onChange={(e) => {
                                    const nextRange = e.target.value;
                                    setSearchDateRange(nextRange);
                                    executeSearch(searchQuery, searchStatusFilter, nextRange);
                                }}
                                style={{
                                    padding: '4px 8px',
                                    borderRadius: '7px',
                                    border: '1px solid var(--glass-border)',
                                    background: 'var(--bg-input)',
                                    color: 'var(--text-primary)',
                                    fontSize: '0.76rem',
                                }}
                            >
                                <option value="all">{t('agenda.searchRangeAll', 'Tüm Zamanlar')}</option>
                                <option value="month">{t('agenda.searchRangeMonth', 'Seçili Ay')}</option>
                                <option value="year">{t('agenda.searchRangeYear', 'Seçili Yıl')}</option>
                            </select>

                            <button
                                type="button"
                                onClick={() => {
                                    searchRequestSeqRef.current += 1;
                                    setSearchResults(null);
                                    setSearchPagesResults([]);
                                }}
                                style={{
                                    border: 'none',
                                    background: 'transparent',
                                    color: 'var(--text-secondary)',
                                    cursor: 'pointer',
                                    padding: '4px',
                                }}
                            >
                                <FaTimes />
                            </button>
                        </div>
                    </div>

                    {searchResults.length === 0 && searchPagesResults.length === 0 ? (
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-tertiary)' }}>
                            {t('agenda.noSearchResults', 'Eşleşen ajanda kaydı bulunamadı.')}
                        </div>
                    ) : (
                        <div
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '6px',
                                maxHeight: '240px',
                                overflowY: 'auto',
                            }}
                        >
                            {searchResults.map((item) => (
                                <button
                                    key={`entry-${item.id}`}
                                    type="button"
                                    onClick={() => {
                                        searchRequestSeqRef.current += 1;
                                        setSelectedDate(item.date);
                                        setNotepadFocusRequest({ seq: Date.now(), pageTab: 'left' });
                                        setSearchResults(null);
                                        setSearchPagesResults([]);
                                    }}
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        textAlign: 'left',
                                        padding: '8px 10px',
                                        borderRadius: '8px',
                                        border: '1px solid var(--glass-border)',
                                        background: 'var(--glass-bg)',
                                        color: 'var(--text-primary)',
                                        cursor: 'pointer',
                                        fontSize: '0.84rem',
                                        gap: '8px',
                                    }}
                                >
                                    <span>
                                        <strong>{item.date}</strong> {item.timeSlot ? `(${item.timeSlot})` : ''} —{' '}
                                        {item.content}
                                    </span>
                                    <span
                                        style={{
                                            fontSize: '0.75rem',
                                            color: 'var(--accent-primary)',
                                            fontWeight: 700,
                                            flexShrink: 0,
                                        }}
                                    >
                                        {t('agenda.goToPage', 'Sayfayı Aç →')}
                                    </span>
                                </button>
                            ))}

                            {searchPagesResults.map((pageItem) => (
                                <button
                                    key={`page-${pageItem.id || pageItem.date}-${pageItem.matchedIn || 'freeform'}`}
                                    type="button"
                                    onClick={() => {
                                        searchRequestSeqRef.current += 1;
                                        setSelectedDate(pageItem.date);
                                        setNotepadFocusRequest({
                                            seq: Date.now(),
                                            tab: pageItem.isPrivateMatch ? 'private' : 'shared',
                                        });
                                        setSearchResults(null);
                                        setSearchPagesResults([]);
                                    }}
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        textAlign: 'left',
                                        padding: '8px 10px',
                                        borderRadius: '8px',
                                        border: pageItem.hasPrivateMatch
                                            ? '1px solid rgba(245, 158, 11, 0.45)'
                                            : '1px solid var(--glass-border)',
                                        background: 'var(--glass-bg)',
                                        color: 'var(--text-primary)',
                                        cursor: 'pointer',
                                        fontSize: '0.83rem',
                                        gap: '8px',
                                    }}
                                >
                                    <span
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '6px',
                                            flexWrap: 'wrap',
                                        }}
                                    >
                                        <strong>{pageItem.date}</strong>
                                        <span
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '4px',
                                                padding: '1px 7px',
                                                borderRadius: '999px',
                                                background: pageItem.isPrivateMatch
                                                    ? 'rgba(245, 158, 11, 0.18)'
                                                    : 'var(--accent-primary-transparent)',
                                                color: pageItem.isPrivateMatch
                                                    ? 'var(--accent-warning)'
                                                    : 'var(--accent-primary)',
                                                fontSize: '0.72rem',
                                                fontWeight: 700,
                                            }}
                                        >
                                            {pageItem.isPrivateMatch ? <FaLock size={9} /> : <FaStickyNote size={9} />}
                                            {pageItem.isPrivateMatch
                                                ? t('agenda.searchMatchedPrivatePad', 'Özel Karalama')
                                                : t('agenda.searchMatchedNotepad', 'Sağ Sayfa Notu')}
                                        </span>
                                        <span style={{ color: 'var(--text-secondary)' }}>— {pageItem.snippet}</span>
                                    </span>
                                    <span
                                        style={{
                                            fontSize: '0.75rem',
                                            color: 'var(--accent-primary)',
                                            fontWeight: 700,
                                            flexShrink: 0,
                                        }}
                                    >
                                        {t('agenda.goToPage', 'Sayfayı Aç →')}
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* 8-Second Soft-Delete Undo Banner */}
            {undoDeleteState && (
                <div
                    role="status"
                    aria-live="polite"
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px',
                        padding: '10px 14px',
                        marginBottom: '12px',
                        borderRadius: '12px',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--accent-warning)',
                        boxShadow: 'var(--glass-shadow)',
                        fontSize: '0.84rem',
                    }}
                >
                    <span style={{ color: 'var(--text-primary)' }}>
                        🗑️ <strong>{t('agenda.entryDeletedToast', 'Kayıt silindi')}:</strong>{' '}
                        {undoDeleteState.timeSlot ? `(${undoDeleteState.timeSlot}) ` : ''}
                        {undoDeleteState.content}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <button
                            type="button"
                            disabled={restoringUndo}
                            onClick={handleRestoreDeletedEntry}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '6px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'var(--accent-warning)',
                                color: '#111827',
                                fontWeight: 800,
                                fontSize: '0.8rem',
                                cursor: restoringUndo ? 'not-allowed' : 'pointer',
                                opacity: restoringUndo ? 0.65 : 1,
                            }}
                        >
                            <FaUndo size={11} />
                            <span>{t('agenda.undoDeleteBtn', 'Geri Al')}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
                                setUndoDeleteState(null);
                            }}
                            aria-label={t('agenda.dismissUndoAria', 'Kapat')}
                            style={{
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--text-tertiary)',
                                cursor: 'pointer',
                                padding: '4px',
                            }}
                        >
                            <FaTimes size={12} />
                        </button>
                    </div>
                </div>
            )}

            {/* 10-Second Rollover (Migrate Unfinished) Undo Banner */}
            {undoMigrateState && (
                <div
                    role="status"
                    aria-live="polite"
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px',
                        padding: '10px 14px',
                        marginBottom: '12px',
                        borderRadius: '12px',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--accent-warning)',
                        boxShadow: 'var(--glass-shadow)',
                        fontSize: '0.84rem',
                    }}
                >
                    <span style={{ color: 'var(--text-primary)' }}>
                        ↩️{' '}
                        <strong>
                            {t('agenda.migratedSuccess', {
                                defaultValue: `${undoMigrateState.migratedCount} açık kayıt ${undoMigrateState.toDate} sayfasına devredildi.`,
                                count: undoMigrateState.migratedCount,
                                toDate: undoMigrateState.toDate,
                            })}
                        </strong>
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <button
                            type="button"
                            disabled={restoringMigrateUndo}
                            onClick={handleUndoMigrate}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '6px 12px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'var(--accent-warning)',
                                color: '#111827',
                                fontWeight: 800,
                                fontSize: '0.8rem',
                                cursor: restoringMigrateUndo ? 'not-allowed' : 'pointer',
                                opacity: restoringMigrateUndo ? 0.65 : 1,
                            }}
                        >
                            <FaUndo size={11} />
                            <span>{t('agenda.undoMigrateBtn', 'Devri Geri Al')}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                if (undoMigrateTimerRef.current) clearTimeout(undoMigrateTimerRef.current);
                                setUndoMigrateState(null);
                            }}
                            aria-label={t('agenda.dismissUndoAria', 'Kapat')}
                            style={{
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--text-tertiary)',
                                cursor: 'pointer',
                                padding: '4px',
                            }}
                        >
                            <FaTimes size={12} />
                        </button>
                    </div>
                </div>
            )}

            {/* 12-Month Binder Tabs & Day Strip (Compact 7-day strip on mobile) */}
            <MonthIndexTabs
                selectedDate={selectedDate}
                yearOverview={yearOverview}
                onSelectDate={setSelectedDate}
                isMobile={isMobile}
            />

            {/* Unified Compact Morning Summary Pills & Collapsible Due Reminders Bar */}
            {(showMorningSummaryStrip || dueReminders.length > 0) && (
                <div
                    role="region"
                    aria-label={t('agenda.morningSummaryAria', 'Bugün Sabah Özeti')}
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        marginBottom: '12px',
                    }}
                >
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: isMobile ? 'nowrap' : 'wrap',
                            overflowX: isMobile ? 'auto' : 'visible',
                            gap: '6px',
                            padding: '6px 10px',
                            borderRadius: '11px',
                            background: 'var(--bg-card)',
                            border: '1px solid var(--glass-border)',
                            boxShadow: 'var(--glass-shadow)',
                        }}
                    >
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                flexWrap: isMobile ? 'nowrap' : 'wrap',
                                flex: 1,
                                minWidth: 0,
                            }}
                        >
                            {showMorningSummaryStrip && (
                                <>
                                    <button
                                        type="button"
                                        className="agenda-pill"
                                        onClick={() =>
                                            setShowMorningSummaryPills((prev) => {
                                                const next = !prev;
                                                try {
                                                    localStorage.setItem('crm_agenda_summary_collapsed', String(!next));
                                                } catch {
                                                    // ignore storage errors
                                                }
                                                return next;
                                            })
                                        }
                                        aria-expanded={showMorningSummaryPills}
                                        title={t(
                                            'agenda.toggleSummaryStripHint',
                                            'Sabah özet haplarını göster / gizle',
                                        )}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '5px',
                                            padding: '4px 9px',
                                            borderRadius: '8px',
                                            border: '1px solid var(--glass-border)',
                                            background: 'var(--glass-bg)',
                                            color: 'var(--text-secondary)',
                                            fontSize: '0.73rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            flexShrink: 0,
                                        }}
                                    >
                                        <FaChartBar size={11} color="var(--accent-primary)" />
                                        <span>{t('agenda.daySummaryBadge', 'Gün Özeti')}</span>
                                        {showMorningSummaryPills ? (
                                            <FaChevronUp size={9} />
                                        ) : (
                                            <FaChevronDown size={9} />
                                        )}
                                    </button>

                                    {showMorningSummaryPills && (
                                        <>
                                            {/* Pill 1: Next Appointment */}
                                            <button
                                                type="button"
                                                className="agenda-pill"
                                                onClick={() =>
                                                    setNotepadFocusRequest({
                                                        seq: Date.now(),
                                                        pageTab: 'left',
                                                        filterTab: 'schedule',
                                                    })
                                                }
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    padding: '4px 10px',
                                                    borderRadius: '8px',
                                                    background: 'var(--glass-bg)',
                                                    border: '1px solid var(--glass-border)',
                                                    fontSize: '0.76rem',
                                                    color: 'var(--text-primary)',
                                                    whiteSpace: 'nowrap',
                                                    maxWidth: isMobile ? '220px' : '280px',
                                                    overflow: 'hidden',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                <FaClock
                                                    size={11}
                                                    color="var(--accent-primary)"
                                                    style={{ flexShrink: 0 }}
                                                />
                                                <strong style={{ flexShrink: 0 }}>
                                                    {t('agenda.summaryNextAppointment', 'Sıradaki Randevu')}:
                                                </strong>
                                                {nextAppointment ? (
                                                    <span
                                                        style={{
                                                            color: 'var(--text-secondary)',
                                                            overflow: 'hidden',
                                                            textOverflow: 'ellipsis',
                                                        }}
                                                    >
                                                        {`${nextAppointment.timeSlot || '--:--'} • ${nextAppointment.content}`}
                                                    </span>
                                                ) : (
                                                    <span style={{ color: 'var(--text-tertiary)' }}>
                                                        {t('agenda.summaryNone', 'Yok')}
                                                    </span>
                                                )}
                                                <span
                                                    style={{
                                                        padding: '1px 6px',
                                                        borderRadius: '999px',
                                                        background: 'var(--accent-primary-transparent)',
                                                        color: 'var(--accent-primary)',
                                                        fontWeight: 700,
                                                        fontSize: '0.7rem',
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    {openTimedAppointments.length}
                                                </span>
                                            </button>

                                            {/* Pill 2: Pending Phone / Callbacks */}
                                            <button
                                                type="button"
                                                className="agenda-pill"
                                                onClick={() =>
                                                    setNotepadFocusRequest({
                                                        seq: Date.now(),
                                                        pageTab: 'left',
                                                        filterTab: 'call',
                                                    })
                                                }
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    padding: '4px 10px',
                                                    borderRadius: '8px',
                                                    background: 'var(--glass-bg)',
                                                    border: '1px solid var(--glass-border)',
                                                    fontSize: '0.76rem',
                                                    color: 'var(--text-primary)',
                                                    whiteSpace: 'nowrap',
                                                    maxWidth: isMobile ? '200px' : '240px',
                                                    overflow: 'hidden',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                <FaPhoneAlt
                                                    size={11}
                                                    color="var(--accent-success)"
                                                    style={{ flexShrink: 0 }}
                                                />
                                                <strong style={{ flexShrink: 0 }}>
                                                    {t('agenda.summaryPendingCalls', 'Geri Aramalar')}:
                                                </strong>
                                                <span
                                                    style={{
                                                        color: 'var(--text-secondary)',
                                                        overflow: 'hidden',
                                                        textOverflow: 'ellipsis',
                                                    }}
                                                >
                                                    {openCallEntries[0]
                                                        ? openCallEntries[0].content
                                                        : t('agenda.summaryNoPendingCalls', 'Bekleyen arama yok')}
                                                </span>
                                                <span
                                                    style={{
                                                        padding: '1px 6px',
                                                        borderRadius: '999px',
                                                        background: 'rgba(16, 185, 129, 0.16)',
                                                        color: 'var(--accent-success)',
                                                        fontWeight: 700,
                                                        fontSize: '0.7rem',
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    {openCallEntries.length}
                                                </span>
                                            </button>

                                            {/* Pill 3: Open Tasks & Follow-ups */}
                                            <button
                                                type="button"
                                                className="agenda-pill"
                                                onClick={() =>
                                                    setNotepadFocusRequest({
                                                        seq: Date.now(),
                                                        pageTab: 'left',
                                                        filterTab: 'task',
                                                    })
                                                }
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    padding: '4px 10px',
                                                    borderRadius: '8px',
                                                    background: 'var(--glass-bg)',
                                                    border: '1px solid var(--glass-border)',
                                                    fontSize: '0.76rem',
                                                    color: 'var(--text-primary)',
                                                    whiteSpace: 'nowrap',
                                                    maxWidth: isMobile ? '200px' : '240px',
                                                    overflow: 'hidden',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                <FaCheckSquare
                                                    size={11}
                                                    color="var(--accent-warning)"
                                                    style={{ flexShrink: 0 }}
                                                />
                                                <strong style={{ flexShrink: 0 }}>
                                                    {t('agenda.summaryOpenTasks', 'Açık Görevler')}:
                                                </strong>
                                                <span
                                                    style={{
                                                        color: 'var(--text-secondary)',
                                                        overflow: 'hidden',
                                                        textOverflow: 'ellipsis',
                                                    }}
                                                >
                                                    {openTaskEntries[0]
                                                        ? openTaskEntries[0].content
                                                        : t('agenda.summaryNoOpenTasks', 'Açık görev yok')}
                                                </span>
                                                <span
                                                    style={{
                                                        padding: '1px 6px',
                                                        borderRadius: '999px',
                                                        background: 'rgba(245, 158, 11, 0.16)',
                                                        color: 'var(--accent-warning)',
                                                        fontWeight: 700,
                                                        fontSize: '0.7rem',
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    {openTaskEntries.length}
                                                </span>
                                            </button>
                                        </>
                                    )}
                                </>
                            )}
                        </div>

                        {/* Collapsible Due & Overdue Reminders Trigger Button */}
                        {dueReminders.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setShowRemindersDrawer((prev) => !prev)}
                                aria-expanded={showRemindersDrawer}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '5px 10px',
                                    borderRadius: '8px',
                                    border: '1px solid var(--accent-warning)',
                                    background: showRemindersDrawer
                                        ? 'rgba(245, 158, 11, 0.22)'
                                        : 'rgba(245, 158, 11, 0.14)',
                                    color: 'var(--accent-warning)',
                                    fontSize: '0.76rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    flexShrink: 0,
                                }}
                            >
                                <FaBell size={11} />
                                <span>
                                    {t('agenda.dueRemindersTitle', 'Bugün & Geciken Hatırlatmalar')} (
                                    {dueReminders.length})
                                </span>
                                {showRemindersDrawer ? <FaChevronUp size={9} /> : <FaChevronDown size={9} />}
                            </button>
                        )}
                    </div>

                    {/* Collapsible Due & Overdue Reminders Drawer */}
                    {dueReminders.length > 0 && showRemindersDrawer && (
                        <div
                            role="region"
                            aria-label={t('agenda.dueRemindersTitle', 'Bugün & Geciken Hatırlatmalar')}
                            style={{
                                padding: '10px 14px',
                                borderRadius: '12px',
                                background: 'var(--bg-card)',
                                border: '1px solid var(--accent-warning)',
                                boxShadow: 'var(--glass-shadow)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '6px',
                                maxHeight: '190px',
                                overflowY: 'auto',
                            }}
                        >
                            {dueReminders.map((rem) => {
                                const remTime = new Date(rem.reminderAt);
                                const isOverdue = remTime.getTime() <= Date.now();
                                const canModifyRem =
                                    canWrite &&
                                    (isOwner || Number(rem.createdBy?.id || rem.createdByUserId) === Number(user?.id));
                                return (
                                    <div
                                        key={rem.id}
                                        style={{
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            flexWrap: 'wrap',
                                            gap: '8px',
                                            padding: '7px 10px',
                                            borderRadius: '9px',
                                            border: isOverdue
                                                ? '1px solid var(--accent-error)'
                                                : '1px solid var(--glass-border)',
                                            background: isOverdue
                                                ? 'var(--accent-error-transparent)'
                                                : 'var(--glass-bg)',
                                            fontSize: '0.81rem',
                                        }}
                                    >
                                        <div
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '8px',
                                                flexWrap: 'wrap',
                                            }}
                                        >
                                            <span
                                                style={{
                                                    padding: '2px 7px',
                                                    borderRadius: '6px',
                                                    fontWeight: 700,
                                                    fontSize: '0.72rem',
                                                    background: isOverdue
                                                        ? 'var(--accent-error)'
                                                        : 'rgba(245, 158, 11, 0.2)',
                                                    color: isOverdue ? '#ffffff' : 'var(--accent-warning)',
                                                }}
                                            >
                                                {isOverdue
                                                    ? t('agenda.reminderOverdueBadge', 'Gecikti')
                                                    : t('agenda.reminderTodayBadge', 'Bugün')}{' '}
                                                •{' '}
                                                {remTime.toLocaleTimeString(
                                                    (i18n.language || 'tr').startsWith('tr') ? 'tr-TR' : 'en-US',
                                                    {
                                                        hour: '2-digit',
                                                        minute: '2-digit',
                                                    },
                                                )}
                                            </span>

                                            <button
                                                type="button"
                                                onClick={() => setSelectedDate(rem.date)}
                                                style={{
                                                    border: 'none',
                                                    background: 'transparent',
                                                    color: 'var(--accent-primary)',
                                                    fontWeight: 700,
                                                    cursor: 'pointer',
                                                    padding: 0,
                                                    fontSize: '0.79rem',
                                                }}
                                            >
                                                [{rem.date}]
                                            </button>

                                            <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                                                {rem.content}
                                            </span>
                                        </div>

                                        {canWrite && (
                                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                                {canModifyRem && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSnoozeReminder10Min(rem.id)}
                                                            title={t('agenda.snooze10MinBtn', '+10 dk Ertele')}
                                                            style={{
                                                                padding: '4px 8px',
                                                                borderRadius: '6px',
                                                                border: '1px solid var(--glass-border)',
                                                                background: 'var(--bg-card)',
                                                                color: 'var(--text-primary)',
                                                                fontSize: '0.73rem',
                                                                fontWeight: 600,
                                                                cursor: 'pointer',
                                                            }}
                                                        >
                                                            ⏰{' '}
                                                            {isMobile
                                                                ? t('agenda.snooze10MinBtnShort', '+10 dk')
                                                                : t('agenda.snooze10MinBtn', '+10 dk Ertele')}
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={() => handlePostponeReminderTomorrow(rem.id)}
                                                            title={t('agenda.postponeTomorrowBtn', 'Yarın 09:00')}
                                                            style={{
                                                                padding: '4px 8px',
                                                                borderRadius: '6px',
                                                                border: '1px solid var(--glass-border)',
                                                                background: 'var(--bg-card)',
                                                                color: 'var(--text-primary)',
                                                                fontSize: '0.73rem',
                                                                fontWeight: 600,
                                                                cursor: 'pointer',
                                                            }}
                                                        >
                                                            📅{' '}
                                                            {isMobile
                                                                ? t('agenda.postponeTomorrowBtnShort', 'Yarın 09:00')
                                                                : t('agenda.postponeTomorrowBtn', 'Yarın 09:00')}
                                                        </button>
                                                    </>
                                                )}

                                                <button
                                                    type="button"
                                                    onClick={() => handleUpdateEntry(rem.id, { status: 'done' })}
                                                    aria-label={t('agenda.completeReminderBtn', 'Tamamla')}
                                                    title={t('agenda.completeReminderBtn', 'Tamamla')}
                                                    style={{
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        gap: '4px',
                                                        padding: isMobile ? '6px 9px' : '4px 9px',
                                                        borderRadius: '6px',
                                                        border: 'none',
                                                        background: 'var(--accent-success)',
                                                        color: '#ffffff',
                                                        fontSize: '0.73rem',
                                                        fontWeight: 700,
                                                        cursor: 'pointer',
                                                    }}
                                                >
                                                    <FaCheck size={11} />
                                                    {!isMobile && (
                                                        <span>{t('agenda.completeReminderBtn', 'Tamamla')}</span>
                                                    )}
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Single-Line Keyboard-First & Mobile 1-Tap Entry Bar */}
            <QuickEntryBar
                contacts={contacts}
                tags={tags}
                isOwner={isOwner}
                canWrite={canWrite}
                ownerId={effectiveOwnerId}
                selectedDate={selectedDate}
                isMobile={isMobile}
                prefillRequest={prefillRequest}
                onCreateEntry={handleCreateEntry}
                inputRef={quickInputRef}
            />

            {/* Two-Page Physical Desk Agenda Spread (Segmented Tabs on Mobile) */}
            <DailyPageSpread
                selectedDate={selectedDate}
                page={activePage}
                entries={activeEntries}
                isLoading={isDayLoading}
                isMobile={isMobile}
                notepadFocusRequest={notepadFocusRequest}
                versionConflict={versionConflict}
                onResolveVersionConflict={() => {
                    setVersionConflict(null);
                    fetchDailyPage();
                }}
                access={
                    activeAccess || {
                        isOwner,
                        permission: canWrite ? 'write' : 'read',
                        ownerId: effectiveOwnerId,
                        actorUserId: user?.id,
                    }
                }
                onUpdateEntry={handleUpdateEntry}
                onProposeEntry={canWrite ? handleProposeEntry : undefined}
                onDeleteEntry={handleDeleteEntry}
                onMigrateUnfinished={handleMigrateUnfinished}
                onSavePageNotes={handleSavePageNotes}
                onOpenContactHistory={handleOpenContactHistory}
                onRecordCallOutcome={handleRecordCallOutcome}
                onExportEntryIcs={handleExportEntryIcs}
            />

            {/* Contact Agenda History Drawer ("Fihrist Kişi Geçmişi") */}
            {contactDrawer && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={contactDrawer.displayName}
                    style={{
                        position: 'fixed',
                        top: 0,
                        right: 0,
                        bottom: 0,
                        width: 'min(420px, 92vw)',
                        zIndex: 1200,
                        background: 'var(--bg-card)',
                        borderLeft: '1px solid var(--glass-border)',
                        boxShadow: 'var(--glass-shadow-hover)',
                        padding: '20px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '14px',
                        overflowY: 'auto',
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--accent-success)', fontWeight: 700 }}>
                                {t('agenda.contactDrawerSubtitle', 'Fihrist & Ajanda Geçmişi')}
                            </div>
                            <h3 style={{ margin: '2px 0 0' }}>@{contactDrawer.displayName}</h3>
                        </div>
                        <button
                            type="button"
                            onClick={() => setContactDrawer(null)}
                            style={{
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--text-secondary)',
                                cursor: 'pointer',
                            }}
                        >
                            <FaTimes size={16} />
                        </button>
                    </div>

                    {contactDrawer.card && (
                        <div
                            style={{
                                padding: '12px',
                                borderRadius: '10px',
                                background: 'var(--glass-bg)',
                                border: '1px solid var(--glass-border)',
                                fontSize: '0.83rem',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '4px',
                            }}
                        >
                            {contactDrawer.card.company && (
                                <div>
                                    🏢 <strong>{contactDrawer.card.company}</strong> ({contactDrawer.card.title || '-'})
                                </div>
                            )}
                            {contactDrawer.card.phone && (
                                <div>
                                    📞{' '}
                                    <a
                                        href={`tel:${contactDrawer.card.phone}`}
                                        style={{ color: 'var(--accent-primary)', fontWeight: 700 }}
                                    >
                                        {contactDrawer.card.phone}
                                    </a>
                                </div>
                            )}
                            {contactDrawer.card.email && (
                                <div>
                                    ✉️{' '}
                                    <a
                                        href={`mailto:${contactDrawer.card.email}`}
                                        style={{ color: 'var(--accent-primary)', fontWeight: 700 }}
                                    >
                                        {contactDrawer.card.email}
                                    </a>
                                </div>
                            )}
                            {contactDrawer.cardId && (
                                <div style={{ marginTop: '6px' }}>
                                    <a
                                        href={`/contacts?cardId=${encodeURIComponent(contactDrawer.cardId)}`}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '6px',
                                            padding: '5px 10px',
                                            borderRadius: '8px',
                                            border: '1px solid var(--accent-primary)',
                                            background: 'var(--accent-primary-transparent)',
                                            color: 'var(--accent-primary)',
                                            fontWeight: 700,
                                            fontSize: '0.78rem',
                                            textDecoration: 'none',
                                        }}
                                    >
                                        👤 {t('agenda.openInDirectoryBtn', 'Fihristte Kartı Aç →')}
                                    </a>
                                </div>
                            )}
                        </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <strong style={{ fontSize: '0.84rem' }}>
                            {t('agenda.contactMentionedDays', 'Bu Kişinin Geçtiği Ajanda Yaprakları')} (
                            {contactDrawer.entries.length})
                        </strong>
                        {contactDrawer.entries.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                    setSelectedDate(item.date);
                                    setContactDrawer(null);
                                }}
                                style={{
                                    textAlign: 'left',
                                    padding: '10px 12px',
                                    borderRadius: '10px',
                                    border: '1px solid var(--glass-border)',
                                    background: 'var(--glass-bg)',
                                    color: 'var(--text-primary)',
                                    cursor: 'pointer',
                                }}
                            >
                                <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--accent-primary)' }}>
                                    {item.date} {item.timeSlot ? `• ${item.timeSlot}` : ''}
                                </div>
                                <div style={{ fontSize: '0.86rem', marginTop: '3px' }}>{item.content}</div>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Mobile Thumb-Zone Sticky Quick Note Button */}
            {isMobile && canWrite && !contactDrawer && (
                <button
                    type="button"
                    onClick={() => {
                        if (quickInputRef.current) {
                            quickInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            quickInputRef.current.focus();
                        }
                    }}
                    aria-label={t('agenda.mobileQuickNoteFab', 'Hızlı Ajanda Notu Ekle')}
                    style={{
                        position: 'fixed',
                        bottom: '76px',
                        right: '16px',
                        zIndex: 900,
                        minHeight: '48px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '7px',
                        padding: '10px 16px',
                        borderRadius: '999px',
                        border: 'none',
                        background: 'var(--accent-primary)',
                        color: '#ffffff',
                        fontWeight: 800,
                        fontSize: '0.84rem',
                        boxShadow: 'var(--glass-shadow-hover)',
                        cursor: 'pointer',
                    }}
                >
                    <FaPlus size={13} />
                    <span>{t('agenda.mobileQuickNoteFabLabel', 'Hızlı Not')}</span>
                </button>
            )}

            {/* Modals */}
            <DelegationModal
                isOpen={showDelegationModal}
                onClose={() => setShowDelegationModal(false)}
                delegationsData={delegationsData}
                onCreateDelegation={handleCreateDelegation}
                onRevokeDelegation={handleRevokeDelegation}
                onSelectDate={(dStr) => setSelectedDate(dStr)}
            />

            <AgendaShareModal
                isOpen={showShareModal}
                onClose={() => setShowShareModal(false)}
                selectedDate={selectedDate}
                shares={shares}
                colleagues={delegationsData.colleagues || []}
                currentDayEntries={activeEntries}
                currentPage={activePage}
                onCreateShare={handleCreateShare}
                onRevokeShare={handleRevokeShare}
            />

            <AgendaPrintModal
                isOpen={showPrintModal}
                onClose={() => setShowPrintModal(false)}
                selectedDate={selectedDate}
                isOwner={isOwner}
                ownerId={effectiveOwnerId}
                currentUserId={user?.id}
                onError={(msg) => showNotification(msg, 'error')}
            />

            <AgendaShortcutsModal isOpen={showShortcutsModal} onClose={() => setShowShortcutsModal(false)} />

            {isOwner && <AgendaAuditLogModal isOpen={showAuditModal} onClose={() => setShowAuditModal(false)} />}

            <DecisionInboxModal
                isOpen={showDecisionModal}
                onClose={() => setShowDecisionModal(false)}
                activeOwnerId={activeOwnerId}
                isOwner={isOwner}
                showNotification={showNotification}
                onDecisionApplied={() => {
                    fetchDailyPage();
                    fetchYearOverview();
                    fetchPendingDecisionsCount();
                }}
            />

            <CalendarIntegrationModal
                isOpen={showCalendarModal}
                onClose={() => setShowCalendarModal(false)}
                selectedDate={selectedDate}
                activeOwnerId={activeOwnerId}
                isOwner={isOwner}
                showNotification={showNotification}
            />

            <BriefingModal
                isOpen={showBriefingModal}
                onClose={() => setShowBriefingModal(false)}
                selectedDate={selectedDate}
                activeOwnerId={activeOwnerId}
                isOwner={isOwner}
                canWrite={canWrite}
                onSelectDate={(dStr) => setSelectedDate(dStr)}
                showNotification={showNotification}
                onMutated={() => {
                    fetchDailyPage();
                    fetchYearOverview();
                    fetchPendingDecisionsCount();
                }}
            />
        </div>
    );
};

export default AgendaWorkspace;
