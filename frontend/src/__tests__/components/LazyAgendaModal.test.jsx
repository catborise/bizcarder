import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import LazyAgendaModal from '../../components/agenda/LazyAgendaModal';

const translate = (key, fallback) => fallback || key;

function Workspace({ load }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button onClick={() => setOpen(true)}>Yazdır</button>
            <LazyAgendaModal load={load} isOpen={open} onClose={() => setOpen(false)} t={translate} />
        </>
    );
}

describe('LazyAgendaModal', () => {
    it('loads on demand and closes on Escape before the import resolves', async () => {
        const pending = Promise.withResolvers();
        const load = vi.fn(() => pending.promise);
        render(<Workspace load={load} />);
        expect(load).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Yazdır' }));
        expect(screen.getByRole('status')).toHaveTextContent('Yükleniyor');
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        await act(async () => {
            pending.resolve({ default: () => <div>Yazdırma sayfası</div> });
        });
        expect(screen.queryByText('Yazdırma sayfası')).not.toBeInTheDocument();
    });

    it('displays a failed import in a dismissible dialog', async () => {
        const load = vi.fn().mockRejectedValue(new Error('chunk unavailable'));
        render(<Workspace load={load} />);
        fireEvent.click(screen.getByRole('button', { name: 'Yazdır' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('Pencereyi kapatıp tekrar açmayı deneyin.');
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Yazdır' })).toBeEnabled();
    });
});
