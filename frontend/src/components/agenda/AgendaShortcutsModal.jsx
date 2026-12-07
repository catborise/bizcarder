import { useTranslation } from 'react-i18next';
import Modal from '../shared/Modal';
import {
    FaKeyboard,
    FaBolt,
    FaClock,
    FaUserTag,
    FaBell,
    FaCheckSquare,
    FaPhoneAlt,
    FaInbox,
    FaSun,
    FaCalendarAlt,
    FaUserShield,
    FaPrint,
    FaCompass,
} from 'react-icons/fa';

const AgendaShortcutsModal = ({ isOpen, onClose }) => {
    const { t } = useTranslation('pages');

    if (!isOpen) return null;

    const syntaxItems = [
        {
            icon: <FaClock size={12} color="var(--accent-primary)" />,
            code: t('agenda.guideSyntaxTimeExample', '14:30 Yönetim kurulu toplantısı'),
            desc: t(
                'agenda.guideSyntaxTime',
                'Başlangıca saat yazıldığında otomatik Saatli Randevu olarak kaydedilir.',
            ),
        },
        {
            icon: <FaUserTag size={12} color="var(--accent-success)" />,
            code: t('agenda.guideSyntaxContactExample', '@Ahmet Yılmaz'),
            desc: t(
                'agenda.guideSyntaxContact',
                '@ işaretinden sonra ad, soyad, şirket veya telefon yazarak fihristten kartvizit bağlar.',
            ),
        },
        {
            icon: <FaBell size={12} color="var(--accent-warning)" />,
            code: t('agenda.guideSyntaxReminderExample', '!yarın 10:00  /  !bugün 16:00  /  !2026-12-01 09:30'),
            desc: t('agenda.guideSyntaxReminder', 'Kayda belirtilen tarih ve saat için otomatik hatırlatıcı kurar.'),
        },
        {
            icon: <FaCheckSquare size={12} color="var(--accent-warning)" />,
            code: t('agenda.guideSyntaxTaskExample', '[] Protokol listesini hazırla'),
            desc: t('agenda.guideSyntaxTask', 'Satır başına [] yazıldığında Yapılacak Görev olarak sınıflandırır.'),
        },
        {
            icon: <FaPhoneAlt size={12} color="var(--accent-success)" />,
            code: t('agenda.guideSyntaxCallExample', '☎ @Mehmet Bey geri aranacak  /  [arama] ...'),
            desc: t(
                'agenda.guideSyntaxCall',
                'Satır başına ☎ veya [arama] yazıldığında Telefon / Geri Arama kaydı açar.',
            ),
        },
        {
            icon: <FaBolt size={12} color="var(--accent-primary)" />,
            code: t('agenda.guideSyntaxTagExample', '#finans #acil'),
            desc: t('agenda.guideSyntaxTag', '# işaretinden sonra mevcut etiket adını yazarak kaydı etiketler.'),
        },
    ];

    const moduleGuides = [
        {
            icon: <FaInbox size={12} color="var(--accent-warning)" />,
            name: t('agenda.decisions.btn', 'Karar Kutusu'),
            desc: t(
                'agenda.guideModuleDecisions',
                'Asistanın onay istediği randevu ve görevleri tek tıkla onaylayın, reddedin veya alternatif saat önerin.',
            ),
        },
        {
            icon: <FaSun size={12} color="var(--accent-warning)" />,
            name: t('agenda.briefing.btn', 'Brifing'),
            desc: t(
                'agenda.guideModuleBriefing',
                'Sabah Brifingi (geciken, teyitsiz, bugünkü kritik işler) ve yazdırılabilir Haftalık Özet raporunu açar.',
            ),
        },
        {
            icon: <FaCalendarAlt size={12} color="var(--accent-primary)" />,
            name: t('agenda.calendar.btn', 'Takvim'),
            desc: t(
                'agenda.guideModuleCalendar',
                'Saatlik Müsait/Meşgul durumunu gösterir ve Outlook/Apple Takvim için iptal edilebilir WebCal (.ics) linki üretir.',
            ),
        },
        {
            icon: <FaUserShield size={12} color="var(--accent-warning)" />,
            name: t('agenda.delegationBtn', 'Vekâlet / İzin'),
            desc: t(
                'agenda.guideModuleDelegation',
                'İzinliyken asistana süreli yetki verir; Özel Notlar ve Özel Karalama alanı vekillere gizli kalır.',
            ),
        },
        {
            icon: <FaPrint size={12} color="var(--accent-primary)" />,
            name: t('agenda.printSheetBtn', 'Yazdır / PDF'),
            desc: t(
                'agenda.guideModulePrint',
                'Günlük veya 7 günlük kurumsal ajanda yaprağını PDF olarak indirir ya da yazdırır.',
            ),
        },
    ];

    const shortcutItems = [
        {
            keys: 'Ctrl + K / ⌘ + K',
            desc: t(
                'agenda.guideShortcutSearch',
                'Ajanda kayıtlarında ve sağ sayfa notlarında hızlı aramaya odaklanır.',
            ),
        },
        {
            keys: '← / →',
            desc: t('agenda.guideShortcutDays', 'Yazı alanı dışındayken önceki veya sonraki gün yaprağına geçer.'),
        },
        {
            keys: 'Enter',
            desc: t('agenda.guideShortcutEnter', 'Hızlı giriş kutusundaki satırı anında seçili güne kaydeder.'),
        },
        {
            keys: '?',
            desc: t('agenda.guideShortcutHelp', 'Bu kısayol ve hızlı giriş rehberini açar.'),
        },
    ];

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={t('agenda.shortcutsModalTitle', 'Sekreter Hızlı Giriş Sözdizimi & Klavye Kısayolları')}
            maxWidth="640px"
        >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', fontSize: '0.84rem' }}>
                <div>
                    <h4
                        style={{
                            margin: '0 0 8px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '7px',
                            fontSize: '0.9rem',
                            color: 'var(--text-primary)',
                        }}
                    >
                        <FaCompass color="var(--accent-primary)" size={13} />
                        <span>{t('agenda.guideModulesSectionTitle', 'Ajanda Araçları Ne İşe Yarar?')}</span>
                    </h4>
                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
                            gap: '7px',
                        }}
                    >
                        {moduleGuides.map((mod) => (
                            <div
                                key={mod.name}
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '3px',
                                    padding: '8px 10px',
                                    borderRadius: '10px',
                                    background: 'var(--glass-bg)',
                                    border: '1px solid var(--glass-border)',
                                }}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        fontWeight: 700,
                                        color: 'var(--text-primary)',
                                        fontSize: '0.8rem',
                                    }}
                                >
                                    {mod.icon}
                                    <span>{mod.name}</span>
                                </div>
                                <span style={{ color: 'var(--text-secondary)', fontSize: '0.77rem', lineHeight: 1.4 }}>
                                    {mod.desc}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>

                <div>
                    <h4
                        style={{
                            margin: '0 0 8px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '7px',
                            fontSize: '0.9rem',
                            color: 'var(--text-primary)',
                        }}
                    >
                        <FaBolt color="var(--accent-warning)" size={13} />
                        <span>{t('agenda.guideSyntaxSectionTitle', 'Tek Satırda Akıllı Giriş Sözdizimi')}</span>
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                        {syntaxItems.map((item) => (
                            <div
                                key={item.code}
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '3px',
                                    padding: '8px 11px',
                                    borderRadius: '10px',
                                    background: 'var(--glass-bg)',
                                    border: '1px solid var(--glass-border)',
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                                    {item.icon}
                                    <code
                                        style={{
                                            fontFamily: 'monospace',
                                            fontWeight: 700,
                                            fontSize: '0.8rem',
                                            color: 'var(--accent-primary)',
                                        }}
                                    >
                                        {item.code}
                                    </code>
                                </div>
                                <span style={{ color: 'var(--text-secondary)', fontSize: '0.79rem' }}>{item.desc}</span>
                            </div>
                        ))}
                    </div>
                </div>

                <div>
                    <h4
                        style={{
                            margin: '0 0 8px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '7px',
                            fontSize: '0.9rem',
                            color: 'var(--text-primary)',
                        }}
                    >
                        <FaKeyboard color="var(--accent-primary)" size={14} />
                        <span>{t('agenda.guideShortcutsSectionTitle', 'Klavye Kısayolları')}</span>
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {shortcutItems.map((sc) => (
                            <div
                                key={sc.keys}
                                style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: '10px',
                                    padding: '7px 11px',
                                    borderRadius: '9px',
                                    background: 'var(--glass-bg)',
                                    border: '1px solid var(--glass-border)',
                                }}
                            >
                                <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{sc.desc}</span>
                                <kbd
                                    style={{
                                        padding: '3px 8px',
                                        borderRadius: '6px',
                                        background: 'var(--bg-card)',
                                        border: '1px solid var(--glass-border)',
                                        fontFamily: 'monospace',
                                        fontSize: '0.76rem',
                                        fontWeight: 700,
                                        color: 'var(--text-primary)',
                                        whiteSpace: 'nowrap',
                                    }}
                                >
                                    {sc.keys}
                                </kbd>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </Modal>
    );
};

export default AgendaShortcutsModal;
