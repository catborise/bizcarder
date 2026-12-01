import Modal from '../shared/Modal';

/**
 * Reusable modal for scheduling a follow-up or agenda entry linked to a BusinessCard.
 */
export default function AddToAgendaModal({
    card,
    onClose,
    title,
    subtitle,
    agendaForm,
    setAgendaForm,
    agendaDelegations = [],
    submitting = false,
    onSubmit,
    onOpenInAgenda,
    t,
}) {
    if (!card) return null;

    return (
        <Modal
            title={title || t('cards:contacts.modal.addToAgendaTitle', '📅 Kişiyi Ajandaya Ekle')}
            isOpen={Boolean(card)}
            onClose={onClose}
            maxWidth="520px"
        >
            <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {subtitle && (
                    <div
                        style={{
                            padding: '8px 12px',
                            borderRadius: '8px',
                            background: 'rgba(59, 130, 246, 0.1)',
                            border: '1px solid rgba(59, 130, 246, 0.25)',
                            color: 'var(--text-primary)',
                            fontSize: '0.82rem',
                        }}
                    >
                        {subtitle}
                    </div>
                )}

                <div
                    style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: 'rgba(16, 185, 129, 0.12)',
                        border: '1px solid rgba(16, 185, 129, 0.35)',
                        fontSize: '0.84rem',
                    }}
                >
                    <strong>
                        @{card.firstName} {card.lastName}
                    </strong>
                    {card.company ? ` — ${card.company}` : ''}
                    {card.phone ? ` (${card.phone})` : ''}
                </div>

                {agendaDelegations.length > 0 && (
                    <div>
                        <label
                            style={{
                                display: 'block',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                marginBottom: '4px',
                            }}
                        >
                            {t('cards:contacts.modal.agendaTargetOwner', 'Hedef Ajanda')}
                        </label>
                        <select
                            value={agendaForm.targetOwnerId}
                            onChange={(e) => setAgendaForm((prev) => ({ ...prev, targetOwnerId: e.target.value }))}
                            style={{
                                width: '100%',
                                padding: '8px 10px',
                                borderRadius: '8px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--bg-input)',
                                color: 'var(--text-primary)',
                            }}
                        >
                            <option value="">📓 {t('cards:contacts.modal.myOwnAgenda', 'Kendi Ajandam')}</option>
                            {agendaDelegations.map((d) => (
                                <option key={d.id} value={d.principalUserId}>
                                    🛡️ {t('cards:contacts.modal.substituteAgendaPrefix', 'Vekâleten')}:{' '}
                                    {d.principal?.displayName || d.principal?.username || `#${d.principalUserId}`}
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                <div
                    style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                        gap: '10px',
                    }}
                >
                    <div>
                        <label
                            style={{
                                display: 'block',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                marginBottom: '4px',
                            }}
                        >
                            {t('cards:contacts.modal.agendaDate', 'Tarih')}
                        </label>
                        <input
                            type="date"
                            value={agendaForm.date}
                            onChange={(e) => setAgendaForm((prev) => ({ ...prev, date: e.target.value }))}
                            required
                            style={{
                                width: '100%',
                                padding: '8px 10px',
                                borderRadius: '8px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--bg-input)',
                                color: 'var(--text-primary)',
                            }}
                        />
                    </div>

                    <div>
                        <label
                            style={{
                                display: 'block',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                marginBottom: '4px',
                            }}
                        >
                            {t('cards:contacts.modal.agendaTime', 'Saat (Opsiyonel)')}
                        </label>
                        <input
                            type="time"
                            value={agendaForm.timeSlot}
                            onChange={(e) =>
                                setAgendaForm((prev) => ({
                                    ...prev,
                                    timeSlot: e.target.value,
                                    entryType: e.target.value ? 'schedule' : prev.entryType,
                                }))
                            }
                            style={{
                                width: '100%',
                                padding: '8px 10px',
                                borderRadius: '8px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--bg-input)',
                                color: 'var(--text-primary)',
                            }}
                        />
                    </div>

                    <div>
                        <label
                            style={{
                                display: 'block',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                marginBottom: '4px',
                            }}
                        >
                            {t('cards:contacts.modal.agendaType', 'Kayıt Türü')}
                        </label>
                        <select
                            value={agendaForm.entryType}
                            onChange={(e) => setAgendaForm((prev) => ({ ...prev, entryType: e.target.value }))}
                            style={{
                                width: '100%',
                                padding: '8px 10px',
                                borderRadius: '8px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--bg-input)',
                                color: 'var(--text-primary)',
                            }}
                        >
                            <option value="call">
                                📞 {t('cards:contacts.modal.typeCall', 'Telefon / Geri Arama')}
                            </option>
                            <option value="schedule">
                                🕒 {t('cards:contacts.modal.typeSchedule', 'Saatli Randevu')}
                            </option>
                            <option value="task">☑️ {t('cards:contacts.modal.typeTask', 'Yapılacak Görev')}</option>
                            <option value="note">📝 {t('cards:contacts.modal.typeNote', 'Görüşme Notu')}</option>
                        </select>
                    </div>
                </div>

                <div>
                    <label
                        style={{
                            display: 'block',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            marginBottom: '4px',
                        }}
                    >
                        {t('cards:contacts.modal.agendaContent', 'Ajanda Notu / Gündem')}
                    </label>
                    <input
                        type="text"
                        value={agendaForm.content}
                        onChange={(e) => setAgendaForm((prev) => ({ ...prev, content: e.target.value }))}
                        required
                        style={{
                            width: '100%',
                            padding: '9px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                        }}
                    />
                </div>

                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                        marginTop: '4px',
                    }}
                >
                    <button
                        type="button"
                        onClick={onOpenInAgenda}
                        style={{
                            padding: '8px 12px',
                            borderRadius: '8px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--glass-bg)',
                            color: 'var(--text-primary)',
                            fontWeight: 600,
                            fontSize: '0.82rem',
                            cursor: 'pointer',
                        }}
                    >
                        {t('cards:contacts.modal.openInAgendaBtn', 'Ajandada Aç →')}
                    </button>

                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <button
                            type="button"
                            onClick={onClose}
                            style={{
                                padding: '8px 12px',
                                borderRadius: '8px',
                                border: '1px solid var(--glass-border)',
                                background: 'transparent',
                                color: 'var(--text-secondary)',
                                fontWeight: 600,
                                fontSize: '0.82rem',
                                cursor: 'pointer',
                            }}
                        >
                            {t('common:close', 'Kapat')}
                        </button>
                        <button
                            type="submit"
                            disabled={!agendaForm.content.trim() || submitting}
                            style={{
                                padding: '9px 16px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'var(--accent-primary)',
                                color: '#ffffff',
                                fontWeight: 700,
                                fontSize: '0.84rem',
                                cursor: agendaForm.content.trim() ? 'pointer' : 'not-allowed',
                            }}
                        >
                            📅 {t('cards:contacts.modal.saveToAgendaBtn', 'Ajandaya Kaydet')}
                        </button>
                    </div>
                </div>
            </form>
        </Modal>
    );
}
