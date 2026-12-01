import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BriefingModal from '../../components/agenda/BriefingModal';
import api from '../../api/axios';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key, opts) => (typeof opts === 'string' ? opts : opts?.defaultValue || key),
    }),
}));

vi.mock('../../api/axios', () => ({
    default: {
        get: vi.fn(),
        patch: vi.fn(),
        post: vi.fn(),
    },
}));

describe('BriefingModal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        api.get.mockResolvedValue({
            data: {
                date: '2026-12-09',
                weekStart: '2026-12-07',
                weekEnd: '2026-12-13',
                morning: {
                    todayCount: 2,
                    todayEntries: [],
                    overdueCount: 1,
                    overdueEntries: [
                        {
                            id: 50,
                            date: '2026-12-07',
                            content: 'Geciken teklif onayı',
                            status: 'open',
                        },
                    ],
                    unconfirmedCount: 1,
                    unconfirmedEntries: [
                        {
                            id: 51,
                            date: '2026-12-09',
                            timeSlot: '15:00',
                            proposedDate: '2026-12-10',
                            proposedTimeSlot: '16:30',
                            content: 'Teyitsiz müdür görüşmesi',
                            updatedAt: '2026-12-09T08:00:00Z',
                        },
                    ],
                    upcomingCritical: [],
                },
                weekly: {
                    stats: { total: 5, done: 3, open: 1, migrated: 1, cancelled: 0, completionRate: 75 },
                    dailyBreakdown: [{ date: '2026-12-09', total: 2, done: 1, open: 1 }],
                    mostRolledOver: [
                        { id: 52, date: '2026-12-09', content: 'Sürekli ertelenen arama', rolloverCount: 3 },
                    ],
                },
            },
        });
        api.patch.mockResolvedValue({ data: { id: 50, status: 'done' } });
        api.post.mockResolvedValue({ data: { id: 51, approvalStatus: 'approved' } });
    });

    it('renders morning briefing and allows 1-click completion of overdue task', async () => {
        const onMutated = vi.fn();
        render(
            <BriefingModal
                isOpen={true}
                onClose={vi.fn()}
                selectedDate="2026-12-09"
                activeOwnerId={null}
                isOwner={true}
                canWrite={true}
                onSelectDate={vi.fn()}
                onMutated={onMutated}
                showNotification={vi.fn()}
            />,
        );

        expect(await screen.findByText(/Geciken teklif onayı/)).toBeInTheDocument();
        expect(screen.getByText(/Teyitsiz müdür görüşmesi/)).toBeInTheDocument();
        expect(screen.getByText(/2026-12-10 16:30/)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Tamamla/i }));

        await waitFor(() => {
            expect(api.patch).toHaveBeenCalledWith('/api/agenda/entries/50', { status: 'done' }, { headers: {} });
            expect(onMutated).toHaveBeenCalled();
        });
    });

    it('switches to weekly summary tab and displays completion rate and rollover chains', async () => {
        render(
            <BriefingModal
                isOpen={true}
                onClose={vi.fn()}
                selectedDate="2026-12-09"
                activeOwnerId={null}
                isOwner={true}
                canWrite={true}
                onSelectDate={vi.fn()}
                onMutated={vi.fn()}
                showNotification={vi.fn()}
            />,
        );

        await screen.findByText(/Geciken teklif onayı/);
        fireEvent.click(screen.getByRole('button', { name: /Haftalık Özet/i }));

        expect(screen.getByText('%75')).toBeInTheDocument();
        expect(screen.getByText(/Sürekli ertelenen arama/)).toBeInTheDocument();
        expect(screen.getByText(/3x devir/)).toBeInTheDocument();
    });
});
