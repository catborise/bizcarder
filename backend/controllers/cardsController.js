const cards = require('../cards/services/cards');
const { getCardHistory } = require('../cards/services/history');
const { mergeCard } = require('../cards/services/merge');
const { cardHandler } = require('./cardHandler');

module.exports = {
    createCard: cardHandler(cards.createCard, {
        status: 201,
        cleanupUploads: true,
        failureCode: 'CARD_CREATE_FAILED',
        failureAudit: { action: 'CARD_CREATE_ERROR', details: 'Kart eklenirken sunucu hatası oluştu.' },
    }),
    updateCard: cardHandler(cards.updateCard, {
        cleanupUploads: true,
        failureCode: 'CARD_UPDATE_FAILED',
        failureAudit: { action: 'CARD_UPDATE_ERROR', details: 'Kart güncellenirken sunucu hatası oluştu.' },
    }),
    updateReminder: cardHandler(cards.updateReminder, { failureCode: 'CARD_UPDATE_FAILED' }),
    getCardHistory: cardHandler(getCardHistory, { failureCode: 'CARD_HISTORY_FAILED' }),
    softDeleteCard: cardHandler(cards.softDeleteCard, {
        failureCode: 'CARD_DELETE_FAILED',
        failureAudit: { action: 'CARD_DELETE_ERROR', details: 'Kart silinirken sunucu hatası oluştu.' },
    }),
    mergeCard: cardHandler(mergeCard, { cleanupUploads: true, failureCode: 'CARD_MERGE_FAILED' }),
};
