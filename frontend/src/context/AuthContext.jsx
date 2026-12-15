import { createContext, useState, useContext, useEffect, useRef } from 'react';
import api from '../api/axios';
import { resolveApiError } from '../utils/apiError';
import { clearOfflineStore } from '../utils/offlineStore';
import { clearDraft } from '../utils/cardDraftStore';
import { normalizeAccountId } from '../utils/accountScope';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
    const resolveErrorMessage = (responseData, fallbackKey) => resolveApiError(responseData, fallbackKey);
    const [user, setUser] = useState(null);
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [loading, setLoading] = useState(true);

    const accountId = isAuthenticated ? normalizeAccountId(user?.id) : null;
    const currentAccount = useRef(accountId);
    currentAccount.current = accountId;
    const authCheck = useRef(0);
    const loggingOut = useRef(false);

    // Oturum kontrolü
    const checkAuth = async () => {
        if (loggingOut.current) return false;
        const request = ++authCheck.current;
        try {
            const response = await api.get('/auth/me');
            if (request !== authCheck.current) return false;
            if (response.data.isAuthenticated) {
                setUser(response.data.user);
                setIsAuthenticated(true);
                return true;
            } else {
                setUser(null);
                setIsAuthenticated(false);
                return false;
            }
        } catch {
            if (request !== authCheck.current) return false;
            setUser(null);
            setIsAuthenticated(false);
            return false;
        } finally {
            if (request === authCheck.current) setLoading(false);
        }
    };

    // App yüklendiğinde oturum kontrolü yap
    useEffect(() => {
        checkAuth();
    }, []);

    // Yerel giriş
    const loginLocal = async (username, password, token) => {
        try {
            const payload = token ? { username, password, token } : { username, password };
            const response = await api.post('/auth/local/login', payload);

            if (response.data?.requires2FA) {
                return {
                    success: false,
                    requires2FA: true,
                    error: resolveErrorMessage(response.data, 'auth:loginFailed'),
                };
            }

            if (response.data?.success) {
                authCheck.current += 1;
                setUser(response.data.user);
                setIsAuthenticated(true);
                setLoading(false);
                return { success: true };
            }

            return {
                success: false,
                error: resolveErrorMessage(response.data, 'auth:loginFailed'),
            };
        } catch (error) {
            return {
                success: false,
                error: resolveErrorMessage(error.response?.data, 'auth:loginFailed'),
            };
        }
    };

    // Yerel kayıt
    const registerLocal = async (username, email, password, displayName) => {
        try {
            const response = await api.post('/auth/local/register', {
                username,
                email,
                password,
                displayName,
            });

            if (response.data?.success) {
                // Eğer onay bekleniyorsa, kullanıcı girişi yapma
                if (response.data.pendingApproval) {
                    return {
                        success: true,
                        pendingApproval: true,
                        message: response.data.message,
                    };
                }

                // Normal akış (otomatik giriş varsa)
                if (response.data.user) {
                    authCheck.current += 1;
                    setUser(response.data.user);
                    setIsAuthenticated(true);
                    setLoading(false);
                }
                return { success: true };
            }

            return {
                success: false,
                error: resolveErrorMessage(response.data, 'auth:registrationFailed'),
            };
        } catch (error) {
            return {
                success: false,
                error: resolveErrorMessage(error.response?.data, 'auth:registrationFailed'),
            };
        }
    };

    const verifySaml2FA = async (token) => {
        try {
            await api.post('/auth/saml/verify-2fa', { token });
            const success = await checkAuth();
            return { success, error: success ? undefined : resolveErrorMessage(null, 'auth:loginFailed') };
        } catch (error) {
            return { success: false, error: resolveErrorMessage(error.response?.data, 'auth:loginFailed') };
        }
    };

    // Clear local state even when the server cannot be reached during logout.
    const logout = async () => {
        if (loggingOut.current) return;
        loggingOut.current = true;
        authCheck.current += 1;
        setUser(null);
        setIsAuthenticated(false);
        setLoading(false);
        let logoutUrl;
        try {
            const response = await api.post('/auth/logout');
            logoutUrl = response.data.logoutUrl;
        } catch (error) {
            console.error('Logout error:', error);
        } finally {
            clearDraft(accountId);
            await clearOfflineStore(accountId).catch((error) => console.error('Offline cleanup failed:', error));
            loggingOut.current = false;
        }
        if (logoutUrl) window.location.href = logoutUrl;
    };

    useEffect(() => {
        const expired = (event) => {
            if (loggingOut.current) return;
            const requestedAccount = normalizeAccountId(event.detail?.accountId);
            if (requestedAccount !== null && requestedAccount !== currentAccount.current) return;
            authCheck.current += 1;
            setLoading(false);
            setUser(null);
            setIsAuthenticated(false);
        };
        window.addEventListener('auth-expired', expired);
        return () => window.removeEventListener('auth-expired', expired);
    }, []);

    const value = {
        accountId,
        user,
        isAuthenticated,
        loading,
        loginLocal,
        verifySaml2FA,
        registerLocal,
        logout,
        checkAuth,
    };

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};
