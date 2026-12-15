import { describe, it, expect, beforeEach } from 'vitest';
import { loadDraft, clearDraft } from '../../utils/cardDraftStore';

describe('useCardDraft', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('loadDraft returns null when no draft exists', () => {
        expect(loadDraft(1)).toBeNull();
    });

    it('loadDraft returns parsed draft when exists', () => {
        const data = { firstName: 'John', email: 'john@test.com' };
        localStorage.setItem('bizcard_draft:1', JSON.stringify(data));
        expect(loadDraft(1)).toEqual(data);
    });

    it('clearDraft removes draft from localStorage', () => {
        localStorage.setItem('bizcard_draft:1', JSON.stringify({ test: true }));
        clearDraft(1);
        expect(localStorage.getItem('bizcard_draft:1')).toBeNull();
    });

    it('loadDraft returns null for malformed JSON', () => {
        localStorage.setItem('bizcard_draft:1', '{broken');
        expect(loadDraft(1)).toBeNull();
    });

    it('never loads another account draft or assigns an unscoped legacy draft', () => {
        localStorage.setItem('bizcard_draft', JSON.stringify({ firstName: 'Unknown owner' }));
        localStorage.setItem('bizcard_draft:1', JSON.stringify({ firstName: 'Alice' }));
        expect(loadDraft(2)).toBeNull();
        expect(loadDraft()).toBeNull();
        expect(localStorage.getItem('bizcard_draft')).not.toBeNull();
        expect(loadDraft(1)).toEqual({ firstName: 'Alice' });
    });
});
