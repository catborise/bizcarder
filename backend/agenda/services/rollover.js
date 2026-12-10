const { entryScope } = require('../entryQueries');
const crypto = require('crypto');

const { Op } = require('sequelize');

const { addDays, dateDistanceMs, isValidDateString } = require('../dateTime');

const { getReusedCloneChanges, getRolloverApprovalChanges, getRolloverSourceChanges } = require('../entryState');
const { sequelize, AgendaEntry, AgendaEntryContact, AgendaEntryTag } = require('../../models');
const { AgendaError } = require('./errors');

const ROLLOVER_UNDO_TTL_MS = 30 * 1000;
const rolloverUndoBatches = new Map();

function pruneExpiredRolloverBatches() {
    const now = Date.now();
    for (const [token, batch] of rolloverUndoBatches.entries()) {
        if (!batch || now > batch.expiresAt) {
            rolloverUndoBatches.delete(token);
        }
    }
}

async function migrateUnfinishedEntries({ access, body, audit }) {
    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = access;
        const { fromDate, toDate: rawToDate, entryIds, clearScheduleTimes } = body;

        if (!isValidDateString(fromDate)) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_DATE');
        }

        if (rawToDate !== undefined && rawToDate !== null && rawToDate !== '' && !isValidDateString(rawToDate)) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_DATE');
        }
        const toDate = rawToDate ? rawToDate : addDays(fromDate, 1);
        if (toDate === fromDate) {
            throw new AgendaError('invalid', 'MIGRATE_TARGET_SAME_DATE');
        }
        if (toDate < fromDate) {
            throw new AgendaError('invalid', 'MIGRATE_TARGET_PAST_DATE');
        }

        let selectedIds = null;
        if (entryIds !== undefined) {
            if (!Array.isArray(entryIds)) {
                throw new AgendaError('invalid', 'INVALID_ENTRY_IDS');
            }
            if (entryIds.length > 200) {
                throw new AgendaError('invalid', 'TOO_MANY_ENTRIES_SELECTED');
            }
            selectedIds = [...new Set(entryIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
            if (selectedIds.length === 0) {
                throw new AgendaError('invalid', 'MIGRATE_NO_ENTRIES_SELECTED');
            }
        }

        const dateDeltaMs = dateDistanceMs(fromDate, toDate);

        // Lock source rows first (without outer join includes)
        const lockedSources = await AgendaEntry.findAll({
            where: entryScope(access, {
                date: fromDate,
                status: 'open',
                deletedAt: null,
                ...(selectedIds ? { id: { [Op.in]: selectedIds } } : {}),
            }),
            order: [
                ['timeSlot', 'ASC'],
                ['sortOrder', 'ASC'],
                ['id', 'ASC'],
            ],
            lock: t.LOCK.UPDATE,
            transaction: t,
        });

        const migratedIds = [];
        const sourceIds = [];
        const sourceSnapshots = [];
        const createdClones = [];
        const reusedClones = [];

        for (const source of lockedSources) {
            const [contactLinks, tags] = await Promise.all([
                AgendaEntryContact.findAll({ where: { entryId: source.id }, transaction: t }),
                source.getTags({ transaction: t }),
            ]);

            const existingClone = await AgendaEntry.findOne({
                where: {
                    migratedFromEntryId: source.id,
                    date: toDate,
                },
                lock: t.LOCK.UPDATE,
                transaction: t,
            });

            const shouldClearTime =
                Boolean(clearScheduleTimes) && (source.entryType === 'schedule' || Boolean(source.timeSlot));
            let migratedReminderAt = null;
            if (source.reminderAt) {
                const origRem = new Date(source.reminderAt);
                if (!Number.isNaN(origRem.getTime())) {
                    migratedReminderAt = new Date(origRem.getTime() + dateDeltaMs);
                }
            }

            let previousProposal;
            if (!existingClone) {
                const approval = getRolloverApprovalChanges(source, shouldClearTime);
                // CRITICAL SECURITY FIX (K3): Preserve original createdByUserId so a substitute rolling over
                // the principal's entry cannot gain authorship to edit/delete the principal's text on the next day!
                const clone = await AgendaEntry.create(
                    {
                        ownerId,
                        createdByUserId: source.createdByUserId,
                        updatedByUserId: actorUserId,
                        date: toDate,
                        timeSlot: shouldClearTime ? null : source.timeSlot,
                        endTime: shouldClearTime ? null : source.endTime,
                        entryType: source.entryType,
                        content: source.content,
                        status: 'open',
                        priority: source.priority,
                        reminderAt: migratedReminderAt,
                        reminderSent: false,
                        migratedFromEntryId: source.id,
                        isPrivate: source.isPrivate,
                        sortOrder: source.sortOrder,
                        ...approval.target,
                    },
                    { transaction: t },
                );

                if (approval.source) {
                    previousProposal = {
                        approvalStatus: source.approvalStatus,
                        proposedDate: source.proposedDate,
                        proposedTimeSlot: source.proposedTimeSlot,
                        proposedEndTime: source.proposedEndTime,
                    };
                    await source.update(approval.source, { transaction: t });
                }

                if (contactLinks.length > 0) {
                    await AgendaEntryContact.bulkCreate(
                        contactLinks.map((link) => ({
                            entryId: clone.id,
                            cardId: link.cardId,
                            displayNameSnapshot: link.displayNameSnapshot,
                        })),
                        { transaction: t },
                    );
                }

                if (tags.length > 0) {
                    await AgendaEntryTag.bulkCreate(
                        tags.map((tag) => ({ entryId: clone.id, tagId: tag.id })),
                        { transaction: t, ignoreDuplicates: true },
                    );
                }

                migratedIds.push(clone.id);
                createdClones.push({
                    id: clone.id,
                    updatedAtMs: new Date(clone.updatedAt).getTime(),
                });
            } else {
                const prevCloneSnapshot = {
                    id: existingClone.id,
                    prevDeletedAt: existingClone.deletedAt ? new Date(existingClone.deletedAt).toISOString() : null,
                    prevStatus: existingClone.status,
                    prevIsPrivate: Boolean(existingClone.isPrivate),
                    prevUpdatedByUserId: existingClone.updatedByUserId,
                };
                // Never downgrade privacy on an existing target clone (Kritik-3)
                const { changes, restored } = getReusedCloneChanges(existingClone, source, isOwner, actorUserId);
                Object.assign(existingClone, changes);
                if (restored) migratedIds.push(existingClone.id);
                await existingClone.save({ transaction: t });
                reusedClones.push({
                    ...prevCloneSnapshot,
                    updatedAtMs: new Date(existingClone.updatedAt).getTime(),
                });
            }

            Object.assign(source, getRolloverSourceChanges(toDate));
            source.updatedByUserId = actorUserId;
            await source.save({ transaction: t });
            sourceIds.push(source.id);
            sourceSnapshots.push({
                id: source.id,
                updatedAtMs: new Date(source.updatedAt).getTime(),
                previousProposal,
            });
        }

        await audit({
            action: 'AGENDA_ENTRIES_MIGRATE',
            details: `${sourceIds.length} tamamlanmayan kayıt ${fromDate} -> ${toDate} tarihine devredildi (ownerId=${ownerId}, actorId=${actorUserId})`,
            transaction: t,
        });

        await t.commit();

        pruneExpiredRolloverBatches();
        let undoToken = null;
        if (sourceSnapshots.length > 0) {
            undoToken = crypto.randomBytes(24).toString('hex');
            rolloverUndoBatches.set(undoToken, {
                ownerId: Number(ownerId),
                actorUserId: Number(actorUserId),
                fromDate,
                toDate,
                expiresAt: Date.now() + ROLLOVER_UNDO_TTL_MS,
                sourceSnapshots,
                createdClones,
                reusedClones,
            });
        }

        return {
            messageCode: 'AGENDA_ENTRIES_MIGRATED',
            fromDate,
            toDate,
            migratedCount: sourceIds.length,
            sourceIds,
            createdCloneIds: migratedIds,
            undoToken,
        };
    } catch (error) {
        if (!t.finished) await t.rollback();
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA MIGRATE ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_MIGRATE_FAILED');
    }
}

