const { entryScope, findEntryForUpdate } = require('../entryQueries');
const { Op } = require('sequelize');

const { isReversedTimeRange, isValidDateString, isValidTime } = require('../dateTime');
const { parseInlineSyntax } = require('../inlineSyntax');
const { formatApprovalNote, getEntryStatusChanges, getScheduleApprovalChanges } = require('../entryState');
const { sequelize, AgendaEntry, AgendaEntryContact, AgendaEntryTag, BusinessCard, Tag } = require('../../models');
const { AgendaError } = require('./errors');
const { buildEntryIncludes, sanitizeEntryForAccess } = require('../entryAccess');

const MAX_CONTENT_LENGTH = 5000;

async function createEntry({ access, body, actor, audit }) {
    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = access;
        const {
            date,
            content,
            timeSlot: rawTimeSlot,
            endTime: rawEndTime,
            entryType: rawEntryType,
            priority: rawPriority,
            isPrivate: rawIsPrivate,
            reminderAt: rawReminderAt,
            contactIds,
            contactSnapshots,
            tagIds,
            requestApproval,
            approvalStatus: rawApprovalStatus,
            approvalNote: rawApprovalNote,
        } = body;

        if (!isValidDateString(date)) {
            throw new AgendaError('invalid', 'INVALID_AGENDA_DATE');
        }
        if (!content || !String(content).trim()) {
            throw new AgendaError('invalid', 'AGENDA_CONTENT_REQUIRED');
        }
        if (String(content).length > MAX_CONTENT_LENGTH) {
            throw new AgendaError('invalid', 'AGENDA_CONTENT_TOO_LONG');
        }

        if (!isOwner && rawIsPrivate === true) {
            throw new AgendaError('forbidden', 'AGENDA_OWNER_ONLY');
        }

        const parsed = parseInlineSyntax(content, date);
        const finalTimeSlot = rawTimeSlot !== undefined ? rawTimeSlot : parsed.timeSlot;
        if (finalTimeSlot && !isValidTime(finalTimeSlot)) {
            throw new AgendaError('invalid', 'INVALID_TIME_SLOT');
        }
        const finalEndTime = rawEndTime || null;
        if (finalEndTime && !isValidTime(finalEndTime)) {
            throw new AgendaError('invalid', 'INVALID_TIME_SLOT');
        }
        if (isReversedTimeRange(finalTimeSlot, finalEndTime)) {
            throw new AgendaError('invalid', 'INVALID_TIME_RANGE');
        }

        const allowedTypes = ['schedule', 'call', 'note', 'task', 'follow_up'];
        const finalType = allowedTypes.includes(rawEntryType)
            ? rawEntryType
            : parsed.entryType || (finalTimeSlot ? 'schedule' : 'note');

        const finalPriority = Math.min(5, Math.max(1, Number(rawPriority) || 3));
        const finalReminderAt = rawReminderAt ? new Date(rawReminderAt) : parsed.reminderAt;
        if (rawReminderAt && Number.isNaN(finalReminderAt.getTime())) {
            throw new AgendaError('invalid', 'INVALID_REMINDER_DATE');
        }

        const wantsApproval = requestApproval === true || rawApprovalStatus === 'pending_approval';
        const cleanApprovalNote = formatApprovalNote(rawApprovalNote, null);

        const entry = await AgendaEntry.create(
            {
                ownerId,
                createdByUserId: actorUserId,
                updatedByUserId: actorUserId,
                date,
                timeSlot: finalTimeSlot || null,
                endTime: finalEndTime,
                entryType: finalType,
                content: parsed.cleanContent,
                status: 'open',
                priority: finalPriority,
                reminderAt: finalReminderAt && !Number.isNaN(finalReminderAt.getTime()) ? finalReminderAt : null,
                isPrivate: isOwner ? Boolean(rawIsPrivate) : false,
                approvalStatus: wantsApproval ? 'pending_approval' : 'none',
                approvalNote: wantsApproval ? cleanApprovalNote : null,
            },
            { transaction: t },
        );

        // Link contacts via cardIds (only cards accessible to the actor and agenda owner)
        const linkedCardIds = Array.isArray(contactIds)
            ? [...new Set(contactIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))].slice(0, 20)
            : [];

        const contactRowsToInsert = [];

        if (linkedCardIds.length > 0) {
            const accessibleCards = await BusinessCard.findAll({
                where: {
                    id: { [Op.in]: linkedCardIds },
                    deletedAt: null,
                    [Op.and]: [
                        ...(actor?.role === 'admin'
                            ? []
                            : [{ [Op.or]: [{ ownerId: actorUserId }, { visibility: 'public' }] }]),
                        { [Op.or]: [{ ownerId }, { visibility: 'public' }] },
                    ],
                },
                transaction: t,
            });

            if (accessibleCards.length !== linkedCardIds.length) {
                throw new AgendaError('forbidden', 'AGENDA_CONTACT_NOT_ACCESSIBLE_FOR_OWNER');
            }

            for (const card of accessibleCards) {
                const displayName = (
                    `${card.firstName || ''} ${card.lastName || ''}`.trim() ||
                    card.company ||
                    `#${card.id}`
                ).slice(0, 255);
                contactRowsToInsert.push({
                    entryId: entry.id,
                    cardId: card.id,
                    displayNameSnapshot: displayName,
                });
            }
        }

        if (Array.isArray(contactSnapshots)) {
            for (const snap of contactSnapshots.slice(0, 20)) {
                const name = (typeof snap === 'string' ? snap.trim() : String(snap?.displayName || '').trim()).slice(
                    0,
                    255,
                );
                if (name) {
                    contactRowsToInsert.push({
                        entryId: entry.id,
                        cardId: null,
                        displayNameSnapshot: name,
                    });
                }
            }
        }

        if (contactRowsToInsert.length > 0) {
            await AgendaEntryContact.bulkCreate(contactRowsToInsert, { transaction: t });
        }

        // Link tags via tagIds and inline #tag names — strictly verified against ownerId/global tags (prevents Tag IDOR)
        const candidateTagIds = Array.isArray(tagIds)
            ? [...new Set(tagIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))].slice(0, 20)
            : [];

        const tagOrConditions = [];
        if (candidateTagIds.length > 0) {
            tagOrConditions.push({ id: { [Op.in]: candidateTagIds } });
        }
        if (parsed.inlineTagNames.length > 0) {
            tagOrConditions.push({ name: { [Op.in]: parsed.inlineTagNames } });
        }

        if (tagOrConditions.length > 0) {
            const verifiedTags = await Tag.findAll({
                where: {
                    [Op.and]: [
                        { [Op.or]: tagOrConditions },
                        { [Op.or]: [{ ownerId }, { ownerId: actorUserId }, { ownerId: null }] },
                    ],
                },
                transaction: t,
            });

            if (verifiedTags.length > 0) {
                await AgendaEntryTag.bulkCreate(
                    verifiedTags.map((tag) => ({ entryId: entry.id, tagId: tag.id })),
                    { transaction: t, ignoreDuplicates: true },
                );
            }
        }

        await t.commit();

        const fullEntry = await AgendaEntry.findByPk(entry.id, {
            include: buildEntryIncludes(),
        });

        await audit({
            action: 'AGENDA_ENTRY_CREATE',
            sourceType: 'agenda_entry',
            sourceId: entry.id,
            details: `Ajanda kaydı eklendi (${date}, id=${entry.id}, ownerId=${ownerId}, actorId=${actorUserId})`,
        });

        return sanitizeEntryForAccess(fullEntry, access);
    } catch (error) {
        if (!t.finished) await t.rollback();
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA CREATE ENTRY ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_ENTRY_CREATE_FAILED');
    }
}

