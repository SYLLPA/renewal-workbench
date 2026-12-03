/**
 * Pure business rules. No framework, no I/O, no clock: everything is a function of its inputs,
 * so it is unit-testable and is the single source of truth for derived status.
 *
 * Nothing here is a prediction. These are explicit, documented rules applied to observed signals.
 */

export type ProblemType = 'technical' | 'adoption' | 'commercial' | 'sponsor' | 'missing-data';
export type Difficulty = 'hard' | 'easy' | 'needs-info';
export type OverallStatus = 'hard' | 'needs-info' | 'easy' | 'healthy';
export type SponsorStatus = 'positive' | 'neutral' | 'unreachable' | 'unknown';
export type Routing = 'in-person' | 'owner' | 'info-request' | 'none';
export type BucketId = 'this-week' | 'week-2' | 'week-3' | 'weeks-4-5' | 'later';

export interface Issue {
  id: string;
  title: string;
  severity: 'critical' | 'minor';
  status: 'open' | 'resolved';
}

export interface Signals {
  /** Weekly active licensed users %, 0..100. null = UNKNOWN (never treated as 0). */
  adoptionCurrent: number | null;
  /** Previous-period adoption, null = unknown / not recorded. */
  adoptionPrevious: number | null;
  /** Why adoption is unknown (shown to the user). Only meaningful when adoptionCurrent is null. */
  adoptionUnknownReason: string | null;
  sponsorStatus: SponsorStatus;
  budgetApprovalPending: boolean;
  issues: Issue[];
}

export const ADOPTION_LOW_THRESHOLD = 50; // adoption < 50 -> problem
export const ADOPTION_DROP_THRESHOLD = 30; // drop >= 30 points -> problem

export interface Check {
  ruleId: string;
  problemType: ProblemType;
  outcome: 'problem' | 'ok' | 'unknown';
  text: string;
}

export type Actor = 'cs' | 'owner' | 'owner-data';

export interface Problem {
  type: ProblemType;
  difficulty: Difficulty;
  /** Short, human action line for board cards, e.g. "Adoption 35%: run a training session". */
  action: string;
  /** Who acts: hard -> Customer Success, easy -> account owner, missing data -> owner gets the data. */
  actor: Actor;
  /** Rule citations with the exact signal values that triggered them. */
  reasons: { ruleId: string; text: string }[];
}

export interface Evaluation {
  problems: Problem[];
  status: OverallStatus;
  routing: Routing;
  /** One entry per rule evaluated, including the ones that passed: powers "Why this status". */
  checks: Check[];
}

export const BUCKETS: { id: BucketId; label: string; range: string }[] = [
  { id: 'this-week', label: 'Renews this week', range: '≤ 7d' },
  { id: 'week-2', label: 'Next week', range: '8–14d' },
  { id: 'week-3', label: 'In 2 weeks', range: '15–21d' },
  { id: 'weeks-4-5', label: 'In 3–5 weeks', range: '22–35d' },
  { id: 'later', label: 'Later', range: '36d+' },
];

/** Planning weeks counted from the sample day. A visit's week is the week it takes place. */
export const WEEKS = ['This week', 'Next week', 'In 2 weeks', 'In 3 weeks'];
/** Customer Success can personally visit at most this many accounts per week. */
export const CS_CAP = 2;

/** Planning week (0..3) for a day offset from the sample day. Anything past day 21 is "In 3 weeks". */
export function planWeekForDays(days: number): number {
  if (days <= 7) return 0;
  if (days <= 14) return 1;
  if (days <= 21) return 2;
  return 3;
}

export const INTERVENTIONS: Record<ProblemType, string> = {
  adoption: 'Enablement/training session',
  technical: 'Escalate to support/engineering',
  commercial: 'Commercial conversation with sponsor/economic buyer',
  sponsor: 'Find new sponsor / executive outreach',
  'missing-data': 'Fix reporting / collect data',
};

const MS_PER_DAY = 86_400_000;

/** Parses YYYY-MM-DD as a UTC date. Returns NaN-safe result: null when not a real calendar date. */
export function parseDay(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const t = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  // Reject overflow such as 2026-02-31 (Date.parse would roll it over in some engines).
  return new Date(t).toISOString().slice(0, 10) === value ? t : null;
}

