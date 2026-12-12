const express = require('express');
const { Op, fn, col, where: sequelizeWhere } = require('sequelize');
const { validate } = require('../middleware/validator');
const { BusinessCard, User, Tag } = require('../models');
const { findBestDuplicateMatch, normalizePhone, normalizeText } = require('../utils/duplicateMatcher');
const { logger } = require('../utils/logger');
const { validateUploadedImages } = require('../utils/fileSecurity');
const {
    escapeLikeWildcards,
    upload,
    uploadFields,
    importUpload,
    cardValidationRules,
    buildCardsQuery,
} = require('../utils/cardHelpers');
const importController = require('../controllers/importController');
const ocrController = require('../controllers/ocrController');
const cardsExportController = require('../controllers/cardsExportController');
const cardsController = require('../controllers/cardsController');
const cardsBulkController = require('../controllers/cardsBulkController');
const { ocrLimiter, importLimiter } = require('../middleware/rateLimiter');
const { limitConcurrentImports } = require('../utils/importLimits');

const router = express.Router();
router.use((req, res, next) => {
    const expectedOwner = req.get('X-Offline-Owner-Id');
    if (expectedOwner !== undefined && expectedOwner !== String(req.user.id)) {
        return res.status(403).json({ errorCode: 'FORBIDDEN' });
    }
    next();
});

// Tarihi Gelmiş Hatırlatıcıları Getir
router.get('/due-reminders', async (req, res) => {
    try {
        const now = new Date();
        const endOfDay = new Date(now);
        endOfDay.setHours(23, 59, 59, 999);

        const whereClause = {
            deletedAt: null,
            reminderDate: {
                [Op.between]: [new Date(0), endOfDay],
            },
        };

        if (req.user && req.user.role !== 'admin') {
            whereClause[Op.or] = [{ ownerId: req.user.id }, { visibility: 'public' }];
        }

        const cards = await BusinessCard.findAll({
            where: whereClause,
            include: [{ model: User, as: 'owner', attributes: ['displayName'] }],
            distinct: true,
            order: [['reminderDate', 'ASC']],
            limit: 50,
        });

        res.json(cards);
    } catch (error) {
        console.error('[ERROR] due-reminders error:', error);
        res.status(500).json({ errorCode: 'REMINDERS_LOAD_FAILED' });
    }
});

// AI OCR Analiz Endpoint
router.post('/analyze-ai', ocrLimiter, upload.single('image'), validateUploadedImages, ocrController.analyzeWithAI);

// Kullanıcının Kendi Kartını Getir
router.get('/personal', async (req, res) => {
    try {
        const card = await BusinessCard.findOne({
            where: {
                ownerId: req.user.id,
                isPersonal: true,
                deletedAt: null,
            },
        });
        res.json(card);
    } catch (error) {
        console.error('Personal card fetch error:', error);
        res.status(500).json({ errorCode: 'PERSONAL_CARD_LOAD_FAILED' });
    }
});

// Mükerrer Kayıt Kontrolü (önce kesin eşleşme, sonra daraltılmış fuzzy aday havuzu; yetki korumalı)
router.get('/check-duplicate', async (req, res) => {
    try {
        const { firstName, lastName, email, phone, excludeId } = req.query;
        const hasName =
            typeof firstName === 'string' && typeof lastName === 'string' && firstName.trim() && lastName.trim();
        const hasEmail = typeof email === 'string' && email.trim();
        const normPhone = typeof phone === 'string' ? normalizePhone(phone) : '';
        const hasPhone = normPhone.length >= 7;

        if (!hasName && !hasEmail && !hasPhone) {
            return res.json(null);
        }

        const baseWhere = {
            deletedAt: null,
        };

        if (excludeId && !Number.isNaN(parseInt(excludeId, 10))) {
            baseWhere.id = { [Op.ne]: parseInt(excludeId, 10) };
        }

        if (req.user && req.user.role !== 'admin') {
            baseWhere[Op.or] = [{ ownerId: req.user.id }, { visibility: 'public' }];
        }

        const filterOr = [];
        if (hasEmail) {
            filterOr.push({ email: { [Op.iLike]: escapeLikeWildcards(email.trim()) } });
        }
        if (hasPhone) {
            filterOr.push(
                sequelizeWhere(fn('regexp_replace', col('phone'), '[^0-9]', '', 'g'), {
                    [Op.like]: `%${escapeLikeWildcards(normPhone.slice(-7))}`,
                }),
            );
        }
        if (hasName) {
            const f1 = escapeLikeWildcards(normalizeText(firstName).slice(0, 1));
            const l1 = escapeLikeWildcards(normalizeText(lastName).slice(0, 1));
            const normCol = (colName) => fn('translate', fn('lower', col(colName)), 'çğıöşü', 'cgiosu');
            filterOr.push({
                [Op.or]: [
                    { firstName: { [Op.iLike]: escapeLikeWildcards(firstName.trim()) } },
                    { lastName: { [Op.iLike]: escapeLikeWildcards(lastName.trim()) } },
                    sequelizeWhere(normCol('firstName'), { [Op.like]: `${f1}%` }),
                    sequelizeWhere(normCol('lastName'), { [Op.like]: `${l1}%` }),
                ],
            });
        }

        const candidates = await BusinessCard.findAll({
            where: { [Op.and]: [baseWhere, { [Op.or]: filterOr }] },
            attributes: ['id', 'firstName', 'lastName', 'company', 'email', 'phone', 'ownerId'],
            limit: 500,
        });

        const bestMatch = findBestDuplicateMatch({ firstName, lastName, email, phone }, candidates);
        if (!bestMatch) {
            return res.json(null);
        }

        const existingCard = await BusinessCard.findOne({
            where: { [Op.and]: [baseWhere, { id: bestMatch.candidate.id }] },
            include: [
                { model: User, as: 'owner', attributes: ['id', 'displayName'] },
                { model: Tag, as: 'tags', through: { attributes: [] } },
            ],
        });

        if (!existingCard) {
            return res.json(null);
        }

        res.json({
            ...existingCard.toJSON(),
            matchReason: bestMatch.matchReason,
            matchScore: bestMatch.score,
        });
    } catch (error) {
        console.error('Duplicate check error:', error);
        res.status(500).json({ errorCode: 'DUPLICATE_CHECK_FAILED' });
    }
});

