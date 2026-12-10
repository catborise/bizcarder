const { Op } = require('sequelize');
const { AgendaEntry, AgendaPage, User } = require('../models');
const { buildEntryIncludes } = require('./entryAccess');

function entryScope(access, filters = {}, includePrivate = access.isOwner) {
    return {
        ...filters,
        ownerId: access.ownerId,
        ...(access.isOwner && includePrivate ? {} : { isPrivate: false }),
    };
}

function findEntryForUpdate(access, id, transaction, { deleted = false } = {}) {
    return AgendaEntry.findOne({
        where: entryScope(access, { id, deletedAt: deleted ? { [Op.ne]: null } : null }),
        lock: transaction.LOCK.UPDATE,
        transaction,
    });
}

function loadAgendaRange(access, startDate, endDate, { includePrivate, includePageId = false }) {
    const date = { [Op.between]: [startDate, endDate] };
    const pageAttributes = [
        ...(includePageId ? ['id'] : []),
        'date',
        'freeformNotes',
        ...(access.isOwner && includePrivate ? ['privateNotes'] : []),
        'moodOrPriority',
    ];
    return Promise.all([
        User.findByPk(access.ownerId, { attributes: ['id', 'username', 'displayName'] }),
        AgendaPage.findAll({
            attributes: pageAttributes,
            where: { ownerId: access.ownerId, date },
            order: [['date', 'ASC']],
        }),
        AgendaEntry.findAll({
            where: entryScope(access, { date, deletedAt: null }, includePrivate),
            include: buildEntryIncludes(),
            order: [
                ['date', 'ASC'],
                ['timeSlot', 'ASC'],
                ['sortOrder', 'ASC'],
                ['id', 'ASC'],
            ],
        }),
    ]);
}

module.exports = { entryScope, findEntryForUpdate, loadAgendaRange };