async function updateEntry({ access, params, body, audit }) {
    const entryId = Number(params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) {
        throw new AgendaError('invalid', 'INVALID_ENTRY_ID');
    }

    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = access;
        const entry = await findEntryForUpdate(access, entryId, t);

        // Return 404 if not found OR if substitute probes an isPrivate entry
        if (!entry) {
            throw new AgendaError('notFound', 'AGENDA_ENTRY_NOT_FOUND');
        }

        const { content, timeSlot, endTime, entryType, status, priority, isPrivate, reminderAt, date } = body;

        // Substitute restrictions
        if (!isOwner) {
            if (isPrivate !== undefined) {
                throw new AgendaError('forbidden', 'AGENDA_OWNER_ONLY');
            }

            const isEditingFieldsOtherThanStatus =
                content !== undefined ||
                timeSlot !== undefined ||
                endTime !== undefined ||
                entryType !== undefined ||
                priority !== undefined ||
                reminderAt !== undefined ||
                date !== undefined;

            if (isEditingFieldsOtherThanStatus && Number(entry.createdByUserId) !== Number(actorUserId)) {
                throw new AgendaError('forbidden', 'SUBSTITUTE_CANNOT_EDIT_OWNER_TEXT');
            }
        }

        const previousSchedule = { date: entry.date, timeSlot: entry.timeSlot, endTime: entry.endTime };

        if (date !== undefined) {
            if (!isValidDateString(date)) {
                throw new AgendaError('invalid', 'INVALID_AGENDA_DATE');
            }
            entry.date = date;
        }
        if (timeSlot !== undefined) {
            if (timeSlot !== null && timeSlot !== '' && !isValidTime(timeSlot)) {
                throw new AgendaError('invalid', 'INVALID_TIME_SLOT');
            }
            entry.timeSlot = timeSlot || null;
        }
        if (endTime !== undefined) {
            if (endTime !== null && endTime !== '' && !isValidTime(endTime)) {
                throw new AgendaError('invalid', 'INVALID_TIME_SLOT');
            }
            entry.endTime = endTime || null;
        }
        if (isReversedTimeRange(entry.timeSlot, entry.endTime)) {
            throw new AgendaError('invalid', 'INVALID_TIME_RANGE');
        }
        Object.assign(entry, getScheduleApprovalChanges(entry, previousSchedule, isOwner));
        if (content !== undefined) {
            if (!String(content).trim()) {
                throw new AgendaError('invalid', 'AGENDA_CONTENT_REQUIRED');
            }
            if (String(content).length > MAX_CONTENT_LENGTH) {
                throw new AgendaError('invalid', 'AGENDA_CONTENT_TOO_LONG');
            }
            entry.content = String(content).trim();
        }
        if (entryType !== undefined) {
            const allowedTypes = ['schedule', 'call', 'note', 'task', 'follow_up'];
            if (allowedTypes.includes(entryType)) entry.entryType = entryType;
        }
        if (status !== undefined) {
            const changes = getEntryStatusChanges(entry, status);
            if (!changes) {
                throw new AgendaError('invalid', 'INVALID_AGENDA_STATUS');
            }
            Object.assign(entry, changes);
        }
        if (priority !== undefined) {
            entry.priority = Math.min(5, Math.max(1, Number(priority) || 3));
        }
        if (isOwner && isPrivate !== undefined) {
            entry.isPrivate = Boolean(isPrivate);
        }
        if (reminderAt !== undefined) {
            const prevRemMs = entry.reminderAt ? new Date(entry.reminderAt).getTime() : null;
            if (reminderAt === null || reminderAt === '') {
                entry.reminderAt = null;
                if (prevRemMs !== null) {
                    entry.reminderSent = false;
                }
            } else {
                const parsedRem = new Date(reminderAt);
                if (Number.isNaN(parsedRem.getTime())) {
                    throw new AgendaError('invalid', 'INVALID_REMINDER_DATE');
                }
                const nextRemMs = parsedRem.getTime();
                entry.reminderAt = parsedRem;
                if (prevRemMs !== nextRemMs) {
                    entry.reminderSent = false;
                }
            }
        }

        entry.updatedByUserId = actorUserId;
        await entry.save({ transaction: t });
        await t.commit();

        const fullEntry = await AgendaEntry.findOne({
            where: entryScope(access, {
                id: entry.id,

                deletedAt: null,
            }),
            include: buildEntryIncludes(),
        });

        await audit({
            action: 'AGENDA_ENTRY_UPDATE',
            sourceType: 'agenda_entry',
            sourceId: entry.id,
            details: `Ajanda kaydı güncellendi (id=${entry.id}, status=${entry.status}, ownerId=${ownerId}, actorId=${actorUserId})`,
        });

        return sanitizeEntryForAccess(fullEntry, access);
    } catch (error) {
        if (!t.finished) await t.rollback();
        if (error instanceof AgendaError) throw error;
        if (error.name === 'SequelizeUniqueConstraintError') {
            throw new AgendaError('conflict', 'AGENDA_DUPLICATE_MIGRATED_ENTRY');
        }
        console.error('[AGENDA UPDATE ENTRY ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_ENTRY_UPDATE_FAILED');
    }
}

