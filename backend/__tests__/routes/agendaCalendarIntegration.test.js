const supertest = require('supertest');
const app = require('../../server');
const { createTestUser, setupSuite, getAuthAgent } = require('../helpers');
const { AgendaDelegation, AgendaEntry } = require('../../models');

const P = 'agcal';

describe('Agenda Free/Busy & WebCal Calendar Feed', () => {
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
            permission: 'read',
            startsAt: new Date(Date.now() - 86400000),
            endsAt: new Date(Date.now() + 7 * 86400000),
            isActive: true,
        });
    });

    test('GET /api/agenda/free-busy computes free/busy blocks and masks private entries for delegates', async () => {
        const targetDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: targetDate,
            timeSlot: '10:00',
            endTime: '11:30',
            entryType: 'schedule',
            content: 'Bütçe toplantısı',
            isPrivate: false,
        });
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: targetDate,
            timeSlot: '14:00',
            endTime: '15:00',
            entryType: 'schedule',
            content: 'Gizli doktor randevusu',
            isPrivate: true,
        });

        const ownerRes = await ownerAgent
            .get('/api/agenda/free-busy')
            .query({ startDate: targetDate, endDate: targetDate });
        expect(ownerRes.status).toBe(200);
        expect(ownerRes.body.days).toHaveLength(1);
        const day = ownerRes.body.days[0];
        expect(day.busyBlocks).toHaveLength(2);
        expect(day.busyBlocks[1].title).toBe('Gizli doktor randevusu');
        expect(day.freeBlocks.map((f) => `${f.startTime}-${f.endTime}`)).toEqual([
            '08:00-10:00',
            '11:30-14:00',
            '15:00-19:00',
        ]);

        const subRes = await subAgent
            .get('/api/agenda/free-busy')
            .set('X-Agenda-Owner-Id', String(owner.id))
            .query({ startDate: targetDate, endDate: targetDate });
        expect(subRes.status).toBe(200);
        const subDay = subRes.body.days[0];
        expect(subDay.busyBlocks[0].title).toBe('Bütçe toplantısı');
        expect(subDay.busyBlocks[1].isPrivate).toBe(true);
        expect(subDay.busyBlocks[1].title).toBeNull();
    });

    test('WebCal feed lifecycle: owner generates, public ICS masks private entries, handles approval status, and revoke invalidates', async () => {
        const feedDate = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: feedDate,
            timeSlot: '09:00',
            endTime: '09:45',
            entryType: 'schedule',
            content: 'Onaylı yönetim toplantısı',
            approvalStatus: 'approved',
            isPrivate: false,
        });
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: feedDate,
            timeSlot: '11:00',
            entryType: 'schedule',
            content: 'Özel aile randevusu',
            isPrivate: true,
        });
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: feedDate,
            timeSlot: '13:00',
            entryType: 'schedule',
            content: 'Onay bekleyen davet',
            approvalStatus: 'pending_approval',
        });
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: feedDate,
            timeSlot: '16:00',
            entryType: 'schedule',
            content: 'Reddedilen toplantı',
            approvalStatus: 'rejected',
        });

        const subForbidden = await subAgent
            .post('/api/agenda/calendar-feed')
            .set('X-Agenda-Owner-Id', String(owner.id));
        expect(subForbidden.status).toBe(403);
        expect(subForbidden.body.errorCode).toBe('AGENDA_OWNER_ONLY');

        const genRes = await ownerAgent.post('/api/agenda/calendar-feed');
        expect(genRes.status).toBe(201);
        expect(genRes.body.enabled).toBe(true);
        expect(genRes.body.token).toMatch(/^[0-9a-f]{64}$/i);

        const feedRes = await supertest(app).get(genRes.body.feedPath);
        expect(feedRes.status).toBe(200);
        expect(feedRes.headers['content-type']).toContain('text/calendar');
        expect(feedRes.text).toContain('BEGIN:VCALENDAR');
        expect(feedRes.text).not.toContain('METHOD:PUBLISH');
        expect(feedRes.text).toContain('Onaylı yönetim toplantısı');
        expect(feedRes.text).toContain('SUMMARY:Meşgul (Özel)');
        expect(feedRes.text).not.toContain('Özel aile randevusu');
        expect(feedRes.text).toContain('STATUS:TENTATIVE');
        expect(feedRes.text).not.toContain('Reddedilen toplantı');

        const revokeRes = await ownerAgent.delete('/api/agenda/calendar-feed');
        expect(revokeRes.status).toBe(200);
        expect(revokeRes.body.enabled).toBe(false);

        const afterRevoke = await supertest(app).get(genRes.body.feedPath);
        expect(afterRevoke.status).toBe(404);
    });
});
