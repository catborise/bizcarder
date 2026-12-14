import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import AppRoutes from '../../app/AppRoutes';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key) => key }),
}));

vi.mock('framer-motion', () => ({
    motion: { div: ({ children }) => <div>{children}</div> },
    AnimatePresence: ({ children }) => <>{children}</>,
}));

let mockIsAuthenticated = false;
let mockUser = null;
let mockLoading = false;

vi.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: mockUser, isAuthenticated: mockIsAuthenticated, loading: mockLoading }),
}));

vi.mock('../../components/dashboard/Dashboard', () => ({
    default: () => <div data-testid="dashboard-page">Dashboard</div>,
}));
vi.mock('../../components/auth/Login', () => ({
    default: () => <div data-testid="login-page">Login</div>,
}));
vi.mock('../../components/cards/Contacts', () => ({
    default: () => <div data-testid="contacts-page">Contacts</div>,
}));
vi.mock('../../components/settings/Settings', () => ({
    default: () => <div data-testid="settings-page">Settings</div>,
}));
vi.mock('../../components/admin/UserManagement', () => ({
    default: () => <div data-testid="users-page">Users</div>,
}));
vi.mock('../../components/auth/AccessDenied', () => ({
    default: () => <div data-testid="access-denied-page">Access denied</div>,
}));
vi.mock('../../components/agenda/SharedAgendaView', () => ({
    default: () => <div data-testid="shared-agenda-page">Shared agenda</div>,
}));

const TestApp = ({ initialRoute }) => (
    <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes accountId={mockUser?.id} />
    </MemoryRouter>
);

describe('App routing', () => {
    beforeEach(() => {
        mockIsAuthenticated = false;
        mockUser = null;
        mockLoading = false;
    });

    it('renders without crashing at root route', async () => {
        render(<TestApp initialRoute="/" />);
        await waitFor(() => {
            expect(screen.getByTestId('dashboard-page')).toBeInTheDocument();
        });
    });

    it('renders login page at /login route', async () => {
        render(<TestApp initialRoute="/login" />);
        await waitFor(() => {
            expect(screen.getByTestId('login-page')).toBeInTheDocument();
        });
    });

    it('redirects unauthenticated users from /contacts to /login', async () => {
        mockIsAuthenticated = false;
        mockUser = null;

        render(<TestApp initialRoute="/contacts" />);
        await waitFor(() => {
            // ProtectedRoute uses Navigate to redirect to /login
            expect(screen.queryByTestId('contacts-page')).not.toBeInTheDocument();
            // Should render the login page after redirect
            expect(screen.getByTestId('login-page')).toBeInTheDocument();
        });
    });

    it('renders protected route when authenticated', async () => {
        mockIsAuthenticated = true;
        mockUser = { id: 1, role: 'admin', displayName: 'Test' };

        render(<TestApp initialRoute="/contacts" />);
        await waitFor(() => {
            expect(screen.getByTestId('contacts-page')).toBeInTheDocument();
        });
    });

    it('renders settings page when authenticated', async () => {
        mockIsAuthenticated = true;
        mockUser = { id: 1, role: 'admin', displayName: 'Test' };

        render(<TestApp initialRoute="/settings" />);
        await waitFor(() => {
            expect(screen.getByTestId('settings-page')).toBeInTheDocument();
        });
    });

    it('redirects a signed-in non-admin away from user management', async () => {
        mockIsAuthenticated = true;
        mockUser = { id: 2, role: 'user' };
        render(<TestApp initialRoute="/users" />);

        expect(await screen.findByTestId('access-denied-page')).toBeInTheDocument();
        expect(screen.queryByTestId('users-page')).not.toBeInTheDocument();
    });

    it('renders a shared agenda for a signed-out visitor', async () => {
        render(<TestApp initialRoute="/agenda/share/test-token" />);

        expect(await screen.findByTestId('shared-agenda-page')).toBeInTheDocument();
        expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
    });

    it('shows loading state while auth is being checked', () => {
        mockLoading = true;

        render(<TestApp initialRoute="/contacts" />);
        // ProtectedRoute should not show content or redirect while loading
        expect(screen.queryByTestId('contacts-page')).not.toBeInTheDocument();
        expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
    });
});
