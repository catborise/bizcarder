export default function QuickEntryTagPicker({ isMobile, tags, selectedTags, toggleTag }) {
    return (
        <div
            style={{
                display: 'flex',
                gap: '6px',
                flexWrap: isMobile ? 'nowrap' : 'wrap',
                flexShrink: 0,
                alignItems: 'center',
            }}
        >
            {tags.slice(0, 8).map((tag) => {
                const active = selectedTags.some((st) => st.id === tag.id);
                return (
                    <button
                        key={tag.id}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        style={{
                            minHeight: '32px',
                            padding: '4px 9px',
                            borderRadius: '999px',
                            border: active ? `1px solid ${tag.color}` : '1px solid var(--glass-border)',
                            background: active ? `${tag.color}22` : 'transparent',
                            color: active ? tag.color : 'var(--text-tertiary)',
                            fontSize: '0.73rem',
                            fontWeight: active ? 700 : 400,
                            cursor: 'pointer',
                        }}
                    >
                        #{tag.name}
                    </button>
                );
            })}
        </div>
    );
}
