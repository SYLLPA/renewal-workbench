import { addDays, Issue, Signals } from './rules';

/** Fixed sample day: every "days until renewal" is computed against this, so reviewers see the same data. */
export const SAMPLE_DAY = '2026-06-01';

/** Fictional people. No real data. */
export const OWNERS = ['Priya Raman', 'Marcus Webb', 'Elena Duarte', 'Tom Okafor'];
export const MANAGER = 'Jordan Lee (CS manager)';

export interface SeedAccount {
  id: string;
  name: string;
  acvUsd: number;
  daysToRenewal: number;
  accountOwner: string;
  signals: Signals;
}

const noIssues: Issue[] = [];

export const SEED_ACCOUNTS: SeedAccount[] = [
  {
    id: 'atlas', name: 'Atlas', acvUsd: 100_000, daysToRenewal: 45, accountOwner: OWNERS[0],
    signals: { adoptionCurrent: 85, adoptionPrevious: 85, adoptionUnknownReason: null, sponsorStatus: 'positive', budgetApprovalPending: false, issues: noIssues },
  },
  {
    id: 'beacon', name: 'Beacon', acvUsd: 18_000, daysToRenewal: 14, accountOwner: OWNERS[1],
    signals: { adoptionCurrent: 20, adoptionPrevious: 70, adoptionUnknownReason: null, sponsorStatus: 'unreachable', budgetApprovalPending: false, issues: noIssues },
  },
  {
    id: 'cove', name: 'Cove', acvUsd: 80_000, daysToRenewal: 21, accountOwner: OWNERS[2],
    signals: {
      adoptionCurrent: 80, adoptionPrevious: 80, adoptionUnknownReason: null, sponsorStatus: 'positive', budgetApprovalPending: false,
      issues: [{ id: 'cove-issue-1', title: 'Single sign-on failures for part of the user base', severity: 'critical', status: 'open' }],
    },
  },
  {
    id: 'drift', name: 'Drift', acvUsd: 40_000, daysToRenewal: 30, accountOwner: OWNERS[3],
    signals: { adoptionCurrent: null, adoptionPrevious: null, adoptionUnknownReason: 'Usage reporting job failed; no weekly numbers received', sponsorStatus: 'unknown', budgetApprovalPending: false, issues: noIssues },
  },
  {
    id: 'ember', name: 'Ember', acvUsd: 55_000, daysToRenewal: 7, accountOwner: OWNERS[0],
    signals: { adoptionCurrent: 35, adoptionPrevious: 40, adoptionUnknownReason: null, sponsorStatus: 'neutral', budgetApprovalPending: true, issues: noIssues },
  },
  {
    id: 'field', name: 'Field', acvUsd: 25_000, daysToRenewal: 60, accountOwner: OWNERS[1],
    signals: {
      adoptionCurrent: 65, adoptionPrevious: 65, adoptionUnknownReason: null, sponsorStatus: 'positive', budgetApprovalPending: false,
      issues: [{ id: 'field-issue-1', title: 'Export timeout on large reports', severity: 'minor', status: 'resolved' }],
    },
  },
];

export function renewalDateFor(seed: SeedAccount): string {
  return addDays(SAMPLE_DAY, seed.daysToRenewal);
}
