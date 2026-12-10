const { entryScope } = require('../entryQueries');
const { Op } = require('sequelize');

const { isValidDateString } = require('../dateTime');

const { sequelize, AgendaPage, AgendaEntry, AgendaEntryContact, AuditLog, Tag, User } = require('../../models');
const { AgendaError } = require('./errors');
const { buildEntryIncludes, sanitizeEntryForAccess } = require('../entryAccess');

const ALLOWED_AGENDA_AUDIT_ACTIONS = new Set([
    'AGENDA_ENTRY_CREATE',
    'AGENDA_ENTRY_UPDATE',
    'AGENDA_ENTRY_DELETE',
    'AGENDA_ENTRY_RESTORE',
    'AGENDA_ENTRIES_MIGRATE',
    'AGENDA_ENTRIES_MIGRATE_UNDO',
    'AGENDA_CALL_OUTCOME',
    'AGENDA_PAGE_NOTES_UPDATE',
    'AGENDA_DELEGATION_CREATE',
    'AGENDA_DELEGATION_REVOKE',
    'AGENDA_SHARE_CREATE',
    'AGENDA_SHARE_REVOKE',
    'AGENDA_PDF_EXPORT',
    'AGENDA_PROPOSAL_SUBMITTED',
    'AGENDA_DECISION_APPROVE',
    'AGENDA_DECISION_RESCHEDULE',
    'AGENDA_DECISION_REJECT',
    'AGENDA_CALENDAR_FEED_GENERATED',
    'AGENDA_CALENDAR_FEED_REVOKED',
]);

function belongsToAgendaOwner(logItem, ownerId) {
    const details = String(logItem?.details || '');
    const target = String(Number(ownerId));
    // Match the system-generated trailing ownership metadata at the very end of details: "(..., ownerId=123)" or "(..., ownerId=123, actorId=456)"
    const tailOwnerMatch = details.match(/ownerId=(\d+)(?:,\s*actor(?:Id)?=\d+)?\)$/);
    if (tailOwnerMatch) {
        return tailOwnerMatch[1] === target;
    }
    // Legacy delegation log formats generated before trailing ownerId standardization
    const delegationCreatePrefix = details.match(/^Ajanda vekâleti tanımlandı: principal=(\d+) -> /);
    if (delegationCreatePrefix) {
        return delegationCreatePrefix[1] === target;
    }
    const delegationRevokeMatch = details.match(
        /^Ajanda vekâleti sonlandırıldı \(id=\d+, principal=(\d+), delegate=\d+, actor=\d+\)$/,
    );
    if (delegationRevokeMatch) {
        return delegationRevokeMatch[1] === target;
    }
    return false;
}

