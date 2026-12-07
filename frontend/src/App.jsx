import { lazy, Suspense, useState, useEffect, useRef } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, Navigate, useLocation, useNavigate } from 'react-router';
import { NotificationProvider, useNotification } from './context/NotificationContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import NotificationBanner from './components/layout/NotificationBanner';
import ProtectedRoute from './components/auth/ProtectedRoute';
import Login from './components/auth/Login';
import UserMenu from './components/layout/UserMenu';
import api, { API_URL } from './api/axios';
import { getPendingSync, clearSyncItem } from './utils/offlineStore';
import { ThemeProvider } from './context/ThemeContext';
import { useTranslation } from 'react-i18next';
import ErrorBoundary from './components/shared/ErrorBoundary';
import { AnimatePresence } from 'framer-motion';
import PageTransition from './components/layout/PageTransition';
import BottomNav from './components/layout/BottomNav';
import FAB from './components/layout/FAB';

// Eager imports (critical path)
import Dashboard from './components/dashboard/Dashboard';
const Contacts = lazy(() => import('./components/cards/Contacts'));
import { FaTrash, FaPlane, FaTimes, FaChartPie, FaUsers, FaAddressCard, FaBookOpen } from 'react-icons/fa';

// Lazy imports (infrequently visited pages)
const AgendaWorkspace = lazy(() => import('./components/agenda/AgendaWorkspace'));
const SharedAgendaView = lazy(() => import('./components/agenda/SharedAgendaView'));
const Settings = lazy(() => import('./components/settings/Settings'));
const Help = lazy(() => import('./components/pages/Help'));
const About = lazy(() => import('./components/pages/About'));
const MyCard = lazy(() => import('./components/mycard/MyCard'));
const ImportCards = lazy(() => import('./components/cards/ImportCards'));
const UserManagement = lazy(() => import('./components/admin/UserManagement'));
const ActivityLogs = lazy(() => import('./components/admin/ActivityLogs'));
const TrashBin = lazy(() => import('./components/admin/TrashBin'));
const ContactProfile = lazy(() => import('./components/cards/ContactProfile'));
const AccessDenied = lazy(() => import('./components/auth/AccessDenied'));

