const pages = require('../agenda/services/pages');
const notes = require('../agenda/services/notes');
const entries = require('../agenda/services/entries');
const calls = require('../agenda/services/calls');
const rollover = require('../agenda/services/rollover');
const lookup = require('../agenda/services/lookup');
const pdf = require('../agenda/services/pdf');
const ics = require('../agenda/services/ics');
const decisions = require('../agenda/services/decisions');
const availability = require('../agenda/services/availability');
const calendarFeed = require('../agenda/services/calendarFeed');
const briefing = require('../agenda/services/briefing');
const { AgendaError } = require('../agenda/services/errors');
const { sendError } = require('../middleware/httpErrors');
const { logAction } = require('../utils/logger');

const agendaErrorStatus = { invalid: 400, forbidden: 403, notFound: 404, conflict: 409, failed: 500 };

function setNoStore(res) {
    res.setHeader('Cache-Control', 'no-store');
}

function agendaHandler(service, { status = 200, noStore, downloadType } = {}) {
    return async (req, res) => {
        if (noStore === 'always') setNoStore(res);
        try {
            const result = await service({
                access: req.agendaAccess,
                actor: req.actor,
                params: req.params,
                query: req.query,
                body: req.body,
                audit: (event) =>
                    logAction({
                        ownerId: req.agendaAccess?.ownerId ?? req.actor?.userId,
                        actorId: req.agendaAccess?.actorUserId ?? req.actor?.userId,
                        ...event,
                        req,
                    }),
            });
            if (noStore === 'success' || downloadType) setNoStore(res);
            if (downloadType) {
                res.setHeader('Content-Type', downloadType);
                res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
                if (Buffer.isBuffer(result.content)) res.setHeader('Content-Length', result.content.length);
                return res.send(result.content);
            }
            return res.status(status).json(result);
        } catch (error) {
            if (!(error instanceof AgendaError)) throw error;
            return sendError(res, agendaErrorStatus[error.kind], error.code, error.details);
        }
    };
}

exports.getDailyPage = agendaHandler(pages.getDailyPage);
exports.updateDailyPageNotes = agendaHandler(notes.updateDailyPageNotes);
exports.getRangePages = agendaHandler(pages.getRangePages, { noStore: 'always' });
exports.createEntry = agendaHandler(entries.createEntry, { status: 201 });
exports.updateEntry = agendaHandler(entries.updateEntry);
exports.deleteEntry = agendaHandler(entries.deleteEntry);
exports.restoreEntry = agendaHandler(entries.restoreEntry);
exports.recordCallOutcome = agendaHandler(calls.recordCallOutcome);
exports.migrateUnfinishedEntries = agendaHandler(rollover.migrateUnfinishedEntries);
exports.undoMigrateEntries = agendaHandler(rollover.undoMigrateEntries);
exports.searchAgenda = agendaHandler(lookup.searchAgenda);
exports.getYearOverview = agendaHandler(lookup.getYearOverview);
exports.getContactAgendaHistory = agendaHandler(lookup.getContactAgendaHistory);
exports.getAgendaAuditLogs = agendaHandler(lookup.getAgendaAuditLogs, { noStore: 'success' });
exports.getDecisions = agendaHandler(decisions.getDecisions, { noStore: 'success' });
exports.proposeEntry = agendaHandler(decisions.proposeEntry);
exports.decideEntry = agendaHandler(decisions.decideEntry);
exports.getFreeBusy = agendaHandler(availability.getFreeBusy, { noStore: 'success' });
exports.exportAgendaPdf = agendaHandler(pdf.exportAgendaPdf, { downloadType: 'application/pdf' });
exports.exportAgendaIcs = agendaHandler(ics.exportAgendaIcs, { downloadType: 'text/calendar; charset=utf-8' });
exports.getCalendarFeedStatus = agendaHandler(calendarFeed.getCalendarFeedStatus);
exports.generateCalendarFeed = agendaHandler(calendarFeed.generateCalendarFeed, { status: 201 });
exports.revokeCalendarFeed = agendaHandler(calendarFeed.revokeCalendarFeed);
exports.getBriefing = agendaHandler(briefing.getBriefing, { noStore: 'success' });

exports.getPublicCalendarFeed = async (req, res) => {
    try {
        const content = await calendarFeed.getPublicCalendarFeed({ params: req.params });
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        setNoStore(res);
        return res.send(content);
    } catch (error) {
        if (!(error instanceof AgendaError)) throw error;
        if (error.kind === 'notFound') return res.status(404).send('Not Found');
        return res.status(500).send('Calendar Feed Error');
    }
};
