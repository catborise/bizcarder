import { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '../shared/Modal';
import api from '../../api/axios';
import { FaHistory, FaUserShield, FaSyncAlt } from 'react-icons/fa';

const AgendaAuditLogModal = ({ isOpen, onClose }) => {
    const { t, i18n } = useTranslation('pages');
    const isTr = (i18n.language || 'tr').startsWith('tr');
    const locale = isTr ? 'tr-TR' : 'en-US';
    const [logs, setLogs] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    const [actionFilter, setActionFilter] = useState('');
    const requestSeqRef = useRef(0);

    const fetchAuditLogs = useCallback(
        async (filterVal = actionFilter) => {
            if (!isOpen) return;
            const seq = ++requestSeqRef.current;
            setLoading(true);
            setError(false);
            try {
                const params = new URLSearchParams({ limit: '60' });
                if (filterVal) params.set('action', filterVal);
                const res = await api.get(`/api/agenda/audit-logs?${params.toString()}`);
                if (seq !== requestSeqRef.current) return;
                setLogs(res.data?.logs || []);
            } catch {
                if (seq !== requestSeqRef.current) return;
                setError(true);
                setLogs([]);
            } finally {
                if (seq === requestSeqRef.current) {
                    setLoading(false);
                }
            }
        },
        [isOpen, actionFilter],
    );

    useEffect(() => {
        requestSeqRef.current += 1;
        if (isOpen) {
            fetchAuditLogs(actionFilter);
        } else {
            setLogs([]);
            setLoading(false);
            setError(false);
        }
    }, [isOpen, actionFilter, fetchAuditLogs]);

    if (!isOpen) return null;

    const getActionLabel = (action) => {
        const labels = {
            AGENDA_ENTRY_CREATE: t('agenda.auditActionCreate', 'Kayıt Eklendi'),
            AGENDA_ENTRY_UPDATE: t('agenda.auditActionUpdate', 'Kayıt Güncellendi'),
            AGENDA_ENTRY_DELETE: t('agenda.auditActionDelete', 'Kayıt Silindi'),
            AGENDA_ENTRY_RESTORE: t('agenda.auditActionRestore', 'Silinen Kayıt Geri Alındı'),
            AGENDA_ENTRIES_MIGRATE: t('agenda.auditActionMigrate', 'Günün İşleri Devredildi'),
            AGENDA_ENTRIES_MIGRATE_UNDO: t('agenda.auditActionMigrateUndo', 'Gün Devri Geri Alındı'),
            AGENDA_CALL_OUTCOME: t('agenda.auditActionCallOutcome', 'Telefon Sonucu İşlendi'),
            AGENDA_PAGE_NOTES_UPDATE: t('agenda.auditActionNotesUpdate', 'Sağ Sayfa Notu Güncellendi'),
            AGENDA_DELEGATION_CREATE: t('agenda.auditActionDelegationCreate', 'Vekâlet Tanımlandı'),
            AGENDA_DELEGATION_REVOKE: t('agenda.auditActionDelegationRevoke', 'Vekâlet Sonlandırıldı'),
            AGENDA_SHARE_CREATE: t('agenda.auditActionShareCreate', 'Paylaşım Bağlantısı Açıldı'),
            AGENDA_SHARE_REVOKE: t('agenda.auditActionShareRevoke', 'Paylaşım Bağlantısı İptal Edildi'),
            AGENDA_PDF_EXPORT: t('agenda.auditActionPdfExport', 'Kurumsal PDF Çıktısı Alındı'),
        };
        return labels[action] || action;
    };

    const formatAuditDetails = (item) => {
        const raw = String(item?.details || '')
            .replace(/,?\s*ownerId=\d+(?:,\s*actor(?:Id)?=\d+)?\)$/, ')')
            .replace(/\(\s*\)$/, '')
            .trim();
        if (isTr) return raw;
        return raw
            .replace(/^Ajanda kaydı eklendi/, 'Agenda entry created')
            .replace(/^Ajanda kaydı güncellendi/, 'Agenda entry updated')
            .replace(/^Ajanda kaydı silindi/, 'Agenda entry deleted')
            .replace(/^Silinen ajanda kaydı geri yüklendi/, 'Deleted agenda entry restored')
            .replace(/^Ajanda arama sonucu işlendi/, 'Agenda call outcome logged')
            .replace(/^Ajanda sayfa notu güncellendi/, 'Agenda page note updated')
            .replace(/^Ajanda vekâleti tanımlandı/, 'Agenda delegation created')
            .replace(/^Ajanda vekâleti sonlandırıldı/, 'Agenda delegation revoked')
            .replace(/^Ajanda sayfa paylaşımı oluşturuldu/, 'Agenda page share created')
            .replace(/^Ajanda sayfa paylaşımı iptal edildi/, 'Agenda page share revoked')
            .replace(/^Ajanda PDF çıktısı alındı/, 'Corporate agenda PDF exported')
            .replace(
                /^(\d+) tamamlanmayan kayıt (\S+) -> (\S+) tarihine devredildi/,
                '$1 unfinished entries rolled over from $2 to $3',
            )
            .replace(
                /^(\d+) kaydın (\S+) -> (\S+) devir işlemi geri alındı/,
                'Rollover of $1 entries ($2 -> $3) undone',
            );
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={t('agenda.auditModalTitle', 'Ajanda İşlem Geçmişi & Denetim İzi')}
            maxWidth="740px"
        >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.83rem' }}>
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                    }}
                >
                    <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                        {t(
                            'agenda.auditModalSubtitle',
                            'Ajandanızda sizin veya vekil sekreterlerin yaptığı işlemlerin kronolojik kaydı.',
                        )}
                    </span>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <select
                            aria-label={t('agenda.auditFilterAria', 'İşlem Türü Filtresi')}
                            value={actionFilter}
                            onChange={(e) => setActionFilter(e.target.value)}
                            style={{
                                padding: '6px 10px',
                                borderRadius: '8px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--bg-input)',
                                color: 'var(--text-primary)',
                                fontSize: '0.78rem',
                            }}
                        >
                            <option value="">{t('agenda.auditFilterAll', 'Tüm İşlemler')}</option>
                            <option value="AGENDA_ENTRY_CREATE">
                                {t('agenda.auditActionCreate', 'Kayıt Eklendi')}
                            </option>
                            <option value="AGENDA_ENTRY_UPDATE">
                                {t('agenda.auditActionUpdate', 'Kayıt Güncellendi')}
                            </option>
                            <option value="AGENDA_ENTRY_DELETE">
                                {t('agenda.auditActionDelete', 'Kayıt Silindi')}
                            </option>
                            <option value="AGENDA_ENTRY_RESTORE">
                                {t('agenda.auditActionRestore', 'Silinen Kayıt Geri Alındı')}
                            </option>
                            <option value="AGENDA_ENTRIES_MIGRATE">
                                {t('agenda.auditActionMigrate', 'Günün İşleri Devredildi')}
                            </option>
                            <option value="AGENDA_ENTRIES_MIGRATE_UNDO">
                                {t('agenda.auditActionMigrateUndo', 'Gün Devri Geri Alındı')}
                            </option>
                            <option value="AGENDA_CALL_OUTCOME">
                                {t('agenda.auditActionCallOutcome', 'Telefon Sonucu İşlendi')}
                            </option>
                            <option value="AGENDA_PAGE_NOTES_UPDATE">
                                {t('agenda.auditActionNotesUpdate', 'Sağ Sayfa Notu Güncellendi')}
                            </option>
                            <option value="AGENDA_DELEGATION_CREATE">
                                {t('agenda.auditActionDelegationCreate', 'Vekâlet Tanımlandı')}
                            </option>
                            <option value="AGENDA_SHARE_CREATE">
                                {t('agenda.auditActionShareCreate', 'Paylaşım Bağlantısı Açıldı')}
                            </option>
                        </select>

                        <button
                            type="button"
                            onClick={() => fetchAuditLogs(actionFilter)}
                            disabled={loading}
                            title={t('agenda.auditRefreshBtn', 'Yenile')}
                            aria-label={t('agenda.auditRefreshBtn', 'Yenile')}
                            style={{
                                padding: '7px 10px',
                                borderRadius: '8px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                cursor: loading ? 'not-allowed' : 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                            }}
                        >
                            <FaSyncAlt size={12} />
                        </button>
                    </div>
                </div>

                {loading ? (
                    <div style={{ padding: '28px', textAlign: 'center', color: 'var(--text-tertiary)' }}>
                        {t('agenda.auditLoading', 'İşlem geçmişi yükleniyor...')}
                    </div>
                ) : error ? (
                    <div style={{ padding: '20px', textAlign: 'center', color: 'var(--accent-error)' }}>
                        {t('agenda.auditLoadError', 'Ajanda işlem geçmişi yüklenemedi.')}
                    </div>
                ) : logs.length === 0 ? (
                    <div
                        style={{
                            padding: '28px',
                            textAlign: 'center',
                            color: 'var(--text-tertiary)',
                            border: '1px dashed var(--glass-border)',
                            borderRadius: '10px',
                        }}
                    >
                        <FaHistory size={18} style={{ marginBottom: '6px', opacity: 0.6 }} />
                        <div>{t('agenda.auditEmpty', 'Henüz kayıtlı bir ajanda işlemi bulunmuyor.')}</div>
                    </div>
                ) : (
                    <div
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '7px',
                            maxHeight: '380px',
                            overflowY: 'auto',
                            paddingRight: '2px',
                        }}
                    >
                        {logs.map((item) => (
                            <div
                                key={item.id}
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '4px',
                                    padding: '9px 12px',
                                    borderRadius: '10px',
                                    background: 'var(--glass-bg)',
                                    border: item.actor?.isSubstitute
                                        ? '1px solid rgba(59, 130, 246, 0.35)'
                                        : '1px solid var(--glass-border)',
                                }}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        flexWrap: 'wrap',
                                        gap: '6px',
                                    }}
                                >
                                    <div
                                        style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
                                    >
                                        <span
                                            style={{
                                                padding: '2px 8px',
                                                borderRadius: '999px',
                                                background: 'var(--accent-primary-transparent)',
                                                color: 'var(--accent-primary)',
                                                fontSize: '0.73rem',
                                                fontWeight: 700,
                                            }}
                                        >
                                            {getActionLabel(item.action)}
                                        </span>

                                        {item.actor && (
                                            <span
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '4px',
                                                    padding: '2px 8px',
                                                    borderRadius: '999px',
                                                    background: item.actor.isSubstitute
                                                        ? 'rgba(245, 158, 11, 0.18)'
                                                        : 'var(--bg-card)',
                                                    color: item.actor.isSubstitute
                                                        ? 'var(--accent-warning)'
                                                        : 'var(--text-secondary)',
                                                    fontSize: '0.72rem',
                                                    fontWeight: 600,
                                                }}
                                            >
                                                {item.actor.isSubstitute && <FaUserShield size={10} />}
                                                <span>
                                                    {item.actor.isSubstitute
                                                        ? `${t('agenda.createdByDelegate', 'Vekâleten')}: `
                                                        : ''}
                                                    {item.actor.displayName || item.actor.username}
                                                </span>
                                            </span>
                                        )}
                                    </div>

                                    <span style={{ fontSize: '0.73rem', color: 'var(--text-tertiary)' }}>
                                        {item.createdAt ? new Date(item.createdAt).toLocaleString(locale) : ''}
                                    </span>
                                </div>

                                <div style={{ color: 'var(--text-primary)', fontSize: '0.8rem' }}>
                                    {formatAuditDetails(item)}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </Modal>
    );
};

export default AgendaAuditLogModal;
