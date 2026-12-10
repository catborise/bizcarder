class AgendaError extends Error {
    constructor(kind, code, details) {
        super(code);
        this.kind = kind;
        this.code = code;
        this.details = details;
    }
}

module.exports = { AgendaError };
