const { Op } = require('sequelize');
const { BusinessCard, AgendaEntry, User } = require('../models');
const { sendReminderEmail } = require('./mailer');
const { withJobLock, createBackgroundJob } = require('./backgroundJob');
const { eligibleReminder, claimReminder, finishReminder } = require('./reminderDelivery');

const BATCH_SIZE = 100;
const cardReminder = {
    kind: 'card',
    model: BusinessCard,
    dateField: 'reminderDate',
    eligible: eligibleReminder('card', { id: '"BusinessCard"."id"', reminderAt: '"BusinessCard"."reminderDate"' }),
};
const agendaReminder = {
    kind: 'agenda',
    model: AgendaEntry,
    dateField: 'reminderAt',
    eligible: eligibleReminder('agenda', { id: '"AgendaEntry"."id"', reminderAt: '"AgendaEntry"."reminderAt"' }),
};
const ownerWithEmail = {
    model: User,
    as: 'owner',
    attributes: ['id', 'email', 'displayName'],
    where: { email: { [Op.ne]: null } },
    required: true,
};

async function deliverReminder(job, candidate, filters) {
    const reminderAt = candidate[job.dateField];
    const claim = await claimReminder(job.kind, candidate.id, reminderAt);
    if (!claim) return;

    const record = await job.model.findOne({
        where: { ...filters, id: candidate.id, [job.dateField]: reminderAt },
        include: [ownerWithEmail],
    });
    let sent = false;
    if (record?.owner?.email) {
        try {
            const messageId = `<reminder-${job.kind}-${record.id}-${reminderAt.getTime()}@bizcarder.invalid>`;
            const message = job.kind === 'agenda' ? agendaMail(record) : record;
            sent = (await sendReminderEmail(record.owner, message, messageId)) !== null;
        } catch (error) {
            console.error('[REMINDERS] Email delivery failed:', error.message);
        }
    }
    await finishReminder(claim, sent);
}

function agendaMail(entry) {
    return {
        id: entry.id,
        firstName: 'Ajanda',
        lastName: entry.isPrivate ? '' : entry.date,
        company: entry.isPrivate ? '' : entry.timeSlot || '',
        notes: entry.isPrivate
            ? '🔒 Özel ajanda hatırlatması (içeriği görüntülemek için ajandanızı açın).'
            : entry.content,
    };
}

async function processBatch(job, filters, lockId) {
    const candidates = await withJobLock(lockId, (transaction) =>
        job.model.findAll({
            attributes: ['id', job.dateField],
            where: { ...filters, [Op.and]: job.eligible },
            include: [ownerWithEmail],
            order: [
                [job.dateField, 'ASC'],
                ['id', 'ASC'],
            ],
            limit: BATCH_SIZE,
            transaction,
        }),
    );
    for (const candidate of candidates || []) {
        await deliverReminder(job, candidate, filters);
    }
    return candidates?.length === BATCH_SIZE;
}

async function sendCardReminders() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const filters = { reminderDate: { [Op.gte]: today, [Op.lt]: tomorrow }, deletedAt: null };

    let hasMore;
    do {
        hasMore = await processBatch(cardReminder, filters, 294714);
    } while (hasMore);
}

async function sendAgendaReminders() {
    const now = new Date();
    const lookback = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    await processBatch(
        agendaReminder,
        { reminderAt: { [Op.gte]: lookback, [Op.lte]: now }, reminderSent: false, status: 'open', deletedAt: null },
        294715,
    );
}

const cards = createBackgroundJob({
    name: 'CARD REMINDERS',
    work: sendCardReminders,
    interval: 60_000,
    shouldRun: (now) => now.getHours() === 8,
});
const agenda = createBackgroundJob({ name: 'AGENDA REMINDERS', work: sendAgendaReminders, interval: 60_000 });

function startReminderNotifier() {
    cards.start();
    agenda.start();
}

function stopReminderNotifier() {
    cards.stop();
    agenda.stop();
}

module.exports = {
    startReminderNotifier,
    stopReminderNotifier,
    checkAndSendReminders: cards.run,
    checkAndSendAgendaReminders: agenda.run,
};
