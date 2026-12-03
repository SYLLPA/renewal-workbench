import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppModule } from '../src/app.module';
import { configureApp, serveFrontend } from '../src/setup';

// Sample day 2026-12-03. Renewals: Ember 12-10 (7d), Beacon 12-17 (14d), Cove 12-24 (21d), Grove 12-29 (26d), Drift 01-02 (30d).
describe('Renewal workbench API (e2e)', () => {
  let app: INestApplication;
  // Every API route lives under /api: this wrapper adds the prefix so the tests read like the routes.
  let http: { get: (u: string) => request.Test; post: (u: string) => request.Test; patch: (u: string) => request.Test };
  let raw: ReturnType<typeof request>;

  beforeAll(async () => {
    delete process.env.MONGODB_URI;
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rw-static-'));
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Renewals</title><div id="app">static frontend</div>');
    process.env.STATIC_DIR = dir;
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    serveFrontend(app);
    await app.init();
    raw = request(app.getHttpServer());
    http = { get: (u) => raw.get(`/api${u}`), post: (u) => raw.post(`/api${u}`), patch: (u) => raw.patch(`/api${u}`) };
  });
  afterAll(async () => { await app.close(); });
  beforeEach(async () => { await http.post('/reset').set('X-Demo-Role', 'cs').expect(200); });

  const cs = { 'X-Demo-Role': 'cs' };
  const ow = { 'X-Demo-Role': 'owner' };
  const post = (url: string, role: 'cs' | 'owner', body: object = {}) => http.post(url).set('X-Demo-Role', role).send(body);
  const patch = (url: string, role: 'cs' | 'owner', body: object = {}) => http.patch(url).set('X-Demo-Role', role).send(body);
  const portfolio = async () => (await http.get('/portfolio').expect(200)).body;
  const item = async (account: string, lane?: string) => (await portfolio()).items.find((i: any) => i.accountId === account && (!lane || i.lane === lane) && !i.parentId);
  const account = async (id: string) => (await http.get(`/accounts/${id}`).expect(200)).body;
  const plan = (over: object = {}) => ({ intervention: 'Escalate to support/engineering', owner: 'Maya Chen', followUpDate: '2026-12-17', commitment: 'Fix ETA agreed', ...over });

  describe('seed and suggestions', () => {
    it('serves seven accounts with derived status, Grove is the owner-only case', async () => {
      const p = await portfolio();
      expect(p.sampleDay).toBe('2026-12-03');
      expect(Object.fromEntries(p.accounts.map((a: any) => [a.id, a.evaluation.status]))).toEqual({
        atlas: 'healthy', beacon: 'hard', cove: 'hard', drift: 'needs-info', ember: 'hard', field: 'healthy', grove: 'easy',
      });
      const drift = p.accounts.find((a: any) => a.id === 'drift');
      expect(drift.signals.adoptionCurrent).toBeNull();
      expect(drift.evaluation.problems[0].action).toContain('Usage unknown (report failed), not 0%');
      const ember = p.accounts.find((a: any) => a.id === 'ember');
      expect(ember.evaluation.problems.map((x: any) => [x.type, x.actor])).toEqual(expect.arrayContaining([['commercial', 'cs'], ['adoption', 'owner']]));
    });

    it('suggests (never approves) by renewal week and lane', async () => {
      const p = await portfolio();
      const shape = p.items.map((i: any) => `${i.accountId}:${i.lane}:${i.week}:${i.status}`).sort();
      expect(shape).toEqual(['beacon:cs:1:suggested', 'cove:cs:2:suggested', 'drift:owner:0:suggested', 'ember:cs:0:suggested', 'grove:owner:3:suggested']);
      expect(p.items.every((i: any) => i.status === 'suggested')).toBe(true);
    });

    it('owners follow the brief', async () => {
      const owners = Object.fromEntries((await portfolio()).accounts.map((a: any) => [a.id, a.accountOwner]));
      expect(owners).toMatchObject({ ember: 'Maya Chen', cove: 'Maya Chen', drift: 'Maya Chen', beacon: 'Leo Park', grove: 'Leo Park' });
    });
  });

  describe('roles', () => {
    it('rejects writes with no role header or an unknown role (403)', async () => {
      const ember = await item('ember');
      await http.post(`/items/${ember.id}/approve`).expect(403);
      await http.post(`/items/${ember.id}/approve`).set('X-Demo-Role', 'admin').expect(403);
      expect((await item('ember')).status).toBe('suggested');
    });
    it('only the matching role can approve a lane', async () => {
      const ember = await item('ember');
      const grove = await item('grove');
      expect((await post(`/items/${ember.id}/approve`, 'owner').expect(403)).body.code).toBe('WRONG_ROLE');
      await post(`/items/${grove.id}/approve`, 'cs').expect(403);
      await post(`/items/${grove.id}/approve`, 'owner').expect(200);
    });
    it('only cs can move, save a plan, edit the hypothesis, update signals', async () => {
      const ember = await item('ember');
      await patch(`/items/${ember.id}/move`, 'owner', { week: 0 }).expect(403);
      await post('/accounts/cove/plan', 'owner', plan()).expect(403);
      await patch('/accounts/cove/hypothesis', 'owner', { text: 'x' }).expect(403);
      await patch('/accounts/cove/signals', 'owner', { resolveIssueIds: ['cove-issue-1'] }).expect(403);
      expect((await account('cove')).evaluation.status).toBe('hard');
    });
    it('reads need no role', async () => { await http.get('/accounts').expect(200); });
  });

  describe('weekly plan', () => {
    it('approving a visit creates the owner companion (joining) in the same week and logs it', async () => {
      const cove = await item('cove');
      const res = await post(`/items/${cove.id}/approve`, 'cs').expect(200);
      expect(res.body.message).toContain('Cove: Visit approved');
      const items = (await portfolio()).items.filter((i: any) => i.accountId === 'cove');
      expect(items.map((i: any) => `${i.lane}:${i.week}:${i.status}`).sort()).toEqual(['cs:2:approved', 'owner:2:joining']);
      expect((await account('cove')).log[0].text).toContain('Visit approved');
      await post(`/items/${cove.id}/approve`, 'cs').expect(409); // already approved
    });
    it('the owner accepts or declines the invitation; cs cannot answer for them', async () => {
      await post(`/items/${(await item('cove')).id}/approve`, 'cs');
      await post(`/items/${(await item('beacon')).id}/approve`, 'cs');
      const joins = (await portfolio()).items.filter((i: any) => i.status === 'joining');
      expect(joins).toHaveLength(2);
      await post(`/items/${joins[0].id}/accept`, 'cs').expect(403);
      await post(`/items/${joins[0].id}/accept`, 'owner').expect(200);
      await post(`/items/${joins[1].id}/decline`, 'owner').expect(200);
      const statuses = (await portfolio()).items.filter((i: any) => i.lane === 'owner' && i.parentId).map((i: any) => i.status).sort();
      expect(statuses).toEqual(['accepted', 'declined']);
      await post(`/items/${joins[0].id}/decline`, 'owner').expect(409); // already answered
    });
    it('owner-only hands the suggestion to the owner lane and frees the slot', async () => {
      const ember = await item('ember');
      await post(`/items/${ember.id}/owner-only`, 'owner').expect(403);
      await post(`/items/${ember.id}/owner-only`, 'cs').expect(200);
      expect((await item('ember')).lane).toBe('owner');
      await post(`/items/${(await item('beacon')).id}/owner-only`, 'cs');
      // week 0 now holds no cs visit: Beacon (renews week 1) can move there, then Cove too.
      await patch(`/items/${(await item('cove')).id}/move`, 'cs', { week: 0 }).expect(200);
    });
    it('caps Customer Success at 2 per week with a clear 409, owner lane has no cap', async () => {
      await patch(`/items/${(await item('beacon')).id}/move`, 'cs', { week: 0 }).expect(200); // Ember + Beacon
      const third = await patch(`/items/${(await item('cove')).id}/move`, 'cs', { week: 0 }).expect(409);
      expect(third.body.code).toBe('CS_CAP');
      expect(third.body.message).toContain('This week already has 2 in-person visits');
      expect(third.body.message).toMatch(/Ember/);
      expect(third.body.message).toMatch(/Beacon/);
      expect((await item('cove')).week).toBe(2);
      // owner lane: move Grove (owner) next to Drift in week 0, and a third one, no cap
      await patch(`/items/${(await item('grove')).id}/move`, 'cs', { week: 0 }).expect(200);
      expect((await portfolio()).items.filter((i: any) => i.lane === 'owner' && i.week === 0)).toHaveLength(2);
    });
    it('never moves an item after its renewal week; same-week and companion moves are refused', async () => {
      const ember = await item('ember');
      const late = await patch(`/items/${ember.id}/move`, 'cs', { week: 1 }).expect(400);
      expect(late.body.code).toBe('AFTER_RENEWAL');
      await patch(`/items/${ember.id}/move`, 'cs', { week: 0 }).expect(400);
      await patch(`/items/${ember.id}/move`, 'cs', { week: 9 }).expect(400);
      await post(`/items/${(await item('cove')).id}/approve`, 'cs');
      const companion = (await portfolio()).items.find((i: any) => i.parentId);
      await patch(`/items/${companion.id}/move`, 'cs', { week: 1 }).expect(409);
    });
    it('moving a visit moves its companion', async () => {
      const cove = await item('cove');
      await post(`/items/${cove.id}/approve`, 'cs');
      await patch(`/items/${cove.id}/move`, 'cs', { week: 1 }).expect(200);
      const weeks = (await portfolio()).items.filter((i: any) => i.accountId === 'cove').map((i: any) => i.week);
      expect(weeks).toEqual([1, 1]);
    });
    it('needs-CS turns an owner item into a cs suggestion, refused when that week is full', async () => {
      const grove = await item('grove');
      await post(`/items/${grove.id}/needs-cs`, 'cs').expect(403);
      await post(`/items/${grove.id}/needs-cs`, 'owner').expect(200);
      expect(await item('grove')).toMatchObject({ lane: 'cs', status: 'suggested', week: 3 });
      // fill week 0 with two cs visits, then Drift (owner, week 0) cannot escalate
      await patch(`/items/${(await item('beacon')).id}/move`, 'cs', { week: 0 }).expect(200);
      const drift = await item('drift');
      const full = await post(`/items/${drift.id}/needs-cs`, 'owner').expect(409);
      expect(full.body.code).toBe('CS_CAP');
      expect((await item('drift')).lane).toBe('owner');
    });
    it('marks work done by the lane owner only', async () => {
      const drift = await item('drift');
      await post(`/items/${drift.id}/done`, 'owner').expect(409); // not approved yet
      await post(`/items/${drift.id}/approve`, 'owner').expect(200);
      await post(`/items/${drift.id}/done`, 'cs').expect(403);
      await post(`/items/${drift.id}/done`, 'owner').expect(200);
      expect((await item('drift')).status).toBe('done');
    });
  });

  describe('plan', () => {
    it('saves a valid plan and returns it with the account', async () => {
      const res = await post('/accounts/cove/plan', 'cs', plan()).expect(201);
      expect(res.body.warnings).toEqual([]);
      const a = await account('cove');
      expect(a.plan).toMatchObject({ kind: 'intervention', owner: 'Maya Chen', followUpDate: '2026-12-17', commitment: 'Fix ETA agreed', matchesProblem: true });
      expect(a.log[0].text).toContain('Plan saved');
    });
    it('rejects an incomplete plan with field messages and saves nothing', async () => {
      const res = await post('/accounts/cove/plan', 'cs', {}).expect(400);
      expect(Object.keys(res.body.errors).sort()).toEqual(['followUpDate', 'intervention', 'owner']);
      expect((await account('cove')).plan).toBeNull();
    });
    it('validates follow-up: required, not past, not after renewal, real date', async () => {
      const send = (d: string) => post('/accounts/cove/plan', 'cs', plan({ followUpDate: d }));
      expect((await send('').expect(400)).body.errors.followUpDate).toContain('required');
      expect((await send('2026-12-02').expect(400)).body.errors.followUpDate).toContain('cannot be in the past');
      expect((await send('2026-12-25').expect(400)).body.errors.followUpDate).toContain('on or before the renewal date (2026-12-24)');
      expect((await send('2026-02-31').expect(400)).body.errors.followUpDate).toContain('real date');
      await send('2026-12-24').expect(201);
    });
    it('saves a mismatched intervention with a visible warning', async () => {
      const res = await post('/accounts/cove/plan', 'cs', plan({ intervention: 'Enablement/training session' })).expect(201);
      expect(res.body.warnings[0]).toContain('does not match identified problem');
      expect((await account('cove')).plan.matchesProblem).toBe(false);
    });
    it('More information needed: owner task for the account owner, due date required, no cs slot', async () => {
      const before = (await portfolio()).items.filter((i: any) => i.lane === 'cs').length;
      const bad = await post('/accounts/drift/info-request', 'cs', { missing: 'Weekly active users, last 4 weeks', owner: 'Leo Park', due: '' }).expect(400);
      expect(bad.body.errors.owner).toContain('account owner');
      expect(bad.body.errors.due).toContain('required');
      await post('/accounts/atlas/info-request', 'cs', { missing: 'Nothing missing', owner: 'Maya Chen', due: '2027-01-10' }).expect(400);
      await post('/accounts/drift/info-request', 'owner', { missing: 'Weekly active users', owner: 'Maya Chen', due: '2026-12-10' }).expect(403);
      await post('/accounts/drift/info-request', 'cs', { missing: 'Weekly active users, last 4 weeks', owner: 'Maya Chen', due: '2026-12-10' }).expect(201);
      const d = await account('drift');
      expect(d.plan).toMatchObject({ kind: 'info-request', owner: 'Maya Chen' });
      expect(d.tasks[0]).toMatchObject({ assignee: 'owner', source: 'info-request', due: '2026-12-10', done: false });
      expect((await portfolio()).items.filter((i: any) => i.lane === 'cs').length).toBe(before);
    });
    it('keeps the hypothesis apart from signals and plan', async () => {
      const res = await patch('/accounts/beacon/hypothesis', 'cs', { text: 'Champion left the company.' }).expect(200);
      expect(res.body.account.hypothesis).toBe('Champion left the company.');
      expect(res.body.account.signals.sponsorStatus).toBe('unreachable');
      expect(res.body.account.plan).toBeNull();
      await patch('/accounts/beacon/hypothesis', 'cs', { text: 'x'.repeat(1001) }).expect(400);
    });
  });

  describe('tasks, meetings, comments', () => {
    it('creates tasks (both roles), validates due date, and only the assignee toggles', async () => {
      await post('/accounts/cove/tasks', 'cs', { title: '', assignee: 'cs', due: '2026-12-20' }).expect(400);
      expect((await post('/accounts/cove/tasks', 'cs', { title: 'Send fix timeline', assignee: 'owner', due: '2026-12-25' }).expect(400)).body.errors.due).toContain('renewal date');
      const created = await post('/accounts/cove/tasks', 'owner', { title: 'Send fix timeline', assignee: 'owner', due: '2026-12-20' }).expect(201);
      const id = created.body.task.id;
      await patch(`/accounts/cove/tasks/${id}`, 'cs', { done: true }).expect(403);
      await patch(`/accounts/cove/tasks/${id}`, 'owner', { done: true }).expect(200);
      expect((await account('cove')).tasks[0].done).toBe(true);
      await patch(`/accounts/cove/tasks/${id}`, 'owner', { done: false }).expect(200);
      expect((await account('cove')).tasks[0].done).toBe(false);
      expect((await account('cove')).log.map((l: any) => l.text).join('|')).toContain('Task done: Send fix timeline');
    });
    it('logs a meeting and turns each agreement into a task when asked', async () => {
      await post('/accounts/cove/meetings', 'cs', { date: '2026-12-10', attendees: 'Sponsor', notes: '' }).expect(400);
      expect((await post('/accounts/cove/meetings', 'cs', { date: '2026-12-30', notes: 'x' }).expect(400)).body.errors.date).toContain('after the renewal date');
      const res = await post('/accounts/cove/meetings', 'owner', { date: '2026-12-10', attendees: 'Sponsor, Maya Chen', notes: 'Agreed the fix date.', agreements: ['Send timeline', 'Confirm fix date', ' '], createTasks: true }).expect(201);
      expect(res.body.tasksCreated).toBe(2);
      const a = await account('cove');
      expect(a.meetings[0]).toMatchObject({ date: '2026-12-10', agreements: ['Send timeline', 'Confirm fix date'] });
      expect(a.tasks.filter((t: any) => t.source === 'meeting').map((t: any) => t.assignee)).toEqual(['owner', 'owner']);
      expect(a.log[0].text).toContain('2 tasks created');
      await post('/accounts/cove/meetings', 'cs', { date: '2026-12-11', notes: 'No tasks', agreements: ['X'], createTasks: false }).expect(201);
      expect((await account('cove')).tasks).toHaveLength(2);
    });
    it('adds comments to the activity log', async () => {
      await post('/accounts/cove/comments', 'cs', { text: '   ' }).expect(400);
      const res = await post('/accounts/cove/comments', 'owner', { text: 'Sponsor confirmed by phone' }).expect(201);
      expect(res.body.account.log[0]).toMatchObject({ kind: 'comment', text: 'Sponsor confirmed by phone', actor: 'Account owner (simulated)' });
    });
  });

  describe('signals and status changes', () => {
    it("resolving Cove's critical issue recomputes status, logs the reason and drops its stale suggestion", async () => {
      const res = await patch('/accounts/cove/signals', 'cs', { resolveIssueIds: ['cove-issue-1'] }).expect(200);
      expect(res.body.notice.message).toBe('Cove: Hard → Healthy because the critical issue was resolved.');
      expect(res.body.account.evaluation.status).toBe('healthy');
      expect(res.body.account.log.map((l: any) => l.text).join('|')).toContain('Status changed: Hard → Healthy because the critical issue was resolved');
      expect(await item('cove')).toBeUndefined();
    });
    it('keeps an approved visit when the problem is resolved', async () => {
      await post(`/items/${(await item('cove')).id}/approve`, 'cs');
      await patch('/accounts/cove/signals', 'cs', { resolveIssueIds: ['cove-issue-1'] }).expect(200);
      expect((await item('cove')).status).toBe('approved');
    });
    it('reopening an issue brings back a suggestion', async () => {
      await patch('/accounts/cove/signals', 'cs', { resolveIssueIds: ['cove-issue-1'] });
      await patch('/accounts/cove/signals', 'cs', { reopenIssueIds: ['cove-issue-1'] }).expect(200);
      expect(await item('cove')).toMatchObject({ lane: 'cs', status: 'suggested' });
    });
    it('Drift: entering data clears needs-info, closes the info task and the get-data suggestion', async () => {
      await post('/accounts/drift/info-request', 'cs', { missing: 'Adoption and sponsor sentiment', owner: 'Maya Chen', due: '2026-12-10' }).expect(201);
      const half = await patch('/accounts/drift/signals', 'cs', { adoptionCurrent: 55 }).expect(200);
      expect(half.body.account.evaluation.status).toBe('needs-info');
      expect(half.body.notice.message).toContain('status unchanged');
      const full = await patch('/accounts/drift/signals', 'cs', { sponsorStatus: 'positive' }).expect(200);
      expect(full.body.notice.message).toBe('Drift: Needs info → Healthy because sponsor status is now positive.');
      expect((await account('drift')).tasks[0].done).toBe(true);
      expect(await item('drift')).toBeUndefined();
    });
    it('never stores unknown adoption as zero', async () => {
      const bad = await patch('/accounts/atlas/signals', 'cs', { adoptionCurrent: null }).expect(400);
      expect(bad.body.errors.adoptionUnknownReason).toContain('never recorded as 0');
      const ok = await patch('/accounts/atlas/signals', 'cs', { adoptionCurrent: null, adoptionUnknownReason: 'report failed' }).expect(200);
      expect(ok.body.account.signals.adoptionCurrent).toBeNull();
      expect(ok.body.account.evaluation.status).toBe('needs-info');
      await patch('/accounts/atlas/signals', 'cs', { adoptionCurrent: 101 }).expect(400);
    });
    it('Grove has only an easy problem and is routed to the owner lane', async () => {
      const g = await account('grove');
      expect(g.evaluation.status).toBe('easy');
      expect(g.evaluation.problems.map((p: any) => p.type)).toEqual(['adoption']);
      expect(await item('grove')).toMatchObject({ lane: 'owner', week: 3, what: 'Training session' });
    });
  });

  describe('misc', () => {
    it('404s for unknown accounts and items', async () => {
      await http.get('/accounts/nope').expect(404);
      await post('/accounts/nope/comments', 'cs', { text: 'x' }).expect(404);
      await post('/items/nope/approve', 'cs').expect(404);
    });
    it('reset regenerates the seed and its suggestions, clearing approvals, plans and tasks', async () => {
      await post(`/items/${(await item('cove')).id}/approve`, 'cs');
      await post('/accounts/cove/plan', 'cs', plan());
      await post('/accounts/cove/tasks', 'cs', { title: 'T', assignee: 'cs', due: '2026-12-20' });
      await patch('/accounts/cove/signals', 'cs', { resolveIssueIds: ['cove-issue-1'] });
      const res = await post('/reset', 'owner').expect(200);
      expect(res.body.items.filter((i: any) => i.status === 'suggested')).toHaveLength(5);
      expect(res.body.items).toHaveLength(5);
      const cove = await account('cove');
      expect(cove.evaluation.status).toBe('hard');
      expect(cove.plan).toBeNull();
      expect(cove.tasks).toHaveLength(0);
      expect(cove.meetings).toHaveLength(1); // seeded quarterly review
    });

    it('reset restores EVERYTHING: after many mutations the state equals a fresh seed', async () => {
      // random ids and timestamps differ between seeds; everything else must be identical
      const strip = (v: any): any => Array.isArray(v) ? v.map(strip)
        : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !['id', 'at', 'createdAt', 'savedAt', 'parentId', 'doneAt'].includes(k) || (k === 'id' && typeof v.name === 'string' && 'acvUsd' in v)).map(([k, x]) => [k, strip(x)]))
        : v;
      const fresh = strip(await portfolio());

      await post(`/items/${(await item('cove')).id}/approve`, 'cs');
      await post(`/items/${(await item('grove')).id}/approve`, 'owner');
      await patch(`/items/${(await item('ember')).id}/move`, 'cs', { week: 0 }).catch(() => undefined);
      await post('/accounts/cove/plan', 'cs', plan());
      await patch('/accounts/cove/hypothesis', 'cs', { text: 'changed' });
      await post('/accounts/cove/tasks', 'owner', { title: 'T', assignee: 'owner', due: '2026-12-20' });
      await post('/accounts/cove/meetings', 'cs', { date: '2026-12-10', notes: 'n', agreements: ['a'], createTasks: true });
      await post('/accounts/cove/comments', 'cs', { text: 'hello' });
      await post('/accounts/drift/info-request', 'cs', { missing: 'usage numbers', owner: 'Maya Chen', due: '2026-12-10' });
      await patch('/accounts/cove/signals', 'cs', { resolveIssueIds: ['cove-issue-1'] });
      await patch('/accounts/drift/signals', 'cs', { adoptionCurrent: 60, sponsorStatus: 'positive' });
      expect(strip(await portfolio())).not.toEqual(fresh);

      await post('/reset', 'cs').expect(200);
      expect(strip(await portfolio())).toEqual(fresh);
    });
  });

  describe('stable ids and self-contained responses', () => {
    it('moving a card keeps its id, again and again, and the response carries the new state', async () => {
      const beacon = await item('beacon');
      const first = await patch(`/items/${beacon.id}/move`, 'cs', { week: 0 }).expect(200);
      expect(first.body.portfolio.items.find((i: any) => i.id === beacon.id)).toMatchObject({ week: 0 });
      const second = await patch(`/items/${beacon.id}/move`, 'cs', { week: 1 }).expect(200);
      expect(second.body.portfolio.items.find((i: any) => i.id === beacon.id)).toMatchObject({ week: 1 });
      const third = await patch(`/items/${beacon.id}/move`, 'cs', { week: 0 }).expect(200);
      expect(third.body.portfolio.items.find((i: any) => i.id === beacon.id)).toMatchObject({ week: 0 });
    });

    it('ids of unchanged items survive unrelated signal changes and other accounts actions', async () => {
      const before = Object.fromEntries((await portfolio()).items.map((i: any) => [i.accountId, i.id]));
      await patch('/accounts/ember/signals', 'cs', { sponsorStatus: 'neutral' }).expect(200);
      await post(`/items/${before.cove}/approve`, 'cs').expect(200);
      await post('/accounts/beacon/comments', 'cs', { text: 'hi' }).expect(201);
      const after = (await portfolio()).items;
      for (const [acc, id] of Object.entries(before)) expect(after.find((i: any) => i.id === id)?.accountId).toBe(acc);
    });

    it('every mutation answers with the portfolio the next GET would return', async () => {
      const cove = await item('cove');
      const answers: any[] = [];
      answers.push((await post(`/items/${cove.id}/approve`, 'cs').expect(200)).body.portfolio);
      answers.push((await post('/accounts/cove/plan', 'cs', plan()).expect(201)).body.portfolio);
      expect(answers[1]).toEqual(await portfolio());
      const t = await post('/accounts/cove/tasks', 'owner', { title: 'T', assignee: 'owner', due: '2026-12-20' }).expect(201);
      expect(t.body.portfolio).toEqual(await portfolio());
      const tg = await patch(`/accounts/cove/tasks/${t.body.task.id}`, 'owner', { done: true }).expect(200);
      expect(tg.body.portfolio).toEqual(await portfolio());
      const sg = await patch('/accounts/cove/signals', 'cs', { resolveIssueIds: ['cove-issue-1'] }).expect(200);
      expect(sg.body.portfolio).toEqual(await portfolio());
      const mv = await patch(`/items/${(await item('beacon')).id}/move`, 'cs', { week: 0 }).expect(200);
      expect(mv.body.portfolio).toEqual(await portfolio());
      expect(answers[0].items.find((i: any) => i.id === cove.id).status).toBe('approved');
    });

    it('reset answers with exactly what the next GET returns', async () => {
      await post(`/items/${(await item('cove')).id}/approve`, 'cs');
      const res = await post('/reset', 'cs').expect(200);
      expect(res.body).toEqual(await portfolio());
    });

    it('a missing item is a 404 with a stable code, a stale action is a 409', async () => {
      const gone = await post('/items/does-not-exist/approve', 'cs').expect(404);
      expect(gone.body.code).toBe('ITEM_NOT_FOUND');
      const cove = await item('cove');
      await post(`/items/${cove.id}/approve`, 'cs').expect(200);
      expect((await post(`/items/${cove.id}/approve`, 'cs').expect(409)).body.code).toBe('NOT_SUGGESTED');
      await post('/reset', 'cs').expect(200);
      expect((await patch(`/items/${cove.id}/move`, 'cs', { week: 1 }).expect(404)).body.code).toBe('ITEM_NOT_FOUND');
    });
  });

  describe('suggestion hygiene and hardening', () => {
    const mine = async (id: string) => (await portfolio()).items.filter((i: any) => i.accountId === id && !i.parentId).map((i: any) => `${i.lane}:${i.week}:${i.status}:${i.what}`).sort();

    it('a hard account with missing data also gets the owner "Get usage data" suggestion', async () => {
      await patch('/accounts/ember/signals', 'cs', { adoptionCurrent: null, adoptionUnknownReason: 'report failed' }).expect(200);
      expect((await account('ember')).evaluation.status).toBe('hard');
      expect(await mine('ember')).toEqual(['cs:0:suggested:Budget commitment', 'owner:0:suggested:Get usage data']);
    });

    it('easy -> hard leaves exactly the expected items (no stale owner suggestion), and back again', async () => {
      expect(await mine('grove')).toEqual(['owner:3:suggested:Training session']);
      await patch('/accounts/grove/signals', 'cs', { budgetApprovalPending: true }).expect(200);
      expect(await mine('grove')).toEqual(['cs:3:suggested:Budget commitment']);
      await patch('/accounts/grove/signals', 'cs', { budgetApprovalPending: false }).expect(200);
      expect(await mine('grove')).toEqual(['owner:3:suggested:Training session']);
    });

    it('a handed-over visit on a hard account is not treated as stale', async () => {
      await post(`/items/${(await item('ember')).id}/owner-only`, 'cs').expect(200);
      await patch('/accounts/ember/signals', 'cs', { sponsorStatus: 'positive' }).expect(200);
      expect(await mine('ember')).toEqual(['owner:0:suggested:Budget commitment']);
    });

    it('a done visit counts as an existing visit: no second suggestion while the account stays hard', async () => {
      const cove = await item('cove');
      await post(`/items/${cove.id}/approve`, 'cs').expect(200);
      await post(`/items/${cove.id}/done`, 'cs').expect(200);
      await patch('/accounts/cove/signals', 'cs', { budgetApprovalPending: true }).expect(200);
      expect((await portfolio()).items.filter((i: any) => i.accountId === 'cove' && i.lane === 'cs').map((i: any) => i.status)).toEqual(['done']);
    });

    it('reads never see an empty portfolio while a reset runs', async () => {
      const calls = [
        post('/reset', 'cs'),
        ...Array.from({ length: 8 }, () => http.get('/portfolio')),
        post('/reset', 'owner'),
        ...Array.from({ length: 8 }, () => http.get('/accounts')),
      ];
      const res = await Promise.all(calls);
      for (const r of res) {
        expect(r.status).toBe(200);
        const accounts = Array.isArray(r.body) ? r.body : r.body.accounts;
        expect(accounts).toHaveLength(7);
      }
    });

    it('bounds free text: at most 10 agreements of 300 characters, and dates are not essays', async () => {
      const base = { date: '2026-12-10', notes: 'n' };
      await post('/accounts/cove/meetings', 'cs', { ...base, agreements: Array.from({ length: 11 }, (_v, i) => `a${i}`) }).expect(400);
      await post('/accounts/cove/meetings', 'cs', { ...base, agreements: ['x'.repeat(301)] }).expect(400);
      await post('/accounts/cove/tasks', 'cs', { title: 'T', assignee: 'cs', due: '2026-12-20' + 'x'.repeat(50) }).expect(400);
      await post('/accounts/cove/comments', 'cs', { text: 'x'.repeat(1001) }).expect(400);
      await post('/accounts/cove/comments', 'cs', { text: 'x'.repeat(200_000) }).expect(413);
    });

    it('CORS is optional in production, and origins are normalised when given', () => {
      const origins: unknown[] = [];
      const prefixes: string[] = [];
      const fake: any = { useGlobalPipes() {}, setGlobalPrefix: (p: string) => prefixes.push(p), enableCors: (o: any) => origins.push(o.origin), enableShutdownHooks() {}, useBodyParser() {} };
      const saved = { env: process.env.NODE_ENV, origin: process.env.FRONTEND_ORIGIN };
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.FRONTEND_ORIGIN;
        configureApp(fake); // same origin in production: no CORS, no throw
        expect(origins).toHaveLength(0);
        process.env.FRONTEND_ORIGIN = 'https://a.example.com/, https://b.example.com';
        configureApp(fake);
        expect(origins[0]).toEqual(['https://a.example.com', 'https://b.example.com']);
        process.env.NODE_ENV = 'development';
        delete process.env.FRONTEND_ORIGIN;
        configureApp(fake);
        expect(origins[1]).toEqual(['http://localhost:3000']);
        expect(prefixes).toEqual(['api', 'api', 'api']);
      } finally {
        process.env.NODE_ENV = saved.env;
        if (saved.origin === undefined) delete process.env.FRONTEND_ORIGIN; else process.env.FRONTEND_ORIGIN = saved.origin;
      }
    });

    it('serves the static frontend at / and keeps /api JSON, including JSON 404s', async () => {
      const home = await raw.get('/').expect(200);
      expect(home.headers['content-type']).toContain('text/html');
      expect(home.text).toContain('static frontend');
      expect((await raw.get('/api/health').expect(200)).body).toEqual({ ok: true });
      const missing = await raw.get('/api/nope').expect(404);
      expect(missing.headers['content-type']).toContain('application/json');
      await raw.get('/api/accounts/nope').expect(404);
      await raw.get('/health').expect(404); // the API lives under /api only
    });
  });
});
