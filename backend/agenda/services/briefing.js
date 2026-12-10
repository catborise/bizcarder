const { entryScope } = require('../entryQueries');
const { Op } = require('sequelize');

const { addDays, getMondayOfWeek, isValidDateString } = require('../dateTime');

const { AgendaEntry } = require('../../models');
const { AgendaError } = require('./errors');
const { buildEntryIncludes, sanitizeEntryForAccess } = require('../entryAccess');

async function getBriefing({ access, query }) {
    try {
        const scope = entryScope(access);
        const todayDefault = new Date().toISOString().slice(0, 10);
        const date = query.date ? String(query.date).trim() : todayDefault;
        if (!isValidDateString(date)) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_DATE');
        }

        const weekStart = query.weekStart ? String(query.weekStart).trim() : getMondayOfWeek(date);
        if (!isValidDateString(weekStart)) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_DATE');
        }
        const weekEnd = addDays(weekStart, 6);
        const upcomingEnd = addDays(date, 3);

        const [todayRows, overdueRows, overdueCount, unconfirmedRows, unconfirmedCount, upcomingRows, weekRows] =
            await Promise.all([
                AgendaEntry.findAll({
                    where: { ...scope, date, deletedAt: null },
                    include: buildEntryIncludes(),
                    order: [
                        ['timeSlot', 'ASC'],
                        ['priority', 'DESC'],
                        ['id', 'ASC'],
                    ],
                    limit: 100,
                }),
                AgendaEntry.findAll({
                    where: {
                        ...scope,
                        deletedAt: null,
                        status: 'open',
                        date: { [Op.lt]: date },
                    },
                    include: buildEntryIncludes(),
                    order: [
                        ['date', 'DESC'],
                        ['priority', 'DESC'],
                    ],
                    limit: 50,
                }),
                AgendaEntry.count({
                    where: {
                        ...scope,
                        deletedAt: null,
                        status: 'open',
                        date: { [Op.lt]: date },
                    },
                }),
                AgendaEntry.findAll({
                    where: {
                        ...scope,
                        deletedAt: null,
                        status: { [Op.ne]: 'migrated' },
                        approvalStatus: 'pending_approval',
                    },
                    include: buildEntryIncludes(),
                    order: [
                        ['date', 'ASC'],
                        ['timeSlot', 'ASC'],
                    ],
                    limit: 50,
                }),
                AgendaEntry.count({
                    where: {
                        ...scope,
                        deletedAt: null,
                        status: { [Op.ne]: 'migrated' },
                        approvalStatus: 'pending_approval',
                    },
                }),
                AgendaEntry.findAll({
                    where: {
                        ...scope,
                        deletedAt: null,
                        status: 'open',
                        date: { [Op.between]: [date, upcomingEnd] },
                        [Op.or]: [{ priority: { [Op.gte]: 4 } }, { entryType: 'schedule' }],
                    },
                    include: buildEntryIncludes(),
                    order: [
                        ['date', 'ASC'],
                        ['timeSlot', 'ASC'],
                        ['priority', 'DESC'],
                    ],
                    limit: 20,
                }),
                AgendaEntry.findAll({
                    where: {
                        ...scope,
                        deletedAt: null,
                        date: { [Op.between]: [weekStart, weekEnd] },
                    },
                    include: buildEntryIncludes(),
                    order: [
                        ['date', 'ASC'],
                        ['id', 'ASC'],
                    ],
                }),
            ]);

        // Compute weekly stats & daily breakdown
        const stats = { total: weekRows.length, done: 0, open: 0, migrated: 0, cancelled: 0, completionRate: 0 };
        const byType = { schedule: 0, call: 0, task: 0, follow_up: 0, note: 0 };
        const dailyMap = new Map();
        for (let i = 0; i < 7; i += 1) {
            const dStr = addDays(weekStart, i);
            dailyMap.set(dStr, { date: dStr, total: 0, done: 0, open: 0 });
        }

        const rolledCandidates = [];
        for (const r of weekRows) {
            if (r.status === 'done') stats.done += 1;
            else if (r.status === 'open') stats.open += 1;
            else if (r.status === 'migrated') stats.migrated += 1;
            else if (r.status === 'cancelled') stats.cancelled += 1;

            if (Object.prototype.hasOwnProperty.call(byType, r.entryType)) {
                byType[r.entryType] += 1;
            }
            const dayBucket = dailyMap.get(r.date);
            if (dayBucket) {
                dayBucket.total += 1;
                if (r.status === 'done') dayBucket.done += 1;
                if (r.status === 'open') dayBucket.open += 1;
            }
            if (r.migratedFromEntryId) {
                rolledCandidates.push(r);
            }
        }
        const actionableTotal = stats.done + stats.open;
        stats.completionRate = actionableTotal > 0 ? Math.round((stats.done / actionableTotal) * 100) : 0;

        // Compute rollover chain depth in bounded batched queries (no N+1, privacy-scoped)
        const MAX_ROLLOVER_HOPS = 20;
        const parentMap = new Map();
        let frontierIds = [...new Set(rolledCandidates.map((c) => c.migratedFromEntryId).filter(Boolean))];
        for (let hop = 0; hop < MAX_ROLLOVER_HOPS && frontierIds.length > 0; hop += 1) {
            const parents = await AgendaEntry.findAll({
                where: { id: { [Op.in]: frontierIds }, ...scope },
                attributes: ['id', 'migratedFromEntryId'],
            });
            const nextFrontier = [];
            for (const p of parents) {
                parentMap.set(p.id, p.migratedFromEntryId);
                if (p.migratedFromEntryId && !parentMap.has(p.migratedFromEntryId)) {
                    nextFrontier.push(p.migratedFromEntryId);
                }
            }
            frontierIds = [...new Set(nextFrontier)];
        }

        const chainBestByRoot = new Map();
        for (const r of rolledCandidates) {
            let count = 0;
            let curr = r.migratedFromEntryId;
            let rootId = r.id;
            const seen = new Set([r.id]);
            while (curr && !seen.has(curr) && parentMap.has(curr) && count < MAX_ROLLOVER_HOPS) {
                seen.add(curr);
                rootId = curr;
                count += 1;
                curr = parentMap.get(curr) || null;
            }
            if (count === 0) continue;
            const truncated = Boolean(curr && parentMap.has(curr) && count >= MAX_ROLLOVER_HOPS);
            const existing = chainBestByRoot.get(rootId);
            if (
                !existing ||
                count > existing.rolloverCount ||
                (count === existing.rolloverCount && r.date > existing.date)
            ) {
                chainBestByRoot.set(rootId, {
                    ...sanitizeEntryForAccess(r, access),
                    rolloverCount: count,
                    rolloverTruncated: truncated,
                });
            }
        }

        const mostRolledOver = Array.from(chainBestByRoot.values())
            .sort((a, b) => b.rolloverCount - a.rolloverCount)
            .slice(0, 10);

        return {
            date,
            weekStart,
            weekEnd,
            morning: {
                todayCount: todayRows.length,
                todayEntries: todayRows.map((e) => sanitizeEntryForAccess(e, access)),
                overdueCount,
                overdueEntries: overdueRows.map((e) => sanitizeEntryForAccess(e, access)),
                unconfirmedCount,
                unconfirmedEntries: unconfirmedRows.map((e) => sanitizeEntryForAccess(e, access)),
                upcomingCritical: upcomingRows.map((e) => sanitizeEntryForAccess(e, access)),
            },
            weekly: {
                stats,
                byType,
                dailyBreakdown: Array.from(dailyMap.values()),
                mostRolledOver,
            },
        };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA BRIEFING ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_BRIEFING_FAILED');
    }
}

module.exports = { getBriefing };
