const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit-table');
const { Op } = require('sequelize');
const {
    sequelize,
    AgendaPage,
    AgendaEntry,
    AgendaEntryContact,
    AgendaEntryTag,
    BusinessCard,
    Interaction,
    AuditLog,
    Tag,
    User,
} = require('../models');
const { logAction } = require('../utils/logger');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MAX_CONTENT_LENGTH = 5000;
const MAX_NOTES_LENGTH = 50000;
const ROLLOVER_UNDO_TTL_MS = 30 * 1000;
const rolloverUndoBatches = new Map();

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

function pruneExpiredRolloverBatches() {
    const now = Date.now();
    for (const [token, batch] of rolloverUndoBatches.entries()) {
        if (!batch || now > batch.expiresAt) {
            rolloverUndoBatches.delete(token);
        }
    }
}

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

function isValidDateString(dateStr) {
    if (!DATE_REGEX.test(String(dateStr || ''))) return false;
    const d = new Date(`${dateStr}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === dateStr;
}

function addDays(dateStr, days) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

function getTodayLocalStr() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

const CALL_OUTCOME_TAG_REGEX = /\s*\[CALL_OUTCOME:(reached|no_answer|callback_tomorrow)\]$/;

/**
 * Parses secretary-friendly single-line input:
 * e.g. "14:30 @Ahmet Yılmaz bütçe görüşmesi #finans !yarın 10:00"
 */
function parseInlineSyntax(rawText, baseDate) {
    let text = String(rawText || '').trim();
    let timeSlot = null;
    let entryType = null;
    let reminderAt = null;
    const inlineTagNames = [];

    // 1. Leading time: "14:30 " or "9.15 "
    const timeMatch = text.match(/^([01]?\d|2[0-3])[:.]([0-5]\d)\s+([\s\S]+)$/);
    if (timeMatch) {
        const hh = timeMatch[1].padStart(2, '0');
        const mm = timeMatch[2];
        timeSlot = `${hh}:${mm}`;
        text = timeMatch[3].trim();
        entryType = 'schedule';
    }

    // 2. Leading type symbol: "[] ", "[ ] ", "☎ "
    if (text.startsWith('[] ') || text.startsWith('[ ] ')) {
        entryType = 'task';
        text = text.replace(/^\[\s?\]\s+/, '').trim();
    } else if (text.startsWith('☎ ') || text.toLowerCase().startsWith('[arama] ')) {
        entryType = 'call';
        text = text.replace(/^(☎|\[arama\])\s+/i, '').trim();
    }

    // 3. Inline #etiket tokens
    const tagRegex = /(?:^|\s)#([\p{L}\p{N}_-]{2,32})/gu;
    let match;
    while ((match = tagRegex.exec(text)) !== null) {
        inlineTagNames.push(match[1]);
    }

    // 4. Inline !hatırlatıcı: "!yarın", "!yarın 10:00", "!bugün 16:00", "!2026-11-30 09:00"
    const remMatch = text.match(
        /(?:^|\s)!(yarın|yarin|tomorrow|bugün|bugun|today|\d{4}-\d{2}-\d{2})(?:\s+([01]?\d|2[0-3])[:.]([0-5]\d))?(?=\s|$)/i,
    );
    if (remMatch) {
        const keyword = remMatch[1].toLowerCase();
        const hh = remMatch[2] ? remMatch[2].padStart(2, '0') : '09';
        const mm = remMatch[3] || '00';
        const refDate = isValidDateString(baseDate) ? baseDate : new Date().toISOString().slice(0, 10);
        let targetDate = refDate;
        if (keyword === 'yarın' || keyword === 'yarin' || keyword === 'tomorrow') {
            targetDate = addDays(refDate, 1);
        } else if (DATE_REGEX.test(keyword)) {
            targetDate = keyword;
        }
        reminderAt = new Date(`${targetDate}T${hh}:${mm}:00`);
    }

    return {
        cleanContent: text || String(rawText || '').trim(),
        timeSlot,
        entryType,
        reminderAt,
        inlineTagNames,
    };
}

function buildEntryIncludes() {
    return [
        { model: User, as: 'createdBy', attributes: ['id', 'username', 'displayName'] },
        { model: User, as: 'updatedBy', attributes: ['id', 'username', 'displayName'] },
        { model: User, as: 'approvedBy', attributes: ['id', 'username', 'displayName'] },
        {
            model: AgendaEntryContact,
            as: 'contactLinks',
            attributes: ['id', 'cardId', 'displayNameSnapshot'],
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
        const outcomeMatch = entry.content.match(CALL_OUTCOME_TAG_REGEX);
        if (outcomeMatch) {
            entry.callOutcome = outcomeMatch[1];
            entry.content = entry.content.replace(CALL_OUTCOME_TAG_REGEX, '');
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

exports.getDailyPage = async (req, res) => {
    try {
        const { date } = req.params;
        if (!isValidDateString(date)) {
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }

        const { ownerId, isOwner } = req.agendaAccess;

        const endOfReminderWindow = new Date();
        endOfReminderWindow.setHours(23, 59, 59, 999);

        const [owner, page, entries, dueReminders] = await Promise.all([
            User.findByPk(ownerId, { attributes: ['id', 'username', 'displayName'] }),
            AgendaPage.findOne({
                where: { ownerId, date },
                include: [{ model: User, as: 'updatedBy', attributes: ['id', 'username', 'displayName'] }],
            }),
            AgendaEntry.findAll({
                where: {
                    ownerId,
                    date,
                    deletedAt: null,
                    ...(isOwner ? {} : { isPrivate: false }),
                },
                include: buildEntryIncludes(),
                order: [
                    ['timeSlot', 'ASC'],
                    ['sortOrder', 'ASC'],
                    ['id', 'ASC'],
                ],
            }),
            AgendaEntry.findAll({
                where: {
                    ownerId,
                    status: 'open',
                    deletedAt: null,
                    reminderAt: {
                        [Op.ne]: null,
                        [Op.lte]: endOfReminderWindow,
                    },
                    ...(isOwner ? {} : { isPrivate: false }),
                },
                include: buildEntryIncludes(),
                order: [
                    ['reminderAt', 'DESC'],
                    ['id', 'DESC'],
                ],
                limit: 50,
            }),
        ]);

        if (!owner) {
            return res.status(404).json({ errorCode: 'AGENDA_OWNER_NOT_FOUND' });
        }

        const pageData = page
            ? {
                  id: page.id,
                  ownerId: page.ownerId,
                  date: page.date,
                  freeformNotes: page.freeformNotes,
                  ...(isOwner ? { privateNotes: page.privateNotes } : {}),
                  moodOrPriority: page.moodOrPriority,
                  version: page.version,
                  updatedBy: page.updatedBy || null,
                  updatedAt: page.updatedAt,
              }
            : {
                  id: null,
                  ownerId,
                  date,
                  freeformNotes: '',
                  ...(isOwner ? { privateNotes: '' } : {}),
                  moodOrPriority: null,
                  version: 1,
                  updatedBy: null,
                  updatedAt: null,
              };

        return res.json({
            date,
            owner,
            access: {
                ownerId,
                actorUserId: req.agendaAccess.actorUserId,
                isOwner,
                isDelegate: req.agendaAccess.isDelegate,
                permission: req.agendaAccess.permission,
                handoverNote: req.agendaAccess.delegation?.note || null,
            },
            page: pageData,
            entries: entries.map((e) => sanitizeEntryForAccess(e, req.agendaAccess)),
            dueReminders: [...dueReminders].reverse().map((e) => sanitizeEntryForAccess(e, req.agendaAccess)),
        });
    } catch (error) {
        console.error('[AGENDA GET DAY ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_DAY_LOAD_FAILED' });
    }
};

exports.updateDailyPageNotes = async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const { date } = req.params;
        if (!isValidDateString(date)) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }

        const { ownerId, actorUserId, isOwner } = req.agendaAccess;
        const { freeformNotes, privateNotes, moodOrPriority, version } = req.body;

        if (!isOwner && privateNotes !== undefined) {
            await t.rollback();
            return res.status(403).json({ errorCode: 'PRIVATE_NOTES_OWNER_ONLY' });
        }
        if (
            (typeof freeformNotes === 'string' && freeformNotes.length > MAX_NOTES_LENGTH) ||
            (typeof privateNotes === 'string' && privateNotes.length > MAX_NOTES_LENGTH)
        ) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'AGENDA_NOTES_TOO_LONG' });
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
                await t.rollback();
                return res.status(409).json({
                    errorCode: 'AGENDA_VERSION_CONFLICT',
                    currentVersion: page.version,
                    currentPage: {
                        id: page.id,
                        ownerId: page.ownerId,
                        date: page.date,
                        freeformNotes: page.freeformNotes,
                        ...(isOwner ? { privateNotes: page.privateNotes } : {}),
                        moodOrPriority: page.moodOrPriority,
                        version: page.version,
                        updatedByUserId: page.updatedByUserId,
                        updatedAt: page.updatedAt,
                    },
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

        await logAction({
            action: 'AGENDA_PAGE_NOTES_UPDATE',
            details: `Ajanda sayfa notu güncellendi (${date}, ownerId=${ownerId}, actorId=${actorUserId})`,
            req,
        });

        const responsePage = {
            id: page.id,
            ownerId: page.ownerId,
            date: page.date,
            freeformNotes: page.freeformNotes,
            ...(isOwner ? { privateNotes: page.privateNotes } : {}),
            moodOrPriority: page.moodOrPriority,
            version: page.version,
            updatedByUserId: page.updatedByUserId,
            updatedAt: page.updatedAt,
        };

        return res.json({ page: responsePage });
    } catch (error) {
        if (t && !t.finished) await t.rollback();
        if (error.name === 'SequelizeUniqueConstraintError') {
            return res.status(409).json({ errorCode: 'AGENDA_VERSION_CONFLICT' });
        }
        console.error('[AGENDA UPDATE NOTES ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_NOTES_SAVE_FAILED' });
    }
};

exports.createEntry = async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = req.agendaAccess;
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
        } = req.body;

        if (!isValidDateString(date)) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }
        if (!content || !String(content).trim()) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'AGENDA_CONTENT_REQUIRED' });
        }
        if (String(content).length > MAX_CONTENT_LENGTH) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'AGENDA_CONTENT_TOO_LONG' });
        }

        if (!isOwner && rawIsPrivate === true) {
            await t.rollback();
            return res.status(403).json({ errorCode: 'AGENDA_OWNER_ONLY' });
        }

        const parsed = parseInlineSyntax(content, date);
        const finalTimeSlot = rawTimeSlot !== undefined ? rawTimeSlot : parsed.timeSlot;
        if (finalTimeSlot && !TIME_REGEX.test(finalTimeSlot)) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_TIME_SLOT' });
        }
        const finalEndTime = rawEndTime || null;
        if (finalEndTime && !TIME_REGEX.test(finalEndTime)) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_TIME_SLOT' });
        }
        if (finalTimeSlot && finalEndTime && finalEndTime < finalTimeSlot) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_TIME_RANGE' });
        }

        const allowedTypes = ['schedule', 'call', 'note', 'task', 'follow_up'];
        const finalType = allowedTypes.includes(rawEntryType)
            ? rawEntryType
            : parsed.entryType || (finalTimeSlot ? 'schedule' : 'note');

        const finalPriority = Math.min(5, Math.max(1, Number(rawPriority) || 3));
        const finalReminderAt = rawReminderAt ? new Date(rawReminderAt) : parsed.reminderAt;
        if (rawReminderAt && Number.isNaN(finalReminderAt.getTime())) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_REMINDER_DATE' });
        }

        const wantsApproval = requestApproval === true || rawApprovalStatus === 'pending_approval';
        const cleanApprovalNote =
            rawApprovalNote !== undefined && rawApprovalNote !== null
                ? String(rawApprovalNote).trim().slice(0, 500) || null
                : null;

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
                        ...(req.user?.role === 'admin'
                            ? []
                            : [{ [Op.or]: [{ ownerId: actorUserId }, { visibility: 'public' }] }]),
                        { [Op.or]: [{ ownerId }, { visibility: 'public' }] },
                    ],
                },
                transaction: t,
            });

            if (accessibleCards.length !== linkedCardIds.length) {
                await t.rollback();
                return res.status(403).json({ errorCode: 'AGENDA_CONTACT_NOT_ACCESSIBLE_FOR_OWNER' });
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

        await logAction({
            action: 'AGENDA_ENTRY_CREATE',
            details: `Ajanda kaydı eklendi (${date}, id=${entry.id}, ownerId=${ownerId}, actorId=${actorUserId})`,
            req,
        });

        return res.status(201).json(sanitizeEntryForAccess(fullEntry, req.agendaAccess));
    } catch (error) {
        if (t && !t.finished) await t.rollback();
        console.error('[AGENDA CREATE ENTRY ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_ENTRY_CREATE_FAILED' });
    }
};

exports.updateEntry = async (req, res) => {
    const entryId = Number(req.params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) {
        return res.status(400).json({ errorCode: 'INVALID_ENTRY_ID' });
    }

    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = req.agendaAccess;
        const entry = await AgendaEntry.findOne({
            where: {
                id: entryId,
                ownerId,
                deletedAt: null,
            },
            lock: t.LOCK.UPDATE,
            transaction: t,
        });

        // Return 404 if not found OR if substitute probes an isPrivate entry
        if (!entry || (!isOwner && entry.isPrivate)) {
            await t.rollback();
            return res.status(404).json({ errorCode: 'AGENDA_ENTRY_NOT_FOUND' });
        }

        const { content, timeSlot, endTime, entryType, status, priority, isPrivate, reminderAt, date } = req.body;

        // Substitute restrictions
        if (!isOwner) {
            if (isPrivate !== undefined) {
                await t.rollback();
                return res.status(403).json({ errorCode: 'AGENDA_OWNER_ONLY' });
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
                await t.rollback();
                return res.status(403).json({ errorCode: 'SUBSTITUTE_CANNOT_EDIT_OWNER_TEXT' });
            }
        }

        const prevDate = entry.date;
        const prevTimeSlot = entry.timeSlot;
        const prevEndTime = entry.endTime;

        if (date !== undefined) {
            if (!isValidDateString(date)) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
            }
            entry.date = date;
        }
        if (timeSlot !== undefined) {
            if (timeSlot !== null && timeSlot !== '' && !TIME_REGEX.test(timeSlot)) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'INVALID_TIME_SLOT' });
            }
            entry.timeSlot = timeSlot || null;
        }
        if (endTime !== undefined) {
            if (endTime !== null && endTime !== '' && !TIME_REGEX.test(endTime)) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'INVALID_TIME_SLOT' });
            }
            entry.endTime = endTime || null;
        }
        if (entry.timeSlot && entry.endTime && entry.endTime < entry.timeSlot) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_TIME_RANGE' });
        }
        if (
            !isOwner &&
            entry.approvalStatus === 'approved' &&
            (entry.date !== prevDate || entry.timeSlot !== prevTimeSlot || entry.endTime !== prevEndTime)
        ) {
            entry.approvalStatus = 'pending_approval';
            entry.approvedByUserId = null;
            entry.approvedAt = null;
        }
        if (content !== undefined) {
            if (!String(content).trim()) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'AGENDA_CONTENT_REQUIRED' });
            }
            if (String(content).length > MAX_CONTENT_LENGTH) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'AGENDA_CONTENT_TOO_LONG' });
            }
            entry.content = String(content).trim();
        }
        if (entryType !== undefined) {
            const allowedTypes = ['schedule', 'call', 'note', 'task', 'follow_up'];
            if (allowedTypes.includes(entryType)) entry.entryType = entryType;
        }
        if (status !== undefined) {
            const allowedStatuses = ['open', 'done', 'migrated', 'cancelled'];
            if (!allowedStatuses.includes(status)) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'INVALID_AGENDA_STATUS' });
            }
            entry.status = status;
            if (status === 'open' && typeof entry.content === 'string') {
                entry.content = entry.content.replace(CALL_OUTCOME_TAG_REGEX, '');
            }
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
                    await t.rollback();
                    return res.status(400).json({ errorCode: 'INVALID_REMINDER_DATE' });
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
            where: {
                id: entry.id,
                ownerId,
                deletedAt: null,
                ...(isOwner ? {} : { isPrivate: false }),
            },
            include: buildEntryIncludes(),
        });

        await logAction({
            action: 'AGENDA_ENTRY_UPDATE',
            details: `Ajanda kaydı güncellendi (id=${entry.id}, status=${entry.status}, ownerId=${ownerId}, actorId=${actorUserId})`,
            req,
        });

        return res.json(sanitizeEntryForAccess(fullEntry, req.agendaAccess));
    } catch (error) {
        if (t && !t.finished) await t.rollback();
        if (error.name === 'SequelizeUniqueConstraintError') {
            return res.status(409).json({ errorCode: 'AGENDA_DUPLICATE_MIGRATED_ENTRY' });
        }
        console.error('[AGENDA UPDATE ENTRY ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_ENTRY_UPDATE_FAILED' });
    }
};

exports.deleteEntry = async (req, res) => {
    const entryId = Number(req.params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) {
        return res.status(400).json({ errorCode: 'INVALID_ENTRY_ID' });
    }

    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = req.agendaAccess;
        const entry = await AgendaEntry.findOne({
            where: {
                id: entryId,
                ownerId,
                deletedAt: null,
            },
            lock: t.LOCK.UPDATE,
            transaction: t,
        });

        if (!entry || (!isOwner && entry.isPrivate)) {
            await t.rollback();
            return res.status(404).json({ errorCode: 'AGENDA_ENTRY_NOT_FOUND' });
        }

        const isPermanent = req.query.permanent === 'true';

        if (!isOwner) {
            if (isPermanent) {
                await t.rollback();
                return res.status(403).json({ errorCode: 'SUBSTITUTE_CANNOT_PERMANENT_DELETE' });
            }
            if (Number(entry.createdByUserId) !== Number(actorUserId)) {
                await t.rollback();
                return res.status(403).json({ errorCode: 'SUBSTITUTE_CANNOT_DELETE_OWNER_ENTRY' });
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

        await logAction({
            action: 'AGENDA_ENTRY_DELETE',
            details: `Ajanda kaydı silindi (id=${entryId}, permanent=${isPermanent}, ownerId=${ownerId}, actorId=${actorUserId})`,
            req,
        });

        return res.json({ messageCode: 'AGENDA_ENTRY_DELETED', id: entryId });
    } catch (error) {
        if (t && !t.finished) await t.rollback();
        console.error('[AGENDA DELETE ENTRY ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_ENTRY_DELETE_FAILED' });
    }
};

exports.restoreEntry = async (req, res) => {
    const entryId = Number(req.params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) {
        return res.status(400).json({ errorCode: 'INVALID_ENTRY_ID' });
    }

    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = req.agendaAccess;
        const entry = await AgendaEntry.findOne({
            where: {
                id: entryId,
                ownerId,
                deletedAt: { [Op.ne]: null },
            },
            lock: t.LOCK.UPDATE,
            transaction: t,
        });

        if (!entry || (!isOwner && entry.isPrivate)) {
            await t.rollback();
            return res.status(404).json({ errorCode: 'AGENDA_ENTRY_NOT_FOUND' });
        }

        if (!isOwner && Number(entry.createdByUserId) !== Number(actorUserId)) {
            await t.rollback();
            return res.status(403).json({ errorCode: 'SUBSTITUTE_CANNOT_RESTORE_OWNER_ENTRY' });
        }

        entry.deletedAt = null;
        entry.updatedByUserId = actorUserId;
        await entry.save({ transaction: t });

        const fullEntry = await AgendaEntry.findOne({
            where: {
                id: entry.id,
                ownerId,
                deletedAt: null,
                ...(isOwner ? {} : { isPrivate: false }),
            },
            include: buildEntryIncludes(),
            transaction: t,
        });

        const responsePayload = sanitizeEntryForAccess(fullEntry || entry, req.agendaAccess);
        await t.commit();

        await logAction({
            action: 'AGENDA_ENTRY_RESTORE',
            details: `Silinen ajanda kaydı geri yüklendi (id=${entryId}, ownerId=${ownerId}, actorId=${actorUserId})`,
            req,
        });

        return res.json(responsePayload);
    } catch (error) {
        if (t && !t.finished) await t.rollback();
        console.error('[AGENDA RESTORE ENTRY ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_ENTRY_RESTORE_FAILED' });
    }
};

exports.recordCallOutcome = async (req, res) => {
    const entryId = Number(req.params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) {
        return res.status(400).json({ errorCode: 'INVALID_ENTRY_ID' });
    }

    const { outcome, outcomeNote } = req.body || {};
    const allowedOutcomes = ['reached', 'no_answer', 'callback_tomorrow'];
    if (!allowedOutcomes.includes(outcome)) {
        return res.status(400).json({ errorCode: 'INVALID_CALL_OUTCOME' });
    }

    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = req.agendaAccess;
        const entry = await AgendaEntry.findOne({
            where: {
                id: entryId,
                ownerId,
                deletedAt: null,
            },
            lock: t.LOCK.UPDATE,
            transaction: t,
        });

        if (!entry || (!isOwner && entry.isPrivate)) {
            await t.rollback();
            return res.status(404).json({ errorCode: 'AGENDA_ENTRY_NOT_FOUND' });
        }

        if (entry.entryType !== 'call') {
            await t.rollback();
            return res.status(400).json({ errorCode: 'CALL_OUTCOME_ONLY_FOR_CALL_ENTRIES' });
        }

        if (entry.status !== 'open') {
            await t.rollback();
            return res.status(409).json({ errorCode: 'AGENDA_CALL_ALREADY_RESOLVED' });
        }

        const cleanBaseContent = String(entry.content || '').replace(CALL_OUTCOME_TAG_REGEX, '');
        let followUpEntryId = null;
        let followUpDate = null;

        if (outcome === 'callback_tomorrow') {
            const todayStr = getTodayLocalStr();
            const baseDateForFollowUp = entry.date > todayStr ? entry.date : todayStr;
            followUpDate = addDays(baseDateForFollowUp, 1);
            entry.migratedToDate = followUpDate;
        }

        entry.status = 'done';
        entry.content = `${cleanBaseContent} [CALL_OUTCOME:${outcome}]`;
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
                existingClone.isPrivate = Boolean(existingClone.isPrivate || entry.isPrivate);
                if (existingClone.deletedAt !== null && isOwner) {
                    existingClone.deletedAt = null;
                    existingClone.status = 'open';
                    existingClone.updatedByUserId = actorUserId;
                }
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
                        ...(req.user?.role === 'admin'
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
            where: {
                id: entry.id,
                ownerId,
                deletedAt: null,
                ...(isOwner ? {} : { isPrivate: false }),
            },
            include: buildEntryIncludes(),
            transaction: t,
        });

        const sanitizedEntry = sanitizeEntryForAccess(fullEntry || entry, req.agendaAccess);
        await t.commit();

        await logAction({
            action: 'AGENDA_CALL_OUTCOME',
            details: `Ajanda arama sonucu işlendi (id=${entryId}, outcome=${outcome}, crm=${crmLogStatus}, ownerId=${ownerId}, actorId=${actorUserId})`,
            req,
        });

        return res.json({
            entry: sanitizedEntry,
            outcome,
            followUpEntryId,
            followUpDate,
            crmLogStatus,
            loggedCardCount,
        });
    } catch (error) {
        if (t && !t.finished) await t.rollback();
        console.error('[AGENDA CALL OUTCOME ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_CALL_OUTCOME_FAILED' });
    }
};

exports.migrateUnfinishedEntries = async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = req.agendaAccess;
        const { fromDate, toDate: rawToDate, entryIds, clearScheduleTimes } = req.body;

        if (!isValidDateString(fromDate)) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }

        if (rawToDate !== undefined && rawToDate !== null && rawToDate !== '' && !isValidDateString(rawToDate)) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }
        const toDate = rawToDate ? rawToDate : addDays(fromDate, 1);
        if (toDate === fromDate) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'MIGRATE_TARGET_SAME_DATE' });
        }
        if (toDate < fromDate) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'MIGRATE_TARGET_PAST_DATE' });
        }

        let selectedIds = null;
        if (entryIds !== undefined) {
            if (!Array.isArray(entryIds)) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'INVALID_ENTRY_IDS' });
            }
            if (entryIds.length > 200) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'TOO_MANY_ENTRIES_SELECTED' });
            }
            selectedIds = [...new Set(entryIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
            if (selectedIds.length === 0) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'MIGRATE_NO_ENTRIES_SELECTED' });
            }
        }

        const dateDeltaMs = new Date(`${toDate}T00:00:00Z`).getTime() - new Date(`${fromDate}T00:00:00Z`).getTime();

        // Lock source rows first (without outer join includes)
        const lockedSources = await AgendaEntry.findAll({
            where: {
                ownerId,
                date: fromDate,
                status: 'open',
                deletedAt: null,
                ...(isOwner ? {} : { isPrivate: false }),
                ...(selectedIds ? { id: { [Op.in]: selectedIds } } : {}),
            },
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

            if (!existingClone) {
                const carryPending = source.approvalStatus === 'pending_approval';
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
                        approvalStatus: carryPending ? 'pending_approval' : 'none',
                        proposedDate: carryPending && !shouldClearTime ? source.proposedDate : null,
                        proposedTimeSlot: carryPending && !shouldClearTime ? source.proposedTimeSlot : null,
                        proposedEndTime: carryPending && !shouldClearTime ? source.proposedEndTime : null,
                        approvalNote: carryPending ? source.approvalNote : null,
                    },
                    { transaction: t },
                );

                if (carryPending) {
                    await source.update(
                        {
                            approvalStatus: 'none',
                            proposedDate: null,
                            proposedTimeSlot: null,
                            proposedEndTime: null,
                        },
                        { transaction: t },
                    );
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
                existingClone.isPrivate = Boolean(existingClone.isPrivate || source.isPrivate);
                if (existingClone.deletedAt !== null && isOwner) {
                    existingClone.deletedAt = null;
                    existingClone.status = 'open';
                    existingClone.updatedByUserId = actorUserId;
                    migratedIds.push(existingClone.id);
                }
                await existingClone.save({ transaction: t });
                reusedClones.push({
                    ...prevCloneSnapshot,
                    updatedAtMs: new Date(existingClone.updatedAt).getTime(),
                });
            }

            source.status = 'migrated';
            source.migratedToDate = toDate;
            source.updatedByUserId = actorUserId;
            await source.save({ transaction: t });
            sourceIds.push(source.id);
            sourceSnapshots.push({
                id: source.id,
                updatedAtMs: new Date(source.updatedAt).getTime(),
            });
        }

        await logAction({
            action: 'AGENDA_ENTRIES_MIGRATE',
            details: `${sourceIds.length} tamamlanmayan kayıt ${fromDate} -> ${toDate} tarihine devredildi (ownerId=${ownerId}, actorId=${actorUserId})`,
            req,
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

        return res.json({
            messageCode: 'AGENDA_ENTRIES_MIGRATED',
            fromDate,
            toDate,
            migratedCount: sourceIds.length,
            sourceIds,
            createdCloneIds: migratedIds,
            undoToken,
        });
    } catch (error) {
        if (t && !t.finished) await t.rollback();
        console.error('[AGENDA MIGRATE ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_MIGRATE_FAILED' });
    }
};

exports.undoMigrateEntries = async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = req.agendaAccess;
        const { undoToken } = req.body;

        pruneExpiredRolloverBatches();
        const batch = typeof undoToken === 'string' && undoToken ? rolloverUndoBatches.get(undoToken) : null;
        if (!batch || Date.now() > batch.expiresAt) {
            await t.rollback();
            return res.status(404).json({ errorCode: 'AGENDA_MIGRATE_UNDO_EXPIRED_OR_INVALID' });
        }

        if (Number(batch.ownerId) !== Number(ownerId) || Number(batch.actorUserId) !== Number(actorUserId)) {
            await t.rollback();
            return res.status(403).json({ errorCode: 'AGENDA_MIGRATE_UNDO_FORBIDDEN' });
        }

        const { fromDate, toDate, sourceSnapshots, createdClones, reusedClones } = batch;
        const expectedSourceMap = new Map(sourceSnapshots.map((s) => [Number(s.id), s]));
        const expectedCreatedMap = new Map(createdClones.map((c) => [Number(c.id), c]));
        const expectedReusedMap = new Map(reusedClones.map((c) => [Number(c.id), c]));

        const lockedSources = await AgendaEntry.findAll({
            where: {
                ownerId,
                id: { [Op.in]: [...expectedSourceMap.keys()] },
                ...(isOwner ? {} : { isPrivate: false }),
            },
            lock: t.LOCK.UPDATE,
            transaction: t,
        });

        if (lockedSources.length !== expectedSourceMap.size) {
            await t.rollback();
            return res.status(409).json({ errorCode: 'AGENDA_MIGRATE_UNDO_CONFLICT' });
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
                await t.rollback();
                return res.status(409).json({ errorCode: 'AGENDA_MIGRATE_UNDO_CONFLICT' });
            }
        }

        let lockedCreatedClones = [];
        if (expectedCreatedMap.size > 0) {
            lockedCreatedClones = await AgendaEntry.findAll({
                where: {
                    ownerId,
                    id: { [Op.in]: [...expectedCreatedMap.keys()] },
                    ...(isOwner ? {} : { isPrivate: false }),
                },
                lock: t.LOCK.UPDATE,
                transaction: t,
            });

            if (lockedCreatedClones.length !== expectedCreatedMap.size) {
                await t.rollback();
                return res.status(409).json({ errorCode: 'AGENDA_MIGRATE_UNDO_CONFLICT' });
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
                    await t.rollback();
                    return res.status(409).json({ errorCode: 'AGENDA_MIGRATE_UNDO_CONFLICT' });
                }
            }
        }

        let lockedReusedClones = [];
        if (expectedReusedMap.size > 0) {
            lockedReusedClones = await AgendaEntry.findAll({
                where: {
                    ownerId,
                    id: { [Op.in]: [...expectedReusedMap.keys()] },
                    ...(isOwner ? {} : { isPrivate: false }),
                },
                lock: t.LOCK.UPDATE,
                transaction: t,
            });

            if (lockedReusedClones.length !== expectedReusedMap.size) {
                await t.rollback();
                return res.status(409).json({ errorCode: 'AGENDA_MIGRATE_UNDO_CONFLICT' });
            }

            for (const clone of lockedReusedClones) {
                const snap = expectedReusedMap.get(Number(clone.id));
                if (!snap || clone.date !== toDate || new Date(clone.updatedAt).getTime() !== snap.updatedAtMs) {
                    await t.rollback();
                    return res.status(409).json({ errorCode: 'AGENDA_MIGRATE_UNDO_CONFLICT' });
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
            source.status = 'open';
            source.migratedToDate = null;
            source.updatedByUserId = actorUserId;
            await source.save({ transaction: t });
            revertedSourceIds.push(source.id);
        }

        await logAction({
            action: 'AGENDA_ENTRIES_MIGRATE_UNDO',
            details: `${revertedSourceIds.length} kaydın ${fromDate} -> ${toDate} devir işlemi geri alındı (ownerId=${ownerId}, actorId=${actorUserId})`,
            req,
            transaction: t,
        });

        await t.commit();
        rolloverUndoBatches.delete(undoToken);

        return res.json({
            messageCode: 'AGENDA_ENTRIES_MIGRATE_UNDONE',
            fromDate,
            toDate,
            revertedCount: revertedSourceIds.length,
            revertedSourceIds,
        });
    } catch (error) {
        if (t && !t.finished) await t.rollback();
        console.error('[AGENDA UNDO MIGRATE ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_MIGRATE_UNDO_FAILED' });
    }
};

exports.searchAgenda = async (req, res) => {
    try {
        const { ownerId, isOwner } = req.agendaAccess;
        const { q, cardId, status, fromDate, toDate } = req.query;

        const whereClause = {
            ownerId,
            deletedAt: null,
            ...(isOwner ? {} : { isPrivate: false }),
        };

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

        const include = buildEntryIncludes();
        const hasCardFilter = Boolean(cardId && Number.isInteger(Number(cardId)));
        if (hasCardFilter) {
            include[2] = {
                ...include[2],
                where: { cardId: Number(cardId) },
                required: true,
            };
        }

        const shouldSearchPageNotes = Boolean(escaped) && !hasCardFilter && !hasValidStatusFilter;

        const [entries, freeformMatchedPages, privateMatchedPages] = await Promise.all([
            AgendaEntry.findAll({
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

        return res.json({
            entries: entries.map((e) => sanitizeEntryForAccess(e, req.agendaAccess)),
            pages,
        });
    } catch (error) {
        console.error('[AGENDA SEARCH ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_SEARCH_FAILED' });
    }
};

exports.getYearOverview = async (req, res) => {
    try {
        const { ownerId, isOwner } = req.agendaAccess;
        const year = Number(req.params.year);
        if (!Number.isInteger(year) || year < 2000 || year > 2100) {
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_YEAR' });
        }

        const startDate = `${year}-01-01`;
        const endDate = `${year}-12-31`;

        const [entryCounts, pagesWithNotes] = await Promise.all([
            AgendaEntry.findAll({
                attributes: ['date', 'status', [sequelize.fn('COUNT', sequelize.col('id')), 'cnt']],
                where: {
                    ownerId,
                    deletedAt: null,
                    date: { [Op.between]: [startDate, endDate] },
                    ...(isOwner ? {} : { isPrivate: false }),
                },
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

        return res.json({
            year,
            months: monthsSummary,
            days: daysMap,
        });
    } catch (error) {
        console.error('[AGENDA YEAR OVERVIEW ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_YEAR_OVERVIEW_FAILED' });
    }
};

exports.getContactAgendaHistory = async (req, res) => {
    try {
        const { ownerId, isOwner } = req.agendaAccess;
        const cardId = Number(req.params.cardId);
        if (!Number.isInteger(cardId) || cardId <= 0) {
            return res.status(400).json({ errorCode: 'INVALID_CARD_ID' });
        }

        // Strict KVKK guard: only return agenda entries owned by req.agendaAccess.ownerId
        const entries = await AgendaEntry.findAll({
            where: {
                ownerId,
                deletedAt: null,
                ...(isOwner ? {} : { isPrivate: false }),
            },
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

        return res.json({
            entries: entries.map((e) => sanitizeEntryForAccess(e, req.agendaAccess)),
        });
    } catch (error) {
        console.error('[AGENDA CONTACT HISTORY ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_CONTACT_HISTORY_FAILED' });
    }
};

exports.getRangePages = async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const { ownerId, isOwner } = req.agendaAccess;
        const { startDate, endDate: rawEndDate, includePrivate: rawIncludePrivate } = req.query;

        if (!isValidDateString(startDate)) {
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }
        const endDate = rawEndDate ? String(rawEndDate) : startDate;
        if (!isValidDateString(endDate) || endDate < startDate) {
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE_RANGE' });
        }

        const diffDays =
            (new Date(`${endDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime()) /
            (1000 * 60 * 60 * 24);
        if (diffDays > 31) {
            return res.status(400).json({ errorCode: 'AGENDA_RANGE_TOO_LARGE' });
        }

        const includePrivate = isOwner && rawIncludePrivate === 'true';

        const [owner, pages, entries] = await Promise.all([
            User.findByPk(ownerId, { attributes: ['id', 'username', 'displayName'] }),
            AgendaPage.findAll({
                attributes: [
                    'id',
                    'date',
                    'freeformNotes',
                    ...(includePrivate ? ['privateNotes'] : []),
                    'moodOrPriority',
                ],
                where: {
                    ownerId,
                    date: { [Op.between]: [startDate, endDate] },
                },
                order: [['date', 'ASC']],
            }),
            AgendaEntry.findAll({
                where: {
                    ownerId,
                    date: { [Op.between]: [startDate, endDate] },
                    deletedAt: null,
                    ...(includePrivate ? {} : { isPrivate: false }),
                },
                include: buildEntryIncludes(),
                order: [
                    ['date', 'ASC'],
                    ['timeSlot', 'ASC'],
                    ['sortOrder', 'ASC'],
                    ['id', 'ASC'],
                ],
            }),
        ]);

        return res.json({
            owner,
            startDate,
            endDate,
            pages,
            entries: entries.map((e) => sanitizeEntryForAccess(e, req.agendaAccess)),
        });
    } catch (error) {
        console.error('[AGENDA GET RANGE ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_RANGE_LOAD_FAILED' });
    }
};

