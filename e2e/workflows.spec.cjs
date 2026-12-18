const { test, expect } = require('@playwright/test');
const speakeasy = require('../backend/node_modules/speakeasy');
const { accounts, agenda, password, totpSecret } = require('./fixtures.cjs');

async function useEnglish(context) {
    await context.addInitScript(() => localStorage.setItem('language', 'en'));
}

test.beforeEach(async ({ context }) => {
    await useEnglish(context);
});

async function enterCredentials(page, username, destination) {
    await page.goto(destination);
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel(/Username/).fill(username);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
}

async function signIn(page, username, destination) {
    await enterCredentials(page, username, destination);
    await expect(page).toHaveURL(new RegExp(`${destination}$`));
}

async function addAgendaLine(page, content) {
    const quickEntry = page.getByRole('textbox', { name: 'Add quick agenda line' });
    await quickEntry.fill(content);
    await quickEntry.press('Enter');
    await expect(page.getByText(content, { exact: true })).toBeVisible();
}

test('requires a valid second factor before granting access to a protected page', async ({ page }) => {
    await enterCredentials(page, accounts.totp, '/contacts');
    const code = page.getByLabel('2FA', { exact: true });
    await expect(code).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);

    const time = Math.floor(Date.now() / 1000);
    const options = { secret: totpSecret, encoding: 'base32' };
    let invalidCode = '000000';
    while (speakeasy.totp.verify({ ...options, token: invalidCode, time, window: 2 })) {
        invalidCode = String(Number(invalidCode) + 1).padStart(6, '0');
    }
    const submit = page.getByRole('button', { name: 'Sign In', exact: true });
    await code.fill(invalidCode);
    await submit.click();
    await expect(page.getByText('Invalid 2FA token.', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);

    await code.fill(speakeasy.totp(options));
    await submit.click();
    await expect(page).toHaveURL(/\/contacts$/);
    await page.reload();
    await expect(page.getByRole('button', { name: '+ Add New Card', exact: true })).toBeVisible();
});

test('creates a business card and moves it to the recoverable trash', async ({ page }) => {
    await signIn(page, accounts.cards, '/contacts');
    await page.getByRole('button', { name: '+ Add New Card', exact: true }).click();
    await page.getByPlaceholder('First Name *').fill('Ada');
    await page.getByPlaceholder('Last Name *').fill('Browser');
    await page.locator('input[name="email"]').fill('ada.browser@example.test');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Business card added successfully!', { exact: true })).toBeVisible();

    await page.reload();
    const name = page.getByRole('heading', { name: /^Ada Browser$/i });
    await expect(name).toBeVisible();
    await page.getByRole('button', { name: 'Delete Business Card' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Yes, Delete' }).click();
    await expect(name).toHaveCount(0);

    await page.goto('/trash');
    await expect(name).toBeVisible();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(name).toHaveCount(0);
    await page.goto('/contacts');
    await expect(name).toBeVisible();
});

test('lets a substitute write to the delegated agenda while keeping private data hidden', async ({ page }) => {
    await signIn(page, accounts.delegate, '/agenda');
    const switcher = page.getByRole('combobox', { name: 'Active Agenda Selection' });
    const owner = switcher.getByRole('option', { name: new RegExp(agenda.ownerName) });
    await expect(owner).toHaveCount(1);
    const ownerId = await owner.getAttribute('value');
    await switcher.selectOption(ownerId);

    await expect(page.getByText(agenda.publicEntry, { exact: true })).toBeVisible();
    await expect(page.getByText(agenda.privateEntry, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Share Page' })).toHaveCount(0);

    const delegatedEntry = 'Prepare delegate meeting packet';
    await addAgendaLine(page, delegatedEntry);
    await switcher.selectOption('');
    await expect(page.getByText(delegatedEntry, { exact: true })).toHaveCount(0);
    await switcher.selectOption(ownerId);
    await expect(page.getByText(delegatedEntry, { exact: true })).toBeVisible();
});

test('shares only public agenda content with a signed-out browser', async ({ page, browser }) => {
    await signIn(page, accounts.owner, '/agenda');
    await expect(page.getByText(agenda.privateEntry, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Share Page' }).click();
    await page.getByLabel('Share Title').fill('External Browser Briefing');
    await page.getByRole('button', { name: 'Create Secure Share Link' }).click();

    const link = page.locator('input[readonly][type="text"]');
    await expect(link).toHaveValue(/\/agenda\/share\//);
    const visitor = await browser.newContext();
    try {
        await useEnglish(visitor);
        const publicPage = await visitor.newPage();
        await publicPage.goto(await link.inputValue());
        await expect(publicPage.getByRole('heading', { name: 'External Browser Briefing' })).toBeVisible();
        await expect(publicPage.getByText(agenda.publicEntry, { exact: true })).toBeVisible();
        await expect(publicPage.getByText(agenda.publicNotes, { exact: true })).toBeVisible();
        await expect(publicPage.getByText(agenda.privateEntry, { exact: true })).toHaveCount(0);
        await expect(publicPage.getByText(agenda.privateNotes, { exact: true })).toHaveCount(0);
    } finally {
        await visitor.close();
    }
});

test('approves a pending schedule proposal and retains the decision after reload', async ({ page }) => {
    await signIn(page, accounts.owner, '/agenda');
    const inbox = page.getByRole('button', { name: 'Decision Inbox' });
    await inbox.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(agenda.proposal, { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: /\bApprove$/ }).click();
    await expect(dialog.getByText(agenda.proposal, { exact: true })).toHaveCount(0);

    await page.reload();
    await inbox.click();
    await dialog.getByRole('button', { name: /Approved/ }).click();
    await expect(dialog.getByText(agenda.proposal, { exact: true })).toBeVisible();
});

test('rolls an open agenda task forward and then undoes the move', async ({ page }) => {
    await signIn(page, accounts.rollover, '/agenda');
    const schedule = page.getByRole('region', { name: 'Left Page: Daily Schedule & Entries' });
    const task = schedule.getByText(agenda.rolloverEntry, { exact: true });
    const datePicker = page.getByLabel('Agenda Date', { exact: true });
    await expect(task).toBeVisible();
    const originalDate = await datePicker.inputValue();

    await page.getByRole('button', { name: 'Selective Rollover' }).click();
    const targetDate = await page.getByLabel('Target Date').inputValue();
    await page.getByRole('checkbox', { name: new RegExp(agenda.rolloverEntry) }).check();
    await page.getByRole('button', { name: /Roll Over Selected/ }).click();
    const undo = page.getByRole('button', { name: 'Undo Rollover' });
    await expect(undo).toBeVisible();

    await datePicker.fill(targetDate);
    await expect(task).toBeVisible();
    await undo.click();
    await expect(task).toHaveCount(0);

    await datePicker.fill(originalDate);
    await expect(task).toBeVisible();
    await page.getByRole('button', { name: 'Selective Rollover' }).click();
    await expect(page.getByRole('checkbox', { name: new RegExp(agenda.rolloverEntry) })).toBeEnabled();
});
