const { addDays, getTodayLocalStr, isReversedTimeRange, isValidDateString, isValidTime } = require('./dateTime');

const ENTRY_STATUSES = ['open', 'done', 'migrated', 'cancelled'];
const CALL_OUTCOMES = ['reached', 'no_answer', 'callback_tomorrow'];
const CALL_OUTCOME_TAG_REGEX = /\s*\[CALL_OUTCOME:(reached|no_answer|callback_tomorrow)\]$/;
const DECISION_ACTIONS = ['approve', 'reschedule', 'reject'];

function readCallOutcome(content) {
    return content.match(CALL_OUTCOME_TAG_REGEX)?.[1];
}

function stripCallOutcome(content) {
    return content.replace(CALL_OUTCOME_TAG_REGEX, '');
}

function isCallOutcome(outcome) {
    return CALL_OUTCOMES.includes(outcome);
}

function getEntryStatusChanges(entry, status) {
    if (!ENTRY_STATUSES.includes(status)) return null;
    if (status === 'open' && typeof entry.content === 'string') {
        return { status, content: stripCallOutcome(entry.content) };
    }
    return { status };
}

function getCallOutcomeChanges(entry, outcome, today = getTodayLocalStr()) {
    if (entry.entryType !== 'call') return { errorCode: 'CALL_OUTCOME_ONLY_FOR_CALL_ENTRIES' };
    if (entry.status !== 'open') return { errorCode: 'AGENDA_CALL_ALREADY_RESOLVED' };

    const cleanContent = stripCallOutcome(String(entry.content || ''));
    const changes = { status: 'done', content: `${cleanContent} [CALL_OUTCOME:${outcome}]` };
    const followUpDate = outcome === 'callback_tomorrow' ? addDays(entry.date > today ? entry.date : today, 1) : null;
    if (followUpDate) changes.migratedToDate = followUpDate;
    return { changes, cleanContent, followUpDate };
}

function getRolloverSourceChanges(targetDate) {
    return { status: targetDate ? 'migrated' : 'open', migratedToDate: targetDate };
}

function getReusedCloneChanges(clone, source, isOwner, actorUserId) {
    const changes = { isPrivate: Boolean(clone.isPrivate || source.isPrivate) };
    const restored = clone.deletedAt !== null && isOwner;
    if (restored) Object.assign(changes, { deletedAt: null, status: 'open', updatedByUserId: actorUserId });
    return { changes, restored };
}

const emptyProposal = { proposedDate: null, proposedTimeSlot: null, proposedEndTime: null };
const pendingApproval = { approvalStatus: 'pending_approval', approvedByUserId: null, approvedAt: null };

function getRolloverApprovalChanges(entry, clearTime) {
    const carryPending = entry.approvalStatus === 'pending_approval';
    const target = {
        ...emptyProposal,
        approvalStatus: carryPending ? 'pending_approval' : 'none',
        approvalNote: carryPending ? entry.approvalNote : null,
    };
    if (carryPending && !clearTime) {
        target.proposedDate = entry.proposedDate;
        target.proposedTimeSlot = entry.proposedTimeSlot;
        target.proposedEndTime = entry.proposedEndTime;
    }
    const source = carryPending ? { ...emptyProposal, approvalStatus: 'none' } : null;
    return { target, source };
}

function getScheduleApprovalChanges(entry, previous, isOwner) {
    const changed =
        entry.date !== previous.date || entry.timeSlot !== previous.timeSlot || entry.endTime !== previous.endTime;
    return !isOwner && entry.approvalStatus === 'approved' && changed ? pendingApproval : null;
}

function validateProposalSchedule({ proposedDate, proposedTimeSlot, proposedEndTime }) {
    const specified = (value) => value !== undefined && value !== null && value !== '';
    if (specified(proposedDate) && !isValidDateString(proposedDate)) return 'INVALID_AGENDA_DATE';
    if ([proposedTimeSlot, proposedEndTime].some((value) => specified(value) && !isValidTime(value))) {
        return 'INVALID_TIME_SLOT';
    }
    return null;
}

function formatApprovalNote(note, previous) {
    return note !== undefined && note !== null ? String(note).trim().slice(0, 500) || null : previous;
}

function getProposalChanges(entry, proposal) {
    const { proposedDate, proposedTimeSlot, proposedEndTime, approvalNote } = proposal;
    return {
        ...pendingApproval,
        proposedDate: proposedDate || null,
        proposedTimeSlot: proposedTimeSlot || null,
        proposedEndTime: proposedEndTime || null,
        approvalNote: formatApprovalNote(approvalNote, entry.approvalNote),
    };
}

function isDecisionAction(action) {
    return DECISION_ACTIONS.includes(action);
}

function getDecisionChanges(entry, action, proposal) {
    const { proposedDate, proposedTimeSlot, proposedEndTime, approvalNote } = proposal;
    const updates = { ...emptyProposal, approvalNote: formatApprovalNote(approvalNote, entry.approvalNote) };

    if (action === 'reject') return { ...updates, approvalStatus: 'rejected' };

    updates.approvalStatus = 'approved';
    if (action === 'approve') {
        const finalTime = entry.proposedTimeSlot || entry.timeSlot;
        let finalEnd = entry.proposedEndTime || entry.endTime;
        if (entry.proposedTimeSlot && !entry.proposedEndTime && isReversedTimeRange(finalTime, finalEnd))
            finalEnd = null;
        if (isReversedTimeRange(finalTime, finalEnd)) return null;

        if (entry.proposedDate) updates.date = entry.proposedDate;
        if (entry.proposedTimeSlot) {
            updates.timeSlot = entry.proposedTimeSlot;
            updates.entryType = 'schedule';
        }
        updates.endTime = finalEnd;
        return updates;
    }

    const nextTime =
        proposedTimeSlot !== undefined ? proposedTimeSlot || null : entry.proposedTimeSlot || entry.timeSlot;
    const nextEnd = proposedEndTime !== undefined ? proposedEndTime || null : entry.proposedEndTime || entry.endTime;
    if (isReversedTimeRange(nextTime, nextEnd)) return null;

    updates.date = proposedDate || entry.proposedDate || entry.date;
    updates.timeSlot = nextTime;
    updates.endTime = nextEnd;
    if (nextTime) updates.entryType = 'schedule';
    return updates;
}

module.exports = {
    formatApprovalNote,
    getCallOutcomeChanges,
    getDecisionChanges,
    getEntryStatusChanges,
    getProposalChanges,
    getReusedCloneChanges,
    getRolloverApprovalChanges,
    getRolloverSourceChanges,
    getScheduleApprovalChanges,
    isCallOutcome,
    isDecisionAction,
    readCallOutcome,
    stripCallOutcome,
    validateProposalSchedule,
};