exports.exportAgendaPdf = async (req, res) => {
    try {
        const { ownerId, isOwner } = req.agendaAccess;
        const {
            startDate,
            endDate: rawEndDate,
            includePrivate: rawIncludePrivate,
            includeWatermark: rawIncludeWatermark,
            includeContactPhones: rawIncludePhones,
            includeBlankLines: rawIncludeBlankLines,
        } = req.query;

        if (!isValidDateString(startDate)) {
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }
        const endDate = rawEndDate ? String(rawEndDate) : startDate;
        if (!isValidDateString(endDate) || endDate < startDate) {
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE_RANGE' });
        }

        const diffDays =
            (new Date(`${endDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime()) /
            (1000 * 60 * 60 * 24);
        if (diffDays > 31) {
            return res.status(400).json({ errorCode: 'AGENDA_RANGE_TOO_LARGE' });
        }

        // Only the actual agenda owner can opt into including private notes in the PDF
        const includePrivate = isOwner && rawIncludePrivate === 'true';
        const includeWatermark = rawIncludeWatermark !== undefined ? rawIncludeWatermark === 'true' : includePrivate;
        const includeContactPhones = rawIncludePhones !== 'false';
        const includeBlankLines = rawIncludeBlankLines !== 'false';

        const [owner, pages, rawEntries] = await Promise.all([
            User.findByPk(ownerId, { attributes: ['id', 'username', 'displayName'] }),
            AgendaPage.findAll({
                attributes: ['date', 'freeformNotes', ...(includePrivate ? ['privateNotes'] : []), 'moodOrPriority'],
                where: {
                    ownerId,
                    date: { [Op.between]: [startDate, endDate] },
                },
                order: [['date', 'ASC']],
            }),
            AgendaEntry.findAll({
                where: {
                    ownerId,
                    date: { [Op.between]: [startDate, endDate] },
                    deletedAt: null,
                    ...(includePrivate ? {} : { isPrivate: false }),
                },
                include: buildEntryIncludes(),
                order: [
                    ['date', 'ASC'],
                    ['timeSlot', 'ASC'],
                    ['sortOrder', 'ASC'],
                    ['id', 'ASC'],
                ],
            }),
        ]);

        const entries = rawEntries.map((e) => sanitizeEntryForAccess(e, req.agendaAccess));

        const doc = new PDFDocument({
            margins: { top: 36, left: 36, right: 36, bottom: 56 },
            size: 'A4',
            layout: 'portrait',
            bufferPages: true,
        });
        const buffers = [];

        const fontPathRegular = path.join(__dirname, '../fonts/Roboto-Regular.ttf');
        const fontPathBold = path.join(__dirname, '../fonts/Roboto-Bold.ttf');

        try {
            doc.registerFont('Roboto-Regular', fontPathRegular);
            doc.registerFont('Roboto-Bold', fontPathBold);
        } catch (fontErr) {
            console.error('[AGENDA PDF FONT ERROR]', fontErr.message);
        }

        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => {
            const pdfData = Buffer.concat(buffers);
            const filename = startDate === endDate ? `ajanda_${startDate}.pdf` : `ajanda_${startDate}_${endDate}.pdf`;
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            res.setHeader('Content-Length', pdfData.length);
            res.setHeader('Cache-Control', 'no-store');
            res.send(pdfData);
        });

        const isEn = String(req.query.lang || 'tr')
            .toLowerCase()
            .startsWith('en');
        const locale = isEn ? 'en-US' : 'tr-TR';

        // Use Roboto-Regular compatible status labels (Roboto TTF does not contain ✓/→/✗ glyphs)
        const statusSymbol = (st) => {
            if (st === 'done') return isEn ? '[DONE]' : '[TAMAM]';
            if (st === 'migrated') return isEn ? '[ROLLED]' : '[DEVİR]';
            if (st === 'cancelled') return isEn ? '[CANCEL]' : '[İPTAL]';
            return isEn ? '[OPEN]' : '[AÇIK]';
        };

        // Header Banner (sanitize single-line ownerTitle so footer never wraps onto extra pages)
        const rawOwnerTitle = owner?.displayName || owner?.username || (isEn ? 'Agenda' : 'Ajanda');
        const ownerTitle =
            String(rawOwnerTitle)
                .replace(/[\r\n\t]+/g, ' ')
                .trim()
                .slice(0, 48) || (isEn ? 'Agenda' : 'Ajanda');
        const headerRangeText =
            startDate === endDate
                ? new Date(`${startDate}T00:00:00`).toLocaleDateString(locale, {
                      weekday: 'long',
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                  })
                : `${startDate} — ${endDate} ${isEn ? 'Schedule' : 'Programı'}`;

        doc.font('Roboto-Bold').fontSize(16).fillColor('#0f172a').text(headerRangeText, { align: 'left' });
        doc.font('Roboto-Regular')
            .fontSize(10)
            .fillColor('#475569')
            .text(
                `${isEn ? 'Agenda' : 'Ajanda'}: ${ownerTitle} • ${isEn ? 'Generated' : 'Oluşturulma'}: ${new Date().toLocaleString(locale)}`,
            );
        doc.moveDown(0.6);
        doc.moveTo(36, doc.y).lineTo(559, doc.y).strokeColor('#cbd5e1').lineWidth(1).stroke();
        doc.moveDown(0.8);

        // Build dates list in range
        const dateList = [];
        let cursor = startDate;
        while (cursor <= endDate) {
            dateList.push(cursor);
            cursor = addDays(cursor, 1);
        }

        const pagesByDate = Object.fromEntries(pages.map((p) => [p.date, p]));

        for (const dStr of dateList) {
            const dayEntries = entries.filter((e) => e.date === dStr);
            const dayPage = pagesByDate[dStr];
            const hasFreeform = Boolean(dayPage?.freeformNotes && dayPage.freeformNotes.trim());
            const hasPrivate = Boolean(includePrivate && dayPage?.privateNotes && dayPage.privateNotes.trim());

            if (dateList.length > 1 && dayEntries.length === 0 && !hasFreeform && !hasPrivate) {
                continue;
            }

            if (dateList.length > 1) {
                const dayLabel = new Date(`${dStr}T00:00:00`).toLocaleDateString(locale, {
                    weekday: 'long',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                });
                doc.font('Roboto-Bold').fontSize(12).fillColor('#1e3a8a').text(dayLabel);
                doc.moveDown(0.3);
            }

            if (dayEntries.length > 0) {
                const rows = dayEntries.map((entry) => {
                    const contactText = (entry.contactLinks || [])
                        .map((link) => {
                            if (includeContactPhones && link.card) {
                                const extras = [link.card.company, link.card.phone].filter(Boolean).join(' • ');
                                return extras
                                    ? `@${link.displayNameSnapshot} (${extras})`
                                    : `@${link.displayNameSnapshot}`;
                            }
                            return `@${link.displayNameSnapshot}`;
                        })
                        .join(', ');

                    const tagText = (entry.tags || []).map((tItem) => `#${tItem.name}`).join(' ');
                    const delegateText =
                        entry.createdBy && Number(entry.createdBy.id) !== Number(ownerId)
                            ? ` [${isEn ? 'Substitute' : 'Vekâleten'}: ${entry.createdBy.displayName || entry.createdBy.username}]`
                            : '';

                    const fullDetails = [entry.content, contactText, tagText, delegateText].filter(Boolean).join(' — ');

                    return [entry.timeSlot || '—', statusSymbol(entry.status), fullDetails];
                });

                await doc.table(
                    {
                        headers: isEn
                            ? ['Time', 'Status', 'Appointment / Phone Note / Task']
                            : ['Saat', 'Durum', 'Program / Telefon Notu / Görev'],
                        rows,
                    },
                    {
                        prepareHeader: () => doc.font('Roboto-Bold').fontSize(9).fillColor('#0f172a'),
                        prepareRow: () => doc.font('Roboto-Regular').fontSize(9).fillColor('#1e293b'),
                        columnsSize: [50, 58, 415],
                    },
                );
            } else {
                doc.font('Roboto-Regular')
                    .fontSize(9.5)
                    .fillColor('#64748b')
                    .text(
                        isEn
                            ? 'No scheduled items or entries for this date.'
                            : 'Bu güne ait saatli program veya madde kaydı bulunmuyor.',
                    );
                doc.moveDown(0.5);
            }

            if (hasFreeform) {
                doc.moveDown(0.3);
                doc.font('Roboto-Bold')
                    .fontSize(10)
                    .fillColor('#0f172a')
                    .text(isEn ? 'Daily Lined Notes:' : 'Günlük Serbest Notlar:');
                doc.font('Roboto-Regular').fontSize(9.5).fillColor('#1e293b').text(dayPage.freeformNotes.trim());
                doc.moveDown(0.5);
            }

            if (hasPrivate) {
                doc.moveDown(0.3);
                doc.font('Roboto-Bold')
                    .fontSize(10)
                    .fillColor('#b45309')
                    .text(isEn ? 'Private Scratchpad:' : 'Özel Karalama (Gizli):');
                doc.font('Roboto-Regular').fontSize(9.5).fillColor('#1e293b').text(dayPage.privateNotes.trim());
                doc.moveDown(0.5);
            }

            doc.moveDown(0.4);
        }

        if (includeBlankLines) {
            doc.moveDown(0.6);
            doc.font('Roboto-Bold')
                .fontSize(10)
                .fillColor('#334155')
                .text(isEn ? 'Meeting / Handwritten Notes Area:' : 'Toplantı / El Yazısı Not Alanı:');
            doc.moveDown(0.3);
            for (let i = 0; i < 7; i++) {
                const lineY = doc.y + 18;
                if (lineY > 758) break;
                doc.moveTo(36, lineY).lineTo(559, lineY).strokeColor('#cbd5e1').lineWidth(0.6).stroke();
                doc.y = lineY + 4;
            }
        }

        // P2-1: Stamp diagonal "HİZMETE ÖZEL / GİZLİ" watermark (when enabled) and "Sayfa X / Y" footer on every buffered page
        const bufferedRange = doc.bufferedPageRange();
        const totalPages = bufferedRange.count || 1;
        for (let i = 0; i < totalPages; i++) {
            const pageIndex = bufferedRange.start + i;
            doc.switchToPage(pageIndex);
            const prevBottomMargin = doc.page.margins.bottom;
            const prevX = doc.x;
            const prevY = doc.y;
            doc.page.margins.bottom = 0;

            if (includeWatermark) {
                const wmText = isEn ? 'CONFIDENTIAL' : 'HİZMETE ÖZEL / GİZLİ';
                doc.save();
                doc.opacity(0.08);
                doc.translate(297, 420).rotate(-38);
                doc.font('Roboto-Bold').fontSize(38).fillColor('#b91c1c');
                const wmWidth = doc.widthOfString(wmText);
                doc.text(wmText, -wmWidth / 2, -18, { lineBreak: false });
                doc.restore();
            }

            doc.save();
            doc.opacity(1);
            doc.moveTo(36, 796).lineTo(559, 796).strokeColor('#cbd5e1').lineWidth(0.6).stroke();
            const footerLeft = `${ownerTitle} • ${startDate === endDate ? startDate : `${startDate} — ${endDate}`}${
                includeWatermark ? (isEn ? ' • CONFIDENTIAL' : ' • HİZMETE ÖZEL / GİZLİ') : ''
            }`;
            const footerRight = `${isEn ? 'Page' : 'Sayfa'} ${i + 1} / ${totalPages}`;
            doc.font('Roboto-Regular').fontSize(8.5).fillColor('#64748b');
            doc.text(footerLeft, 36, 802, { lineBreak: false });
            doc.font('Roboto-Bold').fontSize(8.5).fillColor('#475569');
            const rightWidth = doc.widthOfString(footerRight);
            doc.text(footerRight, Math.max(36, 559 - rightWidth), 802, { lineBreak: false });
            doc.restore();

            doc.x = prevX;
            doc.y = prevY;
            doc.page.margins.bottom = prevBottomMargin;
        }

        doc.end();

        await logAction({
            action: 'AGENDA_PDF_EXPORT',
            details: `Ajanda PDF çıktısı alındı (${startDate}..${endDate}, ownerId=${ownerId})`,
            req,
        });
    } catch (error) {
        console.error('[AGENDA PDF EXPORT ERROR]', error);
        if (!res.headersSent) {
            return res.status(500).json({ errorCode: 'AGENDA_PDF_EXPORT_FAILED' });
        }
    }
};

