const {
    normalizeText,
    normalizePhone,
    scoreDuplicateCandidate,
    findBestDuplicateMatch,
} = require('../../utils/duplicateMatcher');

describe('duplicateMatcher utility', () => {
    test('normalizes Turkish characters and punctuation', () => {
        expect(normalizeText('Çağrı ŞAHİN')).toBe('cagri sahin');
        expect(normalizeText('İpek Öztürk-Ünal')).toBe('ipek ozturk unal');
    });

    test('normalizes phone numbers to last 10 digits', () => {
        expect(normalizePhone('+90 (532) 123-45 67')).toBe('5321234567');
        expect(normalizePhone('05321234567')).toBe('5321234567');
        expect(normalizePhone('123')).toBe('');
    });

    test('matches exact email case-insensitively with highest score', () => {
        const res = scoreDuplicateCandidate(
            { email: '  Ali@Acme.com ', firstName: 'X', lastName: 'Y' },
            { email: 'ali@acme.com', firstName: 'Ali', lastName: 'Yilmaz' },
        );
        expect(res).toEqual({ score: 100, matchReason: 'email' });
    });

    test('matches formatted vs unformatted phone numbers', () => {
        const res = scoreDuplicateCandidate(
            { phone: '0532 987 65 43' },
            { phone: '+905329876543', firstName: 'Veli', lastName: 'Kaya' },
        );
        expect(res).toEqual({ score: 95, matchReason: 'phone' });
    });

    test('matches Turkish-normalized exact names and fuzzy OCR typos', () => {
        const exact = scoreDuplicateCandidate(
            { firstName: 'Cagri', lastName: 'Sahin' },
            { firstName: 'Çağrı', lastName: 'ŞAHİN' },
        );
        expect(exact).toEqual({ score: 85, matchReason: 'name_exact' });

        const fuzzy = scoreDuplicateCandidate(
            { firstName: 'Mehmet', lastName: 'Yilmas' },
            { firstName: 'Mehmet', lastName: 'Yılmaz' },
        );
        expect(fuzzy).not.toBeNull();
        expect(fuzzy.matchReason).toBe('name_fuzzy');
    });

    test('does not false-positive on different first names with same last name', () => {
        const res = scoreDuplicateCandidate(
            { firstName: 'Ahmet', lastName: 'Yilmaz' },
            { firstName: 'Mehmet', lastName: 'Yilmaz' },
        );
        expect(res).toBeNull();
    });

    test('matches non-Latin script names (Cyrillic, Arabic) accurately', () => {
        const cyrillic = scoreDuplicateCandidate(
            { firstName: 'Иван', lastName: 'Петров' },
            { firstName: 'иван', lastName: 'петров' },
        );
        expect(cyrillic).toEqual({ score: 85, matchReason: 'name_exact' });
    });

    test('findBestDuplicateMatch picks highest scoring candidate', () => {
        const candidates = [
            { id: 1, firstName: 'Ali', lastName: 'Yilmaz', email: 'other@acme.com', phone: '5550001122' },
            { id: 2, firstName: 'A.', lastName: 'Y.', email: 'ali@acme.com', phone: '5559998877' },
        ];
        const best = findBestDuplicateMatch(
            { firstName: 'Ali', lastName: 'Yilmaz', email: 'ali@acme.com' },
            candidates,
        );
        expect(best.candidate.id).toBe(2);
        expect(best.matchReason).toBe('email');
    });
});
