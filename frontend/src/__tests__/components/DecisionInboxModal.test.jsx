import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DecisionInboxModal from '../../components/agenda/DecisionInboxModal';
import api from '../../api/axios';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key, fallback) => fallback || key,
    }),
}));

vi.mock('../../api/axios', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
    },
}));

describe('DecisionInboxModal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        api.get.mockResolvedValue({
            data: {
                decisions: [
                    {
                        id: 10,
                        date: '2026-12-12',
                        timeSlot: '10:00',
                        proposedDate: '2026-12-13',
                        proposedTimeSlot: '14:30',
                        content: 'Genel Müdürlük brifingi',
                        approvalStatus: 'pending_approval',
                        approvalNote: 'Öğleden sonra uygun mu?',
                        updatedAt: '2026-12-01T10:00:00.000Z',
                        createdBy: { displayName: 'Ayşe Sekreter' },
                    },
                ],
            },
        });
        api.post.mockResolvedValue({ data: { id: 10, approvalStatus: 'approved' } });
    });

    it('renders pending decision and lets owner approve it', async () => {
        const onDecisionApplied = vi.fn();
        render(
            <DecisionInboxModal
                isOpen={true}
                onClose={vi.fn()}
                activeOwnerId={null}
                isOwner={true}
                onDecisionApplied={onDecisionApplied}
                showNotification={vi.fn()}
            />,
        );

        expect(await screen.findByText('Genel Müdürlük brifingi')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /^✅ Onayla$/i }));

        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith(
                '/api/agenda/entries/10/decision',
                { action: 'approve', expectedUpdatedAt: '2026-12-01T10:00:00.000Z' },
                { headers: {} },
            );
            expect(onDecisionApplied).toHaveBeenCalled();
        });
    });

    it('refreshes the approved list when an approval finishes after switching tabs', async () => {
        const approval = Promise.withResolvers();
        const entry = {
            id: 10,
            date: '2026-12-12',
            content: 'Onay bekleyen toplantı',
            approvalStatus: 'pending_approval',
        };
        api.get
            .mockResolvedValueOnce({ data: { decisions: [entry] } })
            .mockResolvedValueOnce({ data: { decisions: [] } })
            .mockResolvedValueOnce({ data: { decisions: [{ ...entry, approvalStatus: 'approved' }] } });
        api.post.mockReturnValueOnce(approval.promise);
        render(<DecisionInboxModal isOpen onClose={vi.fn()} activeOwnerId={null} isOwner />);

        await screen.findByText(entry.content);
        fireEvent.click(screen.getByRole('button', { name: /^✅ Onayla$/i }));
        fireEvent.click(screen.getByRole('button', { name: /Onaylananlar/i }));
        await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByText(entry.content)).not.toBeInTheDocument());

        approval.resolve({ data: { id: entry.id } });

        expect(await screen.findByText(entry.content)).toBeInTheDocument();
        expect(api.get).toHaveBeenLastCalledWith(
            '/api/agenda/decisions',
            expect.objectContaining({ params: expect.objectContaining({ status: 'approved', page: 1 }) }),
        );
    });

    it('lets owner propose a new time and apply reschedule', async () => {
        render(
            <DecisionInboxModal
                isOpen={true}
                onClose={vi.fn()}
                activeOwnerId={null}
                isOwner={true}
                onDecisionApplied={vi.fn()}
                showNotification={vi.fn()}
            />,
        );

        await screen.findByText('Genel Müdürlük brifingi');
        fireEvent.click(screen.getByRole('button', { name: /Yeni Saat Öner/i }));

        const noteInput = screen.getByPlaceholderText('Karar notu...');
        fireEvent.change(noteInput, { target: { value: '16:00 olsun' } });
        fireEvent.click(screen.getByRole('button', { name: /Saati Uygula ve Onayla/i }));

        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith(
                '/api/agenda/entries/10/decision',
                expect.objectContaining({
                    action: 'reschedule',
                    approvalNote: '16:00 olsun',
                }),
                { headers: {} },
            );
        });
    });

    it('hides executive decision buttons when isOwner is false', async () => {
        render(
            <DecisionInboxModal
                isOpen={true}
                onClose={vi.fn()}
                activeOwnerId={2}
                isOwner={false}
                onDecisionApplied={vi.fn()}
                showNotification={vi.fn()}
            />,
        );

        await screen.findByText('Genel Müdürlük brifingi');
        expect(screen.queryByRole('button', { name: /^✅ Onayla$/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^❌ Reddet$/i })).not.toBeInTheDocument();
    });
});
