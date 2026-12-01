import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CalendarIntegrationModal from '../../components/agenda/CalendarIntegrationModal';
import api from '../../api/axios';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key, opts) => (typeof opts === 'string' ? opts : opts?.defaultValue || key),
    }),
}));

vi.mock('../../api/axios', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        delete: vi.fn(),
    },
    API_URL: 'https://crm.example.com',
}));

describe('CalendarIntegrationModal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        api.get.mockImplementation((url) => {
            if (url === '/api/agenda/free-busy') {
                return Promise.resolve({
                    data: {
                        days: [
                            {
                                date: '2026-12-02',
                                busyBlocks: [
                                    {
                                        startTime: '10:00',
                                        endTime: '11:00',
                                        isPrivate: false,
                                        title: 'Bütçe toplantısı',
                                    },
                                ],
                                freeBlocks: [
                                    { startTime: '08:00', endTime: '10:00', durationMinutes: 120 },
                                    { startTime: '11:00', endTime: '19:00', durationMinutes: 480 },
                                ],
                            },
                        ],
                    },
                });
            }
            if (url === '/api/agenda/calendar-feed') {
                return Promise.resolve({ data: { enabled: false } });
            }
            return Promise.resolve({ data: {} });
        });
        api.post.mockResolvedValue({
            data: {
                enabled: true,
                token: 'a'.repeat(64),
                feedPath: `/api/public/agenda/calendar/${'a'.repeat(64)}.ics`,
            },
        });
        api.delete.mockResolvedValue({ data: { enabled: false } });
    });

    it('renders free/busy blocks on open', async () => {
        render(
            <CalendarIntegrationModal
                isOpen={true}
                onClose={vi.fn()}
                selectedDate="2026-12-02"
                activeOwnerId={null}
                isOwner={true}
                showNotification={vi.fn()}
            />,
        );

        expect(await screen.findByText(/Bütçe toplantısı/)).toBeInTheDocument();
        expect(screen.getByText(/08:00–10:00 \(120 dk\)/)).toBeInTheDocument();
    });

    it('generates and revokes WebCal subscription link for owner', async () => {
        render(
            <CalendarIntegrationModal
                isOpen={true}
                onClose={vi.fn()}
                selectedDate="2026-12-02"
                activeOwnerId={null}
                isOwner={true}
                showNotification={vi.fn()}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: /Outlook \/ Google Aboneliği/i }));

        const genBtn = await screen.findByRole('button', { name: /Abonelik Bağlantısı Oluştur/i });
        fireEvent.click(genBtn);

        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith('/api/agenda/calendar-feed', {}, { headers: {} });
            expect(
                screen.getByDisplayValue(`https://crm.example.com/api/public/agenda/calendar/${'a'.repeat(64)}.ics`),
            ).toBeInTheDocument();
        });

        const revokeBtn = screen.getByRole('button', { name: /Aboneliği İptal Et/i });
        fireEvent.click(revokeBtn);

        await waitFor(() => {
            expect(api.delete).toHaveBeenCalledWith('/api/agenda/calendar-feed', { headers: {} });
        });
    });
});
