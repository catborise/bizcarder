const { CardError, canManageCard } = require('./shared');

async function getCardHistory({ id, user }) {
    const { BusinessCard, BusinessCardHistory, User } = require('../../models');
    const card = await BusinessCard.findByPk(id);
    if (!card || card.deletedAt) {
        throw new CardError(404, 'CARD_NOT_FOUND');
    }

    if (!canManageCard(card, user)) {
        throw new CardError(403, 'CARD_HISTORY_FORBIDDEN');
    }

    const history = await BusinessCardHistory.findAll({
        where: { cardId: id },
        include: [
            {
                model: User,
                as: 'editor',
                attributes: ['id', 'displayName', 'username', 'email'],
            },
        ],
        order: [['version', 'DESC']],
    });

    return history;
}

async function recordCardHistory(card, options, changeType) {
    try {
        const BusinessCardHistory = require('../../models/BusinessCardHistory');
        await BusinessCardHistory.create(
            {
                cardId: card.id,
                changedBy: options?.actorId ?? options?.req?.user?.id ?? null,
                changeType,
                version: card.version,
                snapshot: card.toJSON(),
            },
            { transaction: options?.transaction },
        );
    } catch (error) {
        console.error('History creation failed:', error);
    }
}

module.exports = { getCardHistory, recordCardHistory };
