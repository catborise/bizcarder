const { Op } = require('sequelize');
const { AgendaDelegation, User } = require('../models');

async function evaluateAgendaAccess(actor, requestedOwnerId, requiredPermission, requireOwner) {
    if (!actor) return { denied: 'AUTH_REQUIRED' };

    const ownerId = Number(requestedOwnerId);
    if (!Number.isInteger(ownerId) || ownerId <= 0) return { denied: 'INVALID_AGENDA_OWNER' };
    const ownerContext = { ownerId, actorUserId: actor.userId };

    if (ownerId === actor.userId) {
        return { access: { ...ownerContext, isOwner: true, isDelegate: false, permission: 'owner', delegation: null } };
    }

    if (requireOwner) return { denied: 'AGENDA_OWNER_ONLY' };

    const now = new Date();
    const [principal, delegation] = await Promise.all([
        User.findOne({ where: { id: ownerId, isApproved: true }, attributes: ['id'] }),
        AgendaDelegation.findOne({
            where: {
                principalUserId: ownerId,
                delegateUserId: actor.userId,
                isActive: true,
                startsAt: { [Op.lte]: now },
                endsAt: { [Op.gte]: now },
            },
            order: [['createdAt', 'DESC']],
        }),
    ]);

    if (!principal || !delegation) return { denied: 'AGENDA_ACCESS_DENIED' };
    if (requiredPermission === 'write' && delegation.permission !== 'write') return { denied: 'AGENDA_WRITE_DENIED' };

    return {
        access: {
            ...ownerContext,
            isOwner: false,
            isDelegate: true,
            permission: delegation.permission,
            delegation,
        },
    };
}

module.exports = { evaluateAgendaAccess };
