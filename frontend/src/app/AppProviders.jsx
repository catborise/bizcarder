import { BrowserRouter } from 'react-router';
import { NotificationProvider } from '../context/NotificationContext';
import { AuthProvider } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import ErrorBoundary from '../components/shared/ErrorBoundary';

export default function AppProviders({ children }) {
    return (
        <ThemeProvider>
            <AuthProvider>
                <NotificationProvider>
                    <BrowserRouter>
                        <ErrorBoundary>{children}</ErrorBoundary>
                    </BrowserRouter>
                </NotificationProvider>
            </AuthProvider>
        </ThemeProvider>
    );
}
