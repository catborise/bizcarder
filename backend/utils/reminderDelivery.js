const { randomUUID } = require('node:crypto');
const { Op, QueryTypes, literal } = require('sequelize');
const { AgendaEntry, ReminderDelivery, sequelize } = require('../models');

const expiry = literal("statement_timestamp() - interval '8 days'");

function eligibleReminder(kind, dateColumn) {
    return literal(`NOT EXISTS (
        SELECT 1 FROM "ReminderDeliveries" AS delivery
        WHERE delivery."kind" = '${kind}' AND delivery."recordId" = ${dateColumn.id}
          AND delivery."reminderAt" = ${dateColumn.reminderAt}
          AND (delivery."sent" OR delivery."retryAt" > statement_timestamp())
    )`);
}

async function claimReminder(kind, recordId, reminderAt) {
    const claimId = randomUUID();
    const [claim] = await sequelize.query(
        `INSERT INTO "ReminderDeliveries" ("kind", "recordId", "reminderAt", "claimId", "retryAt")
         VALUES ($kind, $recordId, $reminderAt, $claimId, clock_timestamp() + interval '15 minutes')
         ON CONFLICT ("kind", "recordId", "reminderAt") DO UPDATE
         SET "claimId" = EXCLUDED."claimId", "retryAt" = EXCLUDED."retryAt"
         WHERE NOT "ReminderDeliveries"."sent" AND "ReminderDeliveries"."retryAt" <= clock_timestamp()
         RETURNING "claimId"`,
        { bind: { kind, recordId, reminderAt, claimId }, type: QueryTypes.SELECT },
    );
    return claim ? { kind, recordId, reminderAt, claimId } : null;
}

async function finishReminder(claim, sent) {
    await sequelize.transaction(async (transaction) => {
        const [updated] = await ReminderDelivery.update(
            { sent, retryAt: literal("clock_timestamp() + interval '10 minutes'") },
            { where: claim, transaction },
        );
        if (updated && sent && claim.kind === 'agenda') {
            await AgendaEntry.update(
                { reminderSent: true },
                { where: { id: claim.recordId, reminderAt: claim.reminderAt }, transaction },
            );
        }
    });
}

function deleteOldReminderDeliveries(transaction) {
    return ReminderDelivery.destroy({ where: { reminderAt: { [Op.lt]: expiry } }, transaction });
}

module.exports = { eligibleReminder, claimReminder, finishReminder, deleteOldReminderDeliveries };
