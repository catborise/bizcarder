const { entryScope, findEntryForUpdate } = require('../entryQueries');
const { Op } = require('sequelize');

const { getCallOutcomeChanges, getReusedCloneChanges, isCallOutcome } = require('../entryState');
const {
    sequelize,
    AgendaEntry,
    AgendaEntryContact,
    AgendaEntryTag,
    BusinessCard,
    Interaction,
} = require('../../models');
const { AgendaError } = require('./errors');
const { buildEntryIncludes, sanitizeEntryForAccess } = require('../entryAccess');

async function recordCallOutcome({ access, params, body, actor, audit }) {
    const entryId = Number(params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) {
        throw new AgendaError('invalid', 'INVALID_ENTRY_ID');
    }

    const { outcome, outcomeNote } = body || {};
    if (!isCallOutcome(outcome)) {
        throw new AgendaError('invalid', 'INVALID_CALL_OUTCOME');
    }

    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = access;
        const entry = await findEntryForUpdate(access, entryId, t);

        if (!entry) {
            throw new AgendaError('notFound', 'AGENDA_ENTRY_NOT_FOUND');
        }

        const {
            changes,
            cleanContent: cleanBaseContent,
            followUpDate,
            errorCode,
        } = getCallOutcomeChanges(entry, outcome);
        if (errorCode) {
            throw new AgendaError(errorCode === 'AGENDA_CALL_ALREADY_RESOLVED' ? 'conflict' : 'invalid', errorCode);
        }
        let followUpEntryId = null;
        Object.assign(entry, changes);
        entry.updatedByUserId = actorUserId;
        await entry.save({ transaction: t });

        if (outcome === 'callback_tomorrow') {
            const [contactLinks, tags, existingClone] = await Promise.all([
                AgendaEntryContact.findAll({ where: { entryId: entry.id }, transaction: t }),
                entry.getTags({ transaction: t }),
                AgendaEntry.findOne({
                    where: {
                        migratedFromEntryId: entry.id,
                        date: followUpDate,
                    },
                    lock: t.LOCK.UPDATE,
                    transaction: t,
                }),
            ]);

            if (!existingClone) {
                const clone = await AgendaEntry.create(
                    {
                        ownerId,
                        createdByUserId: entry.createdByUserId,
                        updatedByUserId: actorUserId,
                        date: followUpDate,
                        timeSlot: null,
                        endTime: null,
                        entryType: 'call',
                        content: cleanBaseContent,
                        status: 'open',
                        priority: entry.priority,
                        migratedFromEntryId: entry.id,
                        isPrivate: entry.isPrivate,
                        sortOrder: entry.sortOrder,
                    },
                    { transaction: t },
                );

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

                followUpEntryId = clone.id;
            } else {
                const { changes: cloneChanges } = getReusedCloneChanges(existingClone, entry, isOwner, actorUserId);
                Object.assign(existingClone, cloneChanges);
                await existingClone.save({ transaction: t });
                followUpEntryId = existingClone.id;
            }
        }

        // Strict Privacy Guard: Never write private agenda outcomes to CRM InteractionLog
        let crmLogStatus = 'skipped_private';
        let loggedCardCount = 0;

        if (!entry.isPrivate) {
            const links = await AgendaEntryContact.findAll({
                where: {
                    entryId: entry.id,
                    cardId: { [Op.ne]: null },
                },
                transaction: t,
            });
            const cardIds = [...new Set(links.map((l) => Number(l.cardId)).filter((id) => id > 0))];

            if (cardIds.length === 0) {
                crmLogStatus = 'no_linked_cards';
            } else {
                const accessibleCards = await BusinessCard.findAll({
                    where: {
                        id: { [Op.in]: cardIds },
                        deletedAt: null,
                        ...(actor?.role === 'admin'
                            ? {}
                            : { [Op.or]: [{ ownerId: actorUserId }, { visibility: 'public' }] }),
                    },
                    transaction: t,
                });

                if (accessibleCards.length === 0) {
                    crmLogStatus = 'skipped_no_card_access';
                } else {
                    const outcomeLabelMap = {
                        reached: 'Ulaşıldı / Görüşüldü',
                        no_answer: 'Ulaşılamadı',
                        callback_tomorrow: `Tekrar Aranacak (${followUpDate})`,
                    };
                    const safeExtraNote =
                        typeof outcomeNote === 'string' && outcomeNote.trim()
                            ? ` — ${outcomeNote.trim().slice(0, 500)}`
                            : '';
                    const structuredLogText = `[Ajanda Arama Sonucu: ${outcomeLabelMap[outcome]}] (${entry.date})${safeExtraNote}`;
                    const now = new Date();

                    for (const card of accessibleCards) {
                        await Interaction.create(
                            {
                                cardId: card.id,
                                type: 'call',
                                date: now,
                                notes: structuredLogText,
                                authorId: actorUserId,
                            },
                            { transaction: t },
                        );
                        await BusinessCard.update(
                            { lastInteractionDate: now },
                            { where: { id: card.id }, transaction: t },
                        );
                    }
                    loggedCardCount = accessibleCards.length;
                    crmLogStatus = 'logged';
                }
            }
        }

        const fullEntry = await AgendaEntry.findOne({
            where: entryScope(access, {
                id: entry.id,

                deletedAt: null,
            }),
            include: buildEntryIncludes(),
            transaction: t,
        });

        const sanitizedEntry = sanitizeEntryForAccess(fullEntry || entry, access);
        await t.commit();

        await audit({
            action: 'AGENDA_CALL_OUTCOME',
            sourceType: 'agenda_entry',
            sourceId: entryId,
            details: `Ajanda arama sonucu işlendi (id=${entryId}, outcome=${outcome}, crm=${crmLogStatus}, ownerId=${ownerId}, actorId=${actorUserId})`,
        });

        return {
            entry: sanitizedEntry,
            outcome,
            followUpEntryId,
            followUpDate,
            crmLogStatus,
            loggedCardCount,
        };
    } catch (error) {
        if (!t.finished) await t.rollback();
        if (error instanceof AgendaError) throw error;
        console.error('[AGENDA CALL OUTCOME ERROR]', error);
        throw new AgendaError('failed', 'AGENDA_CALL_OUTCOME_FAILED');
    }
}

module.exports = { recordCallOutcome };