function escapeIcsText(val) {
    return (
        String(val || '')
            .replace(/\\/g, '\\\\')
            .replace(/;/g, '\\;')
            .replace(/,/g, '\\,')
            .replace(/\r\n|\r|\n/g, '\\n')
            // eslint-disable-next-line no-control-regex
            .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    );
}

function foldIcsLine(line) {
    const str = String(line || '');
    if (Buffer.byteLength(str, 'utf8') <= 75) return str;
    const chunks = [];
    let current = '';
    let currentBytes = 0;
    let maxBytes = 75;
    for (const ch of str) {
        const chBytes = Buffer.byteLength(ch, 'utf8');
        if (currentBytes + chBytes > maxBytes) {
            chunks.push(current);
            current = ` ${ch}`;
            currentBytes = 1 + chBytes;
            maxBytes = 75;
        } else {
            current += ch;
            currentBytes += chBytes;
        }
    }
    if (current) chunks.push(current);
    return chunks.join('\r\n');
}

function getTimeZoneOffsetMs(utcDate, timeZone) {
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23',
        }).formatToParts(utcDate);
        const map = {};
        for (const p of parts) {
            if (p.type !== 'literal') map[p.type] = Number(p.value);
        }
        const asUtcMs = Date.UTC(map.year, map.month - 1, map.day, map.hour, map.minute, map.second);
        return asUtcMs - utcDate.getTime();
    } catch {
        // Fallback to Europe/Istanbul (+03:00)
        return 3 * 60 * 60 * 1000;
    }
}

