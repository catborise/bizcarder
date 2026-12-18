const crypto = require('crypto');

const { Op } = require('sequelize');

const { addDays } = require('../dateTime');

const { AgendaEntry, User } = require('../../models');
const { AgendaError } = require('./errors');
const { buildEntryIncludes, sanitizeEntryForAccess } = require('../entryAccess');

const { buildIcsCalendar } = require('../icsFormat');

function hashFeedToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken).toLowerCase()).digest('hex');
}

async function getCalendarFeedStatus({ actor }) {
    try {
        const user = await User.findByPk(actor.userId, { attributes: ['id', 'calendarFeedTokenHash'] });
        if (!user) throw new AgendaError('notFound', 'USER_NOT_FOUND');
        return { enabled: Boolean(user.calendarFeedTokenHash) };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[CALENDAR FEED STATUS ERROR]', error);
        throw new AgendaError('failed', 'CALENDAR_FEED_FAILED');
    }
}

async function generateCalendarFeed({ actor, audit }) {
    try {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = hashFeedToken(rawToken);
        await User.update({ calendarFeedTokenHash: tokenHash }, { where: { id: actor.userId } });

        await audit({
            action: 'AGENDA_CALENDAR_FEED_GENERATED',
            sourceType: 'agenda_calendar_feed',
            sourceId: actor.userId,
            details: `WebCal takvim abonelik bağlantısı oluşturuldu (ownerId=${actor.userId}, actorId=${actor.userId})`,
        });

        return {
            enabled: true,
            token: rawToken,
            feedPath: `/api/public/agenda/calendar/${rawToken}.ics`,
        };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[CALENDAR FEED GENERATE ERROR]', error);
        throw new AgendaError('failed', 'CALENDAR_FEED_FAILED');
    }
}

async function revokeCalendarFeed({ actor, audit }) {
    try {
        await User.update({ calendarFeedTokenHash: null }, { where: { id: actor.userId } });

        await audit({
            action: 'AGENDA_CALENDAR_FEED_REVOKED',
            sourceType: 'agenda_calendar_feed',
            sourceId: actor.userId,
            details: `WebCal takvim abonelik bağlantısı iptal edildi (ownerId=${actor.userId}, actorId=${actor.userId})`,
        });

        return { enabled: false };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[CALENDAR FEED REVOKE ERROR]', error);
        throw new AgendaError('failed', 'CALENDAR_FEED_FAILED');
    }
}

async function getPublicCalendarFeed({ params }) {
    try {
        const rawParam = String(params.token || '').replace(/\.ics$/i, '');
        if (!/^[0-9a-f]{64}$/i.test(rawParam)) {
            throw new AgendaError('notFound', 'CALENDAR_FEED_NOT_FOUND');
        }

        const user = await User.findOne({
            where: { calendarFeedTokenHash: hashFeedToken(rawParam), isApproved: true },
            attributes: ['id', 'displayName'],
        });
        if (!user) {
            throw new AgendaError('notFound', 'CALENDAR_FEED_NOT_FOUND');
        }

        const today = new Date().toISOString().slice(0, 10);
        const startDate = addDays(today, -7);
        const endDate = addDays(today, 60);

        const entries = await AgendaEntry.findAll({
            where: {
                ownerId: user.id,
                date: { [Op.between]: [startDate, endDate] },
                deletedAt: null,
                status: { [Op.notIn]: ['cancelled', 'migrated'] },
                approvalStatus: { [Op.ne]: 'rejected' },
                timeSlot: { [Op.ne]: null },
            },
            include: buildEntryIncludes(),
            order: [
                ['date', 'ASC'],
                ['timeSlot', 'ASC'],
            ],
        });

        const safeEntries = entries.map((e) => sanitizeEntryForAccess(e, { ownerId: user.id, isOwner: false }));
        const icsContent = buildIcsCalendar(safeEntries, {
            maskPrivateAsBusy: true,
            calendarName: `${user.displayName || 'Bizcarder'} Ajanda`,
            includeRefreshHeader: true,
        });

        return icsContent;
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[PUBLIC CALENDAR FEED ERROR]', error);
        throw new AgendaError('failed', 'CALENDAR_PUBLIC_FEED_FAILED');
    }
}

module.exports = { getCalendarFeedStatus, generateCalendarFeed, revokeCalendarFeed, getPublicCalendarFeed };
