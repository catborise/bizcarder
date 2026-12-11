export function getTodayLocal() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export function shiftAgendaDate(dateStr, days, fallback = '') {
    const date = new Date(`${dateStr}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return fallback;
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

export function getNextBusinessDay(dateStr) {
    const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
    return shiftAgendaDate(dateStr, day === 5 ? 3 : day === 6 ? 2 : 1);
}