function localDateTimeToUtcDate(dateStr, timeStr, addMinutes = 0, timeZone = 'Europe/Istanbul') {
    const [yr, mo, dy] = String(dateStr || '2026-01-01')
        .split('-')
        .map(Number);
    const [hh, mm] = String(timeStr || '09:00')
        .split(':')
        .map(Number);
    const wallClockAsUtcMs = Date.UTC(yr, (mo || 1) - 1, dy || 1, hh || 0, mm || 0, 0) + addMinutes * 60 * 1000;
    const guessDate = new Date(wallClockAsUtcMs);
    const offset1 = getTimeZoneOffsetMs(guessDate, timeZone);
    const adjusted = new Date(wallClockAsUtcMs - offset1);
    const offset2 = getTimeZoneOffsetMs(adjusted, timeZone);
    return new Date(wallClockAsUtcMs - offset2);
}

function formatUtcDateForIcs(dateObj) {
    return dateObj
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z');
}

function buildIcsCalendar(
    entries,
    { maskPrivateAsBusy = false, calendarName = 'Bizcarder Ajanda', includeRefreshHeader = false } = {},
) {
    const agendaTimeZone = process.env.AGENDA_TIMEZONE || process.env.TZ || 'Europe/Istanbul';
    const dtStamp = formatUtcDateForIcs(new Date());

    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Bizcarder CRM//Executive Assistant Agenda//TR',
        'CALSCALE:GREGORIAN',
        `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    ];

    if (includeRefreshHeader) {
        lines.push('REFRESH-INTERVAL;VALUE=DURATION:PT15M');
        lines.push('X-PUBLISHED-TTL:PT15M');
    }

    for (const entry of entries) {
        const ymd = String(entry.date).replace(/-/g, '');
        const maskThis = maskPrivateAsBusy && Boolean(entry.isPrivate);

        lines.push('BEGIN:VEVENT');
        lines.push(`UID:bizcarder-agenda-entry-${entry.id}@bizcarder.local`);
        lines.push(`DTSTAMP:${dtStamp}`);

        if (entry.timeSlot) {
            const startUtc = localDateTimeToUtcDate(entry.date, entry.timeSlot, 0, agendaTimeZone);
            let endUtc;
            if (entry.endTime && entry.endTime > entry.timeSlot) {
                endUtc = localDateTimeToUtcDate(entry.date, entry.endTime, 0, agendaTimeZone);
            } else {
                endUtc = localDateTimeToUtcDate(entry.date, entry.timeSlot, 30, agendaTimeZone);
            }
            if (endUtc.getTime() <= startUtc.getTime()) {
                endUtc = new Date(startUtc.getTime() + 30 * 60 * 1000);
            }
            lines.push(`DTSTART:${formatUtcDateForIcs(startUtc)}`);
            lines.push(`DTEND:${formatUtcDateForIcs(endUtc)}`);
        } else {
            const nextDayYmd = addDays(entry.date, 1).replace(/-/g, '');
            lines.push(`DTSTART;VALUE=DATE:${ymd}`);
            lines.push(`DTEND;VALUE=DATE:${nextDayYmd}`);
        }

        if (maskThis) {
            lines.push('SUMMARY:Meşgul (Özel)');
            lines.push('CLASS:PRIVATE');
            lines.push('TRANSP:OPAQUE');
        } else {
            const contactsStr = (entry.contactLinks || [])
                .filter((l) => !l.isRestrictedContact)
                .map((l) => `@${l.displayNameSnapshot}`)
                .join(', ');
            const tagsStr = (entry.tags || []).map((tItem) => `#${tItem.name}`).join(' ');
            const summaryText = contactsStr ? `${entry.content} (${contactsStr})` : entry.content;
            const descParts = [entry.content, contactsStr, tagsStr].filter(Boolean);

            lines.push(`SUMMARY:${escapeIcsText(summaryText)}`);
            lines.push(`DESCRIPTION:${escapeIcsText(descParts.join(' — '))}`);
        }

        const icsStatus =
            entry.status === 'cancelled' || entry.approvalStatus === 'rejected'
                ? 'CANCELLED'
                : entry.approvalStatus === 'pending_approval'
                  ? 'TENTATIVE'
                  : 'CONFIRMED';
        lines.push(`STATUS:${icsStatus}`);
        lines.push('END:VEVENT');
    }

    lines.push('END:VCALENDAR');
    const foldedLines = lines.map(foldIcsLine);
    return `${foldedLines.join('\r\n')}\r\n`;
}

