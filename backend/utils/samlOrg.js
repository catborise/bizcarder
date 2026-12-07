function dnParts(value) {
    if (typeof value !== 'string') return [];
    return (value.match(/(?:\\.|[^,])+/g) || []).map((part) =>
        part
            .trim()
            .toLowerCase()
            .replace(/\s*=\s*/, '='),
    );
}

function isOrgAllowed(actual, configured) {
    if (!configured) return true;
    let rules;
    try {
        if (configured.trim().startsWith('[')) {
            rules = JSON.parse(configured);
        } else {
            rules = configured.split(/[;\n]/).filter(Boolean);
            // Backward compatibility for lists containing OU-only rules, never split a full DN.
            if (rules.length === 1 && dnParts(rules[0]).every((part) => part.startsWith('ou='))) {
                rules = dnParts(rules[0]);
            }
        }
        if (!Array.isArray(rules)) return false;
        return (Array.isArray(actual) ? actual : [actual]).some((value) => {
            const actualParts = dnParts(value);
            return rules.some((rule) => {
                const parts = dnParts(rule);
                if (!parts.some((part) => /^ou=.+/.test(part))) return false;
                return parts.length === 1 ? actualParts.includes(parts[0]) : parts.join(',') === actualParts.join(',');
            });
        });
    } catch {
        return false;
    }
}

module.exports = { isOrgAllowed };