// Benzersiz Şehirleri Getir (yetki filtreli)
router.get('/cities', async (req, res) => {
    try {
        const whereClause = {
            city: { [Op.ne]: null },
            deletedAt: null,
        };
        if (req.user && req.user.role !== 'admin') {
            whereClause[Op.or] = [{ ownerId: req.user.id }, { visibility: 'public' }];
        }

        const cities = await BusinessCard.findAll({
            attributes: [[fn('DISTINCT', col('city')), 'city']],
            where: whereClause,
        });
        res.json(
            cities
                .map((c) => c.city)
                .filter(Boolean)
                .sort(),
        );
    } catch (error) {
        logger.error('Cities list error:', error);
        res.status(500).json({ errorCode: 'CITIES_LOAD_FAILED' });
    }
});

// Kart Listesi (sayfalama, arama, filtre, etiket)
router.get('/', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(Math.max(1, parseInt(req.query.limit, 10) || 50), 100);
        const offset = (page - 1) * limit;

        const { whereClause, order } = buildCardsQuery(req);

        const include = [
            { model: User, as: 'owner', attributes: ['displayName', 'email'] },
            {
                model: Tag,
                as: 'tags',
                through: { attributes: [] },
                required: Boolean(req.query.tagId || req.query.tagIds),
                where: req.query.tagId
                    ? { id: req.query.tagId }
                    : req.query.tagIds
                      ? {
                            id: {
                                [Op.in]: Array.isArray(req.query.tagIds)
                                    ? req.query.tagIds
                                    : req.query.tagIds.split(','),
                            },
                        }
                      : undefined,
            },
        ];

        const { count, rows } = await BusinessCard.findAndCountAll({
            where: whereClause,
            include,
            order,
            limit,
            offset,
            distinct: true,
        });

        res.json({
            cards: rows,
            pagination: {
                totalItems: count,
                totalPages: Math.ceil(count / limit),
                currentPage: page,
                limit,
            },
        });
    } catch (error) {
        console.error('Cards list error:', error);
        res.status(500).json({ errorCode: 'CARDS_LIST_FAILED' });
    }
});

// Export Rotaları (Excel / PDF)
router.get('/export/excel', cardsExportController.exportExcel);
router.get('/export/pdf', cardsExportController.exportPdf);

// Yeni Kart Ekle
router.post('/', uploadFields, validateUploadedImages, cardValidationRules, validate, cardsController.createCard);

// Hatırlatıcı Güncelle / Kapat (PATCH)
router.patch('/:id/reminder', cardsController.updateReminder);

// Kart Güncelle (PUT)
router.put('/:id', uploadFields, validateUploadedImages, cardValidationRules, validate, cardsController.updateCard);

// Kart Geçmişini Getir
router.get('/:id/history', cardsController.getCardHistory);

// vCard Export Rotaları (bulk önce, :id sonra)
router.get('/export/vcf', cardsExportController.exportAllVcf);
router.get('/:id/vcf', cardsExportController.exportSingleVcf);

// Kart Sil (Soft Delete)
router.delete('/:id', cardsController.softDeleteCard);

// Toplu İşlemler & Çöp Kutusu Rotaları
router.post('/bulk-delete', cardsBulkController.bulkDelete);
router.post('/bulk-visibility', cardsBulkController.bulkVisibility);
router.post('/bulk-tags', cardsBulkController.bulkTags);
router.get('/trash', cardsBulkController.getTrash);
router.post('/:id/restore', cardsBulkController.restoreCard);
router.delete('/:id/permanent', cardsBulkController.permanentDeleteCard);
router.delete('/trash/empty', cardsBulkController.emptyTrash);

// Bulk Import Rotaları
router.get('/import/template', importController.downloadTemplate);
router.post(
    '/import/bulk',
    importLimiter,
    limitConcurrentImports,
    importUpload.single('file'),
    importController.importCards,
);

// Mükerrer Kart Birleştirme (OCR verisini veya başka bir kartı hedef karta birleştirir)
router.post('/:id/merge', uploadFields, validateUploadedImages, cardsController.mergeCard);

module.exports = router;
