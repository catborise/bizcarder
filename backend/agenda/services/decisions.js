const { entryScope, findEntryForUpdate } = require('../entryQueries');
const { Op } = require('sequelize');

const { isReversedTimeRange } = require('../dateTime');

const { getDecisionChanges, getProposalChanges, isDecisionAction, validateProposalSchedule } = require('../entryState');
const { sequelize, AgendaEntry } = require('../../models');
const { AgendaError } = require('./errors');
const { buildEntryIncludes, sanitizeEntryForAccess } = require('../entryAccess');

async function getDecisions({ access, query }) {
    try {
        const rawStatus = String(query.status || 'pending_approval');
        const allowedStatuses = ['pending_approval', 'approved', 'rejected'];
        const page = Math.max(1, parseInt(query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 50));
        const offset = (page - 1) * limit;

        const whereClause = entryScope(access, { deletedAt: null, status: { [Op.ne]: 'migrated' } });

        if (rawStatus === 'all') {
            whereClause.approvalStatus = { [Op.in]: allowedStatuses };
        } else if (allowedStatuses.includes(rawStatus)) {
            whereClause.approvalStatus = rawStatus;
        } else {
            whereClause.approvalStatus = 'pending_approval';
        }

        const pendingWhere = entryScope(access, {
            deletedAt: null,
            status: { [Op.ne]: 'migrated' },
            approvalStatus: 'pending_approval',
        });

        const [{ rows, count }, pendingCount] = await Promise.all([
            AgendaEntry.findAndCountAll({
                where: whereClause,
                include: buildEntryIncludes(),
                distinct: true,
                order: [
                    ['date', 'ASC'],
                    ['timeSlot', 'ASC'],
                    ['createdAt', 'DESC'],
                ],
                limit,
                offset,
            }),
            AgendaEntry.count({ where: pendingWhere }),
        ]);

        const decisions = rows.map((entry) => sanitizeEntryForAccess(entry, access));

        return {
            decisions,
            totalCount: count,
            pendingCount,
            page,
            totalPages: Math.max(1, Math.ceil(count / limit)),
        };
    } catch (error) {
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA DECISIONS LIST ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_DECISIONS_LOAD_FAILED');
    }
}

async function proposeEntry({ access, params, body, audit }) {
    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId } = access;
        const entryId = Number(params.id);
        if (!Number.isInteger(entryId) || entryId <= 0) {
            throw new AgendaError('invalid', 'INVALID_ENTRY_ID');
        }

        const entry = await findEntryForUpdate(access, entryId, t);
        if (!entry) {
            throw new AgendaError('notFound', 'AGENDA_ENTRY_NOT_FOUND');
        }

        const proposal = body || {};
        const scheduleError = validateProposalSchedule(proposal);
        if (scheduleError) {
            throw new AgendaError('invalid', scheduleError);
        }
        if (isReversedTimeRange(proposal.proposedTimeSlot, proposal.proposedEndTime)) {
            throw new AgendaError('invalid', 'INVALID_TIME_RANGE');
        }

        const changes = getProposalChanges(entry, proposal);
        await entry.update({ ...changes, updatedByUserId: actorUserId }, { transaction: t });

        await t.commit();

        const fullEntry = await AgendaEntry.findByPk(entry.id, { include: buildEntryIncludes() });

        await audit({
            action: 'AGENDA_PROPOSAL_SUBMITTED',
            sourceType: 'agenda_entry',
            sourceId: entry.id,
            details: `Saat önerisi gönderildi (id=${entry.id}, target=${changes.proposedDate || entry.date} ${changes.proposedTimeSlot || ''}, ownerId=${ownerId}, actorId=${actorUserId})`,
        });

        return sanitizeEntryForAccess(fullEntry, access);
    } catch (error) {
        if (!t.finished) await t.rollback();
        if (error instanceof AgendaError) throw error;

        console.error('[AGENDA PROPOSE ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_PROPOSE_FAILED');
    }
}

async function decideEntry({ access, params, body, audit }) {
    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId } = access;
        const entryId = Number(params.id);
        if (!Number.isInteger(entryId) || entryId <= 0) {
            throw new AgendaError('invalid', 'INVALID_ENTRY_ID');
        }

        const proposal = body || {};
        const { action, expectedUpdatedAt } = proposal;
        if (!isDecisionAction(action)) {
            throw new AgendaError('invalid', 'INVALID_DECISION_ACTION');
        }

        const entry = await findEntryForUpdate(access, entryId, t);
        if (!entry) {
            throw new AgendaError('notFound', 'AGENDA_ENTRY_NOT_FOUND');
        }
        if (entry.approvalStatus !== 'pending_approval') {
            throw new AgendaError('conflict', 'DECISION_ALREADY_RESOLVED');
        }
        if (expectedUpdatedAt) {
            const expectedMs = new Date(expectedUpdatedAt).getTime();
            const actualMs = new Date(entry.updatedAt).getTime();
            if (!Number.isNaN(expectedMs) && expectedMs !== actualMs) {
                throw new AgendaError('conflict', 'DECISION_STALE_PROPOSAL');
            }
        }

        const scheduleError = validateProposalSchedule(proposal);
        if (scheduleError) {
            throw new AgendaError('invalid', scheduleError);
        }

        const updates = getDecisionChanges(entry, action, proposal);
        if (!updates) {
            throw new AgendaError('invalid', 'INVALID_TIME_RANGE');
        }

        await entry.update(
            { ...updates, approvedByUserId: actorUserId, approvedAt: new Date(), updatedByUserId: actorUserId },
            { transaction: t },
        );
        await t.commit();

        const fullEntry = await AgendaEntry.findByPk(entry.id, { include: buildEntryIncludes() });

        await audit({
            action: `AGENDA_DECISION_${action.toUpperCase()}`,
            sourceType: 'agenda_entry',
            sourceId: entry.id,
            details: `Yönetici kararı (${updates.approvalStatus}, id=${entry.id}, ${fullEntry.date} ${fullEntry.timeSlot || ''}, ownerId=${ownerId}, actorId=${actorUserId})`,
        });

        return sanitizeEntryForAccess(fullEntry, access);
    } catch (error) {
        if (!t.finished) await t.rollback();
        if (error instanceof AgendaError) throw error;

        console.error('[AGENDA DECISION ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_DECISION_FAILED');
    }
}

module.exports = { getDecisions, proposeEntry, decideEntry };
