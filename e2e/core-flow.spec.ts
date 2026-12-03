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

test('Ember overview folds the rules away and says how many failed', async ({ page }) => {
  await board(page, 'Ember').click();
  const dlg = page.getByRole('dialog', { name: 'Ember' });
  const rules = dlg.locator('details.ovw-rules');
  await expect(rules).not.toHaveAttribute('open', '');
  await expect(rules.locator('summary')).toHaveText('How the status was computed · 2 of 5 rules failed');
  await expect(dlg.getByText('↓ 5 pts')).toBeVisible();
  await rules.locator('summary').click();
  await expect(rules.getByText('R-ADOPT-LOW: adoption 35% is below 50%.')).toBeVisible();
});

test('open Cove, save a plan, reload, it persists; then resolve the issue and see the status change', async ({ page }) => {
  await board(page, 'Cove').click();
  const dlg = page.getByRole('dialog', { name: 'Cove' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('Why Hard')).toBeVisible();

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
  const invite = page.getByRole('group', { name: 'Account owner, In 2 weeks' }).locator('[data-item-id]');
  await expect(invite).toContainText('awaiting owner'); // not confirmed yet: amber, never green
  await expect(invite).toHaveClass(/\bjoin\b/);
  await expect(invite).not.toHaveClass(/\bok\b/);
  await expect(cs.locator('[data-item-id]')).toContainText('Owner: pending');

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
  const accepted = page.locator('.item.ok');
  await expect(accepted.filter({ hasText: 'joins visit' })).toHaveCount(1); // accepted: green
  // owner cannot approve a cs visit: no such button is offered
  await expect(page.getByRole('group', { name: 'Customer Success, This week' }).getByRole('button', { name: 'Approve' })).toHaveCount(0);
});

test('filters have a real empty state and reset restores the seed', async ({ page }) => {
  await page.getByLabel('Search account').fill('zzz');
  await expect(page.getByRole('heading', { name: 'No accounts match these filters' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(board(page, 'Atlas')).toBeVisible();

  await page.getByRole('group', { name: 'Customer Success, This week' }).getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('group', { name: 'Account owner, This week' })).toContainText('awaiting owner');

  await page.getByRole('button', { name: 'Reset demo data' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('restores all accounts, suggestions, plans, tasks, meetings and comments');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Account owner, This week' })).toContainText('awaiting owner');

  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(status(page)).toContainText('Demo data restored.');
  await expect(page.getByRole('group', { name: 'Account owner, This week' })).not.toContainText('awaiting owner');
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

test('reset, then move a card twice with the keyboard: no error, the id never changes', async ({ page }) => {
  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(status(page)).toContainText('Demo data restored.');

  const beacon = page.locator('[data-item-id]').filter({ hasText: 'Beacon' }).first();
  const id = await beacon.getAttribute('data-item-id');
  await beacon.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toContainText('Beacon: Moved from next week to this week');
  await page.keyboard.press('ArrowRight'); // focus came back to the card by itself
  await expect(status(page)).toContainText('Beacon: Moved from this week to next week');
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toContainText('Beacon: Moved from next week to this week');
  await expect(status(page)).not.toContainText('not found');
  await expect(page.locator(`[data-item-id="${id}"]`)).toHaveCount(1);
});

test('a plan changed under the user: friendly message and a quiet refresh, then it works again', async ({ page, request }) => {
  // Someone else resets the shared demo: every card in this tab now has an id that no longer exists.
  await request.post(`${API}/reset`, { headers: { 'X-Demo-Role': 'owner' } });
  const beacon = page.locator('[data-item-id]').filter({ hasText: 'Beacon' }).first();
  await beacon.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toContainText('The plan changed in the meantime. The board was refreshed.');
  await expect(status(page)).not.toContainText('Plan item not found');
  const fresh = page.locator('[data-item-id]').filter({ hasText: 'Beacon' }).first();
  await fresh.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toContainText('Beacon: Moved from next week to this week');
});

test('account owner: the modal opens on Tasks with the weekly-plan items, plan summary on top, same actions as the board', async ({ page }) => {
  await page.getByRole('button', { name: 'Account owner', exact: true }).click();
  await board(page, 'Grove').click();
  const dlg = page.getByRole('dialog', { name: 'Grove' });
  await expect(dlg.getByRole('tab', { name: /Tasks \(1\)/ })).toHaveAttribute('aria-selected', 'true');
  const list = dlg.getByRole('list', { name: 'Weekly plan items' });
  await expect(list).toContainText('Training session');
  await expect(list).toContainText('suggested');
  await list.getByRole('button', { name: 'Approve' }).click();
  await expect(status(page)).toContainText('Grove: Task approved');
  await expect(list).toContainText('approved');
  await list.getByRole('button', { name: 'Mark done' }).click();
  await expect(list).toContainText('done');
  // Overview: the read-only plan summary sits in the plan column, and there is no empty form area
  await dlg.getByRole('tab', { name: 'Overview' }).click();
  const first = dlg.locator('.ovw-cols > :last-child');
  await expect(first).toHaveAttribute('data-testid', 'owner-plan');
  await expect(first).toContainText('No plan saved yet');
  await expect(dlg.getByRole('button', { name: 'Save plan' })).toHaveCount(0);
});

test('Customer Success keeps the Overview first and sees the owner answer as pending on the visit', async ({ page }) => {
  await board(page, 'Cove').click();
  const dlg = page.getByRole('dialog', { name: 'Cove' });
  await expect(dlg.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  await dlg.getByRole('tab', { name: /Tasks/ }).click();
  await dlg.getByRole('list', { name: 'Weekly plan items' }).getByRole('button', { name: 'Approve' }).click();
  await expect(dlg.getByRole('list', { name: 'Weekly plan items' })).toContainText('Owner: pending');
});
