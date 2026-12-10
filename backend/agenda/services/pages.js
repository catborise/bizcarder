const { entryScope, loadAgendaRange } = require('../entryQueries');
const { Op } = require('sequelize');

const { dateDistanceDays, isValidDateString } = require('../dateTime');

const { AgendaPage, AgendaEntry, User } = require('../../models');
const { AgendaError } = require('./errors');
const { buildEntryIncludes, sanitizeEntryForAccess, serializePageNotes } = require('../entryAccess');

async function getDailyPage({ access, params }) {
    try {
        const { date } = params;
        if (!isValidDateString(date)) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_DATE');
        }

        const { ownerId, isOwner } = access;

        const endOfReminderWindow = new Date();
        endOfReminderWindow.setHours(23, 59, 59, 999);

        const [owner, page, entries, dueReminders] = await Promise.all([
            User.findByPk(ownerId, { attributes: ['id', 'username', 'displayName'] }),
            AgendaPage.findOne({
                where: { ownerId, date },
                include: [{ model: User, as: 'updatedBy', attributes: ['id', 'username', 'displayName'] }],
            }),
            AgendaEntry.findAll({
                where: entryScope(access, {
                    date,
                    deletedAt: null,
                }),
                include: buildEntryIncludes(),
                order: [
                    ['timeSlot', 'ASC'],
                    ['sortOrder', 'ASC'],
                    ['id', 'ASC'],
                ],
            }),
            AgendaEntry.findAll({
                where: entryScope(access, {
                    status: 'open',
                    deletedAt: null,
                    reminderAt: {
                        [Op.ne]: null,
                        [Op.lte]: endOfReminderWindow,
                    },
                }),
                include: buildEntryIncludes(),
                order: [
                    ['reminderAt', 'DESC'],
                    ['id', 'DESC'],
                ],
                limit: 50,
            }),
        ]);

        if (!owner) {
            throw new AgendaError('notFound', 'AGENDA_OWNER_NOT_FOUND');
        }

        const pageData = page
            ? { ...serializePageNotes(page, access), updatedBy: page.updatedBy || null }
            : {
                  ...serializePageNotes(
                      {
                          id: null,
                          ownerId,
                          date,
                          freeformNotes: '',
                          privateNotes: '',
                          moodOrPriority: null,
                          version: 1,
                          updatedAt: null,
                      },
                      access,
                  ),
                  updatedBy: null,
              };

        return {
            date,
            owner,
            access: {
                ownerId,
                actorUserId: access.actorUserId,
                isOwner,
                isDelegate: access.isDelegate,
                permission: access.permission,
                handoverNote: access.delegation?.note || null,
            },
            page: pageData,
            entries: entries.map((e) => sanitizeEntryForAccess(e, access)),
            dueReminders: [...dueReminders].reverse().map((e) => sanitizeEntryForAccess(e, access)),
        };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA GET DAY ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_DAY_LOAD_FAILED');
    }
}

async function getRangePages({ access, query }) {
    try {
        const { startDate, endDate: rawEndDate, includePrivate: rawIncludePrivate } = query;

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

        const includePrivate = access.isOwner && rawIncludePrivate === 'true';

        const [owner, pages, entries] = await loadAgendaRange(access, startDate, endDate, {
            includePrivate,
            includePageId: true,
        });

        return {
            owner,
            startDate,
            endDate,
            pages,
            entries: entries.map((e) => sanitizeEntryForAccess(e, access)),
        };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA GET RANGE ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_RANGE_LOAD_FAILED');
    }
}

module.exports = { getDailyPage, getRangePages };
