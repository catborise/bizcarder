import { FaTimes, FaLock, FaStickyNote } from 'react-icons/fa';

export default function AgendaSearchResults({
    t,
    loading,
    failed,
    searchResults,
    searchPagesResults,
    searchStatusFilter,
    setSearchStatusFilter,
    executeSearch,
    searchQuery,
    searchDateRange,
    setSearchDateRange,
    clearSearchResults,
    setSelectedDate,
    setNotepadFocusRequest,
}) {
    return (
        <div
            role="region"
            aria-label={t('agenda.searchResultsTitle', 'Ajanda Arama Sonuçları')}
            style={{
                padding: '12px 16px',
                marginBottom: '14px',
                borderRadius: '12px',
                background: 'var(--bg-card)',
                border: '1px solid var(--accent-primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
            }}
        >
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '8px',
                }}
            >
                <strong style={{ fontSize: '0.86rem' }}>
                    {t('agenda.searchResultsTitle', 'Ajanda Arama Sonuçları')}
                    {!loading && !failed && ` (${searchResults.length + searchPagesResults.length})`}
                </strong>

                {/* Status & Date Range Filter Controls */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <select
                        aria-label={t('agenda.searchStatusFilterAria', 'Arama Durum Filtresi')}
                        value={searchStatusFilter}
                        onChange={(e) => {
                            const nextStatus = e.target.value;
                            setSearchStatusFilter(nextStatus);
                            executeSearch(searchQuery, nextStatus, searchDateRange);
                        }}
                        style={{
                            padding: '4px 8px',
                            borderRadius: '7px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            fontSize: '0.76rem',
                        }}
                    >
                        <option value="">{t('agenda.searchFilterAllStatuses', 'Tüm Durumlar')}</option>
                        <option value="open">{t('agenda.searchFilterOpen', 'Sadece Açık')}</option>
                        <option value="done">{t('agenda.searchFilterDone', 'Tamamlanan')}</option>
                        <option value="migrated">{t('agenda.searchFilterMigrated', 'Devredilen')}</option>
                    </select>

                    <select
                        aria-label={t('agenda.searchDateFilterAria', 'Arama Tarih Aralığı')}
                        value={searchDateRange}
                        onChange={(e) => {
                            const nextRange = e.target.value;
                            setSearchDateRange(nextRange);
                            executeSearch(searchQuery, searchStatusFilter, nextRange);
                        }}
                        style={{
                            padding: '4px 8px',
                            borderRadius: '7px',
                            border: '1px solid var(--glass-border)',
                            background: 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            fontSize: '0.76rem',
                        }}
                    >
                        <option value="all">{t('agenda.searchRangeAll', 'Tüm Zamanlar')}</option>
                        <option value="month">{t('agenda.searchRangeMonth', 'Seçili Ay')}</option>
                        <option value="year">{t('agenda.searchRangeYear', 'Seçili Yıl')}</option>
                    </select>

                    <button
                        type="button"
                        onClick={clearSearchResults}
                        aria-label={t('common:close', 'Kapat')}
                        style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--text-secondary)',
                            cursor: 'pointer',
                            padding: '4px',
                        }}
                    >
                        <FaTimes />
                    </button>
                </div>
            </div>

            {loading ? (
                <div role="status">{t('common:loading', 'Yükleniyor...')}</div>
            ) : failed ? (
                <div role="alert">{t('agenda.searchError', 'Arama yapılamadı.')}</div>
            ) : searchResults.length === 0 && searchPagesResults.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-tertiary)' }}>
                    {t('agenda.noSearchResults', 'Eşleşen ajanda kaydı bulunamadı.')}
                </div>
            ) : (
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        maxHeight: '240px',
                        overflowY: 'auto',
                    }}
                >
                    {searchResults.map((item) => (
                        <button
                            key={`entry-${item.id}`}
                            type="button"
                            onClick={() => {
                                setSelectedDate(item.date);
                                setNotepadFocusRequest({ seq: Date.now(), pageTab: 'left' });
                                clearSearchResults();
                            }}
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                textAlign: 'left',
                                padding: '8px 10px',
                                borderRadius: '8px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                cursor: 'pointer',
                                fontSize: '0.84rem',
                                gap: '8px',
                            }}
                        >
                            <span>
                                <strong>{item.date}</strong> {item.timeSlot ? `(${item.timeSlot})` : ''} —{' '}
                                {item.content}
                            </span>
                            <span
                                style={{
                                    fontSize: '0.75rem',
                                    color: 'var(--accent-primary)',
                                    fontWeight: 700,
                                    flexShrink: 0,
                                }}
                            >
                                {t('agenda.goToPage', 'Sayfayı Aç →')}
                            </span>
                        </button>
                    ))}

                    {searchPagesResults.map((pageItem) => (
                        <button
                            key={`page-${pageItem.id || pageItem.date}-${pageItem.matchedIn || 'freeform'}`}
                            type="button"
                            onClick={() => {
                                setSelectedDate(pageItem.date);
                                setNotepadFocusRequest({
                                    seq: Date.now(),
                                    tab: pageItem.isPrivateMatch ? 'private' : 'shared',
                                });
                                clearSearchResults();
                            }}
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                textAlign: 'left',
                                padding: '8px 10px',
                                borderRadius: '8px',
                                border: pageItem.hasPrivateMatch
                                    ? '1px solid rgba(245, 158, 11, 0.45)'
                                    : '1px solid var(--glass-border)',
                                background: 'var(--glass-bg)',
                                color: 'var(--text-primary)',
                                cursor: 'pointer',
                                fontSize: '0.83rem',
                                gap: '8px',
                            }}
                        >
                            <span
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    flexWrap: 'wrap',
                                }}
                            >
                                <strong>{pageItem.date}</strong>
                                <span
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '1px 7px',
                                        borderRadius: '999px',
                                        background: pageItem.isPrivateMatch
                                            ? 'rgba(245, 158, 11, 0.18)'
                                            : 'var(--accent-primary-transparent)',
                                        color: pageItem.isPrivateMatch
                                            ? 'var(--accent-warning)'
                                            : 'var(--accent-primary)',
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    {pageItem.isPrivateMatch ? <FaLock size={9} /> : <FaStickyNote size={9} />}
                                    {pageItem.isPrivateMatch
                                        ? t('agenda.searchMatchedPrivatePad', 'Özel Karalama')
                                        : t('agenda.searchMatchedNotepad', 'Sağ Sayfa Notu')}
                                </span>
                                <span style={{ color: 'var(--text-secondary)' }}>— {pageItem.snippet}</span>
                            </span>
                            <span
                                style={{
                                    fontSize: '0.75rem',
                                    color: 'var(--accent-primary)',
                                    fontWeight: 700,
                                    flexShrink: 0,
                                }}
                            >
                                {t('agenda.goToPage', 'Sayfayı Aç →')}
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