async function undoMigrateEntries({ access, body, audit }) {
    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId } = access;
        const { undoToken } = body;

        pruneExpiredRolloverBatches();
        const batch = typeof undoToken === 'string' && undoToken ? rolloverUndoBatches.get(undoToken) : null;
        if (!batch || Date.now() > batch.expiresAt) {
            throw new AgendaError('notFound', 'AGENDA_MIGRATE_UNDO_EXPIRED_OR_INVALID');
        }

        if (Number(batch.ownerId) !== Number(ownerId) || Number(batch.actorUserId) !== Number(actorUserId)) {
            throw new AgendaError('forbidden', 'AGENDA_MIGRATE_UNDO_FORBIDDEN');
        }

        const { fromDate, toDate, sourceSnapshots, createdClones, reusedClones } = batch;
        const expectedSourceMap = new Map(sourceSnapshots.map((s) => [Number(s.id), s]));
        const expectedCreatedMap = new Map(createdClones.map((c) => [Number(c.id), c]));
        const expectedReusedMap = new Map(reusedClones.map((c) => [Number(c.id), c]));

        const lockedSources = await AgendaEntry.findAll({
            where: entryScope(access, {
                id: { [Op.in]: [...expectedSourceMap.keys()] },
            }),
            lock: t.LOCK.UPDATE,
            transaction: t,
        });

        if (lockedSources.length !== expectedSourceMap.size) {
            throw new AgendaError('conflict', 'AGENDA_MIGRATE_UNDO_CONFLICT');
        }

        for (const source of lockedSources) {
            const snap = expectedSourceMap.get(Number(source.id));
            if (
                !snap ||
                source.deletedAt !== null ||
                source.date !== fromDate ||
                source.status !== 'migrated' ||
                source.migratedToDate !== toDate ||
                new Date(source.updatedAt).getTime() !== snap.updatedAtMs
            ) {
                throw new AgendaError('conflict', 'AGENDA_MIGRATE_UNDO_CONFLICT');
            }
        }

        let lockedCreatedClones = [];
        if (expectedCreatedMap.size > 0) {
            lockedCreatedClones = await AgendaEntry.findAll({
                where: entryScope(access, {
                    id: { [Op.in]: [...expectedCreatedMap.keys()] },
                }),
                lock: t.LOCK.UPDATE,
                transaction: t,
            });

            if (lockedCreatedClones.length !== expectedCreatedMap.size) {
                throw new AgendaError('conflict', 'AGENDA_MIGRATE_UNDO_CONFLICT');
            }

            for (const clone of lockedCreatedClones) {
                const snap = expectedCreatedMap.get(Number(clone.id));
                if (
                    !snap ||
                    clone.deletedAt !== null ||
                    clone.date !== toDate ||
                    clone.status !== 'open' ||
                    new Date(clone.updatedAt).getTime() !== snap.updatedAtMs
                ) {
                    throw new AgendaError('conflict', 'AGENDA_MIGRATE_UNDO_CONFLICT');
                }
            }
        }

        let lockedReusedClones = [];
        if (expectedReusedMap.size > 0) {
            lockedReusedClones = await AgendaEntry.findAll({
                where: entryScope(access, {
                    id: { [Op.in]: [...expectedReusedMap.keys()] },
                }),
                lock: t.LOCK.UPDATE,
                transaction: t,
            });

            if (lockedReusedClones.length !== expectedReusedMap.size) {
                throw new AgendaError('conflict', 'AGENDA_MIGRATE_UNDO_CONFLICT');
            }

            for (const clone of lockedReusedClones) {
                const snap = expectedReusedMap.get(Number(clone.id));
                if (!snap || clone.date !== toDate || new Date(clone.updatedAt).getTime() !== snap.updatedAtMs) {
                    throw new AgendaError('conflict', 'AGENDA_MIGRATE_UNDO_CONFLICT');
                }
            }
        }

        const cloneIdsToDelete = lockedCreatedClones.map((c) => c.id);
        if (cloneIdsToDelete.length > 0) {
            await AgendaEntryContact.destroy({
                where: { entryId: { [Op.in]: cloneIdsToDelete } },
                transaction: t,
            });
            await AgendaEntryTag.destroy({
                where: { entryId: { [Op.in]: cloneIdsToDelete } },
                transaction: t,
            });
            await AgendaEntry.destroy({
                where: { id: { [Op.in]: cloneIdsToDelete } },
                transaction: t,
            });
        }

        for (const reused of lockedReusedClones) {
            const snap = expectedReusedMap.get(Number(reused.id));
            reused.deletedAt = snap.prevDeletedAt ? new Date(snap.prevDeletedAt) : null;
            reused.status = snap.prevStatus;
            reused.isPrivate = snap.prevIsPrivate;
            reused.updatedByUserId = snap.prevUpdatedByUserId;
            await reused.save({ transaction: t });
        }

        const revertedSourceIds = [];
        for (const source of lockedSources) {
            const { previousProposal } = expectedSourceMap.get(Number(source.id));
            Object.assign(source, getRolloverSourceChanges(null), previousProposal);
            source.updatedByUserId = actorUserId;
            await source.save({ transaction: t });
            revertedSourceIds.push(source.id);
        }

        await audit({
            action: 'AGENDA_ENTRIES_MIGRATE_UNDO',
            details: `${revertedSourceIds.length} kaydın ${fromDate} -> ${toDate} devir işlemi geri alındı (ownerId=${ownerId}, actorId=${actorUserId})`,
            transaction: t,
        });

        await t.commit();
        rolloverUndoBatches.delete(undoToken);

        return {
            messageCode: 'AGENDA_ENTRIES_MIGRATE_UNDONE',
            fromDate,
            toDate,
            revertedCount: revertedSourceIds.length,
            revertedSourceIds,
        };
    } catch (error) {
        if (!t.finished) await t.rollback();
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA UNDO MIGRATE ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_MIGRATE_UNDO_FAILED');
    }
}

module.exports = { migrateUnfinishedEntries, undoMigrateEntries };
