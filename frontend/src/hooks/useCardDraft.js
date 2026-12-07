import { useEffect } from 'react';

const draftKey = (userId) => (userId ? `bizcard_draft:${userId}` : null);

export function loadDraft(userId) {
    try {
        // Never assign a legacy, unscoped draft to a newly authenticated user.
        const key = draftKey(userId);
        return key ? JSON.parse(localStorage.getItem(key) || 'null') : null;
    } catch {
        return null;
    }
}

export function clearDraft(userId) {
    const key = draftKey(userId);
    if (key) localStorage.removeItem(key);
}

export function useCardDraft(formData, activeCard, userId) {
    useEffect(() => {
        const key = draftKey(userId);
        if (!activeCard && key) localStorage.setItem(key, JSON.stringify(formData));
    }, [formData, activeCard, userId]);
}
