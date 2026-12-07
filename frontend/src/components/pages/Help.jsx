import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../../context/AuthContext';
import {
    FaSearch,
    FaQuestionCircle,
    FaIdCard,
    FaQrcode,
    FaShieldAlt,
    FaChevronRight,
    FaChevronDown,
    FaLightbulb,
    FaSync,
    FaDatabase,
    FaCalendarAlt,
    FaUserTie,
    FaUserClock,
    FaCamera,
    FaPrint,
    FaCheckCircle,
} from 'react-icons/fa';

const Help = () => {
    const { t } = useTranslation('help');
    const { user } = useAuth();
    const isAdmin = user?.role === 'admin';

    const [searchTerm, setSearchTerm] = useState('');
    const [activeSection, setActiveSection] = useState('agenda-desk');
    const [expandedFaq, setExpandedFaq] = useState('agenda-desk-0');

    const roleGuides = [
        {
            id: 'executive',
            icon: <FaUserTie size={18} color="var(--accent-primary)" />,
            title: t('roles.executive.title'),
            goal: t('roles.executive.goal'),
            tips: t('roles.executive.tips', { returnObjects: true }) || [],
        },
        {
            id: 'assistant',
            icon: <FaUserClock size={18} color="var(--accent-warning)" />,
            title: t('roles.assistant.title'),
            goal: t('roles.assistant.goal'),
            tips: t('roles.assistant.tips', { returnObjects: true }) || [],
        },
        {
            id: 'fieldTeam',
            icon: <FaCamera size={18} color="var(--accent-success)" />,
            title: t('roles.fieldTeam.title'),
            goal: t('roles.fieldTeam.goal'),
            tips: t('roles.fieldTeam.tips', { returnObjects: true }) || [],
        },
    ];

    const routineSteps = [
        {
            key: 'morning',
            badge: t('routine.morning.badge'),
            title: t('routine.morning.title'),
            desc: t('routine.morning.desc'),
            accent: 'var(--accent-warning)',
        },
        {
            key: 'daytime',
            badge: t('routine.daytime.badge'),
            title: t('routine.daytime.title'),
            desc: t('routine.daytime.desc'),
            accent: 'var(--accent-primary)',
        },
        {
            key: 'evening',
            badge: t('routine.evening.badge'),
            title: t('routine.evening.title'),
            desc: t('routine.evening.desc'),
            accent: 'var(--accent-success)',
        },
    ];

    const helpSections = [
        {
            id: 'agenda-desk',
            title: t('sections.agendaDesk'),
            icon: <FaCalendarAlt />,
            items: [
                { q: t('faq.agendaQuickEntry.q'), a: t('faq.agendaQuickEntry.a') },
                { q: t('faq.agendaDecisionInbox.q'), a: t('faq.agendaDecisionInbox.a') },
                { q: t('faq.agendaBriefing.q'), a: t('faq.agendaBriefing.a') },
                { q: t('faq.agendaCalendarWebcal.q'), a: t('faq.agendaCalendarWebcal.a') },
                { q: t('faq.agendaDelegation.q'), a: t('faq.agendaDelegation.a') },
                { q: t('faq.agendaRolloverPrint.q'), a: t('faq.agendaRolloverPrint.a') },
            ],
        },
        {
            id: 'card-management',
            title: t('sections.cardManagement'),
            icon: <FaIdCard />,
            items: [
                { q: t('faq.howToAddCard.q'), a: t('faq.howToAddCard.a') },
                { q: t('faq.ocrToAgendaFollowup.q'), a: t('faq.ocrToAgendaFollowup.a') },
                { q: t('faq.howToExport.q'), a: t('faq.howToExport.a') },
            ],
        },
        {
            id: 'digital-card',
            title: t('sections.digitalCard'),
            icon: <FaQrcode />,
            items: [
                { q: t('faq.howToShare.q'), a: t('faq.howToShare.a') },
                { q: t('faq.whatIsVcard.q'), a: t('faq.whatIsVcard.a') },
                { q: t('faq.howReminders.q'), a: t('faq.howReminders.a') },
                { q: t('faq.howToLogNotes.q'), a: t('faq.howToLogNotes.a') },
            ],
        },
        {
            id: 'getting-started',
            title: t('sections.gettingStarted'),
            icon: <FaLightbulb />,
            items: [
                { q: t('faq.whatIsBizcarder.q'), a: t('faq.whatIsBizcarder.a') },
                { q: t('faq.howToInstall.q'), a: t('faq.howToInstall.a') },
            ],
        },
        {
            id: 'offline-mode',
            title: t('sections.offlineMode'),
            icon: <FaSync />,
            items: [{ q: t('faq.offlineUsage.q'), a: t('faq.offlineUsage.a') }],
        },
        {
            id: 'security',
            title: t('sections.security'),
            icon: <FaShieldAlt />,
            items: [
                { q: t('faq.dataSecurity.q'), a: t('faq.dataSecurity.a') },
                { q: t('faq.howToEnable2FA.q'), a: t('faq.howToEnable2FA.a') },
            ],
        },
        ...(isAdmin
            ? [
                  {
                      id: 'admin-backup',
                      title: t('sections.adminBackup'),
                      icon: <FaDatabase />,
                      items: [
                          { q: t('faq.howToBackup.q'), a: t('faq.howToBackup.a') },
                          { q: t('faq.howToRestore.q'), a: t('faq.howToRestore.a') },
                          { q: t('faq.howToResetAdmin.q'), a: t('faq.howToResetAdmin.a') },
                          { q: t('faq.howToAutoBackup.q'), a: t('faq.howToAutoBackup.a') },
                          { q: t('faq.howToUpgradePostgres.q'), a: t('faq.howToUpgradePostgres.a') },
                      ],
                  },
              ]
            : []),
    ];

    const filteredSections = searchTerm
        ? helpSections
              .map((s) => ({
                  ...s,
                  items: s.items.filter(
                      (i) =>
                          i.q.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          i.a.toLowerCase().includes(searchTerm.toLowerCase()),
                  ),
              }))
              .filter((s) => s.items.length > 0)
        : helpSections;

    return (
        <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="fade-in"
            style={{ maxWidth: '1220px', margin: '0 auto', padding: '20px 20px 48px' }}
        >
            {/* Hero Header */}
            <div style={{ textAlign: 'center', marginBottom: '36px' }}>
                <h1
                    style={{
                        fontSize: 'clamp(1.85rem, 4vw, 2.85rem)',
                        fontWeight: '900',
                        color: 'var(--text-primary)',
                        marginBottom: '10px',
                        letterSpacing: '-0.03em',
                    }}
                >
                    {t('heading')}
                </h1>
                <p
                    style={{
                        color: 'var(--text-secondary)',
                        fontSize: '1.02rem',
                        maxWidth: '700px',
                        margin: '0 auto 22px',
                    }}
                >
                    {t('subheading')}
                </p>

                {/* Search Bar + Print Guide Button */}
                <div
                    style={{
                        maxWidth: '720px',
                        margin: '0 auto',
                        display: 'flex',
                        gap: '10px',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <div style={{ flex: '1 1 320px', position: 'relative' }}>
                        <FaSearch
                            style={{
                                position: 'absolute',
                                left: '18px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                color: 'var(--text-tertiary)',
                            }}
                        />
                        <input
                            type="text"
                            placeholder={t('searchPlaceholder')}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            style={{
                                width: '100%',
                                padding: '14px 18px 14px 48px',
                                background: 'var(--glass-bg)',
                                border: '1px solid var(--glass-border)',
                                borderRadius: '14px',
                                fontSize: '0.98rem',
                                color: 'var(--text-primary)',
                                boxShadow: 'var(--glass-shadow)',
                                outline: 'none',
                            }}
                        />
                    </div>

                    <button
                        type="button"
                        onClick={() => window.print()}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '14px 18px',
                            borderRadius: '14px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-card)',
                            color: 'var(--text-primary)',
                            fontWeight: 700,
                            fontSize: '0.9rem',
                            cursor: 'pointer',
                            boxShadow: 'var(--glass-shadow)',
                        }}
                    >
                        <FaPrint color="var(--accent-primary)" />
                        <span>{t('printGuide')}</span>
                    </button>
                </div>
            </div>

            {/* Role-Based Quick Start Cards */}
            {!searchTerm && (
                <>
                    <div style={{ marginBottom: '28px' }}>
                        <h2
                            style={{
                                fontSize: '1.15rem',
                                fontWeight: 800,
                                color: 'var(--text-primary)',
                                marginBottom: '12px',
                            }}
                        >
                            {t('rolesTitle')}
                        </h2>
                        <div
                            style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                                gap: '16px',
                            }}
                        >
                            {roleGuides.map((role) => (
                                <div
                                    key={role.id}
                                    style={{
                                        background: 'var(--bg-card)',
                                        border: '1px solid var(--glass-border)',
                                        borderRadius: '16px',
                                        padding: '18px',
                                        boxShadow: 'var(--glass-shadow)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '10px',
                                    }}
                                >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <div
                                            style={{
                                                width: '36px',
                                                height: '36px',
                                                borderRadius: '10px',
                                                background: 'var(--glass-bg)',
                                                border: '1px solid var(--glass-border)',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                            }}
                                        >
                                            {role.icon}
                                        </div>
                                        <h3 style={{ margin: 0, fontSize: '1.02rem', color: 'var(--text-primary)' }}>
                                            {role.title}
                                        </h3>
                                    </div>
                                    <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                                        {role.goal}
                                    </p>
                                    <ul
                                        style={{
                                            margin: '4px 0 0',
                                            padding: 0,
                                            listStyle: 'none',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '7px',
                                        }}
                                    >
                                        {Array.isArray(role.tips) &&
                                            role.tips.map((tip, i) => (
                                                <li
                                                    key={i}
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'flex-start',
                                                        gap: '7px',
                                                        fontSize: '0.8rem',
                                                        lineHeight: 1.45,
                                                        color: 'var(--text-secondary)',
                                                    }}
                                                >
                                                    <FaCheckCircle
                                                        size={12}
                                                        color="var(--accent-success)"
                                                        style={{ marginTop: '3px', flexShrink: 0 }}
                                                    />
                                                    <span>{tip}</span>
                                                </li>
                                            ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Daily Routine Strip */}
                    <div style={{ marginBottom: '32px' }}>
                        <h2
                            style={{
                                fontSize: '1.15rem',
                                fontWeight: 800,
                                color: 'var(--text-primary)',
                                marginBottom: '12px',
                            }}
                        >
                            {t('routineTitle')}
                        </h2>
                        <div
                            style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                                gap: '14px',
                            }}
                        >
                            {routineSteps.map((step) => (
                                <div
                                    key={step.key}
                                    style={{
                                        background: 'var(--glass-bg)',
                                        border: '1px solid var(--glass-border)',
                                        borderTop: `3px solid ${step.accent}`,
                                        borderRadius: '14px',
                                        padding: '14px 16px',
                                    }}
                                >
                                    <div
                                        style={{
                                            fontSize: '0.7rem',
                                            fontWeight: 800,
                                            color: step.accent,
                                            letterSpacing: '0.04em',
                                            marginBottom: '4px',
                                        }}
                                    >
                                        {step.badge}
                                    </div>
                                    <div
                                        style={{
                                            fontSize: '0.95rem',
                                            fontWeight: 700,
                                            color: 'var(--text-primary)',
                                            marginBottom: '4px',
                                        }}
                                    >
                                        {step.title}
                                    </div>
                                    <div
                                        style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}
                                    >
                                        {step.desc}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </>
            )}

            {/* Main Detailed Module Guides */}
            <div
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 270px), 1fr))',
                    gap: '24px',
                    alignItems: 'start',
                }}
            >
                {/* Sidebar Navigation */}
                <aside
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                    }}
                >
                    {helpSections.map((section) => (
                        <button
                            key={section.id}
                            type="button"
                            onClick={() => setActiveSection(section.id)}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '12px',
                                padding: '13px 16px',
                                background: activeSection === section.id ? 'var(--accent-primary)' : 'var(--glass-bg)',
                                color: activeSection === section.id ? '#fff' : 'var(--text-primary)',
                                border: '1px solid var(--glass-border)',
                                borderRadius: '12px',
                                fontSize: '0.94rem',
                                fontWeight: '600',
                                cursor: 'pointer',
                                transition: 'all 0.2s ease',
                                textAlign: 'left',
                                boxShadow:
                                    activeSection === section.id
                                        ? '0 6px 16px rgba(var(--accent-primary-rgb), 0.28)'
                                        : 'none',
                            }}
                        >
                            <span style={{ fontSize: '1.1rem' }}>{section.icon}</span>
                            <span>{section.title}</span>
                            {activeSection === section.id && <FaChevronRight style={{ marginLeft: 'auto' }} />}
                        </button>
                    ))}
                </aside>

                {/* Content Area */}
                <section
                    style={{
                        gridColumn: 'span 2',
                        background: 'var(--glass-bg)',
                        backdropFilter: 'blur(20px)',
                        border: '1px solid var(--glass-border)',
                        borderRadius: '20px',
                        padding: '28px',
                        minHeight: '420px',
                        boxShadow: 'var(--glass-shadow)',
                    }}
                >
                    <AnimatePresence mode="wait">
                        {filteredSections.map((section) =>
                            activeSection === section.id || searchTerm ? (
                                <motion.div
                                    key={section.id}
                                    initial={{ opacity: 0, x: 16 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: -16 }}
                                    transition={{ duration: 0.25 }}
                                    style={{ marginBottom: searchTerm ? '28px' : 0 }}
                                >
                                    <div
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '12px',
                                            marginBottom: '20px',
                                        }}
                                    >
                                        <div
                                            style={{
                                                padding: '10px',
                                                background: 'rgba(var(--accent-primary-rgb), 0.1)',
                                                borderRadius: '10px',
                                                color: 'var(--accent-primary)',
                                                fontSize: '1.25rem',
                                            }}
                                        >
                                            {section.icon}
                                        </div>
                                        <h2 style={{ margin: 0, fontSize: '1.45rem', color: 'var(--text-primary)' }}>
                                            {section.title}
                                        </h2>
                                    </div>

                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                        {section.items.map((item, idx) => {
                                            const itemKey = `${section.id}-${idx}`;
                                            const isExpanded = expandedFaq === itemKey || Boolean(searchTerm);

                                            return (
                                                <div
                                                    key={idx}
                                                    style={{
                                                        background: 'rgba(var(--bg-card-rgb), 0.35)',
                                                        border: '1px solid var(--glass-border)',
                                                        borderRadius: '13px',
                                                        overflow: 'hidden',
                                                    }}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => setExpandedFaq(isExpanded ? null : itemKey)}
                                                        style={{
                                                            width: '100%',
                                                            padding: '16px 18px',
                                                            display: 'flex',
                                                            justifyContent: 'space-between',
                                                            alignItems: 'center',
                                                            gap: '12px',
                                                            background: 'transparent',
                                                            border: 'none',
                                                            color: 'var(--text-primary)',
                                                            fontSize: '0.98rem',
                                                            fontWeight: '600',
                                                            textAlign: 'left',
                                                            cursor: 'pointer',
                                                        }}
                                                    >
                                                        <span>{item.q}</span>
                                                        {isExpanded ? (
                                                            <FaChevronDown color="var(--accent-primary)" />
                                                        ) : (
                                                            <FaChevronRight color="var(--text-tertiary)" />
                                                        )}
                                                    </button>

                                                    <AnimatePresence>
                                                        {isExpanded && (
                                                            <motion.div
                                                                initial={{ height: 0, opacity: 0 }}
                                                                animate={{ height: 'auto', opacity: 1 }}
                                                                exit={{ height: 0, opacity: 0 }}
                                                                transition={{ duration: 0.25 }}
                                                            >
                                                                <div
                                                                    style={{
                                                                        padding: '0 18px 18px 18px',
                                                                        color: 'var(--text-secondary)',
                                                                        lineHeight: '1.65',
                                                                        fontSize: '0.92rem',
                                                                    }}
                                                                >
                                                                    <div
                                                                        style={{
                                                                            padding: '14px 16px',
                                                                            background: 'var(--bg-input)',
                                                                            borderRadius: '10px',
                                                                            borderLeft:
                                                                                '4px solid var(--accent-primary)',
                                                                            whiteSpace: 'pre-line',
                                                                        }}
                                                                    >
                                                                        {item.a}
                                                                    </div>
                                                                </div>
                                                            </motion.div>
                                                        )}
                                                    </AnimatePresence>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </motion.div>
                            ) : null,
                        )}
                    </AnimatePresence>

                    {filteredSections.length === 0 && (
                        <div style={{ textAlign: 'center', padding: '70px 0', opacity: 0.6 }}>
                            <FaQuestionCircle size={56} style={{ marginBottom: '16px' }} />
                            <h3>{t('notFound')}</h3>
                            <p>{t('notFoundHint')}</p>
                        </div>
                    )}
                </section>
            </div>

            {/* Quick Contact Footer */}
            <div
                style={{
                    marginTop: '44px',
                    padding: '30px',
                    background:
                        'linear-gradient(135deg, rgba(var(--accent-primary-rgb), 0.1), rgba(var(--accent-secondary-rgb), 0.1))',
                    borderRadius: '20px',
                    border: '1px solid var(--glass-border)',
                    textAlign: 'center',
                }}
            >
                <h3 style={{ color: 'var(--text-primary)', marginBottom: '8px' }}>{t('contactTitle')}</h3>
                <p style={{ color: 'var(--text-secondary)', marginBottom: '20px' }}>{t('contactDescription')}</p>
                <div style={{ display: 'flex', gap: '16px', justifyContent: 'center', flexWrap: 'wrap' }}>
                    <a
                        href="mailto:destek@bizcarder.com"
                        style={{
                            padding: '11px 22px',
                            background: 'var(--accent-primary)',
                            color: '#fff',
                            borderRadius: '10px',
                            textDecoration: 'none',
                            fontWeight: '600',
                            boxShadow: '0 6px 16px rgba(var(--accent-primary-rgb), 0.2)',
                        }}
                    >
                        {t('sendEmail')}
                    </a>
                    <a
                        href="/about"
                        style={{
                            padding: '11px 22px',
                            background: 'var(--glass-bg)',
                            color: 'var(--text-primary)',
                            borderRadius: '10px',
                            textDecoration: 'none',
                            border: '1px solid var(--glass-border)',
                            fontWeight: '600',
                        }}
                    >
                        {t('devTeam')}
                    </a>
                </div>
            </div>
        </motion.div>
    );
};

export default Help;