export function daysBetween(fromDay: string, toDay: string): number {
  const a = parseDay(fromDay);
  const b = parseDay(toDay);
  if (a === null || b === null) throw new Error(`Invalid day: ${fromDay} / ${toDay}`);
  return Math.round((b - a) / MS_PER_DAY);
}

export function addDays(day: string, days: number): string {
  const t = parseDay(day);
  if (t === null) throw new Error(`Invalid day: ${day}`);
  return new Date(t + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Column for a number of days counted from the sample day (used for renewals and for meeting dates). */
export function bucketForDays(days: number): BucketId {
  if (days <= 7) return 'this-week';
  if (days <= 14) return 'week-2';
  if (days <= 21) return 'week-3';
  if (days <= 35) return 'weeks-4-5';
  return 'later';
}

export function bucketLabel(bucket: BucketId): string {
  return BUCKETS.find((b) => b.id === bucket)!.label;
}

export function evaluate(signals: Signals): Evaluation {
  const checks: Check[] = [];
  const problems: Problem[] = [];

  // R-TECH: open issues. critical -> hard, non-critical -> easy.
  const open = signals.issues.filter((i) => i.status === 'open');
  if (open.length === 0) {
    checks.push({ ruleId: 'R-TECH', problemType: 'technical', outcome: 'ok', text: 'R-TECH: no unresolved issue.' });
  } else {
    const reasons = open.map((i) => ({
      ruleId: 'R-TECH',
      text: `R-TECH: open ${i.severity} issue "${i.title}" -> ${i.severity === 'critical' ? 'hard' : 'easy'}.`,
    }));
    const hard = open.some((i) => i.severity === 'critical');
    problems.push({
      type: 'technical', difficulty: hard ? 'hard' : 'easy', reasons,
      action: hard ? 'Critical issue open: agree a fix date with the sponsor' : 'Open issue: owner follows it up with support',
      actor: hard ? 'cs' : 'owner',
    });
    reasons.forEach((r) => checks.push({ ruleId: r.ruleId, problemType: 'technical', outcome: 'problem', text: r.text }));
  }

  // R-ADOPT: adoption < 50 OR drop >= 30 points -> easy. Unknown adoption is NOT evaluated as 0.
  const cur = signals.adoptionCurrent;
  if (cur === null) {
    checks.push({
      ruleId: 'R-ADOPT',
      problemType: 'adoption',
      outcome: 'unknown',
      text: 'R-ADOPT: not evaluated, adoption is unknown (this is not 0% usage).',
    });
  } else {
    const reasons: Problem['reasons'] = [];
    if (cur < ADOPTION_LOW_THRESHOLD) {
      reasons.push({ ruleId: 'R-ADOPT-LOW', text: `R-ADOPT-LOW: adoption ${cur}% is below ${ADOPTION_LOW_THRESHOLD}%.` });
    }
    const prev = signals.adoptionPrevious;
    if (prev !== null && prev - cur >= ADOPTION_DROP_THRESHOLD) {
      reasons.push({
        ruleId: 'R-ADOPT-DROP',
        text: `R-ADOPT-DROP: adoption fell ${prev - cur} points (${prev}% -> ${cur}%), threshold is ${ADOPTION_DROP_THRESHOLD}.`,
      });
    }
    if (reasons.length > 0) {
      const drop = reasons.find((r) => r.ruleId === 'R-ADOPT-DROP');
      problems.push({
        type: 'adoption', difficulty: 'easy', reasons, actor: 'owner',
        action: drop ? `Adoption fell ${signals.adoptionPrevious}% → ${cur}%: re-train users` : `Adoption ${cur}%: run a training session`,
      });
      reasons.forEach((r) => checks.push({ ruleId: r.ruleId, problemType: 'adoption', outcome: 'problem', text: r.text }));
    } else {
      checks.push({
        ruleId: 'R-ADOPT',
        problemType: 'adoption',
        outcome: 'ok',
        text: `R-ADOPT: adoption ${cur}% is at or above ${ADOPTION_LOW_THRESHOLD}% and no drop of ${ADOPTION_DROP_THRESHOLD}+ points.`,
      });
    }
  }

  // R-COMM: budget/approval pending -> hard.
  if (signals.budgetApprovalPending) {
    const r = { ruleId: 'R-COMM', text: 'R-COMM: sponsor reports budget approval is pending -> hard.' };
    problems.push({ type: 'commercial', difficulty: 'hard', reasons: [r], actor: 'cs', action: "Budget not approved: get the sponsor's commitment" });
    checks.push({ ...r, problemType: 'commercial', outcome: 'problem' });
  } else {
    checks.push({ ruleId: 'R-COMM', problemType: 'commercial', outcome: 'ok', text: 'R-COMM: no pending budget approval reported.' });
  }

  // R-SPONSOR: sponsor unreachable -> hard.
  if (signals.sponsorStatus === 'unreachable') {
    const r = { ruleId: 'R-SPONSOR', text: 'R-SPONSOR: sponsor is unreachable -> hard.' };
    problems.push({ type: 'sponsor', difficulty: 'hard', reasons: [r], actor: 'cs', action: 'Sponsor unreachable: find a new decision-maker' });
    checks.push({ ...r, problemType: 'sponsor', outcome: 'problem' });
  } else if (signals.sponsorStatus === 'unknown') {
    checks.push({ ruleId: 'R-SPONSOR', problemType: 'sponsor', outcome: 'unknown', text: 'R-SPONSOR: not evaluated, sponsor sentiment is unknown.' });
  } else {
    checks.push({ ruleId: 'R-SPONSOR', problemType: 'sponsor', outcome: 'ok', text: `R-SPONSOR: sponsor is reachable (${signals.sponsorStatus}).` });
  }

  // R-MISSING: adoption or sentiment unknown -> needs info (neither easy nor hard).
  const missing: Problem['reasons'] = [];
  if (cur === null) {
    const why = signals.adoptionUnknownReason ? ` Reason: ${signals.adoptionUnknownReason}.` : '';
    missing.push({ ruleId: 'R-MISSING-ADOPT', text: `R-MISSING-ADOPT: adoption is unknown.${why}` });
  }
  if (signals.sponsorStatus === 'unknown') {
    missing.push({ ruleId: 'R-MISSING-SENTIMENT', text: 'R-MISSING-SENTIMENT: sponsor sentiment is unknown.' });
  }
  if (missing.length > 0) {
    const parts: string[] = [];
    if (cur === null) parts.push(`Usage unknown${signals.adoptionUnknownReason ? ` (${signals.adoptionUnknownReason})` : ''}, not 0%`);
    if (signals.sponsorStatus === 'unknown') parts.push('Sponsor sentiment unknown');
    problems.push({ type: 'missing-data', difficulty: 'needs-info', reasons: missing, actor: 'owner-data', action: parts.join('. ') });
    missing.forEach((r) => checks.push({ ruleId: r.ruleId, problemType: 'missing-data', outcome: 'problem', text: r.text }));
  } else {
    checks.push({ ruleId: 'R-MISSING', problemType: 'missing-data', outcome: 'ok', text: 'R-MISSING: adoption and sponsor sentiment are both known.' });
  }

  return { problems, status: overallStatus(problems), routing: routingFor(overallStatus(problems)), checks };
}

/** hard if any hard; else needs-info if any missing data; else easy if any easy; else healthy. */
export function overallStatus(problems: Problem[]): OverallStatus {
  if (problems.some((p) => p.difficulty === 'hard')) return 'hard';
  if (problems.some((p) => p.difficulty === 'needs-info')) return 'needs-info';
  if (problems.some((p) => p.difficulty === 'easy')) return 'easy';
  return 'healthy';
}

export function routingFor(status: OverallStatus): Routing {
  switch (status) {
    case 'hard':
      return 'in-person';
    case 'needs-info':
      return 'info-request';
    case 'easy':
      return 'owner';
    default:
      return 'none';
  }
}

/** Routing of a single problem: hard -> manager in person; easy -> owner; missing-data -> info task for the owner. */
export function routingForProblem(difficulty: Difficulty): Exclude<Routing, 'none'> {
  if (difficulty === 'hard') return 'in-person';
  if (difficulty === 'easy') return 'owner';
  return 'info-request';
}
