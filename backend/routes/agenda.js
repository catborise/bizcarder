const express = require('express');
const router = express.Router();
const { resolveAgendaAccess } = require('../middleware/agendaAccess');
const agendaController = require('../controllers/agendaController');
const delegationController = require('../controllers/delegationController');
const agendaShareController = require('../controllers/agendaShareController');

// Daily page, range, PDF & ICS calendar export
router.get('/day/:date', resolveAgendaAccess('read'), agendaController.getDailyPage);
router.put('/day/:date/notes', resolveAgendaAccess('write'), agendaController.updateDailyPageNotes);
router.get('/range', resolveAgendaAccess('read'), agendaController.getRangePages);
router.get('/export/pdf', resolveAgendaAccess('read'), agendaController.exportAgendaPdf);
router.get('/export/ics', resolveAgendaAccess('read'), agendaController.exportAgendaIcs);
router.get('/free-busy', resolveAgendaAccess('read'), agendaController.getFreeBusy);
router.get('/briefing', resolveAgendaAccess('read'), agendaController.getBriefing);
router.get(
    '/calendar-feed',
    resolveAgendaAccess('read', { requireOwner: true }),
    agendaController.getCalendarFeedStatus,
);
router.post(
    '/calendar-feed',
    resolveAgendaAccess('write', { requireOwner: true }),
    agendaController.generateCalendarFeed,
);
router.delete(
    '/calendar-feed',
    resolveAgendaAccess('write', { requireOwner: true }),
    agendaController.revokeCalendarFeed,
);

// Entries CRUD & roll-over migration
router.get('/decisions', resolveAgendaAccess('read'), agendaController.getDecisions);
router.post('/entries', resolveAgendaAccess('write'), agendaController.createEntry);
router.post('/entries/migrate-unfinished', resolveAgendaAccess('write'), agendaController.migrateUnfinishedEntries);
router.post('/entries/undo-migrate', resolveAgendaAccess('write'), agendaController.undoMigrateEntries);
router.post('/entries/:id/propose', resolveAgendaAccess('write'), agendaController.proposeEntry);
router.post(
    '/entries/:id/decision',
    resolveAgendaAccess('write', { requireOwner: true }),
    agendaController.decideEntry,
);
router.post('/entries/:id/restore', resolveAgendaAccess('write'), agendaController.restoreEntry);
router.post('/entries/:id/call-outcome', resolveAgendaAccess('write'), agendaController.recordCallOutcome);
router.patch('/entries/:id', resolveAgendaAccess('write'), agendaController.updateEntry);
router.delete('/entries/:id', resolveAgendaAccess('write'), agendaController.deleteEntry);

// Search, yearly index & contact agenda history
router.get('/search', resolveAgendaAccess('read'), agendaController.searchAgenda);
router.get('/year-overview/:year', resolveAgendaAccess('read'), agendaController.getYearOverview);
router.get('/contact/:cardId', resolveAgendaAccess('read'), agendaController.getContactAgendaHistory);

// Substitute Secretary Delegations (Vekâlet / Görevlendirme)
router.get('/delegations', delegationController.listDelegations);
router.get('/delegations/:id/handover', delegationController.getDelegationHandover);
router.post('/delegations', delegationController.createDelegation);
router.delete('/delegations/:id', delegationController.revokeDelegation);

// Selective Page Shares & Owner-Only Agenda Audit Log
router.get('/shares', resolveAgendaAccess('read', { requireOwner: true }), agendaShareController.listShares);
router.post('/shares', resolveAgendaAccess('write', { requireOwner: true }), agendaShareController.createShare);
router.delete('/shares/:id', resolveAgendaAccess('write', { requireOwner: true }), agendaShareController.revokeShare);
router.get('/audit-logs', resolveAgendaAccess('read', { requireOwner: true }), agendaController.getAgendaAuditLogs);

module.exports = router;
