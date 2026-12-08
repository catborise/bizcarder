const {
    addDays,
    dateDistanceDays,
    formatUtcDateForIcs,
    getMondayOfWeek,
    isReversedTimeRange,
    isValidDateString,
    isValidTime,
    localDateTimeToUtcDate,
    minToTime,
    timeToMin,
} = require('../../agenda/dateTime');
const { parseInlineSyntax } = require('../../agenda/inlineSyntax');
const {
    getCallOutcomeChanges,
    getDecisionChanges,
    getEntryStatusChanges,
    getProposalChanges,
    getReusedCloneChanges,
    getRolloverApprovalChanges,
    getRolloverSourceChanges,
    getScheduleApprovalChanges,
    readCallOutcome,
    validateProposalSchedule,
} = require('../../agenda/entryState');

describe('agenda dates and times', () => {
    test('validates calendar days and computes UTC calendar boundaries', () => {
        expect(isValidDateString('2024-02-29')).toBe(true);
        expect(isValidDateString('2026-02-29')).toBe(false);
        expect(isValidDateString('2026-2-28')).toBe(false);
        expect(addDays('2030-12-31', 1)).toBe('2031-01-01');
        expect(getMondayOfWeek('2026-01-04')).toBe('2025-12-29');
        expect(dateDistanceDays('2026-03-07', '2026-03-09')).toBe(2);
    });

    test('validates clock times and clamps minute offsets to the daily clock', () => {
        expect(isValidTime('09:30')).toBe(true);
        expect(isValidTime('24:00')).toBe(false);
        expect(isValidTime('9:30')).toBe(false);
        expect(isReversedTimeRange('10:00', '09:59')).toBe(true);
        expect(isReversedTimeRange('10:00', '10:00')).toBe(false);
        expect(isReversedTimeRange(null, '09:59')).toBe(false);
        expect(timeToMin('09:30')).toBe(570);
        expect(minToTime(24 * 60)).toBe('23:59');
    });

    test('uses calendar timezone offsets, including daylight saving, for ICS timestamps', () => {
        expect(formatUtcDateForIcs(localDateTimeToUtcDate('2026-01-10', '00:10', 30, 'Europe/Istanbul'))).toBe(
            '20260109T214000Z',
        );
        expect(formatUtcDateForIcs(localDateTimeToUtcDate('2026-01-10', '10:00', 0, 'America/New_York'))).toBe(
            '20260110T150000Z',
        );
        expect(formatUtcDateForIcs(localDateTimeToUtcDate('2026-07-10', '10:00', 0, 'America/New_York'))).toBe(
            '20260710T140000Z',
        );
    });
});

describe('agenda quick entry', () => {
    test('keeps contact and tag tokens in the text, with the explicit prefix taking precedence over a leading time', () => {
        expect(parseInlineSyntax('9.15 [Arama] @Ayşe Yılmaz #İK !yarın 10.30', '2030-12-31')).toEqual({
            cleanContent: '@Ayşe Yılmaz #İK !yarın 10.30',
            timeSlot: '09:15',
            entryType: 'call',
            reminderAt: new Date(2031, 0, 1, 10, 30),
            inlineTagNames: ['İK'],
        });
    });

    test('parses a task, duplicate tags and the default reminder hour', () => {
        expect(parseInlineSyntax('[ ] Not #ekip #ekip !today', '2030-01-02')).toEqual({
            cleanContent: 'Not #ekip #ekip !today',
            timeSlot: null,
            entryType: 'task',
            reminderAt: new Date(2030, 0, 2, 9),
            inlineTagNames: ['ekip', 'ekip'],
        });
    });

    test('retains unrecognised clock and reminder text', () => {
        expect(parseInlineSyntax('24:00 Not #a !haftaya', '2030-01-02')).toEqual({
            cleanContent: '24:00 Not #a !haftaya',
            timeSlot: null,
            entryType: null,
            reminderAt: null,
            inlineTagNames: [],
        });
    });
});

