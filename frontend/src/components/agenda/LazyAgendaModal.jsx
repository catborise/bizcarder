import { Suspense, useEffect, useState } from 'react';
import Modal from '../shared/Modal';

export default function LazyAgendaModal({ load, isOpen, onClose, t, ...modalProps }) {
    const [LoadedModal, setLoadedModal] = useState(null);
    const [loadFailed, setLoadFailed] = useState(false);

    useEffect(() => {
        if (!isOpen || LoadedModal) return;
        let active = true;
        setLoadFailed(false);
        load().then(
            ({ default: Component }) => {
                if (active) setLoadedModal(() => Component);
            },
            () => {
                if (active) setLoadFailed(true);
            },
        );
        return () => {
            active = false;
        };
    }, [isOpen, load, LoadedModal]);

    const loading = isOpen && (
        <Modal isOpen onClose={onClose} title={t('agenda.modalLoading', 'Pencere yükleniyor…')}>
            <span role="status">{t('common:loading', 'Yükleniyor...')}</span>
        </Modal>
    );

    if (LoadedModal) {
        return (
            <Suspense fallback={loading}>
                <LoadedModal isOpen={isOpen} onClose={onClose} {...modalProps} />
            </Suspense>
        );
    }

    if (isOpen && loadFailed) {
        return (
            <Modal isOpen onClose={onClose} title={t('agenda.modalLoadFailed', 'Pencere yüklenemedi')}>
                <p role="alert">{t('agenda.modalLoadFailedDescription', 'Pencereyi kapatıp tekrar açmayı deneyin.')}</p>
            </Modal>
        );
    }

    return loading;
}
