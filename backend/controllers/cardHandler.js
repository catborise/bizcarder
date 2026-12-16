const { CardError } = require('../cards/services/shared');
const { queueUploadRemoval, processQueuedEffects } = require('../utils/sideEffectQueue');
const { logAction, logDatabaseError } = require('../utils/logger');

async function cleanFailedUploads(files) {
    const paths = Object.values(files || {})
        .flat()
        .filter((file) => file?.filename)
        .map((file) => `/uploads/${file.filename}`);
    try {
        const jobs = await queueUploadRemoval(paths);
        await processQueuedEffects(jobs);
    } catch (error) {
        logDatabaseError('CARD_UPLOAD_CLEANUP_FAILED', error);
    }
}

function cardHandler(operation, { failureCode, status = 200, cleanupUploads = false, failureAudit } = {}) {
    return async (req, res) => {
        const audit = (entry) => logAction({ ...entry, req });
        let result;
        try {
            result = await operation({
                id: req.params.id,
                body: req.body || {},
                user: req.user,
                images: req.files,
                audit,
            });
        } catch (error) {
            if (cleanupUploads) await cleanFailedUploads(req.files);
            if (error instanceof CardError) return res.status(error.status).json({ errorCode: error.code });
            logDatabaseError(failureCode, error);
            if (failureAudit) await audit(failureAudit);
            return res.status(500).json({ errorCode: failureCode });
        }
        return res.status(status).json(result);
    };
}

module.exports = { cardHandler };
