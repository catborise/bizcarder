class CardError extends Error {
    constructor(status, code) {
        super(code);
        this.status = status;
        this.code = code;
    }
}

function parseTagIds(tags, { requireArray = false } = {}) {
    if (requireArray ? tags === undefined || tags === null || tags === '' : !tags) return null;
    try {
        const parsed = Array.isArray(tags) ? tags : JSON.parse(tags);
        if (requireArray && !Array.isArray(parsed)) throw new TypeError('Expected an array of tag IDs');
        return parsed;
    } catch {
        throw new CardError(400, 'INVALID_PARAMS');
    }
}

function uploadedImage(images, field) {
    const file = images?.[field]?.[0];
    return file ? `/uploads/${file.filename}` : null;
}

function canManageCard(card, user) {
    return card.ownerId === user.id || user.role === 'admin';
}

module.exports = { CardError, parseTagIds, uploadedImage, canManageCard };
