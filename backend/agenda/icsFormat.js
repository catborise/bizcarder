const { agendaTimeZone } = require('../config/environment');
const { addDays, formatUtcDateForIcs, localDateTimeToUtcDate } = require('./dateTime');

function escapeIcsText(val) {
    return (
        String(val || '')
            .replace(/\\/g, '\\\\')
            .replace(/;/g, '\\;')
            .replace(/,/g, '\\,')
            .replace(/\r\n|\r|\n/g, '\\n')
            // eslint-disable-next-line no-control-regex
            .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    );
}

function foldIcsLine(line) {
    const str = String(line || '');
    if (Buffer.byteLength(str, 'utf8') <= 75) return str;
    const chunks = [];
    let current = '';
    let currentBytes = 0;
    let maxBytes = 75;
    for (const ch of str) {
        const chBytes = Buffer.byteLength(ch, 'utf8');
        if (currentBytes + chBytes > maxBytes) {
            chunks.push(current);
            current = ` ${ch}`;
            currentBytes = 1 + chBytes;
            maxBytes = 75;
        } else {
            current += ch;
            currentBytes += chBytes;
        }
    }
    if (current) chunks.push(current);
    return chunks.join('\r\n');
}

function buildIcsCalendar(
    entries,
    { maskPrivateAsBusy = false, calendarName = 'Bizcarder Ajanda', includeRefreshHeader = false } = {},
) {
    const timeZone = agendaTimeZone();
    const dtStamp = formatUtcDateForIcs(new Date());

    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Bizcarder CRM//Executive Assistant Agenda//TR',
        'CALSCALE:GREGORIAN',
        `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    ];

    if (includeRefreshHeader) {
        lines.push('REFRESH-INTERVAL;VALUE=DURATION:PT15M');
        lines.push('X-PUBLISHED-TTL:PT15M');
    }

    for (const entry of entries) {
        const ymd = String(entry.date).replace(/-/g, '');
        const maskThis = maskPrivateAsBusy && Boolean(entry.isPrivate);

        lines.push('BEGIN:VEVENT');
        lines.push(`UID:bizcarder-agenda-entry-${entry.id}@bizcarder.local`);
        lines.push(`DTSTAMP:${dtStamp}`);

        if (entry.timeSlot) {
            const startUtc = localDateTimeToUtcDate(entry.date, entry.timeSlot, 0, timeZone);
            let endUtc;
            if (entry.endTime && entry.endTime > entry.timeSlot) {
                endUtc = localDateTimeToUtcDate(entry.date, entry.endTime, 0, timeZone);
            } else {
                endUtc = localDateTimeToUtcDate(entry.date, entry.timeSlot, 30, timeZone);
            }
            if (endUtc.getTime() <= startUtc.getTime()) {
                endUtc = new Date(startUtc.getTime() + 30 * 60 * 1000);
            }
            lines.push(`DTSTART:${formatUtcDateForIcs(startUtc)}`);
            lines.push(`DTEND:${formatUtcDateForIcs(endUtc)}`);
        } else {
            const nextDayYmd = addDays(entry.date, 1).replace(/-/g, '');
            lines.push(`DTSTART;VALUE=DATE:${ymd}`);
            lines.push(`DTEND;VALUE=DATE:${nextDayYmd}`);
        }

        if (maskThis) {
            lines.push('SUMMARY:Meşgul (Özel)');
            lines.push('CLASS:PRIVATE');
            lines.push('TRANSP:OPAQUE');
        } else {
            const contactsStr = (entry.contactLinks || [])
                .filter((l) => !l.isRestrictedContact)
                .map((l) => `@${l.displayNameSnapshot}`)
                .join(', ');
            const tagsStr = (entry.tags || []).map((tItem) => `#${tItem.name}`).join(' ');
            const summaryText = contactsStr ? `${entry.content} (${contactsStr})` : entry.content;
            const descParts = [entry.content, contactsStr, tagsStr].filter(Boolean);

            lines.push(`SUMMARY:${escapeIcsText(summaryText)}`);
            lines.push(`DESCRIPTION:${escapeIcsText(descParts.join(' — '))}`);
        }

        const icsStatus =
            entry.status === 'cancelled' || entry.approvalStatus === 'rejected'
                ? 'CANCELLED'
                : entry.approvalStatus === 'pending_approval'
                  ? 'TENTATIVE'
                  : 'CONFIRMED';
        lines.push(`STATUS:${icsStatus}`);
        lines.push('END:VEVENT');
    }

    lines.push('END:VCALENDAR');
    const foldedLines = lines.map(foldIcsLine);
    return `${foldedLines.join('\r\n')}\r\n`;
}

module.exports = { buildIcsCalendar };
