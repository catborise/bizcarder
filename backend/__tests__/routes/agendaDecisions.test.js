const { createTestUser, setupSuite, getAuthAgent } = require('../helpers');
const { AgendaDelegation, AgendaEntry, AuditLog } = require('../../models');

const P = 'agdec';

describe('Agenda Decision Inbox & Approval Workflow', () => {
    let owner, substitute, ownerAgent, subAgent;

    beforeAll(async () => {
        await setupSuite(P);
        owner = await createTestUser({ username: `${P}_owner`, email: `${P}_owner@test.com` });
        substitute = await createTestUser({ username: `${P}_sub`, email: `${P}_sub@test.com` });
        ownerAgent = await getAuthAgent(owner);
        subAgent = await getAuthAgent(substitute);

        await AgendaDelegation.create({
            principalUserId: owner.id,
            delegateUserId: substitute.id,
            permission: 'write',
            startsAt: new Date(Date.now() - 86400000),
            endsAt: new Date(Date.now() + 7 * 86400000),
            isActive: true,
        });
    });

    test('substitute can create entry with approval request and propose new time', async () => {
        const createRes = await subAgent.post('/api/agenda/entries').set('X-Agenda-Owner-Id', String(owner.id)).send({
            date: '2026-12-10',
            timeSlot: '10:00',
            entryType: 'schedule',
            content: 'Yönetim kurulu ön görüşme',
            requestApproval: true,
            approvalNote: 'Uygunluk onayı rica edilir',
        });

        expect(createRes.status).toBe(201);
        expect(createRes.body.approvalStatus).toBe('pending_approval');

        const proposeRes = await subAgent
            .post(`/api/agenda/entries/${createRes.body.id}/propose`)
            .set('X-Agenda-Owner-Id', String(owner.id))
            .send({
                proposedDate: '2026-12-11',
                proposedTimeSlot: '14:30',
                proposedEndTime: '15:30',
                approvalNote: 'Saat 14:30 daha uygun olabilir',
            });

        expect(proposeRes.status).toBe(200);
        expect(proposeRes.body.approvalStatus).toBe('pending_approval');
        expect(proposeRes.body.proposedDate).toBe('2026-12-11');
        expect(proposeRes.body.proposedTimeSlot).toBe('14:30');
    });

    test('substitute cannot make executive decisions (403 AGENDA_OWNER_ONLY)', async () => {
        const entry = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: substitute.id,
            date: '2026-12-12',
            timeSlot: '11:00',
            entryType: 'schedule',
            content: 'Onay bekleyen randevu',
            approvalStatus: 'pending_approval',
        });

        const res = await subAgent
            .post(`/api/agenda/entries/${entry.id}/decision`)
            .set('X-Agenda-Owner-Id', String(owner.id))
            .send({ action: 'approve' });

        expect(res.status).toBe(403);
        expect(res.body.errorCode).toBe('AGENDA_OWNER_ONLY');
    });

    test('owner lists pending decisions (including private) while substitute cannot see private ones', async () => {
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: '2026-12-13',
            entryType: 'task',
            content: 'Özel yönetici kararı',
            isPrivate: true,
            approvalStatus: 'pending_approval',
        });

        const ownerRes = await ownerAgent.get('/api/agenda/decisions');
        expect(ownerRes.status).toBe(200);
        expect(ownerRes.body.decisions.some((d) => d.content === 'Özel yönetici kararı')).toBe(true);

        const subRes = await subAgent.get('/api/agenda/decisions').set('X-Agenda-Owner-Id', String(owner.id));
        expect(subRes.status).toBe(200);
        expect(subRes.body.decisions.some((d) => d.content === 'Özel yönetici kararı')).toBe(false);
    });

    test('owner can approve, reschedule, and reject decisions', async () => {
        const toApprove = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: substitute.id,
            date: '2026-12-14',
            timeSlot: '09:00',
            proposedDate: '2026-12-15',
            proposedTimeSlot: '15:00',
            entryType: 'schedule',
            content: 'Onaylanacak toplantı',
            approvalStatus: 'pending_approval',
        });

        const approveRes = await ownerAgent
            .post(`/api/agenda/entries/${toApprove.id}/decision`)
            .send({ action: 'approve', approvalNote: 'Onaylandı' });
        expect(approveRes.status).toBe(200);
        expect(approveRes.body.approvalStatus).toBe('approved');
        expect(approveRes.body.date).toBe('2026-12-15');
        expect(approveRes.body.timeSlot).toBe('15:00');
        expect(approveRes.body.proposedDate).toBeNull();

        const toReschedule = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: substitute.id,
            date: '2026-12-16',
            timeSlot: '10:00',
            entryType: 'schedule',
            content: 'Saati değişecek toplantı',
            approvalStatus: 'pending_approval',
        });

        const rescheduleRes = await ownerAgent.post(`/api/agenda/entries/${toReschedule.id}/decision`).send({
            action: 'reschedule',
            proposedDate: '2026-12-16',
            proposedTimeSlot: '16:30',
            approvalNote: '16:30 olsun',
        });
        expect(rescheduleRes.status).toBe(200);
        expect(rescheduleRes.body.approvalStatus).toBe('approved');
        expect(rescheduleRes.body.timeSlot).toBe('16:30');

        const toReject = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: substitute.id,
            date: '2026-12-17',
            entryType: 'schedule',
            content: 'Reddedilecek toplantı',
            approvalStatus: 'pending_approval',
        });

        const rejectRes = await ownerAgent
            .post(`/api/agenda/entries/${toReject.id}/decision`)
            .send({ action: 'reject', approvalNote: 'Ertelensin' });
        expect(rejectRes.status).toBe(200);
        expect(rejectRes.body.approvalStatus).toBe('rejected');

        // Stale / already resolved decision returns 409
        const alreadyResolved = await ownerAgent
            .post(`/api/agenda/entries/${toReject.id}/decision`)
            .send({ action: 'approve' });
        expect(alreadyResolved.status).toBe(409);
        expect(alreadyResolved.body.errorCode).toBe('DECISION_ALREADY_RESOLVED');
    });

    test('invalidates approval when substitute edits an approved slot and records audit logs', async () => {
        const entry = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: substitute.id,
            date: '2026-12-18',
            timeSlot: '10:00',
            entryType: 'schedule',
            content: 'Onaylı randevu',
            approvalStatus: 'approved',
            approvedByUserId: owner.id,
            approvedAt: new Date(),
        });

        const patchRes = await subAgent
            .patch(`/api/agenda/entries/${entry.id}`)
            .set('X-Agenda-Owner-Id', String(owner.id))
            .send({ timeSlot: '11:30' });
        expect(patchRes.status).toBe(200);
        expect(patchRes.body.approvalStatus).toBe('pending_approval');

        const otherLog = await AuditLog.create({
            action: 'AGENDA_ENTRY_UPDATE',
            ownerId: substitute.id,
            actorId: substitute.id,
            sourceType: 'agenda_entry',
            sourceId: String(entry.id + 1),
            details: `Misleading text (ownerId=${owner.id})`,
        });
        const auditRes = await ownerAgent.get('/api/agenda/audit-logs');
        expect(auditRes.status).toBe(200);
        expect(auditRes.body.logs.some((l) => l.action.startsWith('AGENDA_DECISION_'))).toBe(true);
        expect(auditRes.body.logs).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    action: 'AGENDA_ENTRY_UPDATE',
                    sourceType: 'agenda_entry',
                    sourceId: String(entry.id),
                    actor: expect.objectContaining({ id: substitute.id, isSubstitute: true }),
                }),
            ]),
        );
        expect(auditRes.body.logs.some((log) => log.id === otherLog.id)).toBe(false);
    });
});
