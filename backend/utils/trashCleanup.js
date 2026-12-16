const { Op } = require('sequelize');
const { BusinessCard, SystemSetting, User } = require('../models');
const { queueCardImageRemoval, processQueuedEffects } = require('./sideEffectQueue');

const { withJobLock, createBackgroundJob } = require('./backgroundJob');

async function cleanupOldTrashItems() {
    const jobs = await withJobLock(294713, async (transaction) => {
        const deletedCardsForImageCleanup = [];
        const setting = await SystemSetting.findByPk('trashRetentionDays', { transaction });
        const parsedGlobal = setting ? parseInt(setting.value, 10) : 30;
        const globalRetentionDays = Number.isFinite(parsedGlobal) && parsedGlobal >= 1 ? parsedGlobal : 30;

        const trashedCards = await BusinessCard.findAll({
            where: { deletedAt: { [Op.ne]: null } },
            attributes: ['id', 'deletedAt', 'deletedBy', 'frontImageUrl', 'backImageUrl', 'logoUrl'],
            transaction,
            lock: transaction.LOCK.UPDATE,
            skipLocked: true,
        });

        const deleterIds = [...new Set(trashedCards.map((c) => c.deletedBy).filter(Boolean))];
        const retentionByUserId = new Map();
        if (deleterIds.length > 0) {
            const users = await User.findAll({
                where: { id: { [Op.in]: deleterIds } },
                attributes: ['id', 'trashRetentionDays'],
                transaction,
            });
            for (const u of users) {
                if (Number.isFinite(u.trashRetentionDays) && u.trashRetentionDays >= 1) {
                    retentionByUserId.set(u.id, u.trashRetentionDays);
                }
            }
        }

        const now = Date.now();
        const expiredIds = [];
        for (const card of trashedCards) {
            const retentionDays = retentionByUserId.get(card.deletedBy) ?? globalRetentionDays;
            const cutoffMs = now - retentionDays * 24 * 60 * 60 * 1000;
            if (new Date(card.deletedAt).getTime() < cutoffMs) {
                expiredIds.push(card.id);
                deletedCardsForImageCleanup.push({
                    frontImageUrl: card.frontImageUrl,
                    backImageUrl: card.backImageUrl,
                    logoUrl: card.logoUrl,
                });
            }
        }

        if (expiredIds.length > 0) {
            const deletedCount = await BusinessCard.destroy({
                where: { id: { [Op.in]: expiredIds } },
                force: true,
                transaction,
            });
            console.log(`[AUTO-CLEANUP] ${deletedCount} cards permanently deleted.`);
        }
        return queueCardImageRemoval(deletedCardsForImageCleanup, transaction);
    });
    if (jobs?.length) await processQueuedEffects(jobs);
}

const job = createBackgroundJob({
    name: 'TRASH CLEANUP',
    work: cleanupOldTrashItems,
    interval: 60 * 60 * 1000,
    shouldRun: (now) => now.getHours() === 2,
    initialDelay: 30_000,
});

module.exports = { startAutoCleanup: job.start, stopAutoCleanup: job.stop, cleanupOldTrashItems: job.run };
