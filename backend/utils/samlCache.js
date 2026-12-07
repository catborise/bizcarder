const crypto = require('crypto');
const { Op } = require('sequelize');
const SamlRequest = require('../models/SamlRequest');

const REQUEST_TTL = 5 * 60 * 1000;

async function insert(key, value, ttl = REQUEST_TTL) {
    const now = new Date();
    await SamlRequest.destroy({ where: { expiresAt: { [Op.lte]: now } } });
    const [, created] = await SamlRequest.findOrCreate({
        where: { key },
        defaults: { value, expiresAt: new Date(now.getTime() + ttl) },
    });
    return created ? { value, createdAt: now.getTime() } : null;
}

const cacheProvider = {
    saveAsync: (key, value) => insert(`request:${key}`, value),
    async getAsync(key) {
        const entry = await SamlRequest.findOne({
            where: { key: `request:${key}`, expiresAt: { [Op.gt]: new Date() } },
        });
        return entry?.value || null;
    },
    async removeAsync(key) {
        if (!key) return null;
        const count = await SamlRequest.destroy({ where: { key: `request:${key}` } });
        return count ? key : null;
    },
};

// Unique insertion also rejects concurrent deliveries of the same signed assertion.
async function claimAssertion(profile) {
    const id = profile.getAssertion?.()?.Assertion?.$?.ID;
    if (typeof id !== 'string' || !id || typeof profile.issuer !== 'string') return false;
    const hash = crypto
        .createHash('sha256')
        .update(JSON.stringify([profile.issuer, id]))
        .digest('hex');
    return Boolean(await insert(`assertion:${hash}`, 'used', 10 * 60 * 1000));
}

module.exports = { cacheProvider, claimAssertion, REQUEST_TTL };
