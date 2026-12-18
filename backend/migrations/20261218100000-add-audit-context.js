const agendaTypes = {
    AGENDA_ENTRY_CREATE: 'agenda_entry',
    AGENDA_ENTRY_UPDATE: 'agenda_entry',
    AGENDA_ENTRY_DELETE: 'agenda_entry',
    AGENDA_ENTRY_RESTORE: 'agenda_entry',
    AGENDA_CALL_OUTCOME: 'agenda_entry',
    AGENDA_PROPOSAL_SUBMITTED: 'agenda_entry',
    AGENDA_DECISION_APPROVE: 'agenda_entry',
    AGENDA_DECISION_RESCHEDULE: 'agenda_entry',
    AGENDA_DECISION_REJECT: 'agenda_entry',
    AGENDA_PAGE_NOTES_UPDATE: 'agenda_page',
    AGENDA_ENTRIES_MIGRATE: 'agenda_date_range',
    AGENDA_ENTRIES_MIGRATE_UNDO: 'agenda_date_range',
    AGENDA_PDF_EXPORT: 'agenda_date_range',
    AGENDA_DELEGATION_CREATE: 'agenda_delegation',
    AGENDA_DELEGATION_REVOKE: 'agenda_delegation',
    AGENDA_SHARE_CREATE: 'agenda_share',
    AGENDA_SHARE_REVOKE: 'agenda_share',
    AGENDA_CALENDAR_FEED_GENERATED: 'agenda_calendar_feed',
    AGENDA_CALENDAR_FEED_REVOKED: 'agenda_calendar_feed',
};

const indexName = 'idx_audit_logs_owner_recent';

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.sequelize.transaction(async (transaction) => {
            const fields = {
                ownerId: Sequelize.INTEGER,
                actorId: Sequelize.INTEGER,
                sourceType: Sequelize.STRING(40),
                sourceId: Sequelize.TEXT,
            };
            for (const [name, type] of Object.entries(fields)) {
                await queryInterface.addColumn('AuditLogs', name, { type, allowNull: true }, { transaction });
            }
            await queryInterface.sequelize.query(
                'UPDATE "AuditLogs" SET "actorId" = "userId" WHERE "userId" IS NOT NULL',
                {
                    transaction,
                },
            );

            // Only documented server-generated formats can backfill ownership. Unknown owners remain unscoped.
            await queryInterface.sequelize.query(
                String.raw`
                WITH parsed AS (
                    SELECT id, details, context.value AS kind,
                        COALESCE(
                            substring(details FROM 'ownerId=([1-9][0-9]{0,9})(?:,[[:space:]]*actor(?:Id)?=[0-9]+)?\)$'),
                            CASE action
                                WHEN 'AGENDA_DELEGATION_CREATE' THEN
                                    substring(details FROM '^Ajanda vekâleti tanımlandı: principal=([1-9][0-9]{0,9}) -> ')
                                WHEN 'AGENDA_DELEGATION_REVOKE' THEN
                                    substring(details FROM '^Ajanda vekâleti sonlandırıldı \(id=[0-9]+, principal=([1-9][0-9]{0,9}), delegate=[0-9]+, actor=[0-9]+\)$')
                            END
                        ) AS owner
                    FROM "AuditLogs"
                    JOIN jsonb_each_text(CAST($types AS jsonb)) AS context ON context.key = action
                )
                UPDATE "AuditLogs" AS log SET
                    "ownerId" = CAST(parsed.owner AS integer),
                    "sourceType" = parsed.kind,
                    "sourceId" = CASE parsed.kind
                        WHEN 'agenda_page' THEN substring(parsed.details FROM '\(([0-9]{4}-[0-9]{2}-[0-9]{2}),')
                        WHEN 'agenda_date_range' THEN array_to_string(regexp_match(parsed.details,
                            '([0-9]{4}-[0-9]{2}-[0-9]{2})(?: -> |\.\.)([0-9]{4}-[0-9]{2}-[0-9]{2})'), '..')
                        WHEN 'agenda_calendar_feed' THEN parsed.owner
                        ELSE substring(parsed.details FROM '[(,][[:space:]]*id=([0-9]+)')
                    END
                FROM parsed
                WHERE log.id = parsed.id AND CAST(parsed.owner AS bigint) <= 2147483647
                `,
                { bind: { types: JSON.stringify(agendaTypes) }, transaction },
            );
            await queryInterface.sequelize.query(
                `UPDATE "AuditLogs" SET
                    "sourceType" = 'http_path',
                    "sourceId" = substring(details FROM '(?:^|, )Path: (.+)$'),
                    "ipAddress" = COALESCE(substring(details FROM '(?:^|[.] )IP: ([^,[:space:]]+), Path: '), "ipAddress")
                  WHERE action = 'RATE_LIMIT_EXCEEDED'`,
                { transaction },
            );
            await queryInterface.addIndex('AuditLogs', ['ownerId', 'createdAt', 'id'], {
                name: indexName,
                transaction,
            });
        });
    },

    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async (transaction) => {
            await queryInterface.removeIndex('AuditLogs', indexName, { transaction });
            for (const column of ['sourceId', 'sourceType', 'actorId', 'ownerId']) {
                await queryInterface.removeColumn('AuditLogs', column, { transaction });
            }
        });
    },
};
