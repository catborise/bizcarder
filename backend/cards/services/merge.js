const sequelize = require('../../config/database');
const { BusinessCard, User, Tag, Interaction, AgendaEntryContact } = require('../../models');
const { toTitleCase } = require('../../utils/helpers');
const { getAuthorizedTagIds } = require('../../utils/cardHelpers');
const { CardError, parseTagIds, uploadedImage, canManageCard } = require('./shared');

async function mergeCard({ id, body, user, images, audit }) {
    const { tags } = body;
    const parsedTags = parseTagIds(tags, { requireArray: true });

    const targetId = parseInt(id, 10);
    if (Number.isNaN(targetId)) {
        throw new CardError(400, 'INVALID_PARAMS');
    }

    const { mergedCard, sourceCardId } = await sequelize.transaction(async (transaction) => {
        const targetCard = await BusinessCard.findByPk(targetId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!targetCard || targetCard.deletedAt) {
            throw new CardError(404, 'CARD_NOT_FOUND');
        }

        if (!canManageCard(targetCard, user)) {
            throw new CardError(403, 'CARD_UPDATE_FORBIDDEN');
        }

        const {
            firstName,
            lastName,
            company,
            title,
            email,
            phone,
            address,
            city,
            country,
            website,
            ocrText,
            notes,
            visibility,
            reminderDate,
            leadStatus,
            priority,
            source,
            sourceCardId,
            confirmVisibilityExposure,
        } = body;

        let sourceCard = null;
        if (sourceCardId !== undefined && sourceCardId !== null && sourceCardId !== '') {
            const parsedSourceId = parseInt(sourceCardId, 10);
            if (Number.isNaN(parsedSourceId) || parsedSourceId === targetCard.id) {
                throw new CardError(400, 'INVALID_PARAMS');
            }
            sourceCard = await BusinessCard.findByPk(parsedSourceId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!sourceCard || sourceCard.deletedAt) {
                throw new CardError(404, 'CARD_NOT_FOUND');
            }
            if (!canManageCard(sourceCard, user)) {
                throw new CardError(403, 'CARD_UPDATE_FORBIDDEN');
            }
        }

        const effectiveVisibility = visibility || targetCard.visibility;
        if (
            sourceCard &&
            sourceCard.visibility === 'private' &&
            effectiveVisibility === 'public' &&
            String(confirmVisibilityExposure) !== 'true'
        ) {
            throw new CardError(409, 'MERGE_PRIVACY_CONFLICT');
        }

        const inheritedFront = !images?.['frontImage'] && !targetCard.frontImageUrl && sourceCard?.frontImageUrl;
        const inheritedBack = !images?.['backImage'] && !targetCard.backImageUrl && sourceCard?.backImageUrl;
        const inheritedLogo = !images?.['logoImage'] && !targetCard.logoUrl && sourceCard?.logoUrl;

        const frontImageUrl =
            uploadedImage(images, 'frontImage') ||
            targetCard.frontImageUrl ||
            (sourceCard ? sourceCard.frontImageUrl : null);
        const backImageUrl =
            uploadedImage(images, 'backImage') ||
            targetCard.backImageUrl ||
            (sourceCard ? sourceCard.backImageUrl : null);
        const logoUrl =
            uploadedImage(images, 'logoImage') || targetCard.logoUrl || (sourceCard ? sourceCard.logoUrl : null);

        const pickField = (incoming, targetVal, sourceVal) => {
            if (incoming !== undefined) return incoming || null;
            if (targetVal !== undefined && targetVal !== null && String(targetVal) !== '') return targetVal;
            return sourceVal !== undefined ? sourceVal : null;
        };

        const updatePayload = {
            firstName:
                firstName !== undefined && String(firstName).trim()
                    ? toTitleCase(String(firstName).trim())
                    : targetCard.firstName,
            lastName:
                lastName !== undefined && String(lastName).trim()
                    ? String(lastName).trim().toUpperCase()
                    : targetCard.lastName,
            company: pickField(company, targetCard.company, sourceCard?.company),
            title: pickField(title, targetCard.title, sourceCard?.title),
            email: pickField(email, targetCard.email, sourceCard?.email),
            phone: pickField(phone, targetCard.phone, sourceCard?.phone),
            address: pickField(address, targetCard.address, sourceCard?.address),
            city:
                city !== undefined
                    ? city
                        ? String(city).trim().toUpperCase()
                        : null
                    : targetCard.city || sourceCard?.city || null,
            country:
                country !== undefined
                    ? country
                        ? String(country).trim().toUpperCase()
                        : null
                    : targetCard.country || sourceCard?.country || null,
            website: pickField(website, targetCard.website, sourceCard?.website),
            frontImageUrl,
            backImageUrl,
            logoUrl,
            ocrText: pickField(ocrText, targetCard.ocrText, sourceCard?.ocrText),
            notes: pickField(notes, targetCard.notes, sourceCard?.notes),
            visibility: effectiveVisibility,
            reminderDate: pickField(reminderDate, targetCard.reminderDate, sourceCard?.reminderDate),
            leadStatus: leadStatus || targetCard.leadStatus,
            priority: priority !== undefined && priority !== '' ? parseInt(priority, 10) : targetCard.priority,
            source: pickField(source, targetCard.source, sourceCard?.source),
        };

        await targetCard.update(updatePayload, { transaction, actorId: user.id });

        // Etiketleri birleştir (mevcut + gelen + kaynak kart etiketleri)
        const existingTags = await targetCard.getTags({ transaction });
        const mergedTagIds = new Set(existingTags.map((tag) => tag.id));
        if (parsedTags && parsedTags.length > 0) {
            const authorizedTagIds = await getAuthorizedTagIds(parsedTags, user, transaction);
            authorizedTagIds.forEach((tid) => mergedTagIds.add(tid));
        }
        if (sourceCard) {
            const sourceTags = await sourceCard.getTags({ transaction });
            sourceTags.forEach((tag) => mergedTagIds.add(tag.id));
        }
        await targetCard.setTags(Array.from(mergedTagIds), { transaction });

        // İkinci mevcut kart birleştiriliyorsa etkileşim, lastInteractionDate, görsel sahipliği ve ajanda bağlantılarını taşı
        if (sourceCard) {
            await Interaction.update({ cardId: targetCard.id }, { where: { cardId: sourceCard.id }, transaction });

            const latestInteraction = await Interaction.max('date', {
                where: { cardId: targetCard.id },
                transaction,
            });
            const candidateDates = [targetCard.lastInteractionDate, sourceCard.lastInteractionDate, latestInteraction]
                .filter(Boolean)
                .map((d) => new Date(d).getTime())
                .filter((ms) => !Number.isNaN(ms));
            if (candidateDates.length > 0) {
                const maxDate = new Date(Math.max(...candidateDates));
                if (!targetCard.lastInteractionDate || maxDate > new Date(targetCard.lastInteractionDate)) {
                    await targetCard.update({ lastInteractionDate: maxDate }, { transaction, actorId: user.id });
                }
            }

            const existingTargetLinks = await AgendaEntryContact.findAll({
                where: { cardId: targetCard.id },
                attributes: ['entryId'],
                transaction,
            });
            const targetEntryIds = new Set(existingTargetLinks.map((l) => l.entryId));

            const sourceLinks = await AgendaEntryContact.findAll({
                where: { cardId: sourceCard.id },
                transaction,
            });
            for (const link of sourceLinks) {
                if (targetEntryIds.has(link.entryId)) {
                    await link.destroy({ transaction });
                } else {
                    await link.update({ cardId: targetCard.id }, { transaction });
                    targetEntryIds.add(link.entryId);
                }
            }

            const sourceDeleteUpdates = { deletedAt: new Date(), deletedBy: user.id };
            if (inheritedFront) sourceDeleteUpdates.frontImageUrl = null;
            if (inheritedBack) sourceDeleteUpdates.backImageUrl = null;
            if (inheritedLogo) sourceDeleteUpdates.logoUrl = null;
            await sourceCard.update(sourceDeleteUpdates, { transaction, actorId: user.id });
        }

        const mergedCard = await BusinessCard.findByPk(targetCard.id, {
            transaction,
            include: [
                { model: User, as: 'owner', attributes: ['id', 'displayName'] },
                { model: Tag, as: 'tags', through: { attributes: [] } },
            ],
        });

        return { mergedCard, sourceCardId: sourceCard?.id };
    });

    await audit({
        action: 'CARD_MERGE',
        ownerId: mergedCard.ownerId,
        sourceType: 'business_card',
        sourceId: mergedCard.id,
        details: sourceCardId
            ? `Kart #${sourceCardId} -> #${targetId} (${mergedCard.firstName} ${mergedCard.lastName}) ile birleştirildi`
            : `OCR/Form verisi mevcut kart #${targetId} (${mergedCard.firstName} ${mergedCard.lastName}) ile birleştirildi`,
    });

    return mergedCard;
}

module.exports = { mergeCard };
