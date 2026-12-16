jest.mock('../../utils/mailer', () => ({
    sendWelcomeEmail: jest.fn(),
    sendApprovalEmail: jest.fn(),
}));

const fs = require('node:fs');
const path = require('node:path');
const { sequelize, SideEffectJob } = require('../../models');
const { sendWelcomeEmail } = require('../../utils/mailer');
const { queueAccountEmail, queueCardImageRemoval, processQueuedEffects } = require('../../utils/sideEffectQueue');
const { createTestUser, createTestCard } = require('../helpers');

describe('durable side effects', () => {
    let owner;

    beforeAll(async () => {
        owner = await createTestUser({ username: 'side_effect_owner', email: 'side_effect_owner@example.test' });
    });

    afterEach(() => jest.restoreAllMocks());

    test('does not publish a queued effect if the transaction rolls back', async () => {
        let id;
        await expect(
            sequelize.transaction(async (transaction) => {
                const job = await queueAccountEmail('account_welcome', owner.id, transaction);
                id = job.id;
                throw new Error('rollback');
            }),
        ).rejects.toThrow('rollback');

        expect(await SideEffectJob.findByPk(id)).toBeNull();
        expect(sendWelcomeEmail).not.toHaveBeenCalled();
    });

    test('retries email with the same message identifier and only one worker owns each attempt', async () => {
        sendWelcomeEmail
            .mockReset()
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({ accepted: [owner.email] });
        const job = await queueAccountEmail('account_welcome', owner.id);
        await Promise.all([processQueuedEffects([job]), processQueuedEffects([job])]);

        expect(sendWelcomeEmail).toHaveBeenCalledTimes(1);
        expect((await job.reload()).availableAt.getTime()).toBeGreaterThan(Date.now());
        const firstMessageId = sendWelcomeEmail.mock.calls[0][1];

        await job.update({ availableAt: new Date('2000-01-01') });
        await Promise.all([processQueuedEffects([job]), processQueuedEffects([job])]);

        expect(sendWelcomeEmail).toHaveBeenCalledTimes(2);
        expect(sendWelcomeEmail.mock.calls[1][1]).toBe(firstMessageId);
        expect(await SideEffectJob.findByPk(job.id)).toBeNull();
    });

    test('retains failed file removals and never removes a file still referenced by another card', async () => {
        const directory = fs.mkdtempSync(path.join(__dirname, '../../uploads/r25-test-'));
        const retained = path.join(directory, 'retained.png');
        const removed = path.join(directory, 'removed.png');
        fs.writeFileSync(retained, 'test');
        fs.writeFileSync(removed, 'test');
        try {
            const urls = {
                frontImageUrl: `/uploads/${path.basename(directory)}/retained.png`,
                backImageUrl: `/uploads/${path.basename(directory)}/removed.png`,
            };
            await createTestCard(owner.id, { frontImageUrl: urls.frontImageUrl });
            const jobs = await sequelize.transaction((transaction) => queueCardImageRemoval([urls], transaction));
            const deletion = jest.spyOn(fs.promises, 'unlink').mockRejectedValueOnce(
                Object.assign(new Error(), {
                    code: 'EACCES',
                }),
            );
            await processQueuedEffects(jobs);
            expect(await SideEffectJob.findByPk(jobs[0].id)).toBeNull();
            expect(await SideEffectJob.findByPk(jobs[1].id)).not.toBeNull();
            expect(fs.existsSync(retained)).toBe(true);
            expect(fs.existsSync(removed)).toBe(true);
            deletion.mockRestore();

            await SideEffectJob.update({ availableAt: new Date('2000-01-01') }, { where: { id: jobs[1].id } });
            await processQueuedEffects(jobs);
            expect(await SideEffectJob.findByPk(jobs[1].id)).toBeNull();
            expect(fs.existsSync(retained)).toBe(true);
            expect(fs.existsSync(removed)).toBe(false);
        } finally {
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });
});
