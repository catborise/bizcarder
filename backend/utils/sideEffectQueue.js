const { randomUUID } = require('node:crypto');
const { Op, QueryTypes, fn, literal } = require('sequelize');
const { sequelize, SideEffectJob, BusinessCard, User } = require('../models');
const { removeUpload } = require('./fileSecurity');
const { sendWelcomeEmail, sendApprovalEmail } = require('./mailer');
const { createBackgroundJob } = require('./backgroundJob');

const imageFields = ['frontImageUrl', 'backImageUrl', 'logoUrl'];

function queueAccountEmail(kind, userId, transaction) {
    return SideEffectJob.create({ kind, payload: { userId } }, { transaction });
}

function queueCardImageRemoval(cards, transaction) {
    return queueUploadRemoval(
        cards.flatMap((card) => imageFields.map((field) => card[field])),
        transaction,
    );
}

function queueUploadRemoval(paths, transaction) {
    const urls = new Set(paths.filter(Boolean));
    if (urls.size === 0) return [];
    return SideEffectJob.bulkCreate(
        [...urls].map((url) => ({ kind: 'delete_card_image', payload: { url } })),
        { transaction },
    );
}

async function claimJob(id) {
    const claimId = randomUUID();
    const [claimed] = await sequelize.query(
        `UPDATE "SideEffectJobs"
         SET "claimId" = $claimId, "availableAt" = clock_timestamp() + interval '15 minutes'
         WHERE id = $id AND "availableAt" <= clock_timestamp()
         RETURNING id, kind, payload`,
        { bind: { id, claimId }, type: QueryTypes.SELECT },
    );
    return claimed ? { ...claimed, claimId } : null;
}

async function performJob(job) {
    if (job.kind === 'delete_card_image') {
        const { url } = job.payload;
        const reference = await BusinessCard.findOne({
            attributes: ['id'],
            where: { [Op.or]: imageFields.map((field) => ({ [field]: url })) },
        });
        if (!reference) await removeUpload(url);
        return;
    }

    if (job.kind !== 'account_approval' && job.kind !== 'account_welcome') {
        throw new Error('Unsupported side effect');
    }
    const user = await User.findByPk(job.payload.userId, {
        attributes: ['email', 'displayName', 'username', 'isApproved'],
    });
    if (!user?.email || (job.kind === 'account_approval' && !user.isApproved)) return;
    const messageId = `<account-${job.id}@bizcarder.invalid>`;
    const send = job.kind === 'account_approval' ? sendApprovalEmail : sendWelcomeEmail;
    if ((await send(user, messageId)) === null) throw new Error('Email was not accepted');
}

async function processJob(id) {
    const job = await claimJob(id);
    if (!job) return;
    const where = { id, claimId: job.claimId };
    try {
        await performJob(job);
    } catch {
        console.error('[SIDE EFFECT] Will retry', { id, kind: job.kind });
        await SideEffectJob.update(
            { claimId: null, availableAt: literal("clock_timestamp() + interval '10 minutes'") },
            { where },
        );
        return;
    }
    await SideEffectJob.destroy({ where });
}

async function processQueuedEffects(jobs) {
    for (const { id } of jobs) {
        try {
            await processJob(id);
        } catch {
            // The database claim expires so another worker can retry.
            console.error('[SIDE EFFECT] Could not update job', { id });
        }
    }
}

async function runDueEffects() {
    const jobs = await SideEffectJob.findAll({
        attributes: ['id'],
        where: { availableAt: { [Op.lte]: fn('statement_timestamp') } },
        order: [
            ['availableAt', 'ASC'],
            ['id', 'ASC'],
        ],
        limit: 25,
    });
    await processQueuedEffects(jobs);
}

const worker = createBackgroundJob({
    name: 'SIDE EFFECT JOBS',
    work: runDueEffects,
    interval: 60_000,
    initialDelay: 1_000,
});

module.exports = {
    queueAccountEmail,
    queueCardImageRemoval,
    queueUploadRemoval,
    processQueuedEffects,
    runDueEffects,
    startSideEffectWorker: worker.start,
    stopSideEffectWorker: worker.stop,
};
