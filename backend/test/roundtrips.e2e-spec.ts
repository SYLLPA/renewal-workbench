import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/setup';

/**
 * Counts the Mongo operations (one operation = one round trip) each endpoint issues.
 * Why it matters: the hosted database sits ~170 ms away, so latency is roughly (round trips in sequence) x 170 ms.
 * Budgets are the upper bound this suite enforces; the measured table is printed for the README.
 */
describe('Mongo round trips per endpoint', () => {
  let app: INestApplication;
  let raw: ReturnType<typeof request>;
  let ops: string[] = [];
  const table: Record<string, number> = {};

  beforeAll(async () => {
    delete process.env.MONGODB_URI;
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    raw = request(app.getHttpServer());
    mongoose.set('debug', (coll: string, method: string) => { ops.push(`${coll}.${method}`); });
  });
  afterAll(async () => {
    mongoose.set('debug', false);
    // eslint-disable-next-line no-console
    console.log(`\nMongo operations per endpoint\n${Object.entries(table).map(([k, v]) => `  ${k.padEnd(14)} ${v}`).join('\n')}\n`);
    await app.close();
  });
  beforeEach(async () => { await raw.post('/api/reset').set('X-Demo-Role', 'cs').expect(200); });

  const items = async () => (await raw.get('/api/portfolio')).body.items as any[];
  const find = async (account: string, lane?: string) => (await items()).find((i) => i.accountId === account && !i.parentId && (!lane || i.lane === lane));

  async function measure(name: string, budget: number, call: () => Promise<{ status: number }>) {
    ops = [];
    const res = await call();
    const used = ops.length;
    table[name] = used;
    expect([200, 201]).toContain(res.status);
    expect({ name, ops: used, detail: [...ops] }).toEqual({ name, ops: expect.any(Number), detail: expect.any(Array) });
    expect(used).toBeLessThanOrEqual(budget);
  }
  const w = (m: 'post' | 'patch', url: string, role: 'cs' | 'owner', body: object = {}) => raw[m](`/api${url}`).set('X-Demo-Role', role).send(body);

  it('portfolio', async () => { await measure('portfolio', 2, async () => raw.get('/api/portfolio')); });
  it('approve', async () => { const i = await find('cove'); await measure('approve', 4, async () => w('post', `/items/${i.id}/approve`, 'cs')); });
  it('accept', async () => {
    const i = await find('cove'); await w('post', `/items/${i.id}/approve`, 'cs');
    const j = (await items()).find((x) => x.status === 'joining');
    await measure('accept', 4, async () => w('post', `/items/${j.id}/accept`, 'owner'));
  });
  it('decline', async () => {
    const i = await find('cove'); await w('post', `/items/${i.id}/approve`, 'cs');
    const j = (await items()).find((x) => x.status === 'joining');
    await measure('decline', 4, async () => w('post', `/items/${j.id}/decline`, 'owner'));
  });
  it('owner-only', async () => { const i = await find('cove'); await measure('owner-only', 4, async () => w('post', `/items/${i.id}/owner-only`, 'cs')); });
  it('needs-cs', async () => { const i = await find('grove'); await measure('needs-cs', 4, async () => w('post', `/items/${i.id}/needs-cs`, 'owner')); });
  it('move', async () => { const i = await find('cove'); await measure('move', 4, async () => w('patch', `/items/${i.id}/move`, 'cs', { week: 1 })); });
  it('save plan', async () => {
    await measure('save plan', 4, async () => w('post', '/accounts/cove/plan', 'cs', { intervention: 'Escalate to support/engineering', owner: 'Maya Chen', followUpDate: '2026-12-17', commitment: '' }));
  });
  it('toggle task', async () => {
    const t = (await w('post', '/accounts/cove/tasks', 'cs', { title: 'T', assignee: 'cs', due: '2026-12-20' })).body.task;
    await measure('toggle task', 4, async () => w('patch', `/accounts/cove/tasks/${t.id}`, 'cs', { done: true }));
  });
  it('reset', async () => { await measure('reset', 8, async () => w('post', '/reset', 'cs')); });
});
