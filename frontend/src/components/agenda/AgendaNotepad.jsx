import { FaLock, FaStickyNote, FaSave } from 'react-icons/fa';

export default function AgendaNotepad({
    t,
    isMobile,
    mobilePageTab,
    setRightTab,
    rightTab,
    isOwner,
    canWrite,
    handleSaveNotes,
    notesDirty,
    savingNotes,
    versionConflict,
    draftsByContextRef,
    contextKey,
    setFreeformNotes,
    setPrivateNotes,
    setNotesDirty,
    onResolveVersionConflict,
    privateNotes,
    draftRevisionRef,
    freeformNotes,
    page,
}) {
    return (
        <section
            className="agenda-page-right"
            aria-label={t('agenda.rightPageTitle', 'Sağ Sayfa: Serbest Çizgili Not Defteri')}
            style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--glass-border)',
                borderRadius: isMobile ? '14px' : '6px 16px 16px 6px',
                padding: isMobile ? '14px' : '18px',
                boxShadow: 'var(--glass-shadow)',
                display: isMobile && mobilePageTab !== 'right' ? 'none' : 'flex',
                flexDirection: 'column',
                minHeight: isMobile ? '360px' : '520px',
            }}
        >
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '8px',
                    paddingBottom: '12px',
                    marginBottom: '12px',
                    borderBottom: '2px solid var(--glass-border)',
                }}
            >
                <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                        type="button"
                        className="agenda-tab-btn"
                        onClick={() => setRightTab('shared')}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border:
                                rightTab === 'shared'
                                    ? '1px solid var(--accent-primary)'
                                    : '1px solid var(--glass-border)',
                            background: rightTab === 'shared' ? 'var(--accent-primary-transparent)' : 'transparent',
                            color: rightTab === 'shared' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                        }}
                    >
                        <FaStickyNote size={11} />
                        <span>{t('agenda.freeformNotepadTab', 'Günlük Serbest Not Sayfası')}</span>
                    </button>

                    {isOwner && (
                        <button
                            type="button"
                            className="agenda-tab-btn"
                            onClick={() => setRightTab('private')}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '6px 12px',
                                borderRadius: '8px',
                                border:
                                    rightTab === 'private'
                                        ? '1px solid var(--accent-warning)'
                                        : '1px solid var(--glass-border)',
                                background: rightTab === 'private' ? 'rgba(245, 158, 11, 0.16)' : 'transparent',
                                color: rightTab === 'private' ? 'var(--accent-warning)' : 'var(--text-secondary)',
                                fontSize: '0.8rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            <FaLock size={11} />
                            <span>{t('agenda.privateNotepadTab', 'Özel Karalama (Gizli)')}</span>
                        </button>
                    )}
                </div>

                {canWrite && (
                    <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSaveNotes()}
                        disabled={!notesDirty || savingNotes}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '6px 14px',
                            borderRadius: '8px',
                            border: 'none',
                            background: notesDirty ? 'var(--accent-success)' : 'var(--glass-bg)',
                            color: notesDirty ? '#ffffff' : 'var(--text-tertiary)',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            cursor: notesDirty ? 'pointer' : 'default',
                        }}
                    >
                        <FaSave size={12} />
                        <span>
                            {savingNotes
                                ? t('agenda.savingNotes', 'Kaydediliyor...')
                                : notesDirty
                                  ? t('agenda.saveNotesBtn', 'Sayfayı Kaydet')
                                  : t('agenda.savedNotesLabel', 'Kaydedildi')}
                        </span>
                    </button>
                )}
            </div>

            {/* P0-4: 409 Version Conflict Recovery Banner */}
            {versionConflict && (
                <div
                    role="alert"
                    style={{
                        padding: '10px 12px',
                        marginBottom: '12px',
                        borderRadius: '10px',
                        border: '1px solid var(--accent-warning)',
                        background: 'rgba(245, 158, 11, 0.14)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        fontSize: '0.81rem',
                    }}
                >
                    <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                        ⚠️{' '}
                        {t(
                            'agenda.conflictRecoveryTitle',
                            'Bu not sayfası başka bir sekmede veya kullanıcı tarafından güncellendi.',
                        )}
                    </div>
                    {versionConflict.currentPage?.freeformNotes && (
                        <div
                            style={{
                                padding: '6px 8px',
                                borderRadius: '6px',
                                background: 'var(--bg-card)',
                                border: '1px dashed var(--glass-border)',
                                fontSize: '0.76rem',
                                color: 'var(--text-secondary)',
                                maxHeight: '64px',
                                overflowY: 'auto',
                                whiteSpace: 'pre-wrap',
                            }}
                        >
                            <strong>{t('agenda.serverLatestPreview', 'Sunucudaki Son Metin')}:</strong>{' '}
                            {versionConflict.currentPage.freeformNotes}
                        </div>
                    )}
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            onClick={() => handleSaveNotes(versionConflict.currentVersion)}
                            style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                border: 'none',
                                background: 'var(--accent-warning)',
                                color: '#111827',
                                fontWeight: 700,
                                fontSize: '0.76rem',
                                cursor: 'pointer',
                            }}
                        >
                            {t('agenda.conflictKeepMineBtn', 'Benim Taslağımı Kaydet (Üzerine Yaz)')}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                delete draftsByContextRef.current[contextKey];
                                if (versionConflict.currentPage) {
                                    setFreeformNotes(versionConflict.currentPage.freeformNotes || '');
                                    if (isOwner) {
                                        setPrivateNotes(versionConflict.currentPage.privateNotes || '');
                                    }
                                }
                                setNotesDirty(false);
                                if (onResolveVersionConflict) onResolveVersionConflict();
                            }}
                            style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                border: '1px solid var(--glass-border)',
                                background: 'var(--bg-card)',
                                color: 'var(--text-primary)',
                                fontWeight: 600,
                                fontSize: '0.76rem',
                                cursor: 'pointer',
                            }}
                        >
                            {t('agenda.conflictLoadServerBtn', 'Sunucudaki Son Hali Yükle')}
                        </button>
                    </div>
                </div>
            )}

            {rightTab === 'private' && isOwner ? (
                <textarea
                    aria-label={t('agenda.privateNotepadTab', 'Özel Karalama (Gizli)')}
                    value={privateNotes}
                    readOnly={!canWrite}
                    onChange={(e) => {
                        const nextVal = e.target.value;
                        const existing = draftsByContextRef.current[contextKey];
                        const nextRev = ++draftRevisionRef.current;
                        setPrivateNotes(nextVal);
                        setNotesDirty(true);
                        draftsByContextRef.current[contextKey] = {
                            freeformNotes,
                            privateNotes: nextVal,
                            baseVersion:
                                existing && existing.baseVersion !== undefined
                                    ? existing.baseVersion
                                    : page?.id
                                      ? page.version
                                      : undefined,
                            rev: nextRev,
                            dirty: true,
                        };
                    }}
                    onBlur={() => handleSaveNotes()}
                    placeholder={t(
                        'agenda.privateNotesPlaceholder',
                        '🔒 Bu alana yazdığınız özel notlar yalnızca size görünür. Vekil sekreter veya sayfa paylaşım linki bu alanı asla göremez...',
                    )}
                    style={{
                        flex: 1,
                        width: '100%',
                        resize: 'vertical',
                        padding: '14px',
                        borderRadius: '12px',
                        border: '1px solid rgba(245, 158, 11, 0.35)',
                        background:
                            'repeating-linear-gradient(transparent, transparent 27px, rgba(245, 158, 11, 0.08) 28px)',
                        lineHeight: '28px',
                        color: 'var(--text-primary)',
                        fontSize: '0.93rem',
                        fontFamily: 'var(--font-family)',
                    }}
                />
            ) : (
                <textarea
                    aria-label={t('agenda.freeformNotepadTab', 'Günlük Serbest Not Sayfası')}
                    value={freeformNotes}
                    readOnly={!canWrite}
                    onChange={(e) => {
                        const nextVal = e.target.value;
                        const existing = draftsByContextRef.current[contextKey];
                        const nextRev = ++draftRevisionRef.current;
                        setFreeformNotes(nextVal);
                        setNotesDirty(true);
                        draftsByContextRef.current[contextKey] = {
                            freeformNotes: nextVal,
                            privateNotes,
                            baseVersion:
                                existing && existing.baseVersion !== undefined
                                    ? existing.baseVersion
                                    : page?.id
                                      ? page.version
                                      : undefined,
                            rev: nextRev,
                            dirty: true,
                        };
                    }}
                    onBlur={() => handleSaveNotes()}
                    placeholder={t(
                        'agenda.freeformNotesPlaceholder',
                        'Fiziksel ajandanın sağ yaprağı gibi serbest telefon notlarınızı, yönetici talimatlarını veya toplantı özetlerini buraya yazabilirsiniz (Odaktan çıkınca otomatik kaydedilir)...',
                    )}
                    style={{
                        flex: 1,
                        width: '100%',
                        resize: 'vertical',
                        padding: '14px',
                        borderRadius: '12px',
                        border: '1px solid var(--glass-border)',
                        background:
                            'repeating-linear-gradient(transparent, transparent 27px, var(--glass-border) 28px)',
                        lineHeight: '28px',
                        color: 'var(--text-primary)',
                        fontSize: '0.93rem',
                        fontFamily: 'var(--font-family)',
                    }}
                />
            )}
        </section>
    );
}
