const { sequelize, AgendaPage } = require('../../models');
const { isValidDateString } = require('../dateTime');
const { serializePageNotes } = require('../entryAccess');
const { AgendaError } = require('./errors');

const MAX_NOTES_LENGTH = 50000;

async function updateDailyPageNotes({ access, params, body, audit }) {
    const t = await sequelize.transaction();
    try {
        const { date } = params;
        if (!isValidDateString(date)) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_DATE');
        }

        const { ownerId, actorUserId, isOwner } = access;
        const { freeformNotes, privateNotes, moodOrPriority, version } = body;

        if (!isOwner && privateNotes !== undefined) {
            throw new AgendaError('forbidden', 'PRIVATE_NOTES_OWNER_ONLY');
        }
        if (
            (typeof freeformNotes === 'string' && freeformNotes.length > MAX_NOTES_LENGTH) ||
            (typeof privateNotes === 'string' && privateNotes.length > MAX_NOTES_LENGTH)
        ) {
            throw new AgendaError('invalid', 'AGENDA_NOTES_TOO_LONG');
        }

        const safeMood =
            moodOrPriority === null
                ? null
                : moodOrPriority !== undefined
                  ? String(moodOrPriority).trim().slice(0, 32)
                  : undefined;

        let page = await AgendaPage.findOne({
            where: { ownerId, date },
            lock: t.LOCK.UPDATE,
            transaction: t,
        });

        if (!page) {
            page = await AgendaPage.create(
                {
                    ownerId,
                    date,
                    freeformNotes: typeof freeformNotes === 'string' ? freeformNotes : '',
                    privateNotes: isOwner && typeof privateNotes === 'string' ? privateNotes : '',
                    moodOrPriority: safeMood !== undefined ? safeMood : null,
                    version: 1,
                    updatedByUserId: actorUserId,
                },
                { transaction: t },
            );
        } else {
            if (version === undefined || Number(version) !== page.version) {
                throw new AgendaError('conflict', 'AGENDA_VERSION_CONFLICT', {
                    currentVersion: page.version,
                    currentPage: { ...serializePageNotes(page, access), updatedByUserId: page.updatedByUserId },
                });
            }

            if (typeof freeformNotes === 'string') page.freeformNotes = freeformNotes;
            if (isOwner && typeof privateNotes === 'string') page.privateNotes = privateNotes;
            if (safeMood !== undefined) page.moodOrPriority = safeMood;
            page.version += 1;
            page.updatedByUserId = actorUserId;
            await page.save({ transaction: t });
        }

        await t.commit();

        await audit({
            action: 'AGENDA_PAGE_NOTES_UPDATE',
            sourceType: 'agenda_page',
            sourceId: date,
            details: `Ajanda sayfa notu güncellendi (${date}, ownerId=${ownerId}, actorId=${actorUserId})`,
        });

        return { page: { ...serializePageNotes(page, access), updatedByUserId: page.updatedByUserId } };
    } catch (error) {
        if (!t.finished) await t.rollback();
        if (error instanceof AgendaError) throw error;
        if (error.name === 'SequelizeUniqueConstraintError') {
            throw new AgendaError('conflict', 'AGENDA_VERSION_CONFLICT');
        }
        console.error('[AGENDA UPDATE NOTES ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_NOTES_SAVE_FAILED');
    }
}

module.exports = { updateDailyPageNotes };
