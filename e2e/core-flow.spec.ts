import { expect, test } from '@playwright/test';

// Override with E2E_API to run against a deployed instance.
const API = process.env.E2E_API ?? 'http://localhost:4000/api';

test.beforeEach(async ({ page, request }) => {
  await request.post(`${API}/reset`, { headers: { 'X-Demo-Role': 'cs' } });
  await page.goto('/');
  await expect(page.getByText('Data as of Dec 3, 2026')).toBeVisible();
});

type P = import('@playwright/test').Page;
const status = (page: P) => page.getByTestId('status');
const board = (page: P, name: string) => page.locator('.board').getByRole('button', { name: new RegExp(`^Open ${name}`) });

test('board shows the portfolio and never renders unknown adoption as 0%', async ({ page }) => {
  const drift = board(page, 'Drift');
  await expect(drift).toContainText('Usage unknown (report failed), not 0%');
  expect((await drift.innerText()).replace('not 0%', '')).not.toMatch(/(^|[^0-9])0%/);
  const ember = board(page, 'Ember');
  await expect(ember).toContainText('Budget not approved');
  await expect(ember).toContainText('Adoption 35%'); // both problems visible
  await expect(page.getByRole('group', { name: 'Customer Success, This week' }).getByText('suggested')).toBeVisible();
});

test('open Cove, save a plan, reload, it persists; then resolve the issue and see the status change', async ({ page }) => {
  await board(page, 'Cove').click();
  const dlg = page.getByRole('dialog', { name: 'Cove' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('Why “Hard”')).toBeVisible();

  // validation first: nothing saved
  await dlg.getByRole('button', { name: 'Save plan' }).click();
  await expect(dlg.getByText('Follow-up date is required.')).toBeVisible();
  await dlg.getByLabel('Follow-up date').fill('2026-12-25');
  await dlg.getByRole('button', { name: 'Save plan' }).click();
  await expect(dlg.getByText(/on or before the renewal date \(2026-12-24\)/)).toBeVisible();

  await dlg.getByLabel('Follow-up date').fill('2026-12-17');
  await dlg.getByLabel('Commitment (optional)').fill('Fix ETA agreed');
  await dlg.getByRole('button', { name: 'Save plan' }).click();
  await expect(dlg.getByText('Plan saved. It stays after reload.')).toBeVisible();
  await expect(status(page)).toContainText('Plan saved.');

  await page.reload();
  await board(page, 'Cove').click();
  await expect(page.getByRole('dialog', { name: 'Cove' }).getByText(/Escalate to support\/engineering\. Owner Maya Chen, follow-up Dec 17, commitment: Fix ETA agreed/)).toBeVisible();

  await page.getByRole('button', { name: 'Resolve critical issue' }).click();
  await expect(page.getByRole('dialog').getByRole('status').filter({ hasText: 'Cove: Hard → Healthy because the critical issue was resolved.' })).toBeVisible();
  await page.getByRole('tab', { name: 'Activity' }).click();
  await expect(page.getByRole('dialog').getByText(/Status changed: Hard → Healthy because the critical issue was resolved/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('approve a visit, owner accepts it, cap and keyboard move work', async ({ page }) => {
  const cs = page.getByRole('group', { name: 'Customer Success, In 2 weeks' });
  await cs.getByRole('button', { name: 'Approve' }).click();
  await expect(status(page)).toContainText('Cove: Visit approved');
  await expect(page.getByRole('group', { name: 'Account owner, In 2 weeks' })).toContainText('joins visit');

  // keyboard: Beacon (Next week) moves earlier into This week, which then holds Ember + Beacon
  const beacon = page.locator('[data-item-id]').filter({ hasText: 'Beacon' }).first();
  await beacon.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toContainText('Beacon: Moved from next week to this week');
  // a third visit in the same week is refused with a clear message
  const cove = page.locator('[data-item-id]').filter({ hasText: 'Cove' }).first();
  await cove.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toContainText('Cove: Moved from in 2 weeks to next week');
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toContainText('already has 2 in-person visits');

  await page.getByRole('button', { name: 'Account owner', exact: true }).click();
  await expect(page.getByText(/DEMO · You are viewing as the account owner/)).toBeVisible();
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(status(page)).toContainText('accepted to join the visit');
  // owner cannot approve a cs visit: no such button is offered
  await expect(page.getByRole('group', { name: 'Customer Success, This week' }).getByRole('button', { name: 'Approve' })).toHaveCount(0);
});

test('filters have a real empty state and reset restores the seed', async ({ page }) => {
  await page.getByLabel('Search account').fill('zzz');
  await expect(page.getByRole('heading', { name: 'No accounts match these filters' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(board(page, 'Atlas')).toBeVisible();

  await page.getByRole('group', { name: 'Customer Success, This week' }).getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('group', { name: 'Account owner, This week' })).toContainText('joins visit');

  await page.getByRole('button', { name: 'Reset demo data' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('restores all accounts, suggestions, plans, tasks, meetings and comments');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Account owner, This week' })).toContainText('joins visit');

  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(status(page)).toContainText('Demo data restored.');
  await expect(page.getByRole('group', { name: 'Account owner, This week' })).not.toContainText('joins visit');
});

test('tasks: only the assignee can tick; meeting agreements become tasks', async ({ page }) => {
  await board(page, 'Cove').click();
  const dlg = page.getByRole('dialog', { name: 'Cove' });
  await dlg.getByRole('tab', { name: /Meetings/ }).click();
  await dlg.getByRole('button', { name: '+ Log a meeting' }).click();
  await dlg.getByRole('button', { name: 'Save meeting' }).click();
  await expect(dlg.getByText('Meeting date is required')).toBeVisible();
  await dlg.getByLabel('Date').fill('2026-12-10');
  await dlg.getByLabel('What was discussed').fill('Agreed the fix date.');
  await dlg.getByLabel('Agreements').fill('Send timeline\nConfirm fix date');
  await dlg.getByRole('button', { name: 'Save meeting' }).click();
  await expect(dlg.getByText('Agreed: Send timeline · Confirm fix date')).toBeVisible();
  await dlg.getByRole('tab', { name: /Tasks/ }).click();
  const box = dlg.getByRole('checkbox').first();
  await expect(box).toBeEnabled(); // assigned to Customer Success (the current role)
  await box.click();
  await expect(box).toBeChecked();
  await expect(status(page)).toContainText('Task marked done.');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Account owner', exact: true }).click();
  await board(page, 'Cove').click();
  await page.getByRole('dialog').getByRole('tab', { name: /Tasks/ }).click();
  await expect(page.getByRole('dialog').getByRole('checkbox').first()).toBeDisabled();
});
