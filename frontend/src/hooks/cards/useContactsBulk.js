import { useState } from 'react';
import api from '../../api/axios';
import { downloadFile } from '../../utils/downloadHelper';

export function useContactsBulk({ cards, reload, showNotification, t }) {
    const [selectedIds, setSelectedIds] = useState([]);
    const [isBulkTagModalOpen, setIsBulkTagModalOpen] = useState(false);
    const [bulkTagAction, setBulkTagAction] = useState('add');
    const [selectedBulkTags, setSelectedBulkTags] = useState([]);
    const [isBulkDeleteConfirmOpen, setIsBulkDeleteConfirmOpen] = useState(false);
    const [isVcfExportConfirmOpen, setIsVcfExportConfirmOpen] = useState(false);

    const handleSelectAll = (e) => {
        if (e.target.checked) {
            setSelectedIds(cards.map((c) => c.id));
        } else {
            setSelectedIds([]);
        }
    };

    const handleSelectCard = (id) => {
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
    };

    const handleBulkVcfExport = async () => {
        setIsVcfExportConfirmOpen(false);
        try {
            showNotification(t('cards:contacts.notify.vcardPreparing'), 'info');
            const response = await api.get('/api/cards/export/vcf', { responseType: 'blob' });
            downloadFile(response.data, `contacts_${new Date().toISOString().slice(0, 10)}.vcf`, 'text/vcard');
            showNotification(t('cards:contacts.notify.vcardDownloaded'), 'success');
        } catch {
            showNotification(t('cards:contacts.notify.downloadFailed'), 'error');
        }
    };

    const handleBulkDelete = async () => {
        try {
            await api.post('/api/cards/bulk-delete', { ids: selectedIds });
            showNotification(t('cards:contacts.notify.bulkDeleted', { count: selectedIds.length }), 'success');
            setSelectedIds([]);
            setIsBulkDeleteConfirmOpen(false);
            reload();
        } catch {
            showNotification(t('cards:contacts.notify.bulkDeleteFailed'), 'error');
        }
    };

    const handleBulkVisibility = async (visibility) => {
        try {
            await api.post('/api/cards/bulk-visibility', { ids: selectedIds, visibility });
            showNotification(
                t('cards:contacts.notify.visibilityUpdated', {
                    visibility:
                        visibility === 'public' ? t('common:visibility.public') : t('common:visibility.private'),
                }),
                'success',
            );
            setSelectedIds([]);
            reload();
        } catch {
            showNotification(t('cards:contacts.notify.visibilityFailed'), 'error');
        }
    };

    const handleBulkTags = async () => {
        try {
            await api.post('/api/cards/bulk-tags', {
                ids: selectedIds,
                tagIds: selectedBulkTags,
                mode: bulkTagAction,
            });
            showNotification(t('cards:contacts.notify.tagsUpdated'), 'success');
            setSelectedIds([]);
            setIsBulkTagModalOpen(false);
            setSelectedBulkTags([]);
            reload();
        } catch {
            showNotification(t('cards:contacts.notify.tagsFailed'), 'error');
        }
    };

    const handleBulkExport = async (type) => {
        try {
            const endpoint = type === 'excel' ? '/api/cards/export/excel' : '/api/cards/export/pdf';
            const fileName = `secilen_kartvizitler.${type === 'excel' ? 'xlsx' : 'pdf'}`;
            const mimeType =
                type === 'excel'
                    ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                    : 'application/pdf';

            showNotification(t('cards:contacts.notify.exportPreparing', { type: type.toUpperCase() }), 'info');
            const response = await api.get(endpoint, {
                params: { ids: selectedIds.join(',') },
                responseType: 'blob',
            });
            downloadFile(response.data, fileName, mimeType);
            showNotification(t('cards:contacts.notify.fileDownloaded'), 'success');
        } catch {
            showNotification(t('cards:contacts.notify.downloadFailed'), 'error');
        }
    };

    return {
        selectedIds,
        setSelectedIds,
        isBulkTagModalOpen,
        setIsBulkTagModalOpen,
        bulkTagAction,
        setBulkTagAction,
        selectedBulkTags,
        setSelectedBulkTags,
        isBulkDeleteConfirmOpen,
        setIsBulkDeleteConfirmOpen,
        isVcfExportConfirmOpen,
        setIsVcfExportConfirmOpen,
        handleSelectAll,
        handleSelectCard,
        handleBulkVcfExport,
        handleBulkDelete,
        handleBulkVisibility,
        handleBulkTags,
        handleBulkExport,
    };
}
