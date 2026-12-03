import { SEED_ACCOUNTS } from './seed';
import {
  addDays, bucketForDays, daysBetween, evaluate, parseDay, planWeekForDays, Signals,
} from './rules';

const base: Signals = {
  adoptionCurrent: 80, adoptionPrevious: 80, adoptionUnknownReason: null,
  sponsorStatus: 'positive', budgetApprovalPending: false, issues: [],
};
const sig = (p: Partial<Signals>): Signals => ({ ...base, ...p });
const types = (s: Signals) => evaluate(s).problems.map((p) => p.type).sort();

describe('week buckets', () => {
  it.each([
    [0, 'this-week'], [7, 'this-week'], [8, 'week-2'], [14, 'week-2'], [15, 'week-3'],
    [21, 'week-3'], [22, 'weeks-4-5'], [35, 'weeks-4-5'], [36, 'later'], [200, 'later'],
  ])('%i days -> %s', (d, b) => expect(bucketForDays(d)).toBe(b));
  it('treats an overdue renewal as this week', () => expect(bucketForDays(-3)).toBe('this-week'));
});

describe('dates', () => {
  it('computes day differences', () => expect(daysBetween('2026-12-03', '2026-12-24')).toBe(21));
  it('adds days', () => expect(addDays('2026-12-03', 30)).toBe('2027-01-02'));
  it('rejects impossible dates', () => {
    expect(parseDay('2026-02-31')).toBeNull();
    expect(parseDay('2026-6-1')).toBeNull();
    expect(parseDay('2026-12-03')).not.toBeNull();
  });
});

describe('adoption rule', () => {
  it('49% is a problem, 50% is not', () => {
    expect(types(sig({ adoptionCurrent: 49, adoptionPrevious: 49 }))).toEqual(['adoption']);
    expect(types(sig({ adoptionCurrent: 50, adoptionPrevious: 50 }))).toEqual([]);
  });
  it('a drop of 29 points is not a problem, 30 is', () => {
    expect(types(sig({ adoptionCurrent: 70, adoptionPrevious: 99 }))).toEqual([]);
    expect(types(sig({ adoptionCurrent: 70, adoptionPrevious: 100 }))).toEqual(['adoption']);
  });
  it('cites both rules when low and dropping', () => {
    const p = evaluate(sig({ adoptionCurrent: 20, adoptionPrevious: 70 })).problems[0];
    expect(p.reasons.map((r) => r.ruleId)).toEqual(['R-ADOPT-LOW', 'R-ADOPT-DROP']);
    expect(p.difficulty).toBe('easy');
  });
  it('null adoption is NOT zero: no adoption problem, flagged as missing data', () => {
    const e = evaluate(sig({ adoptionCurrent: null, adoptionPrevious: null, adoptionUnknownReason: 'report failed' }));
    expect(e.problems.map((p) => p.type)).toEqual(['missing-data']);
    expect(e.status).toBe('needs-info');
    expect(e.checks.find((c) => c.ruleId === 'R-ADOPT')!.outcome).toBe('unknown');
    expect(e.problems[0].reasons[0].text).toContain('report failed');
  });
  it('actual 0% adoption IS a problem (unlike unknown)', () => {
    expect(types(sig({ adoptionCurrent: 0, adoptionPrevious: 0 }))).toEqual(['adoption']);
  });
});

describe('other rules', () => {
  it('critical open issue is hard, minor open issue is easy, resolved is ignored', () => {
    const mk = (severity: 'critical' | 'minor', status: 'open' | 'resolved') => ({ id: 'i', title: 't', severity, status });
    expect(evaluate(sig({ issues: [mk('critical', 'open')] })).problems[0].difficulty).toBe('hard');
    expect(evaluate(sig({ issues: [mk('minor', 'open')] })).problems[0].difficulty).toBe('easy');
    expect(types(sig({ issues: [mk('critical', 'resolved')] }))).toEqual([]);
  });
  it('budget pending is hard commercial', () => {
    const p = evaluate(sig({ budgetApprovalPending: true })).problems[0];
    expect([p.type, p.difficulty]).toEqual(['commercial', 'hard']);
  });
  it('unreachable sponsor is hard; unknown sponsor is missing data', () => {
    expect(evaluate(sig({ sponsorStatus: 'unreachable' })).problems[0]).toMatchObject({ type: 'sponsor', difficulty: 'hard' });
    expect(evaluate(sig({ sponsorStatus: 'unknown' })).problems[0]).toMatchObject({ type: 'missing-data', difficulty: 'needs-info' });
  });
});