exports.exportAgendaIcs = async (req, res) => {
    try {
        const { ownerId, isOwner } = req.agendaAccess;
        const { entryId: rawEntryId, startDate, endDate: rawEndDate, includePrivate: rawIncludePrivate } = req.query;

        let rawEntries = [];
        let filenameSuffix = 'takvim';

        if (rawEntryId !== undefined && rawEntryId !== '') {
            const entryId = Number(rawEntryId);
            if (!Number.isInteger(entryId) || entryId <= 0) {
                return res.status(400).json({ errorCode: 'INVALID_ENTRY_ID' });
            }
            const single = await AgendaEntry.findOne({
                where: {
                    id: entryId,
                    ownerId,
                    deletedAt: null,
                    ...(isOwner ? {} : { isPrivate: false }),
                },
                include: buildEntryIncludes(),
            });
            if (!single) {
                return res.status(404).json({ errorCode: 'AGENDA_ENTRY_NOT_FOUND' });
            }
            rawEntries = [single];
            filenameSuffix = `${single.date}_${single.id}`;
        } else {
            if (!isValidDateString(startDate)) {
                return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
            }
            const endDate = rawEndDate ? String(rawEndDate) : startDate;
            if (!isValidDateString(endDate) || endDate < startDate) {
                return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE_RANGE' });
            }
            const diffDays =
                (new Date(`${endDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime()) /
                (1000 * 60 * 60 * 24);
            if (diffDays > 31) {
                return res.status(400).json({ errorCode: 'AGENDA_RANGE_TOO_LARGE' });
            }

            const includePrivate = isOwner && rawIncludePrivate === 'true';
            rawEntries = await AgendaEntry.findAll({
                where: {
                    ownerId,
                    date: { [Op.between]: [startDate, endDate] },
                    deletedAt: null,
                    status: { [Op.ne]: 'cancelled' },
                    timeSlot: { [Op.ne]: null },
                    ...(includePrivate ? {} : { isPrivate: false }),
                },
                include: buildEntryIncludes(),
                order: [
                    ['date', 'ASC'],
                    ['timeSlot', 'ASC'],
                    ['id', 'ASC'],
                ],
            });
            filenameSuffix = startDate === endDate ? startDate : `${startDate}_${endDate}`;
        }

        const entries = rawEntries.map((e) => sanitizeEntryForAccess(e, req.agendaAccess));
        if (entries.length === 0) {
            return res.status(404).json({ errorCode: 'AGENDA_ICS_EMPTY' });
        }

        const icsContent = buildIcsCalendar(entries);

        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="ajanda_${filenameSuffix}.ics"`);
        res.setHeader('Cache-Control', 'no-store');
        return res.send(icsContent);
    } catch (error) {
        console.error('[AGENDA ICS EXPORT ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_ICS_EXPORT_FAILED' });
    }
};

exports.getAgendaAuditLogs = async (req, res) => {
    try {
        const { ownerId, isOwner } = req.agendaAccess;
        // Strict owner-only enforcement
        if (!isOwner || Number(ownerId) !== Number(req.user.id)) {
            return res.status(403).json({ errorCode: 'AGENDA_OWNER_ONLY' });
        }

        const rawLimit = Number(req.query.limit);
        const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
        const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';

        if (actionFilter && !ALLOWED_AGENDA_AUDIT_ACTIONS.has(actionFilter)) {
            return res.status(400).json({ errorCode: 'INVALID_AUDIT_ACTION_FILTER' });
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

        res.setHeader('Cache-Control', 'no-store');
        return res.json({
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
        });
    } catch (error) {
        console.error('[AGENDA AUDIT LOGS ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_AUDIT_LOGS_LOAD_FAILED' });
    }
};

/**
 * GET /api/agenda/decisions
 * Lists agenda entries awaiting executive decision (or filtered by approvalStatus).
 */
exports.getDecisions = async (req, res) => {
    try {
        const { ownerId, isOwner } = req.agendaAccess;
        const rawStatus = String(req.query.status || 'pending_approval');
        const allowedStatuses = ['pending_approval', 'approved', 'rejected'];
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
        const offset = (page - 1) * limit;

        const whereClause = {
            ownerId,
            deletedAt: null,
            status: { [Op.ne]: 'migrated' },
        };

        if (rawStatus === 'all') {
            whereClause.approvalStatus = { [Op.in]: allowedStatuses };
        } else if (allowedStatuses.includes(rawStatus)) {
            whereClause.approvalStatus = rawStatus;
        } else {
            whereClause.approvalStatus = 'pending_approval';
        }

        if (!isOwner) {
            whereClause.isPrivate = false;
        }

        const pendingWhere = {
            ownerId,
            deletedAt: null,
            status: { [Op.ne]: 'migrated' },
            approvalStatus: 'pending_approval',
            ...(isOwner ? {} : { isPrivate: false }),
        };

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

        const decisions = rows.map((entry) => sanitizeEntryForAccess(entry, req.agendaAccess));

        res.setHeader('Cache-Control', 'no-store');
        return res.json({
            decisions,
            totalCount: count,
            pendingCount,
            page,
            totalPages: Math.max(1, Math.ceil(count / limit)),
        });
    } catch (error) {
        console.error('[AGENDA DECISIONS LIST ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_DECISIONS_LOAD_FAILED' });
    }
};

