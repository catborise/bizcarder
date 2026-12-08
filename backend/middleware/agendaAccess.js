const { evaluateAgendaAccess } = require('../policies/agendaAccess');
const { HttpError } = require('./httpErrors');

const denialStatus = {
    AUTH_REQUIRED: 401,
    INVALID_AGENDA_OWNER: 400,
    AGENDA_OWNER_ONLY: 403,
    AGENDA_ACCESS_DENIED: 403,
    AGENDA_WRITE_DENIED: 403,
};

function resolveAgendaAccess(requiredPermission = 'read', { requireOwner = false } = {}) {
    return async (req, _res, next) => {
        const requestedOwnerId =
            req.headers['x-agenda-owner-id'] || req.query?.ownerId || req.body?.ownerId || req.actor?.userId;
        try {
            const { access, denied } = await evaluateAgendaAccess(
                req.actor,
                requestedOwnerId,
                requiredPermission,
                requireOwner,
            );
            if (denied) return next(new HttpError(denialStatus[denied], denied));
            req.agendaAccess = access;
            return next();
        } catch (error) {
            console.error('[AGENDA ACCESS ERROR]', error);
            return next(new HttpError(500, 'AGENDA_ACCESS_CHECK_FAILED'));
        }
    };
}

module.exports = { resolveAgendaAccess };