describe('overall status and routing', () => {
  it('hard wins over everything', () => {
    const e = evaluate(sig({ adoptionCurrent: null, sponsorStatus: 'unreachable' }));
    expect(e.status).toBe('hard');
    expect(e.routing).toBe('in-person');
  });
  it('needs-info beats easy', () => {
    const e = evaluate(sig({ adoptionCurrent: null, adoptionPrevious: null, issues: [{ id: 'i', title: 't', severity: 'minor', status: 'open' }] }));
    expect(e.status).toBe('needs-info');
    expect(e.routing).toBe('info-request');
  });
  it('easy routes to the owner, healthy to nobody', () => {
    expect(evaluate(sig({ adoptionCurrent: 40, adoptionPrevious: 40 })).routing).toBe('owner');
    expect(evaluate(base).routing).toBe('none');
  });
  it('lists ALL problems of an account', () => {
    expect(types(sig({ adoptionCurrent: 20, adoptionPrevious: 70, sponsorStatus: 'unreachable', budgetApprovalPending: true }))).toEqual(['adoption', 'commercial', 'sponsor']);
  });
});

describe('seeded accounts', () => {
  const expected: Record<string, { status: string; problems: string[] }> = {
    atlas: { status: 'healthy', problems: [] },
    beacon: { status: 'hard', problems: ['adoption', 'sponsor'] },
    cove: { status: 'hard', problems: ['technical'] },
    drift: { status: 'needs-info', problems: ['missing-data'] },
    ember: { status: 'hard', problems: ['adoption', 'commercial'] },
    field: { status: 'healthy', problems: [] },
    grove: { status: 'easy', problems: ['adoption'] },
  };
  it.each(Object.keys(expected))('%s', (id) => {
    const e = evaluate(SEED_ACCOUNTS.find((a) => a.id === id)!.signals);
    expect(e.status).toBe(expected[id].status);
    expect(e.problems.map((p) => p.type).sort()).toEqual(expected[id].problems);
  });
  it('seed days map to the expected columns', () => {
    const cols = Object.fromEntries(SEED_ACCOUNTS.map((a) => [a.id, bucketForDays(a.daysToRenewal)]));
    expect(cols).toEqual({ atlas: 'later', beacon: 'week-2', cove: 'week-3', drift: 'weeks-4-5', ember: 'this-week', field: 'later', grove: 'weeks-4-5' });
  });
});

describe('planning weeks', () => {
  it.each([[0, 0], [7, 0], [8, 1], [14, 1], [15, 2], [21, 2], [22, 3], [60, 3]])('%i days -> week %i', (d, w) => expect(planWeekForDays(d)).toBe(w));
});

describe('action text and actor', () => {
  it('says who acts and what, per problem', () => {
    const ember = evaluate(SEED_ACCOUNTS.find((a) => a.id === 'ember')!.signals).problems;
    expect(ember.find((p) => p.type === 'commercial')).toMatchObject({ actor: 'cs', action: "Budget not approved: get the sponsor's commitment" });
    expect(ember.find((p) => p.type === 'adoption')).toMatchObject({ actor: 'owner', action: 'Adoption 35%: run a training session' });
    const beacon = evaluate(SEED_ACCOUNTS.find((a) => a.id === 'beacon')!.signals).problems;
    expect(beacon.find((p) => p.type === 'adoption')!.action).toBe('Adoption fell 70% → 20%: re-train users');
    const drift = evaluate(SEED_ACCOUNTS.find((a) => a.id === 'drift')!.signals).problems[0];
    expect(drift.actor).toBe('owner-data');
    expect(drift.action).toContain('Usage unknown (report failed), not 0%');
  });
});
