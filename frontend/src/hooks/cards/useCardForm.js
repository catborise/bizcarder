import { useEffect, useState } from 'react';
import api from '../../api/axios';
import { resolveApiError } from '../../utils/apiError';
import { queueForSync } from '../../utils/offlineStore';
import { loadDraft, clearDraft, useCardDraft } from '../useCardDraft';

export function useCardForm({ activeCard, userId, isPersonal, onCardAdded, media, t, showNotification }) {
    const { frontBlob, backBlob, logoBlob } = media;
    const [mergingDuplicate, setMergingDuplicate] = useState(false);

    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        company: '',
        title: '',
        email: '',
        phone: '',
        address: '',
        city: '',
        country: '',
        website: '',
        ocrText: '',
        notes: '',
        visibility: 'private',
        reminderDate: '',
        tags: [],
        newTagName: '',
        showNewTagInput: false,
        leadStatus: 'Cold',
        priority: 1,
        source: '',
    });

    const [availableTags, setAvailableTags] = useState([]);
    const [tagsLoading, setTagsLoading] = useState(true);
    const [currentStep, setCurrentStep] = useState(1);
    const [showMoreFields, setShowMoreFields] = useState(false);

    const [duplicateCard, setDuplicateCard] = useState(null);
    const [showDuplicateAlert, setShowDuplicateAlert] = useState(false);
    const [ignoreDuplicate, setIgnoreDuplicate] = useState(false);

    useEffect(() => {
        if (activeCard) {
            setFormData({
                firstName: activeCard.firstName || '',
                lastName: activeCard.lastName || '',
                company: activeCard.company || '',
                title: activeCard.title || '',
                email: activeCard.email || '',
                phone: activeCard.phone || '',
                address: activeCard.address || '',
                city: activeCard.city || '',
                country: activeCard.country || '',
                website: activeCard.website || '',
                ocrText: activeCard.ocrText || '',
                notes: activeCard?.notes || '',
                visibility: activeCard.visibility || 'private',
                reminderDate: activeCard.reminderDate ? activeCard.reminderDate.split('T')[0] : '',
                tags: activeCard.tags ? activeCard.tags.map((tag) => tag.id) : [],
                leadStatus: activeCard.leadStatus || 'Cold',
                priority: activeCard.priority || 1,
                source: activeCard.source || '',
            });
        } else {
            const draftData = loadDraft(userId);
            if (draftData) {
                setFormData((prev) => ({ ...prev, ...draftData }));
            }
        }
    }, [activeCard, userId]);

    useCardDraft(formData, activeCard, userId);

    useEffect(() => {
        let active = true;
        setTagsLoading(true);
        async function fetchTags() {
            try {
                const res = await api.get('/api/tags');
                if (active) setAvailableTags(res.data || []);
            } catch (err) {
                if (active) console.error('Error fetching tags:', err);
            } finally {
                if (active) setTagsLoading(false);
            }
        }
        fetchTags();
        return () => {
            active = false;
        };
    }, [activeCard, userId]);

    useEffect(() => {
        if (activeCard) setShowMoreFields(true);
    }, [activeCard, userId]);

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setFormData((prev) => ({ ...prev, [name]: value }));
    };

    const validateStep1 = () => {
        if (!formData.firstName.trim() || !formData.lastName.trim()) {
            showNotification(t('addCard.validation.nameRequired'), 'error');
            return false;
        }
        if (!formData.email.trim() && !formData.phone.trim()) {
            showNotification(t('addCard.validation.contactRequired'), 'error');
            return false;
        }
        return true;
    };

    const handleNextStep = (e) => {
        if (e) e.preventDefault();
        if (currentStep === 1) {
            if (validateStep1()) {
                setCurrentStep(2);
            }
        } else if (currentStep === 2) {
            setCurrentStep(3);
        }
    };

    const handlePrevStep = (e) => {
        if (e) e.preventDefault();
        setCurrentStep((prev) => Math.max(prev - 1, 1));
    };

    const handleQuickSave = async (e) => {
        if (e) e.preventDefault();
        if (validateStep1()) {
            await handleSubmit(e, false, true);
        }
    };

    const handleSubmit = async (e, forceAdd = false, isQuickSave = false) => {
        if (e) e.preventDefault();

        if (currentStep === 1 && !isQuickSave) {
            handleNextStep(e);
            return;
        }

        if (!formData.firstName.trim() || !formData.lastName.trim()) {
            showNotification(t('addCard.validation.fillNameFields'), 'error');
            return;
        }

        if (!activeCard && !forceAdd && !ignoreDuplicate) {
            try {
                const dupCheck = await api.get('/api/cards/check-duplicate', {
                    params: {
                        firstName: formData.firstName,
                        lastName: formData.lastName,
                        email: formData.email,
                        phone: formData.phone,
                    },
                });

                if (dupCheck.data) {
                    setDuplicateCard(dupCheck.data);
                    setShowDuplicateAlert(true);
                    return;
                }
            } catch (err) {
                console.error('Duplicate check failed:', err);
            }
        }

        const data = new FormData();
        const uiOnlyKeys = new Set(['newTagName', 'showNewTagInput']);
        Object.keys(formData).forEach((key) => {
            if (uiOnlyKeys.has(key)) return;
            if (key === 'tags') {
                data.append(key, JSON.stringify(formData[key]));
            } else {
                data.append(key, formData[key]);
            }
        });

        if (frontBlob) data.append('frontImage', frontBlob, 'front.jpg');
        if (backBlob) data.append('backImage', backBlob, 'back.jpg');
        if (logoBlob) data.append('logoImage', logoBlob, 'logo.jpg');

        if (isPersonal) {
            data.append('isPersonal', 'true');
            data.set('visibility', 'public');
        }

        try {
            if (!navigator.onLine) {
                const offlineData = {
                    ...formData,
                    frontBlob,
                    backBlob,
                    logoBlob,
                    isPersonal,
                    tags: formData.tags,
                    reminderDate: formData.reminderDate,
                };
                await queueForSync('CREATE_CARD', offlineData, userId);
                showNotification(t('addCard.notify.offlineQueued'), 'info');
                if (onCardAdded) onCardAdded();
                return;
            }

            let savedCard = null;
            if (activeCard) {
                await api.put(`/api/cards/${activeCard.id}`, data, {
                    headers: { 'Content-Type': 'multipart/form-data' },
                });
                showNotification(t('addCard.notify.updated'), 'success');
            } else {
                const res = await api.post('/api/cards', data, {
                    headers: { 'Content-Type': 'multipart/form-data' },
                });
                savedCard = res?.data || null;
                showNotification(t('addCard.notify.created'), 'success');
            }

            clearDraft(userId);
            if (onCardAdded) onCardAdded(null, !isPersonal ? savedCard : null);
        } catch (error) {
            console.error('Kaydetme hatası:', error);
            showNotification(
                t('addCard.notify.saveFailed', { error: resolveApiError(error, '') || error.message }),
                'error',
            );
        }
    };

    const handleMergeDuplicate = async (mergedFields) => {
        if (!duplicateCard?.id || mergingDuplicate) return;
        setMergingDuplicate(true);
        try {
            const data = new FormData();
            Object.entries(mergedFields || {}).forEach(([key, val]) => {
                data.append(key, val ?? '');
            });
            if (Array.isArray(formData.tags) && formData.tags.length > 0) {
                data.append('tags', JSON.stringify(formData.tags));
            }
            if (formData.ocrText) data.append('ocrText', formData.ocrText);
            if (formData.reminderDate) data.append('reminderDate', formData.reminderDate);
            if (frontBlob) data.append('frontImage', frontBlob, 'front.jpg');
            if (backBlob) data.append('backImage', backBlob, 'back.jpg');
            if (logoBlob) data.append('logoImage', logoBlob, 'logo.jpg');

            const res = await api.post(`/api/cards/${duplicateCard.id}/merge`, data, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            showNotification(t('addCard.notify.merged', 'Kartvizitler başarıyla birleştirildi.'), 'success');
            clearDraft(userId);
            setShowDuplicateAlert(false);
            if (onCardAdded) onCardAdded(null, !isPersonal ? res?.data || duplicateCard : null);
        } catch (error) {
            console.error('Birleştirme hatası:', error);
            showNotification(
                t('addCard.notify.saveFailed', { error: resolveApiError(error, '') || error.message }),
                'error',
            );
        } finally {
            setMergingDuplicate(false);
        }
    };

    const handleUpdateExisting = () => {
        onCardAdded?.(duplicateCard);
        setShowDuplicateAlert(false);
        showNotification(t('addCard.notify.editMode'), 'info');
    };

    const handleCreateAnyway = () => {
        setIgnoreDuplicate(true);
        setShowDuplicateAlert(false);
        return handleSubmit(null, true, currentStep === 1);
    };

    const handleApplyOcr = (fields) => {
        setFormData((prev) => ({ ...prev, ...fields }));
        showNotification(t('addCard.notify.ocrApplied'), 'success');
    };

    return {
        formData,
        setFormData,
        availableTags,
        setAvailableTags,
        tagsLoading,
        currentStep,
        showMoreFields,
        setShowMoreFields,
        duplicateCard,
        showDuplicateAlert,
        setShowDuplicateAlert,
        mergingDuplicate,
        handleInputChange,
        handleNextStep,
        handlePrevStep,
        handleQuickSave,
        handleSubmit,
        handleMergeDuplicate,
        handleUpdateExisting,
        handleCreateAnyway,
        handleApplyOcr,
    };
}
