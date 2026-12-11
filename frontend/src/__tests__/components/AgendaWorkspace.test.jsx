import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AgendaWorkspace from '../../components/agenda/AgendaWorkspace';
import api from '../../api/axios';

vi.mock('../../api/axios', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        patch: vi.fn(),
        delete: vi.fn(),
    },
    API_URL: 'http://localhost:5000',
}));

const mockUser = { id: 1, username: 'ayse', displayName: 'Ayşe Sekreter', role: 'user' };
const mockShowNotification = vi.fn();
const mockT = (key, fallback) => (typeof fallback === 'string' ? fallback : fallback?.defaultValue || key);
const mockI18n = { language: 'tr' };

vi.mock('../../context/AuthContext', () => ({
    useAuth: () => ({
        user: mockUser,
        isAuthenticated: true,
    }),
}));

vi.mock('../../context/NotificationContext', () => ({
    useNotification: () => ({
        showNotification: mockShowNotification,
    }),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: mockT,
        i18n: mockI18n,
    }),
}));

describe('AgendaWorkspace Component', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders daily spread, 12-month tabs, and creates an inline entry with @Contact autocomplete', async () => {
        api.get.mockImplementation((url) => {
            if (url.startsWith('/api/agenda/day/')) {
                return Promise.resolve({
                    data: {
                        owner: { id: 1, username: 'ayse', displayName: 'Ayşe Sekreter' },
                        access: { ownerId: 1, actorUserId: 1, isOwner: true, isDelegate: false, permission: 'owner' },
                        page: {
                            id: 10,
                            ownerId: 1,
                            date: '2026-11-24',
                            freeformNotes: 'Genel Müdür toplantı notları',
                            privateNotes: 'Özel şifre notu',
                            version: 1,
                        },
                        entries: [
                            {
                                id: 101,
                                ownerId: 1,
                                createdByUserId: 1,
                                date: '2026-11-24',
                                timeSlot: '09:30',
                                entryType: 'schedule',
                                content: 'Yönetim kurulu hazırlığı',
                                status: 'open',
                                isPrivate: false,
                                contactLinks: [{ id: 1, cardId: 5, displayNameSnapshot: 'Ahmet Yılmaz' }],
                                tags: [{ id: 2, name: 'finans', color: '#10b981' }],
                            },
                        ],
                    },
                });
            }
            if (url.startsWith('/api/agenda/year-overview/')) {
                return Promise.resolve({
                    data: {
                        year: 2026,
                        months: [{ month: 11, totalEntries: 1, openEntries: 1, doneEntries: 0, activeDays: 1 }],
                        days: { '2026-11-24': { total: 1, open: 1, done: 0, hasNotes: true } },
                    },
                });
            }
            if (url === '/api/agenda/delegations') {
                return Promise.resolve({
                    data: {
                        outgoing: [],
                        incoming: [],
                        colleagues: [{ id: 2, username: 'burcu', displayName: 'Burcu Vekil' }],
                    },
                });
            }
            if (url.startsWith('/api/cards')) {
                return Promise.resolve({
                    data: {
                        cards: [
                            { id: 5, firstName: 'Ahmet', lastName: 'Yılmaz', company: 'Yılmaz A.Ş.', title: 'CEO' },
                        ],
                    },
                });
            }
            if (url === '/api/tags') {
                return Promise.resolve({
                    data: [{ id: 2, name: 'finans', color: '#10b981' }],
                });
            }
            return Promise.resolve({ data: {} });
        });

        api.post.mockResolvedValue({
            data: {
                id: 102,
                fromDate: '2026-11-24',
                toDate: '2026-11-25',
                migratedCount: 1,
                sourceIds: [101],
                createdCloneIds: [102],
                undoToken: 'tok-rollover-101',
            },
        });

        render(<AgendaWorkspace />);

        await waitFor(() => {
            expect(screen.getByText('Yönetim kurulu hazırlığı')).toBeInTheDocument();
        });

        // Owner sees Private Scratchpad tab and Share/Delegation buttons
        expect(screen.getByText(/Özel Karalama/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/Sayfayı Paylaş/i)).toBeInTheDocument();
        expect(screen.getByText(/Vekâlet \/ İzin/i)).toBeInTheDocument();

        // Type @Ahmet to trigger contact autocomplete
        const quickInput = screen.getByLabelText('Hızlı ajanda satırı ekle');
        fireEvent.change(quickInput, { target: { value: '14:00 @Ahmet' } });

        const suggestionBtn = await screen.findByText(/Ahmet Yılmaz/i, { selector: 'strong' });
        fireEvent.click(suggestionBtn);

        // Submit the inline entry
        const addBtn = screen.getByText('Ajandaya Yaz');
        fireEvent.click(addBtn);

        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith(
                '/api/agenda/entries',
                expect.objectContaining({
                    contactIds: [5],
                }),
                expect.any(Object),
            );
        });

        // Click "Açıkları Yarına Devret"
        const migrateBtn = screen.getByText(/Açıkları Yarına Devret/i);
        fireEvent.click(migrateBtn);

        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith(
                '/api/agenda/entries/migrate-unfinished',
                expect.objectContaining({ fromDate: expect.any(String) }),
                expect.any(Object),
            );
        });

        // 10-second Rollover Undo banner appears and clicking "Devri Geri Al" calls /api/agenda/entries/undo-migrate
        const undoMigrateBtn = await screen.findByText(/Devri Geri Al/i);
        fireEvent.click(undoMigrateBtn);

        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith(
                '/api/agenda/entries/undo-migrate',
                expect.objectContaining({
                    undoToken: 'tok-rollover-101',
                }),
                expect.any(Object),
            );
        });

        // Click "Yazdır / PDF" to open AgendaPrintModal
        const printBtn = screen.getByText(/Yazdır \/ PDF/i);
        fireEvent.click(printBtn);

        expect(
            await screen.findByText(/Ajanda Yaprağı Yazdır & Kurumsal PDF Çıktısı/i, {}, { timeout: 3000 }),
        ).toBeInTheDocument();
        await waitFor(() => {
            expect(screen.getByText(/Günlük Ajanda Yaprağı \(1 Gün\)/i)).toBeInTheDocument();
            expect(screen.getByText(/Haftalık Program \(7 Gün\)/i)).toBeInTheDocument();
            expect(screen.getByText(/Kurumsal PDF İndir/i)).toBeInTheDocument();
            expect(screen.getByText(/'HİZMETE ÖZEL \/ GİZLİ' Filigranı Ekle/i)).toBeInTheDocument();
        });

        fireEvent.keyDown(document, { key: 'Escape' });

        // Open Shortcuts Guide Modal via header "?" button
        const shortcutsBtn = screen.getByLabelText(/Kısayol Rehberi/i);
        fireEvent.click(shortcutsBtn);
        expect(screen.getByText(/Sekreter Hızlı Giriş Sözdizimi & Klavye Kısayolları/i)).toBeInTheDocument();

        // Owner sees Audit History button ("İşlem Geçmişi")
        expect(screen.getByLabelText(/İşlem Geçmişi/i)).toBeInTheDocument();
    });

    it('keeps the date filter focused when a filtered search is pending or fails', async () => {
        const filteredSearch = Promise.withResolvers();
        api.get.mockImplementation((url, config) => {
            if (url === '/api/agenda/search') {
                if (config.params.has('fromDate')) return filteredSearch.promise;
                return Promise.resolve({ data: { entries: [{ id: 1, date: '2026-11-24', content: 'İlk sonuç' }] } });
            }
            return Promise.resolve({ data: {} });
        });

        render(<AgendaWorkspace />);
        const search = screen.getByPlaceholderText('Ajandada ara... (Ctrl+K)');
        fireEvent.change(search, { target: { value: 'toplantı' } });
        fireEvent.submit(search.closest('form'));
        expect(await screen.findByText(/İlk sonuç/)).toBeInTheDocument();

        const dateFilter = screen.getByRole('combobox', { name: 'Arama Tarih Aralığı' });
        dateFilter.focus();
        fireEvent.change(dateFilter, { target: { value: 'month' } });
        expect(dateFilter).toHaveFocus();
        expect(screen.getByText('Yükleniyor...')).toBeInTheDocument();
        expect(screen.queryByText(/İlk sonuç/)).not.toBeInTheDocument();

        filteredSearch.reject(new Error('request failed'));

        expect(await screen.findByRole('alert')).toHaveTextContent('Arama yapılamadı.');
        expect(dateFilter).toHaveFocus();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(dateFilter).not.toBeInTheDocument();
    });

    it('enforces Substitute (Vekâlet) UI restrictions: shows banner and hides private scratchpad, share, and delegation buttons', async () => {
        api.get.mockImplementation((url) => {
            if (url.startsWith('/api/agenda/day/')) {
                return Promise.resolve({
                    data: {
                        owner: { id: 9, username: 'fatma', displayName: 'Fatma Asıl Sekreter' },
                        access: {
                            ownerId: 9,
                            actorUserId: 1,
                            isOwner: false,
                            isDelegate: true,
                            permission: 'write',
                            handoverNote: 'Cuma gününe kadar izindeyim',
                        },
                        page: {
                            id: 22,
                            ownerId: 9,
                            date: '2026-11-24',
                            freeformNotes: 'Ortak sağ sayfa notu',
                            version: 1,
                        },
                        entries: [
                            {
                                id: 201,
                                ownerId: 9,
                                createdByUserId: 1,
                                createdBy: { id: 1, username: 'ayse', displayName: 'Ayşe Sekreter' },
                                date: '2026-11-24',
                                timeSlot: '11:00',
                                entryType: 'call',
                                content: 'Vekil tarafından alınan çağrı',
                                status: 'open',
                                isPrivate: false,
                                contactLinks: [],
                                tags: [],
                            },
                        ],
                    },
                });
            }
            return Promise.resolve({ data: { months: [], days: {}, outgoing: [], incoming: [], colleagues: [] } });
        });

        render(<AgendaWorkspace />);

        await waitFor(() => {
            expect(screen.getByText(/Vekâlet Modu/i)).toBeInTheDocument();
        });

        expect(screen.getByText(/Cuma gününe kadar izindeyim/i)).toBeInTheDocument();
        expect(screen.getByText(/Vekâleten: Ayşe Sekreter/i)).toBeInTheDocument();

        // Private scratchpad tab, Share button, Delegation button, and Audit History button must be hidden in substitute mode
        expect(screen.queryByText(/Özel Karalama/i)).not.toBeInTheDocument();
        expect(screen.queryByLabelText(/Sayfayı Paylaş/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/Vekâlet \/ İzin/i)).not.toBeInTheDocument();
        expect(screen.queryByLabelText(/İşlem Geçmişi/i)).not.toBeInTheDocument();
    });

    it('renders P0 due reminders inbox, time conflict warning badge, inline edit form, and selective rollover panel', async () => {
        api.get.mockImplementation((url) => {
            if (url.startsWith('/api/agenda/day/')) {
                return Promise.resolve({
                    data: {
                        owner: { id: 1, username: 'ayse', displayName: 'Ayşe Sekreter' },
                        access: { ownerId: 1, actorUserId: 1, isOwner: true, isDelegate: false, permission: 'owner' },
                        page: { id: 10, ownerId: 1, date: '2026-11-25', freeformNotes: '', version: 1 },
                        dueReminders: [
                            {
                                id: 301,
                                ownerId: 1,
                                createdByUserId: 1,
                                date: '2026-11-25',
                                content: 'Bakanlık geri araması',
                                status: 'open',
                                reminderAt: new Date(Date.now() - 60000).toISOString(),
                            },
                        ],
                        entries: [
                            {
                                id: 301,
                                ownerId: 1,
                                createdByUserId: 1,
                                date: '2026-11-25',
                                timeSlot: '10:00',
                                endTime: '10:30',
                                entryType: 'schedule',
                                content: 'Bakanlık geri araması',
                                status: 'open',
                                migratedFromEntryId: 99,
                                contactLinks: [],
                                tags: [],
                            },
                            {
                                id: 302,
                                ownerId: 1,
                                createdByUserId: 1,
                                date: '2026-11-25',
                                timeSlot: '10:15',
                                endTime: '10:45',
                                entryType: 'schedule',
                                content: 'Finans komitesi toplantısı',
                                status: 'open',
                                contactLinks: [],
                                tags: [],
                            },
                        ],
                    },
                });
            }
            return Promise.resolve({ data: { months: [], days: {}, outgoing: [], incoming: [], colleagues: [] } });
        });

        api.patch.mockResolvedValue({ data: { id: 301, status: 'open' } });

        render(<AgendaWorkspace />);

        // P0-1: Due & Overdue Reminders Inbox (expand collapsible reminders drawer)
        const remToggleBtn = await screen.findByText(/Bugün & Geciken Hatırlatmalar/i);
        expect(remToggleBtn).toBeInTheDocument();
        fireEvent.click(remToggleBtn);
        expect(screen.getByText(/\+10 dk Ertele/i)).toBeInTheDocument();

        // P0-2: Time Conflict detection & Rolled over badge
        expect(screen.getAllByText(/Saat Çakışması/i).length).toBeGreaterThanOrEqual(2);
        expect(screen.getByText(/Önceki Günden Devir/i)).toBeInTheDocument();

        // P0-2: Open inline edit form
        const editButtons = screen.getAllByLabelText(/Düzenle \/ Yeniden Planla/i);
        fireEvent.click(editButtons[0]);
        expect(screen.getByText(/Değişiklikleri Kaydet/i)).toBeInTheDocument();

        // P0-3: Open selective rollover panel
        const selectiveBtn = screen.getByText(/Seçerek Devret/i);
        fireEvent.click(selectiveBtn);
        expect(screen.getByText(/Günü Kapat & Açık İşleri Seçerek Devret/i)).toBeInTheDocument();

        // Expand QuickEntryBar smart options drawer ("Seçenekler") and pick time chip & reminder preset
        const quickOptionsBtn = screen.getByLabelText(/Hızlı Seçiciler/i);
        fireEvent.click(quickOptionsBtn);
        const timeChip = screen.getByText(/🕒 14:00/i);
        fireEvent.click(timeChip);
        const remChips = screen.getAllByText(/Yarın 09:00/i);
        fireEvent.click(remChips[remChips.length - 1]);
        expect(screen.getByText(/Algılanan Kayıt/i)).toBeInTheDocument();
    });

    it('renders P1 Morning Summary cards, supports Ctrl+K search with right-page notes, and restores soft-deleted entries via Undo bar', async () => {
        api.get.mockImplementation((url) => {
            if (url.startsWith('/api/agenda/day/')) {
                return Promise.resolve({
                    data: {
                        owner: { id: 1, username: 'ayse', displayName: 'Ayşe Sekreter' },
                        access: { ownerId: 1, actorUserId: 1, isOwner: true, isDelegate: false, permission: 'owner' },
                        page: {
                            id: 10,
                            ownerId: 1,
                            date: '2026-11-26',
                            freeformNotes: 'Protokol listesi güncellendi',
                            privateNotes: 'Kasa anahtarı yedekte',
                            version: 1,
                        },
                        dueReminders: [],
                        entries: [
                            {
                                id: 401,
                                ownerId: 1,
                                createdByUserId: 1,
                                date: '2026-11-26',
                                timeSlot: '23:59',
                                entryType: 'schedule',
                                content: 'Valilik protokol ziyareti',
                                status: 'open',
                                contactLinks: [],
                                tags: [],
                            },
                            {
                                id: 402,
                                ownerId: 1,
                                createdByUserId: 1,
                                date: '2026-11-26',
                                entryType: 'call',
                                content: 'Avukat Mehmet Bey geri aranacak',
                                status: 'open',
                                contactLinks: [],
                                tags: [],
                            },
                        ],
                    },
                });
            }
            if (url.startsWith('/api/agenda/search')) {
                return Promise.resolve({
                    data: {
                        entries: [],
                        pages: [
                            {
                                id: 10,
                                date: '2026-11-26',
                                matchedIn: 'private',
                                isPrivateMatch: true,
                                hasPrivateMatch: true,
                                snippet: 'Kasa anahtarı yedekte',
                            },
                        ],
                    },
                });
            }
            return Promise.resolve({ data: { months: [], days: {}, outgoing: [], incoming: [], colleagues: [] } });
        });

        api.delete.mockResolvedValue({ data: { messageCode: 'AGENDA_ENTRY_DELETED', id: 401 } });
        api.post.mockResolvedValue({ data: { id: 401, status: 'open', content: 'Valilik protokol ziyareti' } });

        render(<AgendaWorkspace />);

        // Morning Summary compact cards should render on Today's page
        await waitFor(() => {
            expect(screen.getByText(/Sıradaki Randevu/i)).toBeInTheDocument();
        });
        expect(screen.getByText(/Geri Aramalar/i)).toBeInTheDocument();
        expect(screen.getByText(/Açık Görevler/i)).toBeInTheDocument();

        // Ctrl+K focuses search input and searching finds right-page privateNotes for owner
        fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
        const searchInput = screen.getByPlaceholderText(/Ajandada ara/i);
        expect(document.activeElement).toBe(searchInput);

        fireEvent.change(searchInput, { target: { value: 'Kasa' } });
        fireEvent.submit(searchInput.closest('form'));

        await waitFor(() => {
            expect(screen.getByText(/Kasa anahtarı yedekte/i)).toBeInTheDocument();
        });

        // Soft-delete entry 401 and click "Geri Al" (Undo)
        const deleteButtons = screen.getAllByTitle(/Kaydı Sil/i);
        fireEvent.click(deleteButtons[0]);

        const undoBtn = await screen.findByText(/Geri Al/i);
        fireEvent.click(undoBtn);

        await waitFor(() => {
            expect(api.post).toHaveBeenCalledWith('/api/agenda/entries/401/restore', {}, expect.any(Object));
        });
    });
});