async function deleteEntry({ access, params, query, audit }) {
    const entryId = Number(params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) {
        throw new AgendaError('invalid', 'INVALID_ENTRY_ID');
    }

    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = access;
        const entry = await findEntryForUpdate(access, entryId, t);

        if (!entry) {
            throw new AgendaError('notFound', 'AGENDA_ENTRY_NOT_FOUND');
        }

        const isPermanent = query.permanent === 'true';

        if (!isOwner) {
            if (isPermanent) {
                throw new AgendaError('forbidden', 'SUBSTITUTE_CANNOT_PERMANENT_DELETE');
            }
            if (Number(entry.createdByUserId) !== Number(actorUserId)) {
                throw new AgendaError('forbidden', 'SUBSTITUTE_CANNOT_DELETE_OWNER_ENTRY');
            }
        }

        if (isOwner && isPermanent) {
            await entry.destroy({ transaction: t });
        } else {
            entry.deletedAt = new Date();
            entry.updatedByUserId = actorUserId;
            await entry.save({ transaction: t });
        }

        await t.commit();

        await audit({
            action: 'AGENDA_ENTRY_DELETE',
            sourceType: 'agenda_entry',
            sourceId: entryId,
            details: `Ajanda kaydı silindi (id=${entryId}, permanent=${isPermanent}, ownerId=${ownerId}, actorId=${actorUserId})`,
        });

        return { messageCode: 'AGENDA_ENTRY_DELETED', id: entryId };
    } catch (error) {
        if (!t.finished) await t.rollback();
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA DELETE ENTRY ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_ENTRY_DELETE_FAILED');
    }
}

