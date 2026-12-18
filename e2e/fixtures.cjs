const password = 'BrowserFixture!42';
const totpSecret = 'JBSWY3DPEHPK3PXP';
const accounts = {
    cards: 'browser_cards',
    owner: 'browser_owner',
    delegate: 'browser_delegate',
    rollover: 'browser_rollover',
    totp: 'browser_totp',
};

const agenda = {
    ownerName: 'Browser Agenda Owner',
    publicEntry: 'Board briefing for the browser suite',
    privateEntry: 'Confidential item for the browser suite',
    publicNotes: 'Shared briefing notes for the browser suite',
    privateNotes: 'Private scratchpad for the browser suite',
    proposal: 'Review quarterly browser report',
    rolloverEntry: 'Renew browser test subscription',
};

async function seed({ sequelize, User, AgendaPage, AgendaEntry, AgendaDelegation }, encrypt) {
    await sequelize.transaction(async (transaction) => {
        const users = {};
        for (const [key, username] of Object.entries(accounts)) {
            users[key] = await User.create(
                {
                    username,
                    email: `${username}@example.test`,
                    displayName: key === 'owner' ? agenda.ownerName : username,
                    password,
                    isApproved: true,
                    ...(key === 'totp' && { twoFactorEnabled: true, twoFactorSecret: encrypt(totpSecret) }),
                },
                { transaction },
            );
        }

        const now = new Date();
        const date = now.toISOString().slice(0, 10);
        const ownerId = users.owner.id;
        await AgendaPage.create(
            { ownerId, date, freeformNotes: agenda.publicNotes, privateNotes: agenda.privateNotes },
            { transaction },
        );
        await AgendaEntry.bulkCreate(
            [
                { ownerId, date, content: agenda.publicEntry },
                { ownerId, date, content: agenda.privateEntry, isPrivate: true },
                {
                    ownerId,
                    date,
                    content: agenda.proposal,
                    entryType: 'schedule',
                    approvalStatus: 'pending_approval',
                    proposedDate: date,
                    proposedTimeSlot: '14:00',
                    proposedEndTime: '14:30',
                },
                { ownerId: users.rollover.id, date, content: agenda.rolloverEntry, entryType: 'task' },
            ],
            { transaction },
        );
        await AgendaDelegation.create(
            {
                principalUserId: ownerId,
                delegateUserId: users.delegate.id,
                startsAt: new Date(now.getTime() - 86_400_000),
                endsAt: new Date(now.getTime() + 86_400_000),
                permission: 'write',
            },
            { transaction },
        );
    });
}

module.exports = { accounts, agenda, password, totpSecret, seed };