// AppContent bileşeni - useAuth hook'unu kullanmak için AuthProvider içinde olması gerek
const AppContent = () => {
    const { isAuthenticated, user } = useAuth();
    const syncAccountRef = useRef(user?.id);
    syncAccountRef.current = user?.id;
    const { showNotification } = useNotification();
    const { t } = useTranslation('pages');
    const location = useLocation();
    const navigate = useNavigate();
    const [isOnline, setIsOnline] = useState(navigator.onLine);
    const [deferredPrompt, setDeferredPrompt] = useState(null);
    const [showInstallBanner, setShowInstallBanner] = useState(false);
    const [settings, setSettings] = useState({
        companyName: 'BizCarder',
        companyLogo: '',
        companyIcon: '',
        footerText: '',
    });

    const isSyncingRef = useRef(false);

    const syncQueuedCards = async () => {
        if (!isAuthenticated || isSyncingRef.current) return;
        const accountId = user?.id;
        if (!accountId) return;
        const pending = await getPendingSync(accountId);
        if (pending.length === 0) return;

        isSyncingRef.current = true;
        showNotification(t('app.sync.syncing', { count: pending.length }), 'info');

        let syncedCount = 0;
        try {
            for (const item of pending) {
                if (syncAccountRef.current !== accountId) break;
                if (item.type === 'CREATE_CARD') {
                    const { data } = item;
                    const formDataToSync = new FormData();

                    // Reconstruct FormData — exclude binary blobs and explicitly formatted fields to prevent duplicates
                    const excludedKeys = new Set([
                        'frontBlob',
                        'backBlob',
                        'logoBlob',
                        'tags',
                        'reminderDate',
                        'newTagName',
                        'showNewTagInput',
                    ]);
                    Object.keys(data).forEach((key) => {
                        if (!excludedKeys.has(key) && data[key] !== undefined && data[key] !== null) {
                            formDataToSync.append(key, data[key]);
                        }
                    });

                    if (data.frontBlob) formDataToSync.append('frontImage', data.frontBlob, 'front.jpg');
                    if (data.backBlob) formDataToSync.append('backImage', data.backBlob, 'back.jpg');
                    if (data.logoBlob) formDataToSync.append('logoImage', data.logoBlob, 'logo.jpg');

                    // Additional CRM Fields (appended once)
                    if (data.tags) formDataToSync.append('tags', JSON.stringify(data.tags));
                    if (data.reminderDate) formDataToSync.append('reminderDate', data.reminderDate);

                    try {
                        await api.post('/api/cards', formDataToSync, {
                            headers: { 'Content-Type': 'multipart/form-data', 'X-Offline-Owner-Id': String(accountId) },
                        });
                        await clearSyncItem(item.id, accountId);
                        syncedCount++;
                    } catch (err) {
                        console.error('Sync Error for item', item.id, err);
                        if ([401, 403].includes(err.response?.status)) break;
                    }
                }
            }
            if (syncedCount > 0) {
                showNotification(t('app.sync.complete'), 'success');
            }
        } finally {
            isSyncingRef.current = false;
        }
    };

    useEffect(() => {
        const handleOnline = () => {
            setIsOnline(true);
            syncQueuedCards();
        };
        const handleOffline = () => setIsOnline(false);
        const handleBeforeInstallPrompt = (e) => {
            e.preventDefault();
            setDeferredPrompt(e);
            setShowInstallBanner(true);
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

        // Only sync once authenticated and online
        if (isAuthenticated && navigator.onLine) {
            syncQueuedCards();
        }

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isAuthenticated, user?.id]);

    useEffect(() => {
        const fetchSettings = async () => {
            try {
                const res = await api.get('/api/settings');
                setSettings(res.data);

                // Favicon'u güncelle
                if (res.data.companyIcon) {
                    const link = document.querySelector("link[rel*='icon']") || document.createElement('link');
                    link.type = 'image/x-icon';
                    link.rel = 'shortcut icon';
                    link.href = API_URL + res.data.companyIcon;
                    document.getElementsByTagName('head')[0].appendChild(link);
                }

                // Sayfa başlığını güncelle
                if (res.data.companyName) {
                    document.title = res.data.companyName;
                }
            } catch (err) {
                console.error('Global settings fetch error:', err);
            }
        };
        fetchSettings();
    }, []);

    const handleInstallClick = async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
            setDeferredPrompt(null);
            setShowInstallBanner(false);
        }
    };

    const navLinkStyle = (isActive) => ({
        color: isActive ? 'var(--accent-secondary)' : 'var(--text-secondary)',
        background: isActive ? 'linear-gradient(135deg, rgba(99,102,241,0.2), rgba(129,140,248,0.1))' : 'transparent',
        border: isActive ? '1px solid rgba(99,102,241,0.2)' : '1px solid transparent',
        borderRadius: '8px',
        padding: '6px 14px',
        fontSize: '0.875rem',
        fontWeight: isActive ? 600 : 400,
        textDecoration: 'none',
        transition: 'all 0.2s ease',
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
    });

    return (
        <div
            style={{
                minHeight: '100vh',
                width: '100%',
                paddingTop: !isOnline || showInstallBanner ? '50px' : '0',
                display: 'flex',
                flexDirection: 'column',
            }}
        >
            <a href="#main-content" className="skip-link">
                Skip to main content
            </a>
            {/* Offline Banner */}
            {!isOnline && (
                <div
                    style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        right: 0,
                        background: 'var(--accent-error)',
                        color: 'var(--bg-card)',
                        padding: '10px',
                        textAlign: 'center',
                        zIndex: 2000,
                        fontSize: '14px',
                        fontWeight: 'bold',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '10px',
                    }}
                >
                    <FaPlane /> {t('app.offline.banner')}
                </div>
            )}

            {/* PWA Install Banner */}
            {showInstallBanner && isOnline && (
                <div
                    style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        right: 0,
                        background: 'linear-gradient(135deg, var(--accent-primary), #1e40af)',
                        backdropFilter: 'blur(15px)',
                        color: 'white',
                        padding: '12px 24px',
                        zIndex: 2001,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        boxShadow: '0 4px 20px rgba(0,0,0,0.3)',
                        animation: 'slideDown 0.5s ease-out',
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                        <div style={{ fontSize: '24px' }}>📱</div>
                        <div>
                            <div style={{ fontWeight: 'bold', fontSize: '15px' }}>{t('app.pwa.installTitle')}</div>
                            <div style={{ fontSize: '12px', opacity: 0.9 }}>{t('app.pwa.installDescription')}</div>
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                        <button
                            onClick={handleInstallClick}
                            style={{
                                background: 'white',
                                color: 'var(--accent-primary)',
                                border: 'none',
                                padding: '8px 20px',
                                borderRadius: '10px',
                                fontWeight: '700',
                                cursor: 'pointer',
                                fontSize: '14px',
                                boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
                            }}
                        >
                            {t('app.pwa.installButton')}
                        </button>
                        <button
                            onClick={() => setShowInstallBanner(false)}
                            aria-label="Dismiss install banner"
                            style={{
                                background: 'rgba(255,255,255,0.2)',
                                border: 'none',
                                color: 'white',
                                cursor: 'pointer',
                                width: '32px',
                                height: '32px',
                                borderRadius: '50%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            <FaTimes />
                        </button>
                    </div>
                </div>
            )}
            {/* Premium Glassmorphism Navbar */}
            <nav className="top-nav">
                <div className="nav-container">
                    <div className="nav-brand-group">
                        <Link
                            to="/"
                            style={{
                                fontSize: '1.5rem',
                                fontWeight: '700',
                                color: 'var(--text-primary)',
                                textShadow: '0 2px 8px rgba(0,0,0,0.1)',
                                letterSpacing: '-0.02em',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '12px',
                                minWidth: 0,
                            }}
                        >
                            {settings.companyLogo ? (
                                <img
                                    src={`${API_URL}${settings.companyLogo}`}
                                    alt={t('app.nav.logoAlt')}
                                    style={{
                                        height: '35px',
                                        borderRadius: '6px',
                                        background: 'var(--bg-card)',
                                        padding: '3px',
                                        border: '1px solid var(--glass-border)',
                                        boxShadow: 'var(--glass-shadow)',
                                        flexShrink: 0,
                                    }}
                                />
                            ) : (
                                <span style={{ fontSize: '1.8rem', flexShrink: 0 }}>🏢</span>
                            )}
                            <span className="navbar-logo-text">
                                {settings.companyName || t('app.nav.defaultBrand')}
                            </span>
                        </Link>
                        <div className="nav-links">
                            <Link to="/" style={navLinkStyle(location.pathname === '/')}>
                                <FaChartPie size={18} />
                                <span className="hide-on-mobile">{t('app.nav.dashboard')}</span>
                            </Link>
                            <Link to="/agenda" style={navLinkStyle(location.pathname.startsWith('/agenda'))}>
                                <FaBookOpen size={18} />
                                <span>{t('app.nav.agenda', 'Ajanda')}</span>
                            </Link>
                            <Link to="/contacts" style={navLinkStyle(location.pathname === '/contacts')}>
                                <FaUsers size={18} />
                                <span>{t('app.nav.contacts')}</span>
                            </Link>
                            <Link to="/my-card" style={navLinkStyle(location.pathname === '/my-card')}>
                                <FaAddressCard size={18} />
                                <span className="hide-on-mobile">{t('app.nav.myCard')}</span>
                            </Link>
                        </div>
                    </div>
                    <div className="nav-actions">
                        {isAuthenticated && (
                            <Link
                                to="/trash"
                                className="trash-link-nav hide-on-mobile-nav"
                                style={{
                                    color: 'var(--text-secondary)',
                                    padding: '0.5rem',
                                    borderRadius: '8px',
                                    transition: 'all 0.2s ease',
                                    fontSize: '1.2rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                }}
                                onMouseEnter={(e) => {
                                    e.currentTarget.style.background = 'var(--glass-bg-hover)';
                                    e.currentTarget.style.color = 'var(--text-primary)';
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.background = 'transparent';
                                    e.currentTarget.style.color = 'var(--text-secondary)';
                                }}
                                title={t('app.nav.trashBin')}
                                aria-label={t('app.nav.trashBin')}
                            >
                                <FaTrash />
                            </Link>
                        )}
                        {isAuthenticated ? (
                            <UserMenu />
                        ) : (
                            <Link
                                to="/login"
                                style={{
                                    padding: '10px 24px',
                                    borderRadius: '12px',
                                    background:
                                        'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
                                    color: 'white',
                                    fontWeight: '600',
                                    boxShadow: '0 4px 15px rgba(var(--accent-primary-rgb), 0.3)',
                                    transition: 'all 0.3s ease',
                                }}
                            >
                                {t('app.nav.login')}
                            </Link>
                        )}
                    </div>
                </div>
            </nav>

            {/* Main Content Area */}
            <main id="main-content">
                <Suspense
                    fallback={
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'center',
                                alignItems: 'center',
                                minHeight: '50vh',
                            }}
                        >
                            <div className="page-loader" />
                        </div>
                    }
                >
                    <AnimatePresence mode="wait">
                        <Routes location={location} key={`${user?.id || 'guest'}:${location.pathname}`}>
                            <Route
                                path="/"
                                element={
                                    <PageTransition>
                                        <Dashboard />
                                    </PageTransition>
                                }
                            />
                            <Route
                                path="/login"
                                element={
                                    <PageTransition>
                                        <Login />
                                    </PageTransition>
                                }
                            />
                            <Route
                                path="/contacts"
                                element={
                                    <ProtectedRoute>
                                        <PageTransition>
                                            <Contacts />
                                        </PageTransition>
                                    </ProtectedRoute>
                                }
                            />
                            <Route
                                path="/agenda"
                                element={
                                    <ProtectedRoute>
                                        <PageTransition>
                                            <AgendaWorkspace />
                                        </PageTransition>
                                    </ProtectedRoute>
                                }
                            />
                            <Route
                                path="/agenda/share/:token"
                                element={
                                    <PageTransition>
                                        <SharedAgendaView />
                                    </PageTransition>
                                }
                            />
                            <Route
                                path="/logs"
                                element={
                                    <ProtectedRoute>
                                        <PageTransition>
                                            <ActivityLogs />
                                        </PageTransition>
                                    </ProtectedRoute>
                                }
                            />
                            <Route
                                path="/trash"
                                element={
                                    <ProtectedRoute>
                                        <PageTransition>
                                            <TrashBin />
                                        </PageTransition>
                                    </ProtectedRoute>
                                }
                            />
                            <Route
                                path="/users"
                                element={
                                    <ProtectedRoute requireAdmin>
                                        <PageTransition>
                                            <UserManagement />
                                        </PageTransition>
                                    </ProtectedRoute>
                                }
                            />
                            <Route
                                path="/settings"
                                element={
                                    <ProtectedRoute>
                                        <PageTransition>
                                            <Settings />
                                        </PageTransition>
                                    </ProtectedRoute>
                                }
                            />
                            <Route
                                path="/my-card"
                                element={
                                    <ProtectedRoute>
                                        <PageTransition>
                                            <MyCard />
                                        </PageTransition>
                                    </ProtectedRoute>
                                }
                            />
                            <Route
                                path="/import"
                                element={
                                    <ProtectedRoute>
                                        <PageTransition>
                                            <ImportCards />
                                        </PageTransition>
                                    </ProtectedRoute>
                                }
                            />
                            <Route
                                path="/about"
                                element={
                                    <PageTransition>
                                        <About />
                                    </PageTransition>
                                }
                            />
                            <Route
                                path="/help"
                                element={
                                    <PageTransition>
                                        <Help />
                                    </PageTransition>
                                }
                            />
                            <Route
                                path="/access-denied"
                                element={
                                    <PageTransition>
                                        <AccessDenied />
                                    </PageTransition>
                                }
                            />
                            {/* Public Route for Business Card Sharing (using token) */}
                            <Route
                                path="/contact-profile/:token"
                                element={
                                    <PageTransition>
                                        <ContactProfile />
                                    </PageTransition>
                                }
                            />
                            {/* Catch-all fallback for unknown routes */}
                            <Route path="*" element={<Navigate to="/" replace />} />
                        </Routes>
                    </AnimatePresence>
                </Suspense>
            </main>

            {isAuthenticated && <BottomNav />}
            {isAuthenticated && <FAB onClick={() => navigate('/contacts', { state: { openAddCard: true } })} />}

            {/* Ultra-Compact Footer */}
            <footer
                style={{
                    padding: '0.6rem 2rem',
                    marginTop: 'auto',
                    borderTop: '1px solid var(--glass-border)',
                    background: 'var(--glass-bg)',
                    backdropFilter: 'blur(10px)',
                    color: 'var(--text-tertiary)',
                    fontSize: '0.75rem',
                }}
            >
                <div
                    style={{
                        maxWidth: '1400px',
                        margin: '0 auto',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                    }}
                >
                    <div>{settings.footerText || t('app.footer.defaultCopyright')}</div>
                    <div style={{ display: 'flex', gap: '20px' }}>
                        <Link to="/about" style={{ color: 'inherit', textDecoration: 'none' }}>
                            {t('app.footer.about')}
                        </Link>
                        {isAuthenticated && (
                            <Link to="/help" style={{ color: 'inherit', textDecoration: 'none' }}>
                                {t('app.footer.help')}
                            </Link>
                        )}
                    </div>
                </div>
            </footer>

            <NotificationBanner />
        </div>
    );
};

function App() {
    return (
        <ThemeProvider>
            <AuthProvider>
                <NotificationProvider>
                    <Router>
                        <ErrorBoundary>
                            <AppContent />
                        </ErrorBoundary>
                    </Router>
                </NotificationProvider>
            </AuthProvider>
        </ThemeProvider>
    );
}

export default App;
