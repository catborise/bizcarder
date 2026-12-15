const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const { AgendaEntry, AgendaRolloverUndo } = require('../../models');
const { migrateUnfinishedEntries, undoMigrateEntries } = require('../../agenda/services/rollover');
const { deleteExpiredUndoBatches } = require('../../agenda/rolloverUndoStore');
const { createTestUser } = require('../helpers');

const exec = promisify(execFile);
const worker = path.join(__dirname, '../fixtures/rolloverWorker.js');
const fromDate = '2030-05-01';
const toDate = '2030-05-02';

describe('shared rollover undo storage', () => {
    let owner;
    let access;

    beforeAll(async () => {
        owner = await createTestUser({ username: 'shared_rollover', email: 'shared_rollover@example.test' });
        access = { ownerId: owner.id, actorUserId: owner.id, isOwner: true };
    });

    const createEntry = () =>
        AgendaEntry.create({ ownerId: owner.id, createdByUserId: owner.id, date: fromDate, content: 'Rollover test' });

    const runInWorker = async (operation, body) => {
        const { stdout } = await exec(
            process.execPath,
            [worker, operation, JSON.stringify({ ownerId: owner.id, body })],
            {
                timeout: 10000,
            },
        );
        return JSON.parse(stdout);
    };

    test('a replacement process consumes the token once after the process that issued it exits', async () => {
        const entry = await createEntry();
        const writer = await runInWorker('migrate', { fromDate, toDate, entryIds: [entry.id] });
        expect(writer.data.migratedCount).toBe(1);

        const body = { undoToken: writer.data.undoToken };
        const attempts = await Promise.all([runInWorker('undo', body), runInWorker('undo', body)]);

        expect(new Set([writer.pid, ...attempts.map(({ pid }) => pid)]).size).toBe(3);
        expect(attempts.filter(({ data }) => data?.revertedCount === 1)).toHaveLength(1);
        expect(attempts.filter(({ errorCode }) => errorCode === 'AGENDA_MIGRATE_UNDO_EXPIRED_OR_INVALID')).toHaveLength(
            1,
        );
        expect((await entry.reload()).status).toBe('open');
        expect(await AgendaEntry.findByPk(writer.data.createdCloneIds[0])).toBeNull();
    });

    test('rolls back the migration when the shared token cannot be saved', async () => {
        const entry = await createEntry();
        const create = jest.spyOn(AgendaRolloverUndo, 'create').mockRejectedValueOnce(new Error('undo store failure'));
        try {
            await expect(
                migrateUnfinishedEntries({
                    access,
                    body: { fromDate, toDate, entryIds: [entry.id] },
                    audit: jest.fn(),
                }),
            ).rejects.toMatchObject({ code: 'AGENDA_MIGRATE_FAILED' });
        } finally {
            create.mockRestore();
        }

        expect((await entry.reload()).status).toBe('open');
        expect(await AgendaEntry.count({ where: { migratedFromEntryId: entry.id } })).toBe(0);
    });

    test('keeps the token usable when an undo rolls back', async () => {
        const entry = await createEntry();
        const migration = await migrateUnfinishedEntries({
            access,
            body: { fromDate, toDate, entryIds: [entry.id] },
            audit: jest.fn(),
        });
        const body = { undoToken: migration.undoToken };

        await expect(
            undoMigrateEntries({ access, body, audit: jest.fn().mockRejectedValue(new Error('audit failure')) }),
        ).rejects.toMatchObject({ code: 'AGENDA_MIGRATE_UNDO_FAILED' });
        expect((await entry.reload()).status).toBe('migrated');
        expect(await AgendaEntry.findByPk(migration.createdCloneIds[0])).not.toBeNull();
        await expect(undoMigrateEntries({ access, body, audit: jest.fn() })).resolves.toMatchObject({
            revertedCount: 1,
        });
    });

    test('removes expired records and retains live records', async () => {
        const rows = [
            { tokenHash: 'a'.repeat(64), expiresAt: new Date('2000-01-01') },
            { tokenHash: 'b'.repeat(64), expiresAt: new Date('2100-01-01') },
        ];
        await AgendaRolloverUndo.bulkCreate(
            rows.map((row) => ({ ...row, ownerId: owner.id, actorUserId: owner.id, payload: {} })),
        );

        try {
            await deleteExpiredUndoBatches();
            expect(await AgendaRolloverUndo.findByPk(rows[0].tokenHash)).toBeNull();
            expect(await AgendaRolloverUndo.findByPk(rows[1].tokenHash)).not.toBeNull();
        } finally {
            await AgendaRolloverUndo.destroy({ where: { ownerId: owner.id } });
        }
    });
});
