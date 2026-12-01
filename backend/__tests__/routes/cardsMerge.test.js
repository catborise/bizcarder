const { createTestUser, createTestCard, setupSuite, getAuthAgent } = require('../helpers');
const { Tag, Interaction, AgendaEntry, AgendaEntryContact, BusinessCard } = require('../../models');

const P = 'cmerge';

describe('Cards Duplicate Check & Merge Routes', () => {
    let user, otherUser, agent;

    beforeAll(async () => {
        await setupSuite(P);
        user = await createTestUser({ username: `${P}_user`, email: `${P}_user@test.com` });
        otherUser = await createTestUser({ username: `${P}_other`, email: `${P}_other@test.com` });
        agent = await getAuthAgent(user);
    });

    describe('GET /api/cards/check-duplicate', () => {
        test('matches normalized Turkish name and formatted phone', async () => {
            const card = await createTestCard(user.id, {
                firstName: 'Çağrı',
                lastName: 'ŞAHİN',
                phone: '+90 532 111 22 33',
                email: `${P}_cagri@acme.com`,
            });

            const byPhone = await agent.get('/api/cards/check-duplicate').query({
                firstName: 'Unknown',
                lastName: 'Person',
                phone: '05321112233',
            });
            expect(byPhone.status).toBe(200);
            expect(byPhone.body.id).toBe(card.id);
            expect(byPhone.body.matchReason).toBe('phone');

            const byFuzzyName = await agent.get('/api/cards/check-duplicate').query({
                firstName: 'Cagri',
                lastName: 'Sahin',
            });
            expect(byFuzzyName.status).toBe(200);
            expect(byFuzzyName.body.id).toBe(card.id);
            expect(byFuzzyName.body.matchReason).toBe('name_exact');
        });
    });

    describe('POST /api/cards/:id/merge', () => {
        test('merges OCR fields and unions tags into existing card', async () => {
            const tag1 = await Tag.create({ name: `${P}_VIP`, color: '#ff0000', ownerId: user.id });
            const tag2 = await Tag.create({ name: `${P}_OCR`, color: '#00ff00', ownerId: user.id });

            const target = await createTestCard(user.id, {
                firstName: 'Deniz',
                lastName: 'Kaya',
                company: 'Old Co',
                email: `${P}_deniz@old.com`,
                phone: null,
            });
            await target.setTags([tag1.id]);

            const res = await agent.post(`/api/cards/${target.id}/merge`).send({
                firstName: 'Deniz',
                lastName: 'Kaya',
                company: 'New Co',
                phone: '05334445566',
                notes: 'OCR ile güncellendi',
                tags: [tag2.id],
            });

            expect(res.status).toBe(200);
            expect(res.body.company).toBe('New Co');
            expect(res.body.phone).toBe('05334445566');
            expect(res.body.notes).toBe('OCR ile güncellendi');
            const tagIds = res.body.tags.map((t) => t.id).sort();
            expect(tagIds).toEqual([tag1.id, tag2.id].sort());
        });

        test('merges sourceCardId interactions, agenda links, and tags, then soft-deletes sourceCard', async () => {
            const tagA = await Tag.create({ name: `${P}_TagA`, color: '#111111', ownerId: user.id });
            const tagB = await Tag.create({ name: `${P}_TagB`, color: '#222222', ownerId: user.id });

            const target = await createTestCard(user.id, {
                firstName: 'Ece',
                lastName: 'Demir',
                email: `${P}_ece@corp.com`,
                phone: null,
                company: null,
                frontImageUrl: null,
            });
            await target.setTags([tagA.id]);

            const source = await createTestCard(user.id, {
                firstName: 'Ece',
                lastName: 'Demir',
                email: `${P}_ece2@corp.com`,
                phone: '05441234567',
                company: 'Source Corp',
                frontImageUrl: '/uploads/source-front.jpg',
            });
            await source.setTags([tagB.id]);

            const interactionDate = new Date('2026-11-28T10:00:00Z');
            await Interaction.create({
                cardId: source.id,
                userId: user.id,
                type: 'call',
                notes: 'Kaynak kart görüşmesi',
                date: interactionDate,
            });

            const entry = await AgendaEntry.create({
                ownerId: user.id,
                createdByUserId: user.id,
                date: '2026-12-05',
                entryType: 'call',
                content: 'Ece ile görüşme',
                status: 'open',
            });
            await AgendaEntryContact.create({
                entryId: entry.id,
                cardId: source.id,
                displayNameSnapshot: 'Ece Demir',
            });

            const res = await agent.post(`/api/cards/${target.id}/merge`).send({
                sourceCardId: source.id,
            });

            expect(res.status).toBe(200);
            expect(res.body.phone).toBe('05441234567');
            expect(res.body.company).toBe('Source Corp');
            expect(res.body.frontImageUrl).toBe('/uploads/source-front.jpg');
            expect(new Date(res.body.lastInteractionDate).toISOString()).toBe(interactionDate.toISOString());
            expect(res.body.tags.map((t) => t.id).sort()).toEqual([tagA.id, tagB.id].sort());

            const movedInteractions = await Interaction.findAll({ where: { cardId: target.id } });
            expect(movedInteractions.length).toBe(1);

            const movedLinks = await AgendaEntryContact.findAll({ where: { cardId: target.id } });
            expect(movedLinks.length).toBe(1);

            const deletedSource = await BusinessCard.findByPk(source.id);
            expect(deletedSource.deletedAt).not.toBeNull();
            expect(deletedSource.frontImageUrl).toBeNull();
        });

        test('returns 409 MERGE_PRIVACY_CONFLICT when merging private source into public target without confirmation', async () => {
            const target = await createTestCard(user.id, {
                firstName: 'Pub',
                lastName: 'Target',
                visibility: 'public',
                email: `${P}_pubtarget@corp.com`,
            });
            const source = await createTestCard(user.id, {
                firstName: 'Priv',
                lastName: 'Source',
                visibility: 'private',
                email: `${P}_privsource@corp.com`,
            });

            const res = await agent.post(`/api/cards/${target.id}/merge`).send({
                sourceCardId: source.id,
            });
            expect(res.status).toBe(409);
            expect(res.body.errorCode).toBe('MERGE_PRIVACY_CONFLICT');
        });

        test('returns 403 when trying to merge into another users public card', async () => {
            const othersCard = await createTestCard(otherUser.id, {
                firstName: 'Public',
                lastName: 'Owner',
                visibility: 'public',
                email: `${P}_public@corp.com`,
            });

            const res = await agent.post(`/api/cards/${othersCard.id}/merge`).send({
                company: 'Hacked Co',
            });

            expect(res.status).toBe(403);
            expect(res.body.errorCode).toBe('CARD_UPDATE_FORBIDDEN');
        });
    });
});
