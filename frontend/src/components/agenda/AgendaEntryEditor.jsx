export default function AgendaEntryEditor({
    t,
    editDraft,
    setEditDraft,
    setEditingEntryId,
    onProposeEntry,
    submittingEdit,
    setSubmittingEdit,
    entry,
    selectedDate,
    handleSaveEditEntry,
}) {
    return (
        <div
            style={{
                padding: '10px',
                borderRadius: '8px',
                background: 'var(--bg-card)',
                border: '1px solid var(--accent-primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
            }}
        >
            <div
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                    gap: '8px',
                }}
            >
                <div>
                    <label
                        style={{
                            display: 'block',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            marginBottom: '2px',
                        }}
                    >
                        {t('agenda.editDateLabel', 'Tarih')}
                    </label>
                    <input
                        type="date"
                        value={editDraft.date}
                        onChange={(e) =>
                            setEditDraft((prev) => ({
                                ...prev,
                                date: e.target.value,
                            }))
                        }
                        style={{
                            width: '100%',
                            padding: '5px 7px',
                            borderRadius: '6px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            fontSize: '0.8rem',
                        }}
                    />
                </div>

                <div>
                    <label
                        style={{
                            display: 'block',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            marginBottom: '2px',
                        }}
                    >
                        {t('agenda.editStartTimeLabel', 'Başlangıç Saati')}
                    </label>
                    <input
                        type="time"
                        value={editDraft.timeSlot}
                        onChange={(e) =>
                            setEditDraft((prev) => ({
                                ...prev,
                                timeSlot: e.target.value,
                            }))
                        }
                        style={{
                            width: '100%',
                            padding: '5px 7px',
                            borderRadius: '6px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            fontSize: '0.8rem',
                        }}
                    />
                </div>

                <div>
                    <label
                        style={{
                            display: 'block',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            marginBottom: '2px',
                        }}
                    >
                        {t('agenda.editEndTimeLabel', 'Bitiş Saati')}
                    </label>
                    <input
                        type="time"
                        value={editDraft.endTime}
                        onChange={(e) =>
                            setEditDraft((prev) => ({
                                ...prev,
                                endTime: e.target.value,
                            }))
                        }
                        style={{
                            width: '100%',
                            padding: '5px 7px',
                            borderRadius: '6px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            fontSize: '0.8rem',
                        }}
                    />
                </div>

                <div>
                    <label
                        style={{
                            display: 'block',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            marginBottom: '2px',
                        }}
                    >
                        {t('agenda.editCategoryLabel', 'Tür')}
                    </label>
                    <select
                        value={editDraft.entryType}
                        onChange={(e) =>
                            setEditDraft((prev) => ({
                                ...prev,
                                entryType: e.target.value,
                            }))
                        }
                        style={{
                            width: '100%',
                            padding: '5px 7px',
                            borderRadius: '6px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            fontSize: '0.8rem',
                        }}
                    >
                        <option value="schedule">{t('agenda.typeAppointment', 'Saatli Randevu')}</option>
                        <option value="call">{t('agenda.typeCall', 'Telefon / Geri Arama')}</option>
                        <option value="task">{t('agenda.typeTask', 'Yapılacak Görev')}</option>
                        <option value="follow_up">{t('agenda.typeFollowUp', 'Takip')}</option>
                        <option value="note">{t('agenda.typeNote', 'Not')}</option>
                    </select>
                </div>

                <div>
                    <label
                        style={{
                            display: 'block',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            marginBottom: '2px',
                        }}
                    >
                        {t('agenda.editReminderLabel', 'Hatırlatma Zamanı')}
                    </label>
                    <input
                        type="datetime-local"
                        value={editDraft.reminderAt}
                        onChange={(e) =>
                            setEditDraft((prev) => ({
                                ...prev,
                                reminderAt: e.target.value,
                            }))
                        }
                        style={{
                            width: '100%',
                            padding: '5px 7px',
                            borderRadius: '6px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            fontSize: '0.78rem',
                        }}
                    />
                </div>
            </div>

            <input
                type="text"
                value={editDraft.content}
                onChange={(e) => setEditDraft((prev) => ({ ...prev, content: e.target.value }))}
                style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--glass-border)',
                    background: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    fontSize: '0.86rem',
                }}
            />

            <div
                style={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    gap: '8px',
                    flexWrap: 'wrap',
                }}
            >
                <button
                    type="button"
                    onClick={() => setEditingEntryId(null)}
                    style={{
                        padding: '5px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--glass-border)',
                        background: 'transparent',
                        color: 'var(--text-secondary)',
                        fontSize: '0.78rem',
                        cursor: 'pointer',
                    }}
                >
                    {t('agenda.cancelEditBtn', 'Vazgeç')}
                </button>
                {onProposeEntry && (
                    <button
                        type="button"
                        disabled={submittingEdit}
                        onClick={async () => {
                            setSubmittingEdit(true);
                            try {
                                const ok = await onProposeEntry(entry.id, {
                                    proposedDate: editDraft.date || selectedDate,
                                    proposedTimeSlot: editDraft.timeSlot || null,
                                    proposedEndTime: editDraft.endTime || null,
                                });
                                if (ok !== false) setEditingEntryId(null);
                            } finally {
                                setSubmittingEdit(false);
                            }
                        }}
                        style={{
                            padding: '5px 12px',
                            borderRadius: '6px',
                            border: '1px solid rgba(245, 158, 11, 0.45)',
                            background: 'rgba(245, 158, 11, 0.14)',
                            color: '#f59e0b',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                        }}
                    >
                        ⏳ {t('agenda.decisions.proposeSlotBtn', 'Onaya Gönder')}
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => handleSaveEditEntry(entry.id)}
                    style={{
                        padding: '5px 12px',
                        borderRadius: '6px',
                        border: 'none',
                        background: 'var(--accent-primary)',
                        color: '#ffffff',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                    }}
                >
                    {t('agenda.saveEditBtn', 'Değişiklikleri Kaydet')}
                </button>
            </div>
        </div>
    );
}
