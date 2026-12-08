function getRequestActor(req) {
    if (!req.user?.id || !req.isAuthenticated()) return null;
    return { userId: Number(req.user.id), role: req.user.role };
}

function setRequestActor(req, _res, next) {
    req.actor = getRequestActor(req);
    next();
}

module.exports = { getRequestActor, setRequestActor };
