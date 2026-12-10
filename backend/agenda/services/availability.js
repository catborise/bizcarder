const { Op } = require('sequelize');

const { addDays, dateDistanceDays, isValidDateString, minToTime, timeToMin } = require('../dateTime');

const { AgendaEntry } = require('../../models');
const { AgendaError } = require('./errors');

async function getFreeBusy({ access, query }) {
    try {
        const { ownerId, isOwner } = access;
        const startDate = String(query.startDate || '').trim();
        const endDate = String(query.endDate || startDate).trim();

        if (!isValidDateString(startDate) || !isValidDateString(endDate) || endDate < startDate) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_DATE_RANGE');
        }

        const diffDays = dateDistanceDays(startDate, endDate);
        if (diffDays > 14) {
            throw new AgendaError('invalid', 'AGENDA_RANGE_TOO_LARGE');
        }

        const entries = await AgendaEntry.findAll({
            where: {
                ownerId,
                date: { [Op.between]: [startDate, endDate] },
                deletedAt: null,
                status: { [Op.notIn]: ['cancelled', 'migrated'] },
                timeSlot: { [Op.ne]: null },
            },
            attributes: ['id', 'date', 'timeSlot', 'endTime', 'entryType', 'content', 'isPrivate'],
            order: [
                ['date', 'ASC'],
                ['timeSlot', 'ASC'],
            ],
        });

        const byDate = new Map();
        for (let i = 0; i <= diffDays; i += 1) {
            byDate.set(addDays(startDate, i), []);
        }

        for (const e of entries) {
            if (!byDate.has(e.date)) byDate.set(e.date, []);
            const startMin = timeToMin(e.timeSlot);
            let endMin = e.endTime && e.endTime > e.timeSlot ? timeToMin(e.endTime) : startMin + 30;
            if (endMin <= startMin) endMin = startMin + 30;
            const maskDetails = !isOwner && Boolean(e.isPrivate);
            byDate.get(e.date).push({
                id: maskDetails ? null : e.id,
                startTime: minToTime(startMin),
                endTime: minToTime(endMin),
                startMin,
                endMin,
                status: 'busy',
                isPrivate: Boolean(e.isPrivate),
                title: maskDetails ? null : e.content,
                entryType: maskDetails ? null : e.entryType,
            });
        }

        const WORK_START = 8 * 60;
        const WORK_END = 19 * 60;
        const days = [];

        for (const [dateStr, rawBusy] of byDate.entries()) {
            const sorted = [...rawBusy].sort((a, b) => a.startMin - b.startMin);
            const merged = [];
            for (const b of sorted) {
                const clippedStart = Math.max(WORK_START, b.startMin);
                const clippedEnd = Math.min(WORK_END, b.endMin);
                if (clippedEnd <= clippedStart) continue;
                if (merged.length === 0 || clippedStart > merged[merged.length - 1].endMin) {
                    merged.push({ startMin: clippedStart, endMin: clippedEnd });
                } else {
                    merged[merged.length - 1].endMin = Math.max(merged[merged.length - 1].endMin, clippedEnd);
                }
            }

            const freeBlocks = [];
            let cursor = WORK_START;
            for (const m of merged) {
                if (m.startMin > cursor) {
                    freeBlocks.push({
                        startTime: minToTime(cursor),
                        endTime: minToTime(m.startMin),
                        durationMinutes: m.startMin - cursor,
                    });
                }
                cursor = Math.max(cursor, m.endMin);
            }
            if (cursor < WORK_END) {
                freeBlocks.push({
                    startTime: minToTime(cursor),
                    endTime: minToTime(WORK_END),
                    durationMinutes: WORK_END - cursor,
                });
            }

            days.push({
                date: dateStr,
                busyBlocks: sorted.map(({ startMin: _s, endMin: _e, ...rest }) => rest),
                freeBlocks,
            });
        }

        return { startDate, endDate, days };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA FREE BUSY ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_FREE_BUSY_FAILED');
    }
}

module.exports = { getFreeBusy };
