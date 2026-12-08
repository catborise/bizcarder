const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

const DAY_MS = 1000 * 60 * 60 * 24;

function dateDistanceMs(startDate, endDate) {
    return new Date(`${endDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime();
}

function dateDistanceDays(startDate, endDate) {
    return dateDistanceMs(startDate, endDate) / DAY_MS;
}

function isValidTime(value) {
    return TIME_REGEX.test(value);
}

function isReversedTimeRange(start, end) {
    return Boolean(start && end && end < start);
}

function isValidDateString(dateStr) {
    if (!DATE_REGEX.test(String(dateStr || ''))) return false;
    const d = new Date(`${dateStr}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === dateStr;
}

function addDays(dateStr, days) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

function getTodayLocalStr(now = new Date()) {
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function getTimeZoneOffsetMs(utcDate, timeZone) {
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23',
        }).formatToParts(utcDate);
        const map = {};
        for (const p of parts) {
            if (p.type !== 'literal') map[p.type] = Number(p.value);
        }
        const asUtcMs = Date.UTC(map.year, map.month - 1, map.day, map.hour, map.minute, map.second);
        return asUtcMs - utcDate.getTime();
    } catch {
        // Fallback to Europe/Istanbul (+03:00)
        return 3 * 60 * 60 * 1000;
    }
}

function localDateTimeToUtcDate(dateStr, timeStr, addMinutes = 0, timeZone = 'Europe/Istanbul') {
    const [yr, mo, dy] = String(dateStr || '2026-01-01')
        .split('-')
        .map(Number);
    const [hh, mm] = String(timeStr || '09:00')
        .split(':')
        .map(Number);
    const wallClockAsUtcMs = Date.UTC(yr, (mo || 1) - 1, dy || 1, hh || 0, mm || 0, 0) + addMinutes * 60 * 1000;
    const guessDate = new Date(wallClockAsUtcMs);
    const offset1 = getTimeZoneOffsetMs(guessDate, timeZone);
    const adjusted = new Date(wallClockAsUtcMs - offset1);
    const offset2 = getTimeZoneOffsetMs(adjusted, timeZone);
    return new Date(wallClockAsUtcMs - offset2);
}

function formatUtcDateForIcs(dateObj) {
    return dateObj
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z');
}

function timeToMin(hhmm) {
    const [h, m] = String(hhmm).split(':').map(Number);
    return h * 60 + m;
}

function minToTime(totalMinutes) {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
    const h = String(Math.floor(clamped / 60)).padStart(2, '0');
    const m = String(clamped % 60).padStart(2, '0');
    return `${h}:${m}`;
}

function getMondayOfWeek(dateStr) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    const day = d.getUTCDay(); // 0=Sun..6=Sat
    const diff = day === 0 ? -6 : 1 - day;
    d.setUTCDate(d.getUTCDate() + diff);
    return d.toISOString().slice(0, 10);
}

module.exports = {
    DATE_REGEX,
    addDays,
    dateDistanceDays,
    dateDistanceMs,
    formatUtcDateForIcs,
    getMondayOfWeek,
    getTodayLocalStr,
    isReversedTimeRange,
    isValidDateString,
    isValidTime,
    localDateTimeToUtcDate,
    minToTime,
    timeToMin,
};
