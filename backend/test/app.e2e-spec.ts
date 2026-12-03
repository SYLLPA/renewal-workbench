import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/setup';

// Sample day is 2026-06-01. Renewals: Ember 06-08, Beacon 06-15, Cove 06-22, Drift 07-01.
describe('Renewal workbench API (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    delete process.env.MONGODB_URI; // force the in-memory database
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
  });
  afterAll(async () => { await app.close(); });
  beforeEach(async () => { await http.post('/reset').expect(200); });

  const plan = (over: Record<string, unknown> = {}) => ({
    problemType: 'technical', intervention: 'Escalate to support/engineering', deliveryMode: 'in-person',
    owner: 'Elena Duarte', followUpDate: '2026-06-17', status: 'planned', ...over,
  });
  const get = async (id: string) => (await http.get(`/accounts/${id}`).expect(200)).body;

  it('lists the six seeded accounts with derived status from the API', async () => {
    const { body } = await http.get('/accounts').expect(200);
    const byId = Object.fromEntries(body.map((a: any) => [a.id, a]));
    expect(body).toHaveLength(6);
    expect(Object.fromEntries(body.map((a: any) => [a.id, a.evaluation.status]))).toEqual({
      atlas: 'healthy', beacon: 'hard', cove: 'hard', drift: 'needs-info', ember: 'hard', field: 'healthy',
    });
    expect(byId.drift.signals.adoptionCurrent).toBeNull(); // unknown, not 0
    expect(byId.drift.evaluation.problems[0].reasons[0].text).toContain('Usage reporting job failed');
    expect(byId.ember.evaluation.problems.map((p: any) => p.type).sort()).toEqual(['adoption', 'commercial']);
  });

  it('exposes the portfolio timeline with sample day and two slots per column', async () => {
    const { body } = await http.get('/portfolio').expect(200);
    expect(body.sampleDay).toBe('2026-06-01');
    expect(body.columns.map((c: any) => c.id)).toEqual(['this-week', 'week-2', 'week-3', 'weeks-4-5', 'later']);
    expect(body.columns.find((c: any) => c.id === 'week-3').accountIds).toEqual(['cove']);
    expect(body.columns.find((c: any) => c.id === 'later').capacity).toBe(0);
    expect(body.columns[0].slots).toEqual([null, null]);
  });

  it('saves a valid plan, shows it with the account, and it survives re-reads', async () => {
    const res = await http.post('/accounts/cove/plans').send(plan()).expect(201);
    expect(res.body.warnings).toEqual([]);
    expect(res.body.plan.matchesProblem).toBe(true);
    const acc = await get('cove');
    expect(acc.plans).toHaveLength(1);
    expect(acc.log[0].text).toContain('Saved plan');
    const { body } = await http.get('/portfolio').expect(200);
    const col = body.columns.find((c: any) => c.id === 'week-3');
    expect(col.used).toBe(1);
    expect(col.slots[0].accountName).toBe('Cove');
  });

  it('rejects an incomplete plan with field-level messages and saves nothing', async () => {
    const res = await http.post('/accounts/cove/plans').send({}).expect(400);
    expect(Object.keys(res.body.errors).sort()).toEqual(['deliveryMode', 'followUpDate', 'intervention', 'owner', 'problemType', 'status']);
    expect((await get('cove')).plans).toHaveLength(0);
  });

  it('validates the follow-up date: required, not past, not after renewal, real date', async () => {
    const send = (d: string) => http.post('/accounts/cove/plans').send(plan({ followUpDate: d }));
    expect((await send('2026-05-31').expect(400)).body.errors.followUpDate).toContain('cannot be in the past');
    expect((await send('2026-06-23').expect(400)).body.errors.followUpDate).toContain('cannot be after the renewal date (2026-06-22)');
    expect((await send('2026-02-31').expect(400)).body.errors.followUpDate).toContain('real date');
    await send('2026-06-22').expect(201); // renewal day itself is allowed
  });

  it('rejects the 3rd in-person plan in the same week with a clear message, and frees a slot on cancel', async () => {
    const ember = await http.post('/accounts/ember/plans').send(plan({ problemType: 'commercial', intervention: 'Commercial conversation with sponsor/economic buyer', followUpDate: '2026-06-03' })).expect(201);
    await http.post('/accounts/beacon/plans').send(plan({ problemType: 'sponsor', intervention: 'Find new sponsor / executive outreach', followUpDate: '2026-06-04' })).expect(201);
    const third = await http.post('/accounts/cove/plans').send(plan({ followUpDate: '2026-06-05' })).expect(409);
    expect(third.body.code).toBe('SLOT_LIMIT');
    expect(third.body.message).toContain('No in-person slots left');
    expect(third.body.message).toContain('Ember');
    expect(third.body.message).toContain('Beacon');
    expect((await get('cove')).plans).toHaveLength(0);
    // the same plan on a date in another week still fits
    await http.post('/accounts/cove/plans').send(plan({ followUpDate: '2026-06-17' })).expect(201);
    // cancelling frees the slot
    await http.patch(`/accounts/ember/plans/${ember.body.plan.id}`).send({ status: 'cancelled', actor: 'manager' }).expect(200);
    await http.post('/accounts/cove/plans').send(plan({ followUpDate: '2026-06-05', intervention: 'Escalate to support/engineering' })).expect(409); // cove already holds a slot
  });

  it('allows owner follow-through for easy problems but refuses to spend an in-person slot on them', async () => {
    const easyInPerson = await http.post('/accounts/ember/plans').send(plan({ problemType: 'adoption', intervention: 'Enablement/training session', followUpDate: '2026-06-03' })).expect(400);
    expect(easyInPerson.body.errors.deliveryMode).toContain('account owner');
    await http.post('/accounts/ember/plans').send(plan({ problemType: 'adoption', intervention: 'Enablement/training session', deliveryMode: 'owner', followUpDate: '2026-06-03' })).expect(201);
    const { body } = await http.get('/portfolio').expect(200);
    expect(body.columns[0].used).toBe(0);
  });

  it('warns (but saves) when the intervention does not match the problem', async () => {
    const res = await http.post('/accounts/cove/plans').send(plan({ intervention: 'Enablement/training session' })).expect(201);
    expect(res.body.plan.matchesProblem).toBe(false);
    expect(res.body.warnings[0]).toContain('does not match identified problem');
  });

  it('refuses a plan for a problem the account does not have', async () => {
    const res = await http.post('/accounts/atlas/plans').send(plan()).expect(400);
    expect(res.body.errors.problemType).toContain('no active technical problem');
  });

  it('missing data becomes an owner task: owner and due date required, no slot used, no intervention', async () => {
    const bad = await http.post('/accounts/drift/info-requests').send({ missing: 'Weekly active users for the last 4 weeks', owner: 'Elena Duarte', followUpDate: '' }).expect(400);
    expect(bad.body.errors.owner).toContain('account owner');
    expect(bad.body.errors.followUpDate).toContain('required');
    await http.post('/accounts/drift/plans').send(plan({ problemType: 'missing-data', intervention: 'Fix reporting / collect data', deliveryMode: 'owner' })).expect(400);
    const ok = await http.post('/accounts/drift/info-requests').send({ missing: 'Weekly active users for the last 4 weeks', owner: 'Tom Okafor', followUpDate: '2026-06-10' }).expect(201);
    expect(ok.body.plan).toMatchObject({ kind: 'info-request', owner: 'Tom Okafor', deliveryMode: 'owner' });
    const { body } = await http.get('/portfolio').expect(200);
    expect(body.columns.every((c: any) => c.used === 0)).toBe(true);
    await http.post('/accounts/atlas/info-requests').send({ missing: 'Something not missing', owner: 'Priya Raman', followUpDate: '2026-06-10' }).expect(400);
  });

  it('owner marks a plan done only with an outcome note', async () => {
    const { body } = await http.post('/accounts/ember/plans').send(plan({ problemType: 'adoption', intervention: 'Enablement/training session', deliveryMode: 'owner', owner: 'Priya Raman', followUpDate: '2026-06-03' })).expect(201);
    const url = `/accounts/ember/plans/${body.plan.id}`;
    expect((await http.patch(url).send({ status: 'done', actor: 'owner' }).expect(400)).body.errors.outcomeNote).toBeDefined();
    await http.patch(url).send({ status: 'cancelled', actor: 'owner' }).expect(400);
    await http.patch(url).send({ status: 'done', outcomeNote: 'Ran the session with 12 users.', actor: 'owner' }).expect(200);
    const acc = await get('ember');
    expect(acc.plans[0]).toMatchObject({ status: 'done', outcomeNote: 'Ran the session with 12 users.' });
    expect(acc.log[0].actor).toContain('simulated owner');
    await http.patch(url).send({ status: 'in-progress', actor: 'owner' }).expect(400); // already closed
  });

  it('resolving Cove\'s critical issue recomputes status and returns a change notice', async () => {
    const res = await http.patch('/accounts/cove/signals').send({ resolveIssueIds: ['cove-issue-1'] }).expect(200);
    expect(res.body.notice.message).toBe('Cove: Hard → Healthy because the critical issue was resolved.');
    expect(res.body.notice.cleared).toEqual(['technical']);
    expect(res.body.account.evaluation.status).toBe('healthy');
    expect((await get('cove')).log[0].text).toContain('Hard → Healthy');
  });

  it('entering Drift data moves it out of needs-info and auto-closes its information request', async () => {
    await http.post('/accounts/drift/info-requests').send({ missing: 'Adoption and sponsor sentiment', owner: 'Tom Okafor', followUpDate: '2026-06-10' }).expect(201);
    const half = await http.patch('/accounts/drift/signals').send({ adoptionCurrent: 55 }).expect(200);
    expect(half.body.account.evaluation.status).toBe('needs-info'); // sentiment still unknown
    expect(half.body.notice.message).toContain('status unchanged');
    const full = await http.patch('/accounts/drift/signals').send({ sponsorStatus: 'positive' }).expect(200);
    expect(full.body.notice.message).toBe('Drift: Needs info → Healthy because sponsor status is now positive.');
    expect(full.body.notice.autoClosedPlanIds).toHaveLength(1);
    expect((await get('drift')).plans[0].status).toBe('done');
  });

  it('never stores unknown adoption as zero: unknown needs a reason, 0 is a real value', async () => {
    const bad = await http.patch('/accounts/atlas/signals').send({ adoptionCurrent: null }).expect(400);
    expect(bad.body.errors.adoptionUnknownReason).toContain('never recorded as 0');
    const ok = await http.patch('/accounts/atlas/signals').send({ adoptionCurrent: null, adoptionUnknownReason: 'Export failed' }).expect(200);
    expect(ok.body.account.signals.adoptionCurrent).toBeNull();
    expect(ok.body.account.evaluation.status).toBe('needs-info');
    await http.patch('/accounts/atlas/signals').send({ adoptionCurrent: 101 }).expect(400);
    expect((await get('atlas')).signals.adoptionCurrent).toBeNull();
  });

  it('flags open plans whose problem disappeared', async () => {
    await http.post('/accounts/cove/plans').send(plan()).expect(201);
    const res = await http.patch('/accounts/cove/signals').send({ resolveIssueIds: ['cove-issue-1'] }).expect(200);
    expect(res.body.notice.plansToReview).toHaveLength(1);
  });

  it('saves the hypothesis separately from signals and plan', async () => {
    const res = await http.patch('/accounts/beacon/hypothesis').send({ text: 'Champion left the company.' }).expect(200);
    expect(res.body.hypothesis).toBe('Champion left the company.');
    expect(res.body.signals.sponsorStatus).toBe('unreachable');
    await http.patch('/accounts/beacon/hypothesis').send({ text: 'x'.repeat(1001) }).expect(400);
  });

  it('returns 404 for unknown accounts', async () => {
    await http.get('/accounts/nope').expect(404);
    await http.post('/accounts/nope/plans').send(plan()).expect(404);
  });

  it('reset restores the seed and removes plans', async () => {
    await http.post('/accounts/cove/plans').send(plan()).expect(201);
    await http.patch('/accounts/cove/signals').send({ resolveIssueIds: ['cove-issue-1'] }).expect(200);
    await http.post('/reset').expect(200);
    const cove = await get('cove');
    expect(cove.plans).toHaveLength(0);
    expect(cove.evaluation.status).toBe('hard');
    expect(cove.log).toHaveLength(1);
  });
});
