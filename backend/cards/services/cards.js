const sequelize = require('../../config/database');
const { BusinessCard } = require('../../models');
const { toTitleCase } = require('../../utils/helpers');
const { getAuthorizedTagIds } = require('../../utils/cardHelpers');
const { CardError, parseTagIds, uploadedImage, canManageCard } = require('./shared');

async function createCard({ body, user, images, audit }) {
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
        tags,
        leadStatus,
        priority,
        source,
    } = body;

    if (!firstName || !lastName) {
        throw new CardError(400, 'FIRST_LAST_NAME_REQUIRED');
    }
    if ((!email || email.trim() === '') && (!phone || phone.trim() === '')) {
        throw new CardError(400, 'EMAIL_OR_PHONE_REQUIRED');
    }

    const parsedTags = parseTagIds(tags);

    const newCard = await sequelize.transaction(async (transaction) => {
        const frontImageUrl = uploadedImage(images, 'frontImage');
        const backImageUrl = uploadedImage(images, 'backImage');
        const logoUrl = uploadedImage(images, 'logoImage');

        const cleanData = {
            firstName: toTitleCase(firstName.trim()),
            lastName: lastName.trim().toUpperCase(),
            company,
            title,
            email: email === '' ? null : email,
            phone: phone === '' ? null : phone,
            address: address || null,
            city: city ? city.trim().toUpperCase() : null,
            country: country ? country.trim().toUpperCase() : null,
            website: website === '' || !website ? null : website,
            frontImageUrl,
            backImageUrl,
            logoUrl,
            ocrText,
            notes,
            visibility,
            isPersonal: body.isPersonal === 'true' || body.isPersonal === true,
            reminderDate: reminderDate || null,
            leadStatus: leadStatus || 'Cold',
            priority: priority ? parseInt(priority, 10) : 0,
            source: source === '' ? null : source,
            ownerId: user.id,
        };

        const newCard = await BusinessCard.create(cleanData, { transaction, actorId: user.id });

        if (parsedTags) {
            const authorizedTagIds = await getAuthorizedTagIds(parsedTags, user, transaction);
            await newCard.setTags(authorizedTagIds, { transaction });
        }

        return newCard;
    });

    await audit({
        action: 'CARD_CREATE',
        ownerId: newCard.ownerId,
        sourceType: 'business_card',
        sourceId: newCard.id,
        details: `Yeni kart eklendi: ${firstName} ${lastName}`,
    });

    return newCard;
}

async function updateCard({ id, body, user, images, audit }) {
    const { tags } = body;
    const parsedTags = parseTagIds(tags);

    const card = await sequelize.transaction(async (transaction) => {
        const card = await BusinessCard.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

        if (!card) {
            throw new CardError(404, 'CARD_NOT_FOUND');
        }

        if (!canManageCard(card, user)) {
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
        } = body;

        const frontImageUrl = uploadedImage(images, 'frontImage') || card.frontImageUrl;
        const backImageUrl = uploadedImage(images, 'backImage') || card.backImageUrl;
        const logoUrl = uploadedImage(images, 'logoImage') || card.logoUrl;

        await card.update(
            {
                firstName: firstName ? toTitleCase(firstName.trim()) : card.firstName,
                lastName: lastName ? lastName.trim().toUpperCase() : card.lastName,
                company: company !== undefined ? company || null : card.company,
                title: title !== undefined ? title || null : card.title,
                email: email !== undefined ? email || null : card.email,
                phone: phone !== undefined ? phone || null : card.phone,
                address: address !== undefined ? address || null : card.address,
                city: city !== undefined ? (city ? city.trim().toUpperCase() : null) : card.city,
                country: country !== undefined ? (country ? country.trim().toUpperCase() : null) : card.country,
                website: website !== undefined ? website || null : card.website,
                frontImageUrl,
                backImageUrl,
                logoUrl,
                ocrText: ocrText !== undefined ? ocrText : card.ocrText,
                notes: notes !== undefined ? notes : card.notes,
                visibility: visibility || card.visibility,
                reminderDate: reminderDate !== undefined ? reminderDate || null : card.reminderDate,
                leadStatus: leadStatus || card.leadStatus,
                priority: priority !== undefined ? parseInt(priority, 10) : card.priority,
                source: source !== undefined ? source : card.source,
                isPersonal:
                    body.isPersonal !== undefined
                        ? body.isPersonal === 'true' || body.isPersonal === true
                        : card.isPersonal,
            },
            { transaction, actorId: user.id },
        );

        if (parsedTags) {
            const authorizedTagIds = await getAuthorizedTagIds(parsedTags, user, transaction);
            await card.setTags(authorizedTagIds, { transaction });
        }

        return card;
    });

    await audit({
        action: 'CARD_UPDATE',
        ownerId: card.ownerId,
        sourceType: 'business_card',
        sourceId: card.id,
        details: `Kart güncellendi: ${card.firstName} ${card.lastName}`,
    });

    return card;
}

async function updateReminder({ id, body, user, audit }) {
    const card = await sequelize.transaction(async (transaction) => {
        const card = await BusinessCard.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

        if (!card || card.deletedAt) {
            throw new CardError(404, 'CARD_NOT_FOUND');
        }

        if (!canManageCard(card, user)) {
            throw new CardError(403, 'CARD_UPDATE_FORBIDDEN');
        }

        const { reminderDate } = body;
        await card.update({ reminderDate: reminderDate || null }, { transaction, actorId: user.id });

        return card;
    });

    await audit({
        action: 'CARD_UPDATE',
        ownerId: card.ownerId,
        sourceType: 'business_card',
        sourceId: card.id,
        details: `Hatırlatıcı güncellendi: ${card.firstName} ${card.lastName}`,
    });

    return card;
}

async function softDeleteCard({ id, user, audit }) {
    const card = await sequelize.transaction(async (transaction) => {
        const card = await BusinessCard.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });

        if (!card) {
            throw new CardError(404, 'CARD_NOT_FOUND');
        }

        if (!canManageCard(card, user)) {
            throw new CardError(403, 'CARD_DELETE_FORBIDDEN');
        }

        if (card.deletedAt) {
            throw new CardError(400, 'CARD_ALREADY_DELETED');
        }

        await card.update(
            {
                deletedAt: new Date(),
                deletedBy: user.id,
            },
            { transaction, actorId: user.id },
        );

        return card;
    });

    await audit({
        action: 'CARD_SOFT_DELETE',
        ownerId: card.ownerId,
        sourceType: 'business_card',
        sourceId: card.id,
        details: `Kart çöp kutusuna taşındı: ${card.firstName} ${card.lastName}`,
    });

    return { messageCode: 'CARD_SOFT_DELETED' };
}

module.exports = { createCard, updateCard, updateReminder, softDeleteCard };
