const crypto = require('crypto');

// Changes to credentials invalidate every previously issued session, including SSO sessions.
function securityStamp(user) {
    return crypto
        .createHash('sha256')
        .update(
            JSON.stringify([
                user.password || '',
                user.twoFactorEnabled,
                user.twoFactorEnabled ? user.twoFactorSecret || '' : '',
            ]),
        )
        .digest('hex');
}

async function establishSession(req, user) {
    await new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
    await new Promise((resolve, reject) => req.logIn(user, (err) => (err ? reject(err) : resolve())));
    await new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
}

module.exports = { securityStamp, establishSession };
