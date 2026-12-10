const { User, AgendaEntryContact, BusinessCard, Tag } = require('../models');
const { readCallOutcome, stripCallOutcome } = require('./entryState');

function buildEntryIncludes({ cardId } = {}) {
    return [
        { model: User, as: 'createdBy', attributes: ['id', 'username', 'displayName'] },
        { model: User, as: 'updatedBy', attributes: ['id', 'username', 'displayName'] },
        { model: User, as: 'approvedBy', attributes: ['id', 'username', 'displayName'] },
        {
            model: AgendaEntryContact,
            as: 'contactLinks',
            attributes: ['id', 'cardId', 'displayNameSnapshot'],
            ...(cardId !== undefined ? { where: { cardId }, required: false } : {}),
            include: [
                {
                    model: BusinessCard,
                    as: 'card',
                    attributes: [
                        'id',
                        'firstName',
                        'lastName',
                        'company',
                        'title',
                        'phone',
                        'email',
                        'visibility',
                        'ownerId',
                        'deletedAt',
                    ],
                    where: { deletedAt: null },
                    required: false,
                },
            ],
        },
        {
            model: Tag,
            as: 'tags',
            attributes: ['id', 'name', 'color'],
            through: { attributes: [] },
        },
    ];
}

/**
 * Prevents private card PII leakage in both directions (Principal <-> Substitute):
 * - Soft-deleted cards or private cards not owned by the viewing actor have their `card` details masked (`card: null`),
 *   preserving only `displayNameSnapshot`.
 */
function sanitizeEntryForAccess(entryInstance, access) {
    const entry = entryInstance.toJSON ? entryInstance.toJSON() : { ...entryInstance };
    if (typeof entry.content === 'string') {
        const outcome = readCallOutcome(entry.content);
        if (outcome) {
            entry.callOutcome = outcome;
            entry.content = stripCallOutcome(entry.content);
        }
    }
    if (Array.isArray(entry.contactLinks)) {
        entry.contactLinks = entry.contactLinks.map((link) => {
            if (!link.card) return link;
            const isCardDeleted = Boolean(link.card.deletedAt);
            const isCardVisibleToActor =
                link.card.visibility === 'public' || Number(link.card.ownerId) === Number(access.actorUserId);
            if (isCardDeleted) {
                return { ...link, card: null };
            }
            if (!isCardVisibleToActor) {
                return {
                    ...link,
                    cardId: null,
                    card: null,
                    displayNameSnapshot: 'Gizli Kişi',
                    isRestrictedContact: true,
                };
            }
            return link;
        });
    }
    return entry;
}

function serializePageNotes(page, access) {
    return {
        id: page.id,
        ownerId: page.ownerId,
        date: page.date,
        freeformNotes: page.freeformNotes,
        ...(access.isOwner ? { privateNotes: page.privateNotes } : {}),
        moodOrPriority: page.moodOrPriority,
        version: page.version,
        updatedAt: page.updatedAt,
    };
}

module.exports = { buildEntryIncludes, sanitizeEntryForAccess, serializePageNotes };
