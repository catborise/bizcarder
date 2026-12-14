import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router';
import { AnimatePresence } from 'framer-motion';
import Dashboard from '../components/dashboard/Dashboard';
import Login from '../components/auth/Login';
import ProtectedRoute from '../components/auth/ProtectedRoute';
import PageTransition from '../components/layout/PageTransition';

const Contacts = lazy(() => import('../components/cards/Contacts'));

const AgendaWorkspace = lazy(() => import('../components/agenda/AgendaWorkspace'));
const SharedAgendaView = lazy(() => import('../components/agenda/SharedAgendaView'));
const Settings = lazy(() => import('../components/settings/Settings'));
const Help = lazy(() => import('../components/pages/Help'));
const About = lazy(() => import('../components/pages/About'));
const MyCard = lazy(() => import('../components/mycard/MyCard'));
const ImportCards = lazy(() => import('../components/cards/ImportCards'));
const UserManagement = lazy(() => import('../components/admin/UserManagement'));
const ActivityLogs = lazy(() => import('../components/admin/ActivityLogs'));
const TrashBin = lazy(() => import('../components/admin/TrashBin'));
const ContactProfile = lazy(() => import('../components/cards/ContactProfile'));
const AccessDenied = lazy(() => import('../components/auth/AccessDenied'));

export default function AppRoutes({ accountId }) {
    const location = useLocation();
    return (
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
                <Routes location={location} key={`${accountId || 'guest'}:${location.pathname}`}>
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
    );
}