async function searchAgenda({ access, query }) {
    try {
        const { ownerId, isOwner } = access;
        const { q, cardId, status, fromDate, toDate } = query;

        const whereClause = entryScope(access, {
            deletedAt: null,
        });

        let dateFilter = null;
        if (fromDate && isValidDateString(fromDate) && toDate && isValidDateString(toDate)) {
            dateFilter = { [Op.between]: [fromDate, toDate] };
        } else if (fromDate && isValidDateString(fromDate)) {
            dateFilter = { [Op.gte]: fromDate };
        } else if (toDate && isValidDateString(toDate)) {
            dateFilter = { [Op.lte]: toDate };
        }

        if (dateFilter) {
            whereClause.date = dateFilter;
        }

        const hasValidStatusFilter = Boolean(status && ['open', 'done', 'migrated', 'cancelled'].includes(status));
        if (hasValidStatusFilter) {
            whereClause.status = status;
        }

        const rawQuery = q ? String(q).trim().slice(0, 100) : '';
        const escaped = rawQuery ? rawQuery.replace(/[%_\\]/g, '\\$&') : '';
        if (escaped) {
            whereClause.content = { [Op.iLike]: `%${escaped}%` };
        }

        const hasCardFilter = Boolean(cardId && Number.isInteger(Number(cardId)));
        const include = buildEntryIncludes(hasCardFilter ? { cardId: Number(cardId) } : undefined);
        let cardQueryOptions = {};
        if (hasCardFilter) {
            // Filter before LIMIT and keep card visibility and link matching in the same query.
            whereClause[Op.and] = sequelize.literal(`EXISTS (
                SELECT 1
                FROM "AgendaEntryContacts" AS "link"
                JOIN "BusinessCards" AS "card" ON "card"."id" = "link"."cardId"
                WHERE "link"."entryId" = "AgendaEntry"."id"
                  AND "link"."cardId" = $agendaSearchCardId
                  AND "card"."deletedAt" IS NULL
                  AND ("card"."visibility" = 'public' OR "card"."ownerId" = $agendaSearchActorId)
            )`);
            cardQueryOptions = {
                bind: { agendaSearchCardId: Number(cardId), agendaSearchActorId: access.actorUserId },
            };
        }

        const shouldSearchPageNotes = Boolean(escaped) && !hasCardFilter && !hasValidStatusFilter;

        const [entries, freeformMatchedPages, privateMatchedPages] = await Promise.all([
            AgendaEntry.findAll({
                ...cardQueryOptions,
                where: whereClause,
                include,
                order: [
                    ['date', 'DESC'],
                    ['timeSlot', 'ASC'],
                    ['id', 'DESC'],
                ],
                limit: 100,
            }),
            shouldSearchPageNotes
                ? AgendaPage.findAll({
                      attributes: ['id', 'date', 'freeformNotes'],
                      where: {
                          ownerId,
                          ...(dateFilter ? { date: dateFilter } : {}),
                          freeformNotes: { [Op.iLike]: `%${escaped}%` },
                      },
                      order: [['date', 'DESC']],
                      limit: 50,
                  })
                : Promise.resolve([]),
            shouldSearchPageNotes && isOwner
                ? AgendaPage.findAll({
                      attributes: ['id', 'date', 'privateNotes'],
                      where: {
                          ownerId,
                          ...(dateFilter ? { date: dateFilter } : {}),
                          privateNotes: { [Op.iLike]: `%${escaped}%` },
                      },
                      order: [['date', 'DESC']],
                      limit: 50,
                  })
                : Promise.resolve([]),
        ]);

        // 1-to-1 length-preserving Turkish case folding so match offsets map directly to original text
        const foldText = (val) =>
            String(val || '')
                .replace(/İ/g, 'i')
                .replace(/I/g, 'i')
                .replace(/ı/g, 'i')
                .toLowerCase();
        const foldedQ = foldText(rawQuery);
        const buildSnippet = (text) => {
            const str = String(text || '').trim();
            if (!str) return '';
            const foldedStr = foldText(str);
            let idx = foldedStr.indexOf(foldedQ);
            if (idx === -1) {
                idx = str.toLowerCase().indexOf(rawQuery.toLowerCase());
            }
            if (idx === -1) return str.slice(0, 140);
            const start = Math.max(0, idx - 45);
            const end = Math.min(str.length, idx + rawQuery.length + 75);
            return `${start > 0 ? '…' : ''}${str.slice(start, end).replace(/\s+/g, ' ')}${end < str.length ? '…' : ''}`;
        };

        const combinedPageHits = [
            ...freeformMatchedPages.map((p) => ({
                id: p.id,
                date: p.date,
                matchedIn: 'freeform',
                isPrivateMatch: false,
                hasPrivateMatch: false,
                snippet: buildSnippet(p.freeformNotes),
            })),
            ...privateMatchedPages.map((p) => ({
                id: p.id,
                date: p.date,
                matchedIn: 'private',
                isPrivateMatch: true,
                hasPrivateMatch: true,
                snippet: buildSnippet(p.privateNotes),
            })),
        ];

        const pages = combinedPageHits
            .sort((a, b) => b.date.localeCompare(a.date) || a.matchedIn.localeCompare(b.matchedIn))
            .slice(0, 50);

        return {
            entries: entries.map((e) => sanitizeEntryForAccess(e, access)),
            pages,
        };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA SEARCH ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_SEARCH_FAILED');
    }
}

async function getYearOverview({ access, params }) {
    try {
        const { ownerId, isOwner } = access;
        const year = Number(params.year);
        if (!Number.isInteger(year) || year < 2000 || year > 2100) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_YEAR');
        }

        const startDate = `${year}-01-01`;
        const endDate = `${year}-12-31`;

        const [entryCounts, pagesWithNotes] = await Promise.all([
            AgendaEntry.findAll({
                attributes: ['date', 'status', [sequelize.fn('COUNT', sequelize.col('id')), 'cnt']],
                where: entryScope(access, {
                    deletedAt: null,
                    date: { [Op.between]: [startDate, endDate] },
                }),
                group: ['date', 'status'],
                raw: true,
            }),
            AgendaPage.findAll({
                attributes: ['date'],
                where: {
                    ownerId,
                    date: { [Op.between]: [startDate, endDate] },
                    [Op.or]: [
                        sequelize.where(sequelize.fn('LENGTH', sequelize.fn('TRIM', sequelize.col('freeformNotes'))), {
                            [Op.gt]: 0,
                        }),
                        ...(isOwner
                            ? [
                                  sequelize.where(
                                      sequelize.fn('LENGTH', sequelize.fn('TRIM', sequelize.col('privateNotes'))),
                                      { [Op.gt]: 0 },
                                  ),
                              ]
                            : []),
                    ],
                },
                raw: true,
            }),
        ]);

        const daysMap = {};
        const monthsSummary = Array.from({ length: 12 }, (_, idx) => ({
            month: idx + 1,
            totalEntries: 0,
            openEntries: 0,
            doneEntries: 0,
            activeDays: 0,
        }));

        for (const row of entryCounts) {
            const cnt = Number(row.cnt) || 0;
            if (!daysMap[row.date]) {
                daysMap[row.date] = { total: 0, open: 0, done: 0, hasNotes: false };
            }
            daysMap[row.date].total += cnt;
            if (row.status === 'open') daysMap[row.date].open += cnt;
            if (row.status === 'done') daysMap[row.date].done += cnt;
        }

        for (const p of pagesWithNotes) {
            if (!daysMap[p.date]) {
                daysMap[p.date] = { total: 0, open: 0, done: 0, hasNotes: true };
            } else {
                daysMap[p.date].hasNotes = true;
            }
        }

        Object.entries(daysMap).forEach(([dateStr, info]) => {
            const mIdx = Number(dateStr.slice(5, 7)) - 1;
            if (monthsSummary[mIdx]) {
                monthsSummary[mIdx].totalEntries += info.total;
                monthsSummary[mIdx].openEntries += info.open;
                monthsSummary[mIdx].doneEntries += info.done;
                monthsSummary[mIdx].activeDays += 1;
            }
        });

        return {
            year,
            months: monthsSummary,
            days: daysMap,
        };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA YEAR OVERVIEW ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_YEAR_OVERVIEW_FAILED');
    }
}

