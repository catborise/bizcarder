const { Op, QueryTypes } = require('sequelize');
const sequelize = require('../../config/database');
const { BusinessCard, User, BusinessCardTag } = require('../../models');
const { queueCardImageRemoval, processQueuedEffects } = require('../../utils/sideEffectQueue');
const { getAuthorizedTagIds } = require('../../utils/cardHelpers');
const { CardError } = require('./shared');

async function bulkDelete({ body, user, audit }) {
    return sequelize.transaction(async (transaction) => {
        const { ids } = body;
        if (!ids || !Array.isArray(ids) || ids.length === 0) {
            throw new CardError(400, 'BULK_IDS_REQUIRED');
        }

        const whereClause = { id: { [Op.in]: ids } };
        if (user.role !== 'admin') {
            whereClause.ownerId = user.id;
        }

        const [updatedCount] = await BusinessCard.update(
            {
                deletedAt: new Date(),
                deletedBy: user.id,
            },
            { where: whereClause, transaction },
        );

        await audit({
            action: 'CARD_BULK_DELETE',
            details: `${updatedCount} adet kart çöp kutusuna taşındı.`,
            transaction,
        });

        return { messageCode: 'BULK_DELETE_SUCCESS', count: updatedCount };
    });
}

async function bulkVisibility({ body, user, audit }) {
    return sequelize.transaction(async (transaction) => {
        const { ids, visibility } = body;
        if (!ids || !Array.isArray(ids) || !['public', 'private'].includes(visibility)) {
            throw new CardError(400, 'INVALID_PARAMS');
        }

        const whereClause = { id: { [Op.in]: ids } };
        if (user.role !== 'admin') {
            whereClause.ownerId = user.id;
        }

        const [updatedCount] = await BusinessCard.update({ visibility }, { where: whereClause, transaction });

        await audit({
            action: 'CARD_BULK_VISIBILITY',
            details: `${updatedCount} adet kartın görünürlüğü ${visibility} yapıldı.`,
            transaction,
        });

        return { messageCode: 'BULK_UPDATE_SUCCESS', count: updatedCount };
    });
}

async function bulkTags({ body, user, audit }) {
    const { ids, tagIds, mode = 'add' } = body;

    if (!ids || !Array.isArray(ids) || !tagIds || !Array.isArray(tagIds)) {
        throw new CardError(400, 'INVALID_PARAMS');
    }

    return sequelize.transaction(async (transaction) => {
        const whereClause = { id: { [Op.in]: ids }, deletedAt: null };
        if (user.role !== 'admin') {
            whereClause.ownerId = user.id;
        }

        const authorizedTagIds = await getAuthorizedTagIds(tagIds, user, transaction);
        const cards = await BusinessCard.findAll({
            where: whereClause,
            attributes: ['id'],
            transaction,
        });
        const cardIds = cards.map((c) => c.id);

        if (cardIds.length > 0) {
            if (mode !== 'add') {
                await BusinessCardTag.destroy({
                    where: { cardId: { [Op.in]: cardIds } },
                    transaction,
                });
            }

            if (authorizedTagIds.length > 0) {
                const rows = [];
                for (const cardId of cardIds) {
                    for (const tagId of authorizedTagIds) {
                        rows.push({ cardId, tagId });
                    }
                }
                await BusinessCardTag.bulkCreate(rows, {
                    ignoreDuplicates: true,
                    transaction,
                });
            }
        }

        await audit({
            action: 'CARD_BULK_TAGS',
            details: `${cardIds.length} adet karta toplu etiket işlemi yapıldı.`,
            transaction,
        });

        return { messageCode: 'BULK_TAG_SUCCESS', count: cardIds.length };
    });
}

async function getTrash({ user }) {
    const whereClause = {
        deletedAt: { [Op.not]: null },
    };

    if (user && user.role !== 'admin') {
        whereClause[Op.or] = [{ deletedBy: user.id }, { visibility: 'public' }];
    }

    const cards = await BusinessCard.findAll({
        where: whereClause,
        include: [
            { model: User, as: 'owner', attributes: ['displayName', 'email'] },
            { model: User, as: 'deleter', foreignKey: 'deletedBy', attributes: ['displayName', 'username'] },
        ],
        order: [['deletedAt', 'DESC']],
    });

    return cards;
}

async function restoreCard({ id, user, audit }) {
    const card = await sequelize.transaction(async (transaction) => {
        const card = await BusinessCard.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

        if (!card) {
            throw new CardError(404, 'CARD_NOT_FOUND');
        }

        if (!card.deletedAt) {
            throw new CardError(400, 'CARD_RESTORE_NOT_DELETED');
        }

        if (user.role !== 'admin' && card.deletedBy !== user.id) {
            throw new CardError(403, 'CARD_RESTORE_FORBIDDEN');
        }

        await card.update(
            {
                deletedAt: null,
                deletedBy: null,
            },
            { transaction, actorId: user.id },
        );

        return card;
    });

    await audit({
        action: 'CARD_RESTORE',
        ownerId: card.ownerId,
        sourceType: 'business_card',
        sourceId: card.id,
        details: `Kart geri yüklendi: ${card.firstName} ${card.lastName}`,
    });

    return { messageCode: 'CARD_RESTORED', card };
}

async function permanentDeleteCard({ id, user, audit }) {
    const jobs = await sequelize.transaction(async (transaction) => {
        const card = await BusinessCard.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

        if (!card) {
            throw new CardError(404, 'CARD_NOT_FOUND');
        }

        if (user.role !== 'admin' && card.deletedBy !== user.id) {
            throw new CardError(403, 'CARD_PERMANENT_DELETE_FORBIDDEN');
        }

        const cardInfo = `${card.firstName} ${card.lastName}`;
        const imagesToRemove = {
            frontImageUrl: card.frontImageUrl,
            backImageUrl: card.backImageUrl,
            logoUrl: card.logoUrl,
        };
        await card.destroy({ transaction });

        await audit({
            action: 'CARD_PERMANENT_DELETE',
            ownerId: card.ownerId,
            sourceType: 'business_card',
            sourceId: card.id,
            details: `Kart kalıcı olarak silindi: ${cardInfo}`,
            transaction,
        });

        return queueCardImageRemoval([imagesToRemove], transaction);
    });
    await processQueuedEffects(jobs);
    return { messageCode: 'CARD_PERMANENT_DELETED' };
}

async function emptyTrash({ user, audit }) {
    const result = await sequelize.transaction(async (transaction) => {
        const cards = await sequelize.query(
            `DELETE FROM "BusinessCards"
              WHERE "deletedAt" IS NOT NULL AND ($isAdmin OR "deletedBy" = $userId)
              RETURNING "frontImageUrl", "backImageUrl", "logoUrl"`,
            {
                bind: { isAdmin: user.role === 'admin', userId: user.id },
                type: QueryTypes.SELECT,
                transaction,
            },
        );

        await audit({
            action: 'TRASH_EMPTY',
            details: `Çöp kutusu boşaltıldı. ${cards.length} kart kalıcı olarak silindi.`,
            transaction,
        });
        const jobs = await queueCardImageRemoval(cards, transaction);
        return { jobs, count: cards.length };
    });

    await processQueuedEffects(result.jobs);
    return { messageCode: 'TRASH_EMPTIED', count: result.count };
}

module.exports = { bulkDelete, bulkVisibility, bulkTags, getTrash, restoreCard, permanentDeleteCard, emptyTrash };