describe('agenda entry state changes', () => {
    const call = { date: '2030-01-05', entryType: 'call', status: 'open', content: 'Ara [CALL_OUTCOME:no_answer]' };

    test('reopening clears the call outcome and an unknown status is rejected', () => {
        expect(getEntryStatusChanges(call, 'open')).toEqual({ status: 'open', content: 'Ara' });
        expect(getEntryStatusChanges(call, 'archived')).toBeNull();
        expect(readCallOutcome(call.content)).toBe('no_answer');
    });

    test('completing a call schedules a follow-up after the later of today and the entry date', () => {
        const result = getCallOutcomeChanges(call, 'callback_tomorrow', '2030-01-01');
        expect(result).toEqual({
            changes: { status: 'done', content: 'Ara [CALL_OUTCOME:callback_tomorrow]', migratedToDate: '2030-01-06' },
            cleanContent: 'Ara',
            followUpDate: '2030-01-06',
        });
        expect(getCallOutcomeChanges(call, 'callback_tomorrow', '2030-01-06').followUpDate).toBe('2030-01-07');
        expect(getCallOutcomeChanges({ ...call, status: 'done' }, 'reached').errorCode).toBe(
            'AGENDA_CALL_ALREADY_RESOLVED',
        );
        expect(getCallOutcomeChanges({ ...call, entryType: 'note' }, 'reached').errorCode).toBe(
            'CALL_OUTCOME_ONLY_FOR_CALL_ENTRIES',
        );
    });

    test('rollover and undo preserve target privacy and only owners can restore a deleted clone', () => {
        expect(getRolloverSourceChanges('2030-01-06')).toEqual({ status: 'migrated', migratedToDate: '2030-01-06' });
        expect(getRolloverSourceChanges(null)).toEqual({ status: 'open', migratedToDate: null });
        const clone = { isPrivate: true, deletedAt: new Date(0) };
        const source = { isPrivate: false };
        expect(getReusedCloneChanges(clone, source, false, 2)).toEqual({
            restored: false,
            changes: { isPrivate: true },
        });
        expect(getReusedCloneChanges(clone, source, true, 2)).toEqual({
            restored: true,
            changes: { isPrivate: true, deletedAt: null, status: 'open', updatedByUserId: 2 },
        });
    });
});

describe('agenda approval state changes', () => {
    const entry = {
        date: '2030-01-05',
        timeSlot: '09:00',
        endTime: '10:00',
        approvalStatus: 'pending_approval',
        approvalNote: 'Mevcut not',
        proposedDate: '2030-01-06',
        proposedTimeSlot: '11:00',
        proposedEndTime: null,
    };

    test('validates fields in order and retains the previous note for an omitted note', () => {
        expect(validateProposalSchedule({ proposedDate: '2030-02-30', proposedTimeSlot: '99:00' })).toBe(
            'INVALID_AGENDA_DATE',
        );
        expect(validateProposalSchedule({ proposedDate: '', proposedTimeSlot: '99:00' })).toBe('INVALID_TIME_SLOT');
        expect(validateProposalSchedule({ proposedDate: null, proposedEndTime: '' })).toBeNull();
        expect(getProposalChanges(entry, {})).toEqual({
            approvalStatus: 'pending_approval',
            approvalNote: 'Mevcut not',
            approvedAt: null,
            approvedByUserId: null,
            proposedDate: null,
            proposedTimeSlot: null,
            proposedEndTime: null,
        });
    });

    test('approve drops an incompatible inherited end time and reschedule honours explicit blanks', () => {
        expect(getDecisionChanges(entry, 'approve', {})).toMatchObject({
            approvalStatus: 'approved',
            date: '2030-01-06',
            timeSlot: '11:00',
            endTime: null,
            entryType: 'schedule',
        });
        expect(getDecisionChanges(entry, 'reschedule', { proposedTimeSlot: '12:00' })).toBeNull();
        expect(getDecisionChanges(entry, 'reschedule', { proposedTimeSlot: null, proposedEndTime: '' })).toMatchObject({
            approvalStatus: 'approved',
            timeSlot: null,
            endTime: null,
            proposedTimeSlot: null,
        });
        expect(getDecisionChanges(entry, 'reject', {})).toMatchObject({
            approvalStatus: 'rejected',
            proposedDate: null,
        });
    });

    test('rollover carries a pending proposal with the configured time clearing rule', () => {
        expect(getRolloverApprovalChanges(entry, false).target).toMatchObject({
            approvalStatus: 'pending_approval',
            proposedDate: '2030-01-06',
            proposedTimeSlot: '11:00',
        });
        expect(getRolloverApprovalChanges(entry, true)).toEqual({
            source: { approvalStatus: 'none', proposedDate: null, proposedTimeSlot: null, proposedEndTime: null },
            target: {
                approvalStatus: 'pending_approval',
                approvalNote: 'Mevcut not',
                proposedDate: null,
                proposedTimeSlot: null,
                proposedEndTime: null,
            },
        });
    });

    test('only a substitute changing an approved schedule resets approval', () => {
        const approved = { ...entry, approvalStatus: 'approved' };
        const rescheduled = { ...approved, date: '2030-01-07' };
        expect(getScheduleApprovalChanges(rescheduled, approved, false)).toEqual({
            approvalStatus: 'pending_approval',
            approvedAt: null,
            approvedByUserId: null,
        });
        expect(getScheduleApprovalChanges(rescheduled, approved, true)).toBeNull();
        expect(getScheduleApprovalChanges(approved, approved, false)).toBeNull();
    });
});
