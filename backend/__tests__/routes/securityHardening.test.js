const request = require('supertest');
const passport = require('passport');
const speakeasy = require('speakeasy');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const app = require('../../server');
const { createTestUser, createTestAdmin, createTestCard, getAuthAgent } = require('../helpers');
const { encrypt } = require('../../utils/encryption');
const { isOrgAllowed } = require('../../utils/samlOrg');
const { claimAssertion } = require('../../utils/samlCache');

describe('Security boundaries', () => {
    test('full organizational DNs cannot turn domain components into alternative allow rules', () => {
        const rule = 'ou=it,dc=example,dc=com';
        expect(isOrgAllowed('ou=finance,dc=example,dc=com', rule)).toBe(false);
        expect(isOrgAllowed('ou=it-contractors,dc=other', 'ou=it')).toBe(false);
        expect(isOrgAllowed('ou=it,dc=example,dc=com', rule)).toBe(true);
        expect(isOrgAllowed('ou=sales,dc=example', '["ou=it","ou=sales"]')).toBe(true);
        expect(isOrgAllowed('ou=it,dc=example', 'dc=example')).toBe(false);
        expect(isOrgAllowed(null, rule)).toBe(false);
    });

    test('a signed assertion can only be claimed once, including concurrent deliveries', async () => {
        const id = crypto.randomUUID();
        const profile = { issuer: 'test-idp', getAssertion: () => ({ Assertion: { $: { ID: id } } }) };
        const results = await Promise.all([claimAssertion(profile), claimAssertion(profile)]);
        expect(results.sort()).toEqual([false, true]);
    });

    test('images follow card ownership, visibility and deletion state', async () => {
        const owner = await createTestUser({ username: 'sec_image_owner', email: 'sec_image_owner@test.com' });
        const other = await createTestUser({ username: 'sec_image_other', email: 'sec_image_other@test.com' });
        const ownerAgent = await getAuthAgent(owner);
        const otherAgent = await getAuthAgent(other);
        const filename = `${crypto.randomUUID()}.gif`;
        const dir = path.resolve(__dirname, '../../uploads');
        fs.mkdirSync(dir, { recursive: true });
        const filePath = path.join(dir, filename);
        fs.writeFileSync(filePath, Buffer.from('GIF89a'));
        try {
            const url = `/uploads/${filename}`;
            const card = await createTestCard(owner.id, { frontImageUrl: url });
            await request(app).get(url).expect(404);
            await otherAgent.get(url).expect(404);
            const visible = await ownerAgent.get(url).expect(200);
            expect(visible.headers['cache-control']).toContain('no-store');
            await card.update({ visibility: 'public' });
            await request(app).get(url).expect(200);
            await card.update({ deletedAt: new Date() });
            await ownerAgent.get(url).expect(404);
        } finally {
            fs.unlinkSync(filePath);
        }
    });

    test('public card readers cannot retrieve previous private snapshots or deleted history', async () => {
        const owner = await createTestUser({ username: 'sec_hist_owner', email: 'sec_hist_owner@test.com' });
        const other = await createTestUser({ username: 'sec_hist_other', email: 'sec_hist_other@test.com' });
        const card = await createTestCard(owner.id, { notes: 'previously private' });
        await card.update({ visibility: 'public', notes: '' });
        const ownerAgent = await getAuthAgent(owner);
        const otherAgent = await getAuthAgent(other);
        await otherAgent.get(`/api/cards/${card.id}/history`).expect(403);
        await ownerAgent.get(`/api/cards/${card.id}/history`).expect(200);
        await card.update({ deletedAt: new Date() });
        await ownerAgent.get(`/api/cards/${card.id}/history`).expect(404);
    });

    test('password change invalidates another device while preserving the verified current session', async () => {
        const user = await createTestUser({ username: 'sec_password', email: 'sec_password@test.com' });
        const first = await getAuthAgent(user);
        const stolen = await getAuthAgent(user);
        await first
            .put('/auth/change-password')
            .send({ currentPassword: 'Test1234!', newPassword: 'UpdatedSecure123!' })
            .expect(200);
        await stolen.get('/auth/me').expect(401);
        await first.get('/auth/me').expect(200);
    });

    test('admin password reset invalidates existing sessions', async () => {
        const admin = await createTestAdmin({ username: 'sec_reset_admin', email: 'sec_reset_admin@test.com' });
        const user = await createTestUser({ username: 'sec_reset_user', email: 'sec_reset_user@test.com' });
        const victim = await getAuthAgent(user);
        const adminAgent = await getAuthAgent(admin);
        await adminAgent.put(`/api/users/${user.id}/password`).send({ newPassword: 'ResetSecure123!' }).expect(200);
        await victim.get('/auth/me').expect(401);
    });

    test('offline changes cannot be posted using another account session', async () => {
        const user = await createTestUser({ username: 'sec_sync', email: 'sec_sync@test.com' });
        const agent = await getAuthAgent(user);
        await agent
            .post('/api/cards')
            .set('X-Offline-Owner-Id', String(user.id + 1))
            .send({ firstName: 'Secret' })
            .expect(403);
    });

    test('SAML does not establish authentication before the second factor succeeds', async () => {
        const secret = speakeasy.generateSecret().base32;
        const user = await createTestUser({
            username: 'sec_saml_totp',
            email: 'sec_saml_totp@test.com',
            twoFactorEnabled: true,
            twoFactorSecret: encrypt(secret),
        });
        const previous = passport._strategies.saml;
        passport.use('saml', {
            name: 'saml',
            authenticate() {
                this.success(user);
            },
        });
        try {
            const agent = request.agent(app);
            const callback = await agent.post('/auth/login/callback').expect(302);
            expect(callback.headers.location).toContain('saml2fa=1');
            await agent.get('/auth/me').expect(401);
            await agent.get('/api/cards').expect(401);
            await agent.post('/auth/saml/verify-2fa').send({ token: 'invalid' }).expect(401);
            const token = speakeasy.totp({ secret, encoding: 'base32' });
            await agent.post('/auth/saml/verify-2fa').send({ token }).expect(200);
            await agent.get('/auth/me').expect(200);
            await agent.post('/auth/saml/verify-2fa').send({ token }).expect(401);
        } finally {
            if (previous) passport.use('saml', previous);
            else passport.unuse('saml');
        }
    });
});
