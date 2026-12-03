export type Role = 'cs' | 'owner';
export type Status = 'hard' | 'needs-info' | 'easy' | 'healthy';
export type ProblemType = 'technical' | 'adoption' | 'commercial' | 'sponsor' | 'missing-data';
export type Lane = 'cs' | 'owner';
export type ItemStatus = 'suggested' | 'approved' | 'joining' | 'accepted' | 'declined' | 'done';

export interface Problem {
  type: ProblemType;
  difficulty: 'hard' | 'easy' | 'needs-info';
  action: string;
  actor: 'cs' | 'owner' | 'owner-data';
  reasons: { ruleId: string; text: string }[];
  recommendedIntervention: string;
}
export interface Check { ruleId: string; problemType: ProblemType; outcome: 'problem' | 'ok' | 'unknown'; text: string }
export interface Issue { id: string; title: string; severity: 'critical' | 'minor'; status: 'open' | 'resolved' }
export interface Signals {
  adoptionCurrent: number | null;
  adoptionPrevious: number | null;
  adoptionUnknownReason: string | null;
  sponsorStatus: 'positive' | 'neutral' | 'unreachable' | 'unknown';
  budgetApprovalPending: boolean;
  issues: Issue[];
}
export interface Plan {
  kind: 'intervention' | 'info-request';
  intervention: string;
  owner: string;
  followUpDate: string;
  commitment: string;
  missing: string | null;
  matchesProblem: boolean;
}
export interface Task { id: string; title: string; assignee: Role; due: string; done: boolean; source: string }
export interface Meeting { id: string; date: string; attendees: string; notes: string; agreements: string[] }
export interface LogEntry { at: string; day: string; actor: string; kind: string; text: string }
export interface Account {
  id: string;
  name: string;
  acvUsd: number;
  renewalDate: string;
  daysToRenewal: number;
  renewalWeek: number;
  bucket: 'this-week' | 'week-2' | 'week-3' | 'weeks-4-5' | 'later';
  bucketLabel: string;
  accountOwner: string;
  signals: Signals;
  evaluation: { status: Status; problems: Problem[]; checks: Check[]; routing: string };
  hypothesis: string;
  plan: Plan | null;
  tasks: Task[];
  meetings: Meeting[];
  log: LogEntry[];
}
export interface PlanItem {
  id: string;
  accountId: string;
  accountName: string;
  owner: string;
  lane: Lane;
  week: number;
  status: ItemStatus;
  what: string;
  parentId: string | null;
  renewalWeek: number;
}
export interface Portfolio {
  sampleDay: string;
  csCap: number;
  weeks: { index: number; label: string }[];
  buckets: { id: Account['bucket']; label: string; range: string }[];
  owners: string[];
  interventions: Record<ProblemType, string>;
  items: PlanItem[];
  accounts: Account[];
}
export interface ApiError { message: string; errors?: Record<string, string>; code?: string; status: number }
