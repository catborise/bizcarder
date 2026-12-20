const { CardError, canManageCard } = require('./shared');
const { BusinessCard, BusinessCardHistory, User } = require('../../models');

async function getCardHistory({ id, user }) {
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

module.exports = { getCardHistory };
