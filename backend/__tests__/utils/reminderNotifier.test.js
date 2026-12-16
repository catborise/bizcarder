jest.mock('../../utils/mailer', () => ({
    sendReminderEmail: jest.fn().mockResolvedValue(),
}));

const sequelize = require('../../config/database');
const { sendReminderEmail } = require('../../utils/mailer');
const { AgendaEntry, ReminderDelivery } = require('../../models');
const { claimReminder, finishReminder } = require('../../utils/reminderDelivery');
const {
    checkAndSendReminders,
    checkAndSendAgendaReminders,
    startReminderNotifier,
    stopReminderNotifier,
} = require('../../utils/reminderNotifier');
const { createTestUser, createTestCard } = require('../helpers');

const P = 'remnot';

describe('Reminder Notifier Utility', () => {
    let ownerWithEmail;

    beforeAll(async () => {
        ownerWithEmail = await createTestUser({
            username: `${P}_owner`,
            email: `${P}_owner@test.com`,
            displayName: 'Reminder Owner',
        });
    });

    beforeEach(() => {
        sendReminderEmail.mockClear();
    });

    afterEach(() => {
        stopReminderNotifier();
        jest.restoreAllMocks();
    });

    test('skips querying and emailing when advisory lock is not acquired', async () => {
        jest.spyOn(Date.prototype, 'toISOString').mockReturnValue('2099-01-01T08:00:00.000Z');

        const origQuery = sequelize.query.bind(sequelize);
        jest.spyOn(sequelize, 'query').mockImplementation((sql, opts) => {
            if (typeof sql === 'string' && sql.includes('pg_try_advisory_xact_lock')) {
                return Promise.resolve([{ acquired: false }]);
            }
            return origQuery(sql, opts);
        });

        await checkAndSendReminders();

        expect(sendReminderEmail).not.toHaveBeenCalled();
    });

    test('sends emails only for active cards due today with owner email and skips duplicate run on same day', async () => {
        const todayMidday = new Date();
        todayMidday.setHours(12, 0, 0, 0);

        const tomorrow = new Date(todayMidday);
        tomorrow.setDate(tomorrow.getDate() + 1);

        const yesterday = new Date(todayMidday);
        yesterday.setDate(yesterday.getDate() - 1);

        const dueCard = await createTestCard(ownerWithEmail.id, {
            firstName: `${P}_DueToday`,
            reminderDate: todayMidday,
            deletedAt: null,
        });
        await createTestCard(ownerWithEmail.id, {
            firstName: `${P}_DueTomorrow`,
            reminderDate: tomorrow,
            deletedAt: null,
        });
        await createTestCard(ownerWithEmail.id, {
            firstName: `${P}_DueYesterday`,
            reminderDate: yesterday,
            deletedAt: null,
        });
        await createTestCard(ownerWithEmail.id, {
            firstName: `${P}_DeletedToday`,
            reminderDate: todayMidday,
            deletedAt: new Date(),
        });
        await createTestCard(null, {
            firstName: `${P}_NoOwnerEmail`,
            reminderDate: todayMidday,
            deletedAt: null,
        });

        await checkAndSendReminders();

        const sentCardIds = sendReminderEmail.mock.calls.map(([, card]) => card.id);
        expect(sentCardIds).toContain(dueCard.id);
        expect(sentCardIds.filter((id) => id === dueCard.id)).toHaveLength(1);
        expect(sendReminderEmail.mock.calls.every(([owner]) => Boolean(owner?.email))).toBe(true);

        const countAfterFirstRun = sendReminderEmail.mock.calls.length;

        // The persisted delivery prevents another email for the same reminder.
        await checkAndSendReminders();
        expect(sendReminderEmail).toHaveBeenCalledTimes(countAfterFirstRun);
    });

    test('only one concurrent claimant owns a reminder and a stale claimant cannot mark it sent', async () => {
        const reminderAt = new Date();
        const results = await Promise.all(Array.from({ length: 2 }, () => claimReminder('card', 900000, reminderAt)));
        const claims = results.filter(Boolean);
        expect(claims).toHaveLength(1);

        await ReminderDelivery.update(
            { retryAt: new Date('2000-01-01') },
            { where: { recordId: 900000, kind: 'card' } },
        );
        const replacement = await claimReminder('card', 900000, reminderAt);
        expect(replacement.claimId).not.toBe(claims[0].claimId);
        await finishReminder(claims[0], true);
        const delivery = await ReminderDelivery.findOne({ where: { claimId: replacement.claimId } });
        expect(delivery.sent).toBe(false);
        await finishReminder(replacement, true);
        expect(await claimReminder('card', 900000, reminderAt)).toBeNull();
    });

    test('retries a failed agenda delivery after the persisted cooldown without including private content', async () => {
        const entry = await AgendaEntry.create({
            ownerId: ownerWithEmail.id,
            date: '2030-01-01',
            content: 'private reminder text',
            isPrivate: true,
            reminderAt: new Date(Date.now() - 1000),
        });
        sendReminderEmail.mockResolvedValueOnce(null);
        await checkAndSendAgendaReminders();
        expect((await entry.reload()).reminderSent).toBe(false);

        const relevantCalls = () => sendReminderEmail.mock.calls.filter(([, message]) => message.id === entry.id);
        expect(relevantCalls()).toHaveLength(1);
        await checkAndSendAgendaReminders();
        expect(relevantCalls()).toHaveLength(1);

        await ReminderDelivery.update(
            { retryAt: new Date('2000-01-01') },
            { where: { recordId: entry.id, kind: 'agenda' } },
        );
        await checkAndSendAgendaReminders();
        expect((await entry.reload()).reminderSent).toBe(true);
        expect(relevantCalls()).toHaveLength(2);
        expect(relevantCalls()[1][1].notes).not.toContain(entry.content);
    });

    test('startReminderNotifier and stopReminderNotifier manage interval safely', () => {
        startReminderNotifier();
        expect(() => stopReminderNotifier()).not.toThrow();
        expect(() => stopReminderNotifier()).not.toThrow();
    });
});