async function restoreEntry({ access, params, audit }) {
    const entryId = Number(params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) {
        throw new AgendaError('invalid', 'INVALID_ENTRY_ID');
    }

    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = access;
        const entry = await findEntryForUpdate(access, entryId, t, { deleted: true });

        if (!entry) {
            throw new AgendaError('notFound', 'AGENDA_ENTRY_NOT_FOUND');
        }

        if (!isOwner && Number(entry.createdByUserId) !== Number(actorUserId)) {
            throw new AgendaError('forbidden', 'SUBSTITUTE_CANNOT_RESTORE_OWNER_ENTRY');
        }

        entry.deletedAt = null;
        entry.updatedByUserId = actorUserId;
        await entry.save({ transaction: t });

        const fullEntry = await AgendaEntry.findOne({
            where: entryScope(access, {
                id: entry.id,

                deletedAt: null,
            }),
            include: buildEntryIncludes(),
            transaction: t,
        });

        const responsePayload = sanitizeEntryForAccess(fullEntry || entry, access);
        await t.commit();

        await audit({
            action: 'AGENDA_ENTRY_RESTORE',
            sourceType: 'agenda_entry',
            sourceId: entryId,
            details: `Silinen ajanda kaydı geri yüklendi (id=${entryId}, ownerId=${ownerId}, actorId=${actorUserId})`,
        });

        return responsePayload;
    } catch (error) {
        if (!t.finished) await t.rollback();
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA RESTORE ENTRY ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_ENTRY_RESTORE_FAILED');
    }
}

module.exports = { createEntry, updateEntry, deleteEntry, restoreEntry };
