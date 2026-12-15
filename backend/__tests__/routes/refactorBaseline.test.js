const request = require('supertest');
const crypto = require('crypto');
const { Op } = require('sequelize');
const app = require('../../server');
const { createTestUser, createTestAdmin, createTestCard, getAuthAgent } = require('../helpers');
const {
    AgendaPage,
    AgendaEntry,
    AgendaEntryContact,
    AgendaDelegation,
    AgendaShare,
    AgendaRolloverUndo,
    AuditLog,
} = require('../../models');

const DAY = '2030-01-10';
const SECRET = 'p0-owner-private-notes';

describe('P0 refactor behavior contracts', () => {
    let owner, reader, writer, outsider, admin, scheduled, expired;
    let ownerAgent, readerAgent, writerAgent, outsiderAgent, adminAgent, scheduledAgent, expiredAgent;
    let publicEntry, privateEntry;

    beforeAll(async () => {
        owner = await createTestUser({ username: 'p0_owner', email: 'p0_owner@test.com' });
        reader = await createTestUser({ username: 'p0_reader', email: 'p0_reader@test.com' });
        writer = await createTestUser({ username: 'p0_writer', email: 'p0_writer@test.com' });
        outsider = await createTestUser({ username: 'p0_outsider', email: 'p0_outsider@test.com' });
        admin = await createTestAdmin({ username: 'p0_admin', email: 'p0_admin@test.com' });
        scheduled = await createTestUser({ username: 'p0_scheduled', email: 'p0_scheduled@test.com' });
        expired = await createTestUser({ username: 'p0_expired', email: 'p0_expired@test.com' });
        ownerAgent = await getAuthAgent(owner);
        readerAgent = await getAuthAgent(reader);
        writerAgent = await getAuthAgent(writer);
        outsiderAgent = await getAuthAgent(outsider);
        adminAgent = await getAuthAgent(admin);
        scheduledAgent = await getAuthAgent(scheduled);
        expiredAgent = await getAuthAgent(expired);
        const now = Date.now();
        for (const [user, permission, start, end] of [
            [reader, 'read', -86400000, 86400000],
            [writer, 'write', -86400000, 86400000],
            [scheduled, 'write', 86400000, 172800000],
            [expired, 'write', -172800000, -86400000],
        ]) {
            await AgendaDelegation.create({
                principalUserId: owner.id,
                delegateUserId: user.id,
                permission,
                startsAt: new Date(now + start),
                endsAt: new Date(now + end),
                isActive: true,
            });
        }
        await AgendaPage.create({
            ownerId: owner.id,
            date: DAY,
            freeformNotes: 'shared page notes',
            privateNotes: SECRET,
        });
        publicEntry = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: DAY,
            content: 'shared task',
            entryType: 'task',
        });
        privateEntry = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: DAY,
            content: 'p0-private-entry',
            isPrivate: true,
            entryType: 'task',
        });
    });

    test('B01 anonymous agenda requests require authentication', async () => {
        const res = await request(app).get(`/api/agenda/day/${DAY}`).expect(401);
        expect(res.body.error).toBe('Unauthorized');
    });

    test('B02 a read delegate sees shared content but never owner-private data', async () => {
        const res = await readerAgent
            .get(`/api/agenda/day/${DAY}`)
            .set('X-Agenda-Owner-Id', String(owner.id))
            .expect(200);
        expect(res.body.entries.map((entry) => entry.id)).toContain(publicEntry.id);
        expect(res.body.entries.map((entry) => entry.id)).not.toContain(privateEntry.id);
        expect(JSON.stringify(res.body)).not.toContain(SECRET);
        expect(JSON.stringify(res.body)).not.toContain('p0-private-entry');
        expect(res.body.page.freeformNotes).toBe('shared page notes');
    });

    test.each(['create', 'update', 'delete', 'notes'])(
        'B03 read permission rejects %s without mutating data',
        async (operation) => {
            const before = await AgendaEntry.count({ where: { ownerId: owner.id } });
            const calls = {
                create: () => readerAgent.post('/api/agenda/entries').send({ date: DAY, content: 'forbidden' }),
                update: () => readerAgent.patch(`/api/agenda/entries/${publicEntry.id}`).send({ content: 'forbidden' }),
                delete: () => readerAgent.delete(`/api/agenda/entries/${publicEntry.id}`),
                notes: () =>
                    readerAgent.put(`/api/agenda/day/${DAY}/notes`).send({ freeformNotes: 'forbidden', version: 1 }),
            };
            const res = await calls[operation]().set('X-Agenda-Owner-Id', String(owner.id)).expect(403);
            expect(res.body.errorCode).toBe('AGENDA_WRITE_DENIED');
            expect(await AgendaEntry.count({ where: { ownerId: owner.id } })).toBe(before);
            const entry = await AgendaEntry.findByPk(publicEntry.id);
            expect(entry.content).toBe('shared task');
            expect(entry.deletedAt).toBeNull();
            expect((await AgendaPage.findOne({ where: { ownerId: owner.id, date: DAY } })).freeformNotes).toBe(
                'shared page notes',
            );
        },
    );

    test.each(['outsider', 'admin', 'scheduled', 'expired'])(
        'B04 %s has no implicit access to another agenda',
        async (kind) => {
            const agents = {
                outsider: outsiderAgent,
                admin: adminAgent,
                scheduled: scheduledAgent,
                expired: expiredAgent,
            };
            const res = await agents[kind]
                .get(`/api/agenda/day/${DAY}`)
                .set('X-Agenda-Owner-Id', String(owner.id))
                .expect(403);
            expect(res.body.errorCode).toBe('AGENDA_ACCESS_DENIED');
        },
    );

    test('B05 rejecting mixed public/private note edits is atomic', async () => {
        const res = await writerAgent
            .put(`/api/agenda/day/${DAY}/notes`)
            .set('X-Agenda-Owner-Id', String(owner.id))
            .send({ freeformNotes: 'must not persist', privateNotes: 'must not persist', version: 1 })
            .expect(403);
        expect(res.body.errorCode).toBe('PRIVATE_NOTES_OWNER_ONLY');
        const page = await AgendaPage.findOne({ where: { ownerId: owner.id, date: DAY } });
        expect(page.freeformNotes).toBe('shared page notes');
        expect(page.privateNotes).toBe(SECRET);
        expect(page.version).toBe(1);
    });

    test('B06 stale notes return a safe conflict payload and preserve the last committed content', async () => {
        const date = '2030-01-11';
        const first = await ownerAgent
            .put(`/api/agenda/day/${date}/notes`)
            .send({ freeformNotes: 'v1', privateNotes: SECRET })
            .expect(200);
        await ownerAgent
            .put(`/api/agenda/day/${date}/notes`)
            .send({ freeformNotes: 'v2', version: first.body.page.version })
            .expect(200);
        const stale = await writerAgent
            .put(`/api/agenda/day/${date}/notes`)
            .set('X-Agenda-Owner-Id', String(owner.id))
            .send({ freeformNotes: 'stale', version: first.body.page.version })
            .expect(409);
        expect(stale.body.errorCode).toBe('AGENDA_VERSION_CONFLICT');
        expect(stale.body.currentPage.freeformNotes).toBe('v2');
        expect(stale.body.currentPage).not.toHaveProperty('privateNotes');
        expect(JSON.stringify(stale.body)).not.toContain(SECRET);
        const saved = await AgendaPage.findOne({ where: { ownerId: owner.id, date } });
        expect(saved.freeformNotes).toBe('v2');
        expect(saved.privateNotes).toBe(SECRET);
        expect(saved.version).toBe(2);
    });

    test('B07 concurrent decisions accept exactly one result and record one decision audit event', async () => {
        const entry = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: writer.id,
            date: '2030-01-12',
            content: 'concurrent decision',
            entryType: 'schedule',
            approvalStatus: 'pending_approval',
        });
        const responses = await Promise.all(
            ['approve', 'reject'].map((action) =>
                ownerAgent.post(`/api/agenda/entries/${entry.id}/decision`).send({ action }),
            ),
        );
        expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
        const winner = responses.find((res) => res.status === 200);
        expect(responses.find((res) => res.status === 409).body.errorCode).toBe('DECISION_ALREADY_RESOLVED');
        expect((await AgendaEntry.findByPk(entry.id)).approvalStatus).toBe(winner.body.approvalStatus);
        const events = await AuditLog.findAll({
            where: { userId: owner.id, action: { [Op.in]: ['AGENDA_DECISION_APPROVE', 'AGENDA_DECISION_REJECT'] } },
        });
        expect(events.filter((event) => event.details.includes(`id=${entry.id},`))).toHaveLength(1);
    });

    test('B08 stale decision proposals do not consume or change the pending decision', async () => {
        const entry = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: writer.id,
            date: '2030-01-13',
            content: 'stale proposal',
            entryType: 'schedule',
            approvalStatus: 'pending_approval',
        });
        const stale = await ownerAgent
            .post(`/api/agenda/entries/${entry.id}/decision`)
            .send({ action: 'approve', expectedUpdatedAt: '2000-01-01T00:00:00Z' })
            .expect(409);
        expect(stale.body.errorCode).toBe('DECISION_STALE_PROPOSAL');
        expect((await AgendaEntry.findByPk(entry.id)).approvalStatus).toBe('pending_approval');
        await ownerAgent
            .post(`/api/agenda/entries/${entry.id}/decision`)
            .send({ action: 'approve', expectedUpdatedAt: entry.updatedAt.toISOString() })
            .expect(200);
    });

    const migrate = async (fromDate, toDate) => {
        const entry = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: fromDate,
            content: 'rollover task',
            entryType: 'task',
        });
        const res = await ownerAgent
            .post('/api/agenda/entries/migrate-unfinished')
            .send({ fromDate, toDate, entryIds: [entry.id] })
            .expect(200);
        expect(res.body.migratedCount).toBe(1);
        expect(res.body.undoToken).toBeTruthy();
        return { entry, body: res.body };
    };

    test('B09 an undo token is actor-bound and a denied attempt does not consume it', async () => {
        const { entry, body } = await migrate('2030-02-01', '2030-02-02');
        const denied = await writerAgent
            .post('/api/agenda/entries/undo-migrate')
            .set('X-Agenda-Owner-Id', String(owner.id))
            .send({ undoToken: body.undoToken })
            .expect(403);
        expect(denied.body.errorCode).toBe('AGENDA_MIGRATE_UNDO_FORBIDDEN');
        await ownerAgent.post('/api/agenda/entries/undo-migrate').send({ undoToken: body.undoToken }).expect(200);
        expect((await AgendaEntry.findByPk(entry.id)).status).toBe('open');
        expect(await AgendaEntry.findByPk(body.createdCloneIds[0])).toBeNull();
        await ownerAgent.post('/api/agenda/entries/undo-migrate').send({ undoToken: body.undoToken }).expect(404);
    });

    test('B10 conflicting undo preserves source and target instead of partially reverting', async () => {
        const { entry, body } = await migrate('2030-02-03', '2030-02-04');
        const cloneId = body.createdCloneIds[0];
        await ownerAgent.patch(`/api/agenda/entries/${cloneId}`).send({ content: 'edited after rollover' }).expect(200);
        const conflict = await ownerAgent
            .post('/api/agenda/entries/undo-migrate')
            .send({ undoToken: body.undoToken })
            .expect(409);
        expect(conflict.body.errorCode).toBe('AGENDA_MIGRATE_UNDO_CONFLICT');
        expect((await AgendaEntry.findByPk(entry.id)).status).toBe('migrated');
        expect((await AgendaEntry.findByPk(cloneId)).content).toBe('edited after rollover');
    });

    test('B11 expired undo tokens cannot revert committed entries', async () => {
        const { entry, body } = await migrate('2030-02-05', '2030-02-06');
        const tokenHash = crypto.createHash('sha256').update(body.undoToken).digest('hex');
        await AgendaRolloverUndo.update({ expiresAt: new Date('2000-01-01') }, { where: { tokenHash } });

        const res = await ownerAgent
            .post('/api/agenda/entries/undo-migrate')
            .send({ undoToken: body.undoToken })
            .expect(404);
        expect(res.body.errorCode).toBe('AGENDA_MIGRATE_UNDO_EXPIRED_OR_INVALID');
        expect((await AgendaEntry.findByPk(entry.id)).status).toBe('migrated');
    });

    test('B12 a valid but expired public share has the same response as an unknown share', async () => {
        const token = crypto.randomBytes(32).toString('hex');
        await AgendaShare.create({
            ownerId: owner.id,
            shareTokenHash: crypto.createHash('sha256').update(token).digest('hex'),
            startDate: DAY,
            endDate: DAY,
            isActive: true,
            expiresAt: new Date(Date.now() - 1000),
        });
        const expiredResponse = await request(app).get(`/api/public/agenda/${token}`).expect(404);
        const missingResponse = await request(app)
            .get(`/api/public/agenda/${'f'.repeat(64)}`)
            .expect(404);
        expect(expiredResponse.body).toEqual(missingResponse.body);
        expect(expiredResponse.headers['cache-control']).toBe('no-store');
    });

    test('B13 undo restores the privacy and deletion state of a reused target entry', async () => {
        const fromDate = '2030-02-07';
        const toDate = '2030-02-08';
        const source = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: fromDate,
            entryType: 'task',
            content: 'private source',
            isPrivate: true,
        });
        const deletedAt = new Date('2026-01-01T00:00:00Z');
        const target = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            updatedByUserId: writer.id,
            date: toDate,
            entryType: 'task',
            content: 'existing target',
            migratedFromEntryId: source.id,
            status: 'cancelled',
            isPrivate: false,
            deletedAt,
        });

        const migrated = await ownerAgent
            .post('/api/agenda/entries/migrate-unfinished')
            .send({ fromDate, toDate, entryIds: [source.id] })
            .expect(200);
        expect(migrated.body.createdCloneIds).toEqual([target.id]);
        expect(await target.reload()).toMatchObject({ isPrivate: true, status: 'open', deletedAt: null });

        await ownerAgent
            .post('/api/agenda/entries/undo-migrate')
            .send({ undoToken: migrated.body.undoToken })
            .expect(200);

        expect(await target.reload()).toMatchObject({
            isPrivate: false,
            status: 'cancelled',
            deletedAt,
            updatedByUserId: writer.id,
        });
        expect(await source.reload()).toMatchObject({ status: 'open', migratedToDate: null });
    });

    test('B14 undo restores the pending proposal even when the target clears scheduled times', async () => {
        const fromDate = '2030-02-09';
        const toDate = '2030-02-10';
        const proposal = {
            approvalStatus: 'pending_approval',
            proposedDate: fromDate,
            proposedTimeSlot: '10:00',
            proposedEndTime: '10:30',
            approvalNote: 'Toplantı önerisi',
        };
        const source = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: fromDate,
            timeSlot: '09:00',
            entryType: 'schedule',
            content: 'pending appointment',
            ...proposal,
        });

        const migrated = await ownerAgent
            .post('/api/agenda/entries/migrate-unfinished')
            .send({ fromDate, toDate, entryIds: [source.id], clearScheduleTimes: true })
            .expect(200);
        const [targetId] = migrated.body.createdCloneIds;
        expect(await source.reload()).toMatchObject({ status: 'migrated', approvalStatus: 'none' });
        expect(await AgendaEntry.findByPk(targetId)).toMatchObject({
            approvalStatus: 'pending_approval',
            proposedDate: null,
            proposedTimeSlot: null,
            proposedEndTime: null,
        });

        await ownerAgent
            .post('/api/agenda/entries/undo-migrate')
            .send({ undoToken: migrated.body.undoToken })
            .expect(200);

        expect(await source.reload()).toMatchObject({ ...proposal, status: 'open', migratedToDate: null });
        expect(await AgendaEntry.findByPk(targetId)).toBeNull();
    });

    test('B15 card-filtered searches include only matching entries and visible cards', async () => {
        const publicCard = await createTestCard(owner.id, { visibility: 'public', email: 'agenda-public@test.com' });
        const privateCard = await createTestCard(owner.id, { visibility: 'private', email: 'agenda-private@test.com' });
        const unrelatedCard = await createTestCard(owner.id, { visibility: 'public', email: 'agenda-other@test.com' });
        await AgendaEntryContact.bulkCreate([
            { entryId: publicEntry.id, cardId: publicCard.id, displayNameSnapshot: 'Public contact' },
            { entryId: publicEntry.id, cardId: privateCard.id, displayNameSnapshot: 'Private contact' },
            { entryId: privateEntry.id, cardId: publicCard.id, displayNameSnapshot: 'Public contact' },
        ]);
        const delegateSearch = (cardId) =>
            readerAgent.get('/api/agenda/search').query({ cardId }).set('X-Agenda-Owner-Id', String(owner.id));

        const delegated = await delegateSearch(publicCard.id).expect(200);
        expect(delegated.body.entries.map(({ id }) => id)).toEqual([publicEntry.id]);
        expect(delegated.body.entries[0].contactLinks.map(({ cardId }) => cardId)).toEqual([publicCard.id]);
        expect((await delegateSearch(privateCard.id).expect(200)).body.entries).toEqual([]);
        expect((await delegateSearch(unrelatedCard.id).expect(200)).body.entries).toEqual([]);

        const owned = await ownerAgent.get('/api/agenda/search').query({ cardId: privateCard.id }).expect(200);
        expect(owned.body.entries.map(({ id }) => id)).toEqual([publicEntry.id]);
    });

    test('B16 the PDF download can finish while its audit insert remains pending', async () => {
        let releaseAudit;
        let pdfInsert;
        const pending = new Promise((resolve) => {
            releaseAudit = resolve;
        });
        const create = AuditLog.create.bind(AuditLog);
        const write = jest.spyOn(AuditLog, 'create').mockImplementation((record, ...options) => {
            if (record.action !== 'AGENDA_PDF_EXPORT') return create(record, ...options);
            pdfInsert = pending.then(() => create(record, ...options));
            return pdfInsert;
        });

        try {
            const response = await ownerAgent
                .get('/api/agenda/export/pdf')
                .query({ startDate: DAY })
                .timeout({ deadline: 5000 })
                .expect(200);
            expect(response.headers['content-type']).toBe('application/pdf');
            expect(pdfInsert).toBeDefined();
        } finally {
            write.mockRestore();
            releaseAudit();
            await pdfInsert;
        }
    });
});
