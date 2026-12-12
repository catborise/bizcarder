const bulk = require('../cards/services/bulk');
const { cardHandler } = require('./cardHandler');

module.exports = {
    bulkDelete: cardHandler(bulk.bulkDelete, { failureCode: 'BULK_DELETE_FAILED' }),
    bulkVisibility: cardHandler(bulk.bulkVisibility, { failureCode: 'BULK_UPDATE_FAILED' }),
    bulkTags: cardHandler(bulk.bulkTags, { failureCode: 'BULK_TAG_FAILED' }),
    getTrash: cardHandler(bulk.getTrash, { failureCode: 'TRASH_LIST_FAILED' }),
    restoreCard: cardHandler(bulk.restoreCard, { failureCode: 'CARD_RESTORE_FAILED' }),
    permanentDeleteCard: cardHandler(bulk.permanentDeleteCard, { failureCode: 'CARD_PERMANENT_DELETE_FAILED' }),
    emptyTrash: cardHandler(bulk.emptyTrash, { failureCode: 'TRASH_EMPTY_FAILED' }),
};
