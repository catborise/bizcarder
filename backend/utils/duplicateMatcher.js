/**
 * Normalizes Turkish and accented characters into ASCII lowercase for fuzzy matching.
 * @param {string} value
 * @returns {string}
 */
function normalizeText(value) {
    if (typeof value !== 'string') return '';
    return value
        .slice(0, 160)
        .replace(/İ/g, 'i')
        .replace(/I/g, 'i')
        .replace(/ı/g, 'i')
        .replace(/Ş/g, 's')
        .replace(/ş/g, 's')
        .replace(/Ğ/g, 'g')
        .replace(/ğ/g, 'g')
        .replace(/Ü/g, 'u')
        .replace(/ü/g, 'u')
        .replace(/Ö/g, 'o')
        .replace(/ö/g, 'o')
        .replace(/Ç/g, 'c')
        .replace(/ç/g, 'c')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Strips non-digit characters from a phone number and keeps the last 10 digits
 * so formats like +90 532 123 45 67 and 05321234567 match reliably.
 * @param {string} phone
 * @returns {string}
 */
function normalizePhone(phone) {
    if (typeof phone !== 'string') return '';
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7) return '';
    return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * Computes normalized Levenshtein similarity in [0, 1].
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function levenshteinSimilarity(a, b, minSimilarity = 0) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const lenA = a.length;
    const lenB = b.length;
    if (lenA > 80 || lenB > 80) return 0;
    const maxLen = Math.max(lenA, lenB);
    if (minSimilarity > 0 && Math.abs(lenA - lenB) / maxLen > 1 - minSimilarity) {
        return 0;
    }
    const prev = Array.from({ length: lenB + 1 }, (_, i) => i);
    const curr = new Array(lenB + 1);

    for (let i = 1; i <= lenA; i += 1) {
        curr[0] = i;
        for (let j = 1; j <= lenB; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
        }
        for (let j = 0; j <= lenB; j += 1) {
            prev[j] = curr[j];
        }
    }

    const distance = prev[lenB];
    return 1 - distance / maxLen;
}

/**
 * Scores a candidate card against incoming query fields.
 * Returns null if the candidate does not meet duplicate thresholds.
 * @param {{ firstName?: string, lastName?: string, email?: string, phone?: string }} query
 * @param {{ firstName?: string, lastName?: string, email?: string, phone?: string }} candidate
 * @returns {{ score: number, matchReason: string } | null}
 */
function scoreDuplicateCandidate(query, candidate) {
    const qEmail = typeof query.email === 'string' ? query.email.trim().toLowerCase() : '';
    const cEmail = typeof candidate.email === 'string' ? candidate.email.trim().toLowerCase() : '';
    if (qEmail && cEmail && qEmail === cEmail) {
        return { score: 100, matchReason: 'email' };
    }

    const qPhone = normalizePhone(query.phone);
    const cPhone = normalizePhone(candidate.phone);
    if (qPhone && cPhone && (qPhone === cPhone || qPhone.endsWith(cPhone) || cPhone.endsWith(qPhone))) {
        return { score: 95, matchReason: 'phone' };
    }

    const qFirst = normalizeText(query.firstName);
    const qLast = normalizeText(query.lastName);
    const cFirst = normalizeText(candidate.firstName);
    const cLast = normalizeText(candidate.lastName);

    if (!qFirst || !qLast || !cFirst || !cLast) {
        return null;
    }

    if ((qFirst === cFirst && qLast === cLast) || (qFirst === cLast && qLast === cFirst)) {
        return { score: 85, matchReason: 'name_exact' };
    }

    const firstSim = levenshteinSimilarity(qFirst, cFirst, 0.78);
    if (firstSim < 0.78) {
        return null;
    }
    const lastSim = levenshteinSimilarity(qLast, cLast, 0.82);
    if (lastSim >= 0.82) {
        const avgSim = (firstSim + lastSim) / 2;
        return { score: Math.round(70 + avgSim * 14), matchReason: 'name_fuzzy' };
    }

    return null;
}

/**
 * Finds the highest-scoring duplicate candidate from a list.
 * @param {{ firstName?: string, lastName?: string, email?: string, phone?: string }} query
 * @param {Array<object>} candidates
 * @returns {{ candidate: object, score: number, matchReason: string } | null}
 */
function findBestDuplicateMatch(query, candidates) {
    let best = null;
    for (const candidate of candidates) {
        const scored = scoreDuplicateCandidate(query, candidate);
        if (!scored) continue;
        if (!best || scored.score > best.score) {
            best = { candidate, score: scored.score, matchReason: scored.matchReason };
        }
    }
    return best;
}

module.exports = {
    normalizeText,
    normalizePhone,
    levenshteinSimilarity,
    scoreDuplicateCandidate,
    findBestDuplicateMatch,
};