/**
 * POST /api/agenda/entries/:id/propose
 * Submits a time/date proposal or approval request on an existing agenda entry.
 */
exports.proposeEntry = async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId, isOwner } = req.agendaAccess;
        const entryId = Number(req.params.id);
        if (!Number.isInteger(entryId) || entryId <= 0) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_ENTRY_ID' });
        }

        const entry = await AgendaEntry.findOne({
            where: { id: entryId, ownerId, deletedAt: null },
            transaction: t,
            lock: t.LOCK.UPDATE,
        });
        if (!entry) {
            await t.rollback();
            return res.status(404).json({ errorCode: 'AGENDA_ENTRY_NOT_FOUND' });
        }
        if (!isOwner && entry.isPrivate) {
            await t.rollback();
            return res.status(404).json({ errorCode: 'AGENDA_ENTRY_NOT_FOUND' });
        }

        const { proposedDate, proposedTimeSlot, proposedEndTime, approvalNote } = req.body || {};

        if (
            proposedDate !== undefined &&
            proposedDate !== null &&
            proposedDate !== '' &&
            !isValidDateString(proposedDate)
        ) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }
        if (
            proposedTimeSlot !== undefined &&
            proposedTimeSlot !== null &&
            proposedTimeSlot !== '' &&
            !TIME_REGEX.test(proposedTimeSlot)
        ) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_TIME_SLOT' });
        }
        if (
            proposedEndTime !== undefined &&
            proposedEndTime !== null &&
            proposedEndTime !== '' &&
            !TIME_REGEX.test(proposedEndTime)
        ) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_TIME_SLOT' });
        }

        const nextTime = proposedTimeSlot || null;
        const nextEnd = proposedEndTime || null;
        if (nextTime && nextEnd && nextEnd < nextTime) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_TIME_RANGE' });
        }

        const cleanNote =
            approvalNote !== undefined && approvalNote !== null
                ? String(approvalNote).trim().slice(0, 500) || null
                : entry.approvalNote;

        await entry.update(
            {
                approvalStatus: 'pending_approval',
                proposedDate: proposedDate || null,
                proposedTimeSlot: nextTime,
                proposedEndTime: nextEnd,
                approvalNote: cleanNote,
                approvedByUserId: null,
                approvedAt: null,
                updatedByUserId: actorUserId,
            },
            { transaction: t },
        );

        await t.commit();

        const fullEntry = await AgendaEntry.findByPk(entry.id, { include: buildEntryIncludes() });

        await logAction({
            action: 'AGENDA_PROPOSAL_SUBMITTED',
            details: `Saat önerisi gönderildi (id=${entry.id}, target=${proposedDate || entry.date} ${nextTime || ''}, ownerId=${ownerId}, actorId=${actorUserId})`,
            req,
        });

        return res.json(sanitizeEntryForAccess(fullEntry, req.agendaAccess));
    } catch (error) {
        await t.rollback();
        console.error('[AGENDA PROPOSE ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_PROPOSE_FAILED' });
    }
};

