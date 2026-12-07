const express = require('express');
const path = require('path');
const { Op } = require('sequelize');
const { BusinessCard } = require('../models');

const router = express.Router();
const ROOT = path.resolve(__dirname, '../uploads');
const FILENAME = /^[a-z0-9][a-z0-9_-]{0,127}\.(jpe?g|png|gif|webp)$/i;

router.get('/:filename', async (req, res, next) => {
    try {
        res.setHeader('Cache-Control', 'private, no-store');
        if (!FILENAME.test(req.params.filename)) return res.sendStatus(404);
        const url = `/uploads/${req.params.filename}`;
        const access = [{ visibility: 'public' }];
        if (req.isAuthenticated()) access.push({ ownerId: req.user.id });
        const card = await BusinessCard.findOne({
            attributes: ['id'],
            where: {
                deletedAt: null,
                [Op.and]: [
                    { [Op.or]: [{ frontImageUrl: url }, { backImageUrl: url }, { logoUrl: url }] },
                    ...(req.user?.role === 'admin' ? [] : [{ [Op.or]: access }]),
                ],
            },
        });
        if (!card) return res.sendStatus(404);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        return res.sendFile(path.join(ROOT, req.params.filename), (err) => {
            if (err && !res.headersSent) next(err);
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
