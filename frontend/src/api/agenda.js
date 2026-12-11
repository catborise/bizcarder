import api from './axios';

const root = '/api/agenda';
const segment = (value) => encodeURIComponent(value);

function options({ ownerId, ...config } = {}) {
    return { ...config, headers: ownerId ? { 'X-Agenda-Owner-Id': String(ownerId) } : {} };
}

export const agendaApi = {
    getDay: (date, config) => api.get(`${root}/day/${segment(date)}`, options(config)),
    getYearOverview: (year, config) => api.get(`${root}/year-overview/${segment(year)}`, options(config)),
    getRange: (config) => api.get(`${root}/range`, options(config)),
    saveNotes: (date, data, config) => api.put(`${root}/day/${segment(date)}/notes`, data, options(config)),
    createEntry: (data, config) => api.post(`${root}/entries`, data, options(config)),
    updateEntry: (id, data, config) => api.patch(`${root}/entries/${segment(id)}`, data, options(config)),
    deleteEntry: (id, config) => api.delete(`${root}/entries/${segment(id)}`, options(config)),
    restoreEntry: (id, config) => api.post(`${root}/entries/${segment(id)}/restore`, {}, options(config)),
    rollover: (data, config) => api.post(`${root}/entries/migrate-unfinished`, data, options(config)),
    undoRollover: (data, config) => api.post(`${root}/entries/undo-migrate`, data, options(config)),
    recordCallOutcome: (id, data, config) =>
        api.post(`${root}/entries/${segment(id)}/call-outcome`, data, options(config)),
    search: (config) => api.get(`${root}/search`, options(config)),
    getContactHistory: (id, config) => api.get(`${root}/contact/${segment(id)}`, options(config)),
    getDecisions: (config) => api.get(`${root}/decisions`, options(config)),
    proposeEntry: (id, data, config) => api.post(`${root}/entries/${segment(id)}/propose`, data, options(config)),
    decideEntry: (id, data, config) => api.post(`${root}/entries/${segment(id)}/decision`, data, options(config)),
    getDelegations: (config) => api.get(`${root}/delegations`, options(config)),
    createDelegation: (data) => api.post(`${root}/delegations`, data),
    revokeDelegation: (id) => api.delete(`${root}/delegations/${segment(id)}`),
    getHandover: (id) => api.get(`${root}/delegations/${segment(id)}/handover`),
    getShares: () => api.get(`${root}/shares`),
    createShare: (data) => api.post(`${root}/shares`, data),
    revokeShare: (id) => api.delete(`${root}/shares/${segment(id)}`),
    getSharedAgenda: (token) => api.get(`/api/public/agenda/${segment(token)}`),
    getAuditLogs: (config) => api.get(`${root}/audit-logs`, options(config)),
    getBriefing: (config) => api.get(`${root}/briefing`, options(config)),
    getFreeBusy: (config) => api.get(`${root}/free-busy`, options(config)),
    getCalendarFeed: () => api.get(`${root}/calendar-feed`),
    generateCalendarFeed: (config) => api.post(`${root}/calendar-feed`, {}, options(config)),
    revokeCalendarFeed: (config) => api.delete(`${root}/calendar-feed`, options(config)),
    exportIcs: (config) => api.get(`${root}/export/ics`, { ...options(config), responseType: 'blob' }),
    exportPdf: (config) => api.get(`${root}/export/pdf`, { ...options(config), responseType: 'blob' }),
};
