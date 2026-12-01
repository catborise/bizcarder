import { useEffect, useMemo, useState } from 'react';
import { Trans } from 'react-i18next';
import Modal from '../shared/Modal';

const MERGEABLE_FIELDS = [
    { key: 'firstName', labelKey: 'addCard.label.firstName', fallback: 'Ad' },
    { key: 'lastName', labelKey: 'addCard.label.lastName', fallback: 'Soyad' },
    { key: 'company', labelKey: 'addCard.duplicate.company', fallback: 'Şirket' },
    { key: 'title', labelKey: 'addCard.label.title', fallback: 'Ünvan' },
    { key: 'email', labelKey: 'addCard.duplicate.email', fallback: 'E-posta' },
    { key: 'phone', labelKey: 'addCard.label.phone', fallback: 'Telefon' },
    { key: 'website', labelKey: 'addCard.label.website', fallback: 'Web Sitesi' },
    { key: 'address', labelKey: 'addCard.label.address', fallback: 'Adres' },
    { key: 'city', labelKey: 'addCard.label.city', fallback: 'Şehir' },
    { key: 'country', labelKey: 'addCard.label.country', fallback: 'Ülke' },
    { key: 'notes', labelKey: 'addCard.label.notes', fallback: 'Notlar' },
];

export default function DuplicateAlertModal({
    isOpen,
    onClose,
    duplicateCard,
    incomingData = null,
    canMerge = false,
    onMerge,
    merging = false,
    onUpdateExisting,
    onCreateAnyway,
    t,
}) {
    const [choices, setChoices] = useState({});
    const [privacyConfirmed, setPrivacyConfirmed] = useState(false);

    const needsPrivacyConfirmation = Boolean(
        canMerge && incomingData?.visibility === 'private' && duplicateCard?.visibility === 'public',
    );

    const differingFields = useMemo(() => {
        if (!duplicateCard || !incomingData) return [];
        return MERGEABLE_FIELDS.filter(({ key }) => {
            const existingVal = String(duplicateCard[key] || '').trim();
            const incomingVal = String(incomingData[key] || '').trim();
            return (existingVal || incomingVal) && existingVal.toLowerCase() !== incomingVal.toLowerCase();
        });
    }, [duplicateCard, incomingData]);

    useEffect(() => {
        if (!duplicateCard || !incomingData) return;
        const initial = {};
        for (const { key } of differingFields) {
            const existingVal = String(duplicateCard[key] || '').trim();
            initial[key] = existingVal ? 'existing' : 'incoming';
        }
        setChoices(initial);
        setPrivacyConfirmed(false);
    }, [duplicateCard, incomingData, differingFields]);

    if (!duplicateCard) return null;

    const handleConfirmMerge = () => {
        if (!onMerge || !incomingData || (needsPrivacyConfirmation && !privacyConfirmed)) return;
        const merged = {};
        for (const { key } of differingFields) {
            if (choices[key] === 'incoming') {
                merged[key] = incomingData[key] ?? '';
            }
        }
        onMerge(merged);
    };

    const matchBadgeMap = {
        email: t('addCard.duplicate.matchEmail', 'E-posta eşleşmesi'),
        phone: t('addCard.duplicate.matchPhone', 'Telefon eşleşmesi'),
        name_exact: t('addCard.duplicate.matchNameExact', 'Ad Soyad eşleşmesi'),
        name_fuzzy: t('addCard.duplicate.matchNameFuzzy', 'Benzer isim eşleşmesi'),
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={t('addCard.duplicate.title')}
            maxWidth={canMerge && differingFields.length > 0 ? '640px' : '500px'}
        >
            <div style={{ textAlign: 'center' }}>
                <div
                    style={{
                        width: '60px',
                        height: '60px',
                        background: 'rgba(255, 193, 7, 0.15)',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        margin: '0 auto 14px',
                        fontSize: '1.7rem',
                    }}
                >
                    ⚠️
                </div>

                {duplicateCard.matchReason && matchBadgeMap[duplicateCard.matchReason] && (
                    <div
                        style={{
                            display: 'inline-block',
                            padding: '3px 10px',
                            borderRadius: '999px',
                            background: 'rgba(245, 158, 11, 0.15)',
                            border: '1px solid rgba(245, 158, 11, 0.35)',
                            color: '#f59e0b',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            marginBottom: '10px',
                        }}
                    >
                        {matchBadgeMap[duplicateCard.matchReason]}
                    </div>
                )}

                <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', marginBottom: '16px', marginTop: 0 }}>
                    <Trans
                        i18nKey="cards:addCard.duplicate.description"
                        values={{ firstName: duplicateCard.firstName, lastName: duplicateCard.lastName }}
                        components={{ 1: <b /> }}
                    />
                </p>

                <div
                    style={{
                        background: 'var(--glass-bg)',
                        borderRadius: '14px',
                        padding: '14px 16px',
                        marginBottom: '16px',
                        textAlign: 'left',
                        border: '1px solid var(--glass-border)',
                    }}
                >
                    <div style={{ display: 'grid', gridTemplateColumns: '85px 1fr', gap: '6px', fontSize: '0.86rem' }}>
                        <span style={{ color: 'var(--text-tertiary)' }}>{t('addCard.duplicate.company')}</span>
                        <span>{duplicateCard.company || '-'}</span>
                        <span style={{ color: 'var(--text-tertiary)' }}>{t('addCard.duplicate.email')}</span>
                        <span>{duplicateCard.email || '-'}</span>
                        <span style={{ color: 'var(--text-tertiary)' }}>{t('addCard.duplicate.addedBy')}</span>
                        <span style={{ color: 'var(--accent-success)' }}>
                            @{duplicateCard.owner?.displayName || 'Sistem'}
                        </span>
                    </div>
                </div>

                {canMerge && differingFields.length > 0 && (
                    <div
                        style={{
                            textAlign: 'left',
                            background: 'var(--glass-bg)',
                            border: '1px solid var(--glass-border)',
                            borderRadius: '14px',
                            padding: '14px',
                            marginBottom: '18px',
                            maxHeight: '260px',
                            overflowY: 'auto',
                        }}
                    >
                        <div
                            style={{
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                marginBottom: '8px',
                                color: 'var(--text-primary)',
                            }}
                        >
                            {t('addCard.duplicate.mergeCompareTitle', 'Alanları Yan Yana Seçerek Birleştir')}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {differingFields.map(({ key, labelKey, fallback }) => {
                                const existingVal = String(duplicateCard[key] || '').trim() || '—';
                                const incomingVal = String(incomingData[key] || '').trim() || '—';
                                const selected = choices[key] || 'existing';
                                return (
                                    <div
                                        key={key}
                                        style={{
                                            display: 'grid',
                                            gridTemplateColumns: '90px 1fr 1fr',
                                            gap: '6px',
                                            alignItems: 'center',
                                            fontSize: '0.8rem',
                                        }}
                                    >
                                        <span style={{ color: 'var(--text-tertiary)', fontWeight: 600 }}>
                                            {t(labelKey, fallback)}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setChoices((prev) => ({ ...prev, [key]: 'existing' }))}
                                            style={{
                                                padding: '6px 8px',
                                                borderRadius: '8px',
                                                border:
                                                    selected === 'existing'
                                                        ? '1.5px solid var(--accent-primary)'
                                                        : '1px solid var(--glass-border)',
                                                background:
                                                    selected === 'existing'
                                                        ? 'rgba(59, 130, 246, 0.14)'
                                                        : 'transparent',
                                                color: 'var(--text-primary)',
                                                textAlign: 'left',
                                                cursor: 'pointer',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                            }}
                                            title={existingVal}
                                        >
                                            {t('addCard.duplicate.existingLabel', 'Mevcut')}: {existingVal}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setChoices((prev) => ({ ...prev, [key]: 'incoming' }))}
                                            style={{
                                                padding: '6px 8px',
                                                borderRadius: '8px',
                                                border:
                                                    selected === 'incoming'
                                                        ? '1.5px solid var(--accent-success)'
                                                        : '1px solid var(--glass-border)',
                                                background:
                                                    selected === 'incoming'
                                                        ? 'rgba(16, 185, 129, 0.14)'
                                                        : 'transparent',
                                                color: 'var(--text-primary)',
                                                textAlign: 'left',
                                                cursor: 'pointer',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                            }}
                                            title={incomingVal}
                                        >
                                            {t('addCard.duplicate.incomingLabel', 'Yeni')}: {incomingVal}
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                        <div style={{ marginTop: '8px', fontSize: '0.74rem', color: 'var(--text-tertiary)' }}>
                            {t(
                                'addCard.duplicate.mergePreservesNote',
                                'Etiketler, görüşme geçmişi ve ajanda bağlantıları korunarak birleştirilir.',
                            )}
                        </div>
                    </div>
                )}

                {needsPrivacyConfirmation && (
                    <div
                        style={{
                            textAlign: 'left',
                            padding: '12px 14px',
                            borderRadius: '12px',
                            background: 'rgba(239, 68, 68, 0.12)',
                            border: '1px solid rgba(239, 68, 68, 0.35)',
                            marginBottom: '14px',
                            fontSize: '0.8rem',
                            color: 'var(--text-primary)',
                        }}
                    >
                        <p style={{ margin: '0 0 8px 0', lineHeight: 1.4 }}>
                            ⚠️{' '}
                            {t(
                                'addCard.duplicate.mergePrivacyWarning',
                                'Seçtiğiniz yeni veriler özel (private) olmasına rağmen hedef kart herkese açık (public). Birleştirilen veriler diğer kullanıcılar tarafından görülebilecektir.',
                            )}
                        </p>
                        <label
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                cursor: 'pointer',
                                fontWeight: 600,
                            }}
                        >
                            <input
                                type="checkbox"
                                checked={privacyConfirmed}
                                onChange={(e) => setPrivacyConfirmed(e.target.checked)}
                            />
                            <span>
                                {t(
                                    'addCard.duplicate.mergePrivacyConfirm',
                                    'Birleştirilen verilerin herkese açık olacağını onaylıyorum.',
                                )}
                            </span>
                        </label>
                    </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {canMerge && onMerge && (
                        <button
                            type="button"
                            disabled={merging || (needsPrivacyConfirmation && !privacyConfirmed)}
                            onClick={handleConfirmMerge}
                            style={{
                                padding: '13px',
                                background:
                                    'linear-gradient(135deg, var(--accent-secondary) 0%, var(--accent-primary) 100%)',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '12px',
                                cursor: merging
                                    ? 'wait'
                                    : needsPrivacyConfirmation && !privacyConfirmed
                                      ? 'not-allowed'
                                      : 'pointer',
                                opacity: needsPrivacyConfirmation && !privacyConfirmed ? 0.55 : 1,
                                fontWeight: '700',
                                boxShadow: 'var(--glass-shadow)',
                            }}
                        >
                            🔀{' '}
                            {merging
                                ? t('common:loading', 'Birleştiriliyor...')
                                : t('addCard.btn.mergeAndSave', 'Seçilenleri Birleştir ve Kaydet')}
                        </button>
                    )}

                    <button
                        type="button"
                        disabled={merging}
                        onClick={onUpdateExisting}
                        style={{
                            padding: '12px',
                            background: canMerge
                                ? 'var(--glass-bg)'
                                : 'linear-gradient(135deg, var(--accent-secondary) 0%, var(--accent-primary) 100%)',
                            color: canMerge ? 'var(--text-primary)' : 'var(--bg-card)',
                            border: canMerge ? '1px solid var(--glass-border)' : 'none',
                            borderRadius: '12px',
                            cursor: merging ? 'not-allowed' : 'pointer',
                            opacity: merging ? 0.6 : 1,
                            fontWeight: '700',
                        }}
                    >
                        {t('addCard.btn.updateExisting')}
                    </button>

                    <button
                        type="button"
                        disabled={merging}
                        onClick={onCreateAnyway}
                        style={{
                            padding: '12px',
                            background: 'var(--glass-bg)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--glass-border)',
                            borderRadius: '12px',
                            cursor: merging ? 'not-allowed' : 'pointer',
                            opacity: merging ? 0.6 : 1,
                            fontWeight: '600',
                        }}
                    >
                        {t('addCard.btn.createAnyway')}
                    </button>

                    <button
                        type="button"
                        disabled={merging}
                        onClick={onClose}
                        style={{
                            background: 'transparent',
                            color: 'var(--text-tertiary)',
                            border: 'none',
                            padding: '5px',
                            cursor: merging ? 'not-allowed' : 'pointer',
                            fontSize: '0.85rem',
                            marginTop: '2px',
                            textDecoration: 'underline',
                        }}
                    >
                        {t('addCard.btn.cancelAndEdit')}
                    </button>
                </div>
            </div>
        </Modal>
    );
}