async function getContactAgendaHistory({ access, params }) {
    try {
        const cardId = Number(params.cardId);
        if (!Number.isInteger(cardId) || cardId <= 0) {
            throw new AgendaError('invalid', 'INVALID_CARD_ID');
        }

        // Strict KVKK guard: only return agenda entries owned by access.ownerId
        const entries = await AgendaEntry.findAll({
            where: entryScope(access, {
                deletedAt: null,
            }),
            include: [
                { model: User, as: 'createdBy', attributes: ['id', 'username', 'displayName'] },
                {
                    model: AgendaEntryContact,
                    as: 'contactLinks',
                    where: { cardId },
                    required: true,
                },
                { model: Tag, as: 'tags', attributes: ['id', 'name', 'color'], through: { attributes: [] } },
            ],
            order: [
                ['date', 'DESC'],
                ['timeSlot', 'ASC'],
                ['id', 'DESC'],
            ],
            limit: 50,
        });

        return {
            entries: entries.map((e) => sanitizeEntryForAccess(e, access)),
        };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA CONTACT HISTORY ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_CONTACT_HISTORY_FAILED');
    }
}

async function getAgendaAuditLogs({ access, query, actor }) {
    try {
        const { ownerId, isOwner } = access;
        // Strict owner-only enforcement
        if (!isOwner || Number(ownerId) !== Number(actor.userId)) {
            throw new AgendaError('forbidden', 'AGENDA_OWNER_ONLY');
        }

        const rawLimit = Number(query.limit);
        const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
        const actionFilter = typeof query.action === 'string' ? query.action.trim() : '';

        if (actionFilter && !ALLOWED_AGENDA_AUDIT_ACTIONS.has(actionFilter)) {
            throw new AgendaError('invalid', 'INVALID_AUDIT_ACTION_FILTER');
        }

        const allowedActionCond = actionFilter || { [Op.in]: [...ALLOWED_AGENDA_AUDIT_ACTIONS] };

        const candidateLogs = await AuditLog.findAll({
            where: {
                action: allowedActionCond,
                [Op.or]: [
                    { details: { [Op.like]: `%ownerId=${ownerId},%` } },
                    { details: { [Op.like]: `%ownerId=${ownerId})` } },
                    { details: { [Op.like]: `Ajanda vekâleti tanımlandı: principal=${ownerId} -> %` } },
                    {
                        details: {
                            [Op.like]: `Ajanda vekâleti sonlandırıldı (%principal=${ownerId},%`,
                        },
                    },
                ],
            },
            include: [
                {
                    model: User,
                    as: 'user',
                    attributes: ['id', 'username', 'displayName'],
                },
            ],
            order: [
                ['createdAt', 'DESC'],
                ['id', 'DESC'],
            ],
            limit: Math.min(limit * 2, 200),
        });

        const logs = candidateLogs.filter((logItem) => belongsToAgendaOwner(logItem, ownerId)).slice(0, limit);

        return {
            logs: logs.map((logItem) => ({
                id: logItem.id,
                action: logItem.action,
                details: logItem.details,
                createdAt: logItem.createdAt,
                actor: logItem.user
                    ? {
                          id: logItem.user.id,
                          username: logItem.user.username,
                          displayName: logItem.user.displayName,
                          isSubstitute: Number(logItem.user.id) !== Number(ownerId),
                      }
                    : null,
            })),
        };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA AUDIT LOGS ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_AUDIT_LOGS_LOAD_FAILED');
    }
}

module.exports = { searchAgenda, getYearOverview, getContactAgendaHistory, getAgendaAuditLogs };
