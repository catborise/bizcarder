import { FaTimes } from 'react-icons/fa';

export default function QuickEntryContactPicker({
    t,
    showContactPicker,
    contactPickerSearch,
    setContactPickerSearch,
    setShowContactPicker,
    matchingContacts,
    activeSuggestionIdx,
    handleSelectMention,
}) {
    return (
        <div
            role="listbox"
            aria-label={t('agenda.contactSuggestions', 'Fihrist Kişi Önerileri')}
            style={{
                position: 'absolute',
                top: '62px',
                left: '14px',
                right: '14px',
                zIndex: 40,
                background: 'var(--bg-card)',
                border: '1px solid var(--glass-border)',
                borderRadius: '12px',
                boxShadow: 'var(--glass-shadow-hover)',
                maxWidth: '440px',
                padding: '8px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
            }}
        >
            {showContactPicker && (
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <input
                        type="search"
                        value={contactPickerSearch}
                        onChange={(e) => setContactPickerSearch(e.target.value)}
                        placeholder={t('agenda.searchContactInPicker', 'Fihristte ad, şirket veya tel ara...')}
                        style={{
                            flex: 1,
                            padding: '7px 10px',
                            borderRadius: '8px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            fontSize: '0.83rem',
                        }}
                    />
                    <button
                        type="button"
                        onClick={() => setShowContactPicker(false)}
                        style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--text-secondary)',
                            padding: '6px',
                            cursor: 'pointer',
                        }}
                    >
                        <FaTimes size={13} />
                    </button>
                </div>
            )}

            {matchingContacts.length === 0 ? (
                <div style={{ padding: '6px 8px', fontSize: '0.8rem', color: 'var(--text-tertiary)' }}>
                    {t('agenda.noMatchingContacts', 'Eşleşen kartvizit bulunamadı.')}
                </div>
            ) : (
                matchingContacts.map((card, idx) => (
                    <button
                        key={card.id}
                        type="button"
                        role="option"
                        aria-selected={idx === activeSuggestionIdx}
                        onClick={() => handleSelectMention(card)}
                        style={{
                            width: '100%',
                            minHeight: '40px',
                            textAlign: 'left',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: 'none',
                            background:
                                idx === activeSuggestionIdx ? 'var(--accent-primary-transparent)' : 'transparent',
                            color: 'var(--text-primary)',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '0.85rem',
                        }}
                    >
                        <span>
                            <strong>
                                {card.firstName} {card.lastName}
                            </strong>
                            {card.company ? ` — ${card.company}` : ''}
                        </span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>{card.title || ''}</span>
                    </button>
                ))
            )}
        </div>
    );
}
