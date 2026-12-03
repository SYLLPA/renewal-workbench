import { addDays, Issue, Signals } from './rules';

/** Fixed sample day: every "days until renewal" is computed against this, so reviewers see the same data. */
export const SAMPLE_DAY = '2026-12-03';

/** Fictional people. No real data. */
export const OWNERS = ['Maya Chen', 'Leo Park'];

export interface SeedAccount {
  id: string;
  name: string;
  acvUsd: number;
  daysToRenewal: number;
  accountOwner: string;
  signals: Signals;
  hypothesis?: string;
  meetings?: { date: string; attendees: string; notes: string; agreements: string[] }[];
}

const noIssues: Issue[] = [];

export const SEED_ACCOUNTS: SeedAccount[] = [
  {
    id: 'atlas', name: 'Atlas', acvUsd: 100_000, daysToRenewal: 45, accountOwner: 'Maya Chen',
    signals: { adoptionCurrent: 85, adoptionPrevious: 85, adoptionUnknownReason: null, sponsorStatus: 'positive', budgetApprovalPending: false, issues: noIssues },
  },
  {
    id: 'beacon', name: 'Beacon', acvUsd: 18_000, daysToRenewal: 14, accountOwner: 'Leo Park',
    signals: { adoptionCurrent: 20, adoptionPrevious: 70, adoptionUnknownReason: null, sponsorStatus: 'unreachable', budgetApprovalPending: false, issues: noIssues },
  },
  {
    id: 'cove', name: 'Cove', acvUsd: 80_000, daysToRenewal: 21, accountOwner: 'Maya Chen',
    signals: {
      adoptionCurrent: 80, adoptionPrevious: 80, adoptionUnknownReason: null, sponsorStatus: 'positive', budgetApprovalPending: false,
      issues: [{ id: 'cove-issue-1', title: 'Reporting bug blocks their year-end close', severity: 'critical', status: 'open' }],
    },
    hypothesis: 'The bug may block their year-end close. If fixed before renewal, they likely renew.',
    meetings: [{
      date: '2026-11-20', attendees: 'Sponsor, Maya Chen, Customer Success',
      notes: 'Sponsor happy with usage. Raised the reporting bug as blocking their year-end close.',
      agreements: ['Engineering to send a fix estimate.'],
    }],
  },
  {
    id: 'drift', name: 'Drift', acvUsd: 40_000, daysToRenewal: 30, accountOwner: 'Maya Chen',
    signals: { adoptionCurrent: null, adoptionPrevious: null, adoptionUnknownReason: 'report failed', sponsorStatus: 'unknown', budgetApprovalPending: false, issues: noIssues },
  },
  {
    id: 'ember', name: 'Ember', acvUsd: 55_000, daysToRenewal: 7, accountOwner: 'Maya Chen',
    signals: { adoptionCurrent: 35, adoptionPrevious: 40, adoptionUnknownReason: null, sponsorStatus: 'neutral', budgetApprovalPending: true, issues: noIssues },
  },
  // Added record (not one of the six in the brief): the only account whose single problem is EASY,
  // so it shows the owner-only case.
  {
    id: 'grove', name: 'Grove', acvUsd: 30_000, daysToRenewal: 26, accountOwner: 'Leo Park',
    signals: { adoptionCurrent: 42, adoptionPrevious: 42, adoptionUnknownReason: null, sponsorStatus: 'positive', budgetApprovalPending: false, issues: noIssues },
  },
  {
    id: 'field', name: 'Field', acvUsd: 25_000, daysToRenewal: 60, accountOwner: 'Leo Park',
    signals: {
      adoptionCurrent: 65, adoptionPrevious: 65, adoptionUnknownReason: null, sponsorStatus: 'positive', budgetApprovalPending: false,
      issues: [{ id: 'field-issue-1', title: 'Export timeout on large reports', severity: 'minor', status: 'resolved' }],
    },
  },
];

export function renewalDateFor(seed: SeedAccount): string {
  return addDays(SAMPLE_DAY, seed.daysToRenewal);
}
