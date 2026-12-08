const { DATE_REGEX, addDays, isValidDateString } = require('./dateTime');

/**
 * Parses secretary-friendly single-line input:
 * e.g. "14:30 @Ahmet Yılmaz bütçe görüşmesi #finans !yarın 10:00"
 */
function parseInlineSyntax(rawText, baseDate) {
    let text = String(rawText || '').trim();
    let timeSlot = null;
    let entryType = null;
    let reminderAt = null;
    const inlineTagNames = [];

    // 1. Leading time: "14:30 " or "9.15 "
    const timeMatch = text.match(/^([01]?\d|2[0-3])[:.]([0-5]\d)\s+([\s\S]+)$/);
    if (timeMatch) {
        const hh = timeMatch[1].padStart(2, '0');
        const mm = timeMatch[2];
        timeSlot = `${hh}:${mm}`;
        text = timeMatch[3].trim();
        entryType = 'schedule';
    }

    // 2. Leading type symbol: "[] ", "[ ] ", "☎ "
    if (text.startsWith('[] ') || text.startsWith('[ ] ')) {
        entryType = 'task';
        text = text.replace(/^\[\s?\]\s+/, '').trim();
    } else if (text.startsWith('☎ ') || text.toLowerCase().startsWith('[arama] ')) {
        entryType = 'call';
        text = text.replace(/^(☎|\[arama\])\s+/i, '').trim();
    }

    // 3. Inline #etiket tokens
    const tagRegex = /(?:^|\s)#([\p{L}\p{N}_-]{2,32})/gu;
    let match;
    while ((match = tagRegex.exec(text)) !== null) {
        inlineTagNames.push(match[1]);
    }

    // 4. Inline !hatırlatıcı: "!yarın", "!yarın 10:00", "!bugün 16:00", "!2026-11-30 09:00"
    const remMatch = text.match(
        /(?:^|\s)!(yarın|yarin|tomorrow|bugün|bugun|today|\d{4}-\d{2}-\d{2})(?:\s+([01]?\d|2[0-3])[:.]([0-5]\d))?(?=\s|$)/i,
    );
    if (remMatch) {
        const keyword = remMatch[1].toLowerCase();
        const hh = remMatch[2] ? remMatch[2].padStart(2, '0') : '09';
        const mm = remMatch[3] || '00';
        const refDate = isValidDateString(baseDate) ? baseDate : new Date().toISOString().slice(0, 10);
        let targetDate = refDate;
        if (keyword === 'yarın' || keyword === 'yarin' || keyword === 'tomorrow') {
            targetDate = addDays(refDate, 1);
        } else if (DATE_REGEX.test(keyword)) {
            targetDate = keyword;
        }
        reminderAt = new Date(`${targetDate}T${hh}:${mm}:00`);
    }

    return {
        cleanContent: text || String(rawText || '').trim(),
        timeSlot,
        entryType,
        reminderAt,
        inlineTagNames,
    };
}

module.exports = { parseInlineSyntax };
