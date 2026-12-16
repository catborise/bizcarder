const { createHash, randomBytes } = require('node:crypto');
const { Op, QueryTypes, fn, literal } = require('sequelize');
const { AgendaRolloverUndo, sequelize } = require('../models');

function tokenHash(token) {
    return createHash('sha256').update(token).digest('hex');
}

async function saveUndoBatch({ ownerId, actorUserId, payload }, transaction) {
    const token = randomBytes(24).toString('hex');
    await AgendaRolloverUndo.create(
        {
            tokenHash: tokenHash(token),
            ownerId,
            actorUserId,
            payload,
            expiresAt: literal("clock_timestamp() + interval '30 seconds'"),
        },
        { transaction },
    );
    return token;
}

async function claimUndoBatch(token, transaction) {
    if (typeof token !== 'string' || !/^[a-f0-9]{48}$/.test(token)) return null;

    // A failed authorization or undo rolls back the deletion along with the entry updates.
    const [batch] = await sequelize.query(
        `DELETE FROM "AgendaRolloverUndos"
         WHERE "tokenHash" = $tokenHash AND "expiresAt" > clock_timestamp()
         RETURNING "ownerId", "actorUserId", "payload", "expiresAt" > clock_timestamp() AS valid`,
        { bind: { tokenHash: tokenHash(token) }, type: QueryTypes.SELECT, transaction },
    );

    return batch?.valid ? batch : null;
}

async function deleteExpiredUndoBatches(transaction) {
    return AgendaRolloverUndo.destroy({
        where: { expiresAt: { [Op.lte]: fn('statement_timestamp') } },
        transaction,
    });
}

module.exports = { saveUndoBatch, claimUndoBatch, deleteExpiredUndoBatches };