/**
 * POST /api/agenda/entries/:id/decision
 * Owner-only executive decision: approve, reschedule (new time/date + approve), or reject.
 */
exports.decideEntry = async (req, res) => {
    const t = await sequelize.transaction();
    try {
        const { ownerId, actorUserId } = req.agendaAccess;
        const entryId = Number(req.params.id);
        if (!Number.isInteger(entryId) || entryId <= 0) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_ENTRY_ID' });
        }

        const { action, proposedDate, proposedTimeSlot, proposedEndTime, approvalNote, expectedUpdatedAt } =
            req.body || {};
        if (!['approve', 'reschedule', 'reject'].includes(action)) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_DECISION_ACTION' });
        }

        const entry = await AgendaEntry.findOne({
            where: { id: entryId, ownerId, deletedAt: null },
            transaction: t,
            lock: t.LOCK.UPDATE,
        });
        if (!entry) {
            await t.rollback();
            return res.status(404).json({ errorCode: 'AGENDA_ENTRY_NOT_FOUND' });
        }
        if (entry.approvalStatus !== 'pending_approval') {
            await t.rollback();
            return res.status(409).json({ errorCode: 'DECISION_ALREADY_RESOLVED' });
        }
        if (expectedUpdatedAt) {
            const expectedMs = new Date(expectedUpdatedAt).getTime();
            const actualMs = new Date(entry.updatedAt).getTime();
            if (!Number.isNaN(expectedMs) && expectedMs !== actualMs) {
                await t.rollback();
                return res.status(409).json({ errorCode: 'DECISION_STALE_PROPOSAL' });
            }
        }

        if (
            proposedDate !== undefined &&
            proposedDate !== null &&
            proposedDate !== '' &&
            !isValidDateString(proposedDate)
        ) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }
        if (
            proposedTimeSlot !== undefined &&
            proposedTimeSlot !== null &&
            proposedTimeSlot !== '' &&
            !TIME_REGEX.test(proposedTimeSlot)
        ) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_TIME_SLOT' });
        }
        if (
            proposedEndTime !== undefined &&
            proposedEndTime !== null &&
            proposedEndTime !== '' &&
            !TIME_REGEX.test(proposedEndTime)
        ) {
            await t.rollback();
            return res.status(400).json({ errorCode: 'INVALID_TIME_SLOT' });
        }

        const cleanNote =
            approvalNote !== undefined && approvalNote !== null
                ? String(approvalNote).trim().slice(0, 500) || null
                : entry.approvalNote;

        const updates = {
            approvedByUserId: actorUserId,
            approvedAt: new Date(),
            updatedByUserId: actorUserId,
            approvalNote: cleanNote,
            proposedDate: null,
            proposedTimeSlot: null,
            proposedEndTime: null,
        };

        if (action === 'approve') {
            const finalTime = entry.proposedTimeSlot || entry.timeSlot;
            let finalEnd = entry.proposedEndTime || entry.endTime;
            if (entry.proposedTimeSlot && !entry.proposedEndTime && finalEnd && finalEnd < finalTime) {
                finalEnd = null;
            }
            if (finalTime && finalEnd && finalEnd < finalTime) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'INVALID_TIME_RANGE' });
            }
            updates.approvalStatus = 'approved';
            if (entry.proposedDate) updates.date = entry.proposedDate;
            if (entry.proposedTimeSlot) {
                updates.timeSlot = entry.proposedTimeSlot;
                updates.entryType = 'schedule';
            }
            updates.endTime = finalEnd;
        } else if (action === 'reschedule') {
            const nextDate = proposedDate || entry.proposedDate || entry.date;
            const nextTime =
                proposedTimeSlot !== undefined ? proposedTimeSlot || null : entry.proposedTimeSlot || entry.timeSlot;
            const nextEnd =
                proposedEndTime !== undefined ? proposedEndTime || null : entry.proposedEndTime || entry.endTime;
            if (nextTime && nextEnd && nextEnd < nextTime) {
                await t.rollback();
                return res.status(400).json({ errorCode: 'INVALID_TIME_RANGE' });
            }
            updates.approvalStatus = 'approved';
            updates.date = nextDate;
            updates.timeSlot = nextTime;
            updates.endTime = nextEnd;
            if (nextTime) updates.entryType = 'schedule';
        } else {
            updates.approvalStatus = 'rejected';
        }

        await entry.update(updates, { transaction: t });
        await t.commit();

        const fullEntry = await AgendaEntry.findByPk(entry.id, { include: buildEntryIncludes() });

        await logAction({
            action: `AGENDA_DECISION_${action.toUpperCase()}`,
            details: `Yönetici kararı (${updates.approvalStatus}, id=${entry.id}, ${fullEntry.date} ${fullEntry.timeSlot || ''}, ownerId=${ownerId}, actorId=${actorUserId})`,
            req,
        });

        return res.json(sanitizeEntryForAccess(fullEntry, req.agendaAccess));
    } catch (error) {
        await t.rollback();
        console.error('[AGENDA DECISION ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_DECISION_FAILED' });
    }
};

