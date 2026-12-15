import { useEffect } from 'react';
import { saveDraft } from '../utils/cardDraftStore';

export function useCardDraft(formData, activeCard, accountId) {
    useEffect(() => {
        if (!activeCard) saveDraft(accountId, formData);
    }, [formData, activeCard, accountId]);
}
