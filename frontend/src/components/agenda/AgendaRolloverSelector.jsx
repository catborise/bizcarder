import { shiftAgendaDate } from '../../utils/agendaDates';
import { FaTimes } from 'react-icons/fa';

export default function AgendaRolloverSelector({
    t,
    setShowSelectiveRollover,
    rolloverTargetDate,
    selectedDate,
    setRolloverTargetDate,
    clearScheduleTimes,
    setClearScheduleTimes,
    openEntries,
    rolloverSelectedIds,
    setRolloverSelectedIds,
    handleConfirmSelectiveRollover,
}) {
    return (
        <div
            style={{
                padding: '12px 14px',
                marginBottom: '12px',
                borderRadius: '12px',
                background: 'var(--glass-bg)',
                border: '1px solid var(--accent-warning)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                fontSize: '0.82rem',
            }}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>{t('agenda.selectiveRolloverTitle', 'Günü Kapat & Açık İşleri Seçerek Devret')}</strong>
                <button
                    type="button"
                    onClick={() => setShowSelectiveRollover(false)}
                    style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                    }}
                >
                    <FaTimes size={12} />
                </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                    <span>{t('agenda.rolloverTargetDateLabel', 'Devredilecek Tarih')}:</span>
                    <input
                        type="date"
                        value={rolloverTargetDate}
                        min={shiftAgendaDate(selectedDate, 1)}
                        onChange={(e) => setRolloverTargetDate(e.target.value)}
                        style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            fontSize: '0.8rem',
                        }}
                    />
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input
                        type="checkbox"
                        checked={clearScheduleTimes}
                        onChange={(e) => setClearScheduleTimes(e.target.checked)}
                    />
                    <span>
                        {t(
                            'agenda.clearScheduleTimesOption',
                            'Devredilen randevuların saatini sıfırla (yeni günde yeniden saat ver)',
                        )}
                    </span>
                </label>
            </div>

            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '5px',
                    maxHeight: '160px',
                    overflowY: 'auto',
                    padding: '6px 0',
                    borderTop: '1px dashed var(--glass-border)',
                    borderBottom: '1px dashed var(--glass-border)',
                }}
            >
                {openEntries.map((item) => {
                    const checked = rolloverSelectedIds.includes(item.id);
                    const isTimedSchedule = item.entryType === 'schedule' || Boolean(item.timeSlot);
                    return (
                        <label
                            key={item.id}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                cursor: 'pointer',
                                padding: '3px 4px',
                            }}
                        >
                            <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                    const next = e.target.checked
                                        ? [...rolloverSelectedIds, item.id]
                                        : rolloverSelectedIds.filter((id) => id !== item.id);
                                    setRolloverSelectedIds(next);
                                }}
                            />
                            <span
                                style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    padding: '1px 6px',
                                    borderRadius: '4px',
                                    background: isTimedSchedule
                                        ? 'var(--accent-primary-transparent)'
                                        : 'rgba(245, 158, 11, 0.16)',
                                    color: isTimedSchedule ? 'var(--accent-primary)' : 'var(--accent-warning)',
                                }}
                            >
                                {isTimedSchedule
                                    ? `${t('agenda.typeAppointment', 'Randevu')} ${item.timeSlot || ''}`
                                    : t('agenda.typeTaskOrCall', 'Görev / Arama')}
                            </span>
                            <span style={{ flex: 1 }}>{item.content}</span>
                        </label>
                    );
                })}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                    type="button"
                    disabled={rolloverSelectedIds.length === 0}
                    onClick={handleConfirmSelectiveRollover}
                    style={{
                        padding: '6px 14px',
                        borderRadius: '8px',
                        border: 'none',
                        background: 'var(--accent-warning)',
                        color: '#111827',
                        fontWeight: 700,
                        fontSize: '0.79rem',
                        cursor: rolloverSelectedIds.length === 0 ? 'not-allowed' : 'pointer',
                    }}
                >
                    {t('agenda.confirmSelectiveRolloverBtn', 'Seçilenleri Devret')} ({rolloverSelectedIds.length})
                </button>
            </div>
        </div>
    );
}