function timeToMin(hhmm) {
    const [h, m] = String(hhmm).split(':').map(Number);
    return h * 60 + m;
}

function minToTime(totalMinutes) {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
    const h = String(Math.floor(clamped / 60)).padStart(2, '0');
    const m = String(clamped % 60).padStart(2, '0');
    return `${h}:${m}`;
}

function hashFeedToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken).toLowerCase()).digest('hex');
}

/**
 * GET /api/agenda/free-busy?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
 * Returns daily busy & free blocks (08:00-19:00) for scheduling.
 * Private entries of the owner are masked as "busy" when viewed by a delegate.
 */
exports.getFreeBusy = async (req, res) => {
    try {
        const { ownerId, isOwner } = req.agendaAccess;
        const startDate = String(req.query.startDate || '').trim();
        const endDate = String(req.query.endDate || startDate).trim();

        if (!isValidDateString(startDate) || !isValidDateString(endDate) || endDate < startDate) {
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE_RANGE' });
        }

        const diffDays =
            (new Date(`${endDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime()) /
            (1000 * 60 * 60 * 24);
        if (diffDays > 14) {
            return res.status(400).json({ errorCode: 'AGENDA_RANGE_TOO_LARGE' });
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

        res.setHeader('Cache-Control', 'no-store');
        return res.json({ startDate, endDate, days });
    } catch (error) {
        console.error('[AGENDA FREE BUSY ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_FREE_BUSY_FAILED' });
    }
};

exports.getCalendarFeedStatus = async (req, res) => {
    try {
        const user = await User.findByPk(req.user.id, { attributes: ['id', 'calendarFeedTokenHash'] });
        if (!user) return res.status(404).json({ errorCode: 'USER_NOT_FOUND' });
        return res.json({ enabled: Boolean(user.calendarFeedTokenHash) });
    } catch (error) {
        console.error('[CALENDAR FEED STATUS ERROR]', error);
        return res.status(500).json({ errorCode: 'CALENDAR_FEED_FAILED' });
    }
};

exports.generateCalendarFeed = async (req, res) => {
    try {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = hashFeedToken(rawToken);
        await User.update({ calendarFeedTokenHash: tokenHash }, { where: { id: req.user.id } });

        await logAction({
            action: 'AGENDA_CALENDAR_FEED_GENERATED',
            details: `WebCal takvim abonelik bağlantısı oluşturuldu (ownerId=${req.user.id}, actorId=${req.user.id})`,
            req,
        });

        return res.status(201).json({
            enabled: true,
            token: rawToken,
            feedPath: `/api/public/agenda/calendar/${rawToken}.ics`,
        });
    } catch (error) {
        console.error('[CALENDAR FEED GENERATE ERROR]', error);
        return res.status(500).json({ errorCode: 'CALENDAR_FEED_FAILED' });
    }
};

exports.revokeCalendarFeed = async (req, res) => {
    try {
        await User.update({ calendarFeedTokenHash: null }, { where: { id: req.user.id } });

        await logAction({
            action: 'AGENDA_CALENDAR_FEED_REVOKED',
            details: `WebCal takvim abonelik bağlantısı iptal edildi (ownerId=${req.user.id}, actorId=${req.user.id})`,
            req,
        });

        return res.json({ enabled: false });
    } catch (error) {
        console.error('[CALENDAR FEED REVOKE ERROR]', error);
        return res.status(500).json({ errorCode: 'CALENDAR_FEED_FAILED' });
    }
};

/**
 * Public WebCal (.ics) subscription endpoint.
 * Private entries are masked as "Meşgul (Özel)" without leaking content or contact PII.
 */
exports.getPublicCalendarFeed = async (req, res) => {
    try {
        const rawParam = String(req.params.token || '').replace(/\.ics$/i, '');
        if (!/^[0-9a-f]{64}$/i.test(rawParam)) {
            return res.status(404).send('Not Found');
        }

        const user = await User.findOne({
            where: { calendarFeedTokenHash: hashFeedToken(rawParam), isApproved: true },
            attributes: ['id', 'displayName'],
        });
        if (!user) {
            return res.status(404).send('Not Found');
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

        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(icsContent);
    } catch (error) {
        console.error('[PUBLIC CALENDAR FEED ERROR]', error);
        return res.status(500).send('Calendar Feed Error');
    }
};

function getMondayOfWeek(dateStr) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    const day = d.getUTCDay(); // 0=Sun..6=Sat
    const diff = day === 0 ? -6 : 1 - day;
    d.setUTCDate(d.getUTCDate() + diff);
    return d.toISOString().slice(0, 10);
}

/**
 * GET /api/agenda/briefing?date=YYYY-MM-DD&weekStart=YYYY-MM-DD
 * Returns Morning Briefing (overdue, unconfirmed/pending_approval, today schedule, upcoming critical)
 * and Weekly Summary Report (completion stats, type breakdown, daily breakdown, most rolled-over chains).
 */
exports.getBriefing = async (req, res) => {
    try {
        const { ownerId, isOwner } = req.agendaAccess;
        const todayDefault = new Date().toISOString().slice(0, 10);
        const date = req.query.date ? String(req.query.date).trim() : todayDefault;
        if (!isValidDateString(date)) {
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }

        const weekStart = req.query.weekStart ? String(req.query.weekStart).trim() : getMondayOfWeek(date);
        if (!isValidDateString(weekStart)) {
            return res.status(400).json({ errorCode: 'INVALID_AGENDA_DATE' });
        }
        const weekEnd = addDays(weekStart, 6);
        const upcomingEnd = addDays(date, 3);
        const privacyFilter = isOwner ? {} : { isPrivate: false };

        const [todayRows, overdueRows, overdueCount, unconfirmedRows, unconfirmedCount, upcomingRows, weekRows] =
            await Promise.all([
                AgendaEntry.findAll({
                    where: { ownerId, date, deletedAt: null, ...privacyFilter },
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
                        ownerId,
                        deletedAt: null,
                        status: 'open',
                        date: { [Op.lt]: date },
                        ...privacyFilter,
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
                        ownerId,
                        deletedAt: null,
                        status: 'open',
                        date: { [Op.lt]: date },
                        ...privacyFilter,
                    },
                }),
                AgendaEntry.findAll({
                    where: {
                        ownerId,
                        deletedAt: null,
                        status: { [Op.ne]: 'migrated' },
                        approvalStatus: 'pending_approval',
                        ...privacyFilter,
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
                        ownerId,
                        deletedAt: null,
                        status: { [Op.ne]: 'migrated' },
                        approvalStatus: 'pending_approval',
                        ...privacyFilter,
                    },
                }),
                AgendaEntry.findAll({
                    where: {
                        ownerId,
                        deletedAt: null,
                        status: 'open',
                        date: { [Op.between]: [date, upcomingEnd] },
                        [Op.or]: [{ priority: { [Op.gte]: 4 } }, { entryType: 'schedule' }],
                        ...privacyFilter,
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
                        ownerId,
                        deletedAt: null,
                        date: { [Op.between]: [weekStart, weekEnd] },
                        ...privacyFilter,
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
                where: { id: { [Op.in]: frontierIds }, ownerId, ...privacyFilter },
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
                    ...sanitizeEntryForAccess(r, req.agendaAccess),
                    rolloverCount: count,
                    rolloverTruncated: truncated,
                });
            }
        }

        const mostRolledOver = Array.from(chainBestByRoot.values())
            .sort((a, b) => b.rolloverCount - a.rolloverCount)
            .slice(0, 10);

        res.setHeader('Cache-Control', 'no-store');
        return res.json({
            date,
            weekStart,
            weekEnd,
            morning: {
                todayCount: todayRows.length,
                todayEntries: todayRows.map((e) => sanitizeEntryForAccess(e, req.agendaAccess)),
                overdueCount,
                overdueEntries: overdueRows.map((e) => sanitizeEntryForAccess(e, req.agendaAccess)),
                unconfirmedCount,
                unconfirmedEntries: unconfirmedRows.map((e) => sanitizeEntryForAccess(e, req.agendaAccess)),
                upcomingCritical: upcomingRows.map((e) => sanitizeEntryForAccess(e, req.agendaAccess)),
            },
            weekly: {
                stats,
                byType,
                dailyBreakdown: Array.from(dailyMap.values()),
                mostRolledOver,
            },
        });
    } catch (error) {
        console.error('[AGENDA BRIEFING ERROR]', error);
        return res.status(500).json({ errorCode: 'AGENDA_BRIEFING_FAILED' });
    }
};
