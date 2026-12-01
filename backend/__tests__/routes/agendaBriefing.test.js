const { createTestUser, setupSuite, getAuthAgent } = require('../helpers');
const { AgendaDelegation, AgendaEntry } = require('../../models');

const P = 'agbrf';

describe('Agenda Morning Briefing & Weekly Summary API', () => {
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

    test('GET /api/agenda/briefing returns morning briefing, weekly stats, rollover chains, and enforces privacy', async () => {
        const refDate = '2026-12-09'; // Wednesday
        const prevDate = '2026-12-07'; // Monday
        const prevDate2 = '2026-12-08'; // Tuesday

        // Overdue open entry
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: prevDate,
            entryType: 'task',
            content: 'Geciken bütçe onayı',
            status: 'open',
            priority: 5,
        });

        // Private overdue entry (should be hidden from substitute)
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: prevDate,
            entryType: 'task',
            content: 'Özel yönetici notu',
            status: 'open',
            isPrivate: true,
        });

        // 2-hop rollover chain: e1 -> e2 -> e3 (on refDate)
        const e1 = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: prevDate,
            entryType: 'call',
            content: 'Tekrarlayan arama',
            status: 'migrated',
        });
        const e2 = await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: prevDate2,
            entryType: 'call',
            content: 'Tekrarlayan arama',
            status: 'migrated',
            migratedFromEntryId: e1.id,
        });
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: refDate,
            entryType: 'call',
            content: 'Tekrarlayan arama',
            status: 'open',
            migratedFromEntryId: e2.id,
        });

        // Done entry in week + pending approval entry
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: refDate,
            timeSlot: '10:00',
            entryType: 'schedule',
            content: 'Tamamlanan toplantı',
            status: 'done',
        });
        await AgendaEntry.create({
            ownerId: owner.id,
            createdByUserId: owner.id,
            date: refDate,
            timeSlot: '15:00',
            entryType: 'schedule',
            content: 'Teyitsiz randevu',
            status: 'open',
            approvalStatus: 'pending_approval',
        });

        const ownerRes = await ownerAgent.get('/api/agenda/briefing').query({ date: refDate });
        expect(ownerRes.status).toBe(200);
        expect(ownerRes.body.weekStart).toBe('2026-12-07');
        expect(ownerRes.body.weekEnd).toBe('2026-12-13');

        expect(ownerRes.body.morning.overdueCount).toBe(2);
        expect(ownerRes.body.morning.unconfirmedCount).toBe(1);
        expect(ownerRes.body.morning.todayCount).toBe(3);

        expect(ownerRes.body.weekly.stats.done).toBe(1);
        expect(ownerRes.body.weekly.stats.migrated).toBe(2);
        expect(ownerRes.body.weekly.dailyBreakdown).toHaveLength(7);
        // Deduplicated chain: e1->e2->e3 appears once with rolloverCount 2
        expect(ownerRes.body.weekly.mostRolledOver).toHaveLength(1);
        expect(ownerRes.body.weekly.mostRolledOver[0].rolloverCount).toBe(2);

        const subRes = await subAgent
            .get('/api/agenda/briefing')
            .set('X-Agenda-Owner-Id', String(owner.id))
            .query({ date: refDate });
        expect(subRes.status).toBe(200);
        expect(subRes.body.morning.overdueCount).toBe(1);
        expect(subRes.body.morning.overdueEntries.some((e) => e.content === 'Özel yönetici notu')).toBe(false);
    });
});
