const { entryScope } = require('../entryQueries');
const { Op } = require('sequelize');

const { dateDistanceDays, isValidDateString } = require('../dateTime');

const { AgendaEntry } = require('../../models');
const { AgendaError } = require('./errors');
const { buildEntryIncludes, sanitizeEntryForAccess } = require('../entryAccess');

const { buildIcsCalendar } = require('../icsFormat');

async function exportAgendaIcs({ access, query }) {
    try {
        const { isOwner } = access;
        const { entryId: rawEntryId, startDate, endDate: rawEndDate, includePrivate: rawIncludePrivate } = query;

        let rawEntries = [];
        let filenameSuffix = 'takvim';

        if (rawEntryId !== undefined && rawEntryId !== '') {
            const entryId = Number(rawEntryId);
            if (!Number.isInteger(entryId) || entryId <= 0) {
                throw new AgendaError('invalid', 'INVALID_ENTRY_ID');
            }
            const single = await AgendaEntry.findOne({
                where: entryScope(access, {
                    id: entryId,

                    deletedAt: null,
                }),
                include: buildEntryIncludes(),
            });
            if (!single) {
                throw new AgendaError('notFound', 'AGENDA_ENTRY_NOT_FOUND');
            }
            rawEntries = [single];
            filenameSuffix = `${single.date}_${single.id}`;
        } else {
            if (!isValidDateString(startDate)) {
                throw new AgendaError('invalid', 'INVALID_AGENDA_DATE');
            }
            const endDate = rawEndDate ? String(rawEndDate) : startDate;
            if (!isValidDateString(endDate) || endDate < startDate) {
                throw new AgendaError('invalid', 'INVALID_AGENDA_DATE_RANGE');
            }
            const diffDays = dateDistanceDays(startDate, endDate);
            if (diffDays > 31) {
                throw new AgendaError('invalid', 'AGENDA_RANGE_TOO_LARGE');
            }

            const includePrivate = isOwner && rawIncludePrivate === 'true';
            rawEntries = await AgendaEntry.findAll({
                where: entryScope(
                    access,
                    {
                        date: { [Op.between]: [startDate, endDate] },
                        deletedAt: null,
                        status: { [Op.ne]: 'cancelled' },
                        timeSlot: { [Op.ne]: null },
                    },
                    includePrivate,
                ),
                include: buildEntryIncludes(),
                order: [
                    ['date', 'ASC'],
                    ['timeSlot', 'ASC'],
                    ['id', 'ASC'],
                ],
            });
            filenameSuffix = startDate === endDate ? startDate : `${startDate}_${endDate}`;
        }

        const entries = rawEntries.map((e) => sanitizeEntryForAccess(e, access));
        if (entries.length === 0) {
            throw new AgendaError('notFound', 'AGENDA_ICS_EMPTY');
        }

        const icsContent = buildIcsCalendar(entries);

        return { content: icsContent, filename: `ajanda_${filenameSuffix}.ics` };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA ICS EXPORT ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_ICS_EXPORT_FAILED');
    }
}

module.exports = { exportAgendaIcs };
