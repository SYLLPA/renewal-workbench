import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { fail, LockService, pushLog, Role, ROLE_LABEL, requireRole } from './common';
import { CommentDto, CreateTaskDto, InfoRequestDto, MeetingDto, SavePlanDto, UpdateSignalsDto } from './dto';
import { ItemsService } from './items.service';
import {
  BUCKETS, bucketForDays, bucketLabel, CS_CAP, daysBetween, evaluate, Evaluation, INTERVENTIONS, parseDay,
  planWeekForDays, routingForProblem, Signals, WEEKS,
} from './rules';
import { OWNERS, renewalDateFor, SAMPLE_DAY, SEED_ACCOUNTS } from './seed';
import { accountOf, State, touch } from './state';

const STATUS_LABEL = { hard: 'Hard', 'needs-info': 'Needs info', easy: 'Easy', healthy: 'Healthy' } as const;
const SYSTEM = 'System';

@Injectable()
export class AccountsService implements OnModuleInit {
  private sampleDayCache: string | null = null;

  constructor(
    @InjectModel('Account') private readonly accounts: Model<any>,
    @InjectModel('Item') private readonly itemModel: Model<any>,
    @InjectModel('Meta') private readonly meta: Model<any>,
    private readonly items: ItemsService,
    private readonly lock: LockService,
  ) {}

  async onModuleInit() {
    if ((await this.accounts.countDocuments()) === 0) await this.writeSeed();
  }

  // ---------- seed / reset ----------

  /** The whole demo state, built in memory: no database access. */
  private buildSeed(): State {
    const day = SAMPLE_DAY;
    const st: State = { sampleDay: day, accounts: [], items: [], itemOps: [], dirty: new Set() };
    const raws = SEED_ACCOUNTS.map((s) => {
      const raw: any = {
        _id: s.id, name: s.name, acvUsd: s.acvUsd, renewalDate: renewalDateFor(s), accountOwner: s.accountOwner,
        signals: structuredClone(s.signals), hypothesis: s.hypothesis ?? '', plan: null, tasks: [],
        meetings: (s.meetings ?? []).map((m) => ({ id: randomUUID(), ...m, createdAt: new Date().toISOString() })),
        log: [],
      };
      pushLog(raw, day, SYSTEM, 'system', `Account loaded (data as of ${day}).`);
      return { raw, days: s.daysToRenewal };
    });
    st.accounts = raws.map((r) => r.raw);
    // Nearest renewals first so they get the earliest free slots.
    for (const { raw } of [...raws].sort((a, b) => a.days - b.days)) {
      this.items.ensureSuggestions(st, raw, evaluate(raw.signals));
    }
    st.itemOps = [];
    return st;
  }

  /** Replaces the stored state with a fresh seed: 2 sequential steps (clear, then insert), 6 operations in all. */
  private async writeSeed(): Promise<State> {
    const st = this.buildSeed();
    await Promise.all([this.accounts.deleteMany({}), this.itemModel.deleteMany({}), this.meta.deleteMany({})]);
    await Promise.all([
      this.accounts.insertMany(st.accounts),
      this.itemModel.insertMany(st.items),
      this.meta.insertMany([{ _id: 'meta', sampleDay: st.sampleDay }]),
    ]);
    this.sampleDayCache = st.sampleDay;
    return st;
  }

  reset() {
    return this.lock.run(async () => this.buildPortfolio(await this.writeSeed()));
  }

  // ---------- read models ----------

  private async sampleDay(): Promise<string> {
    if (this.sampleDayCache) return this.sampleDayCache;
    const m = await this.meta.findById('meta').lean<any>();
    this.sampleDayCache = m?.sampleDay ?? SAMPLE_DAY;
    return this.sampleDayCache!;
  }

  /** One parallel read: all accounts and all plan items. */
  private async load(): Promise<State> {
    const [sampleDay, accounts, items] = await Promise.all([
      this.sampleDay(),
      this.accounts.find().lean<any[]>(),
      this.itemModel.find().lean<any[]>(),
    ]);
    return { sampleDay, accounts, items, itemOps: [], dirty: new Set() };
  }

  /** Writes back what the request changed: item operations and the touched accounts, in parallel. */
  private async commit(st: State) {
    const writes: Promise<unknown>[] = [];
    if (st.itemOps.length) writes.push(this.itemModel.bulkWrite(st.itemOps, { ordered: true }));
    if (st.dirty.size) {
      writes.push(this.accounts.bulkWrite(
        st.accounts.filter((a) => st.dirty.has(a._id)).map((a) => ({ replaceOne: { filter: { _id: a._id }, replacement: a } })),
      ));
    }
    await Promise.all(writes);
  }

  /**
   * Every write goes through here: lock, load once, change in memory (nothing is written if this throws),
   * write back in bulk, and answer with the new portfolio computed from the same in-memory state.
   */
  private mutate<R extends object>(fn: (st: State) => R) {
    return this.lock.run(async () => {
      const st = await this.load();
      const result = fn(st);
      await this.commit(st);
      return { ...result, portfolio: this.buildPortfolio(st) };
    });
  }

  private view(raw: any, sampleDay: string) {
    const days = daysBetween(sampleDay, raw.renewalDate);
    const bucket = bucketForDays(days);
    const evaluation: Evaluation = evaluate(raw.signals as Signals);
    return {
      id: raw._id as string,
      name: raw.name as string,
      acvUsd: raw.acvUsd as number,
      renewalDate: raw.renewalDate as string,
      daysToRenewal: days,
      renewalWeek: planWeekForDays(days),
      bucket,
      bucketLabel: bucketLabel(bucket),
      accountOwner: raw.accountOwner as string,
      signals: raw.signals,
      evaluation: {
        ...evaluation,
        problems: evaluation.problems.map((p) => ({ ...p, recommendedIntervention: INTERVENTIONS[p.type], routing: routingForProblem(p.difficulty) })),
      },
      hypothesis: raw.hypothesis ?? '',
      plan: raw.plan ?? null,
      tasks: [...(raw.tasks ?? [])].sort((a: any, b: any) => a.due.localeCompare(b.due)),
      meetings: [...(raw.meetings ?? [])].sort((a: any, b: any) => b.date.localeCompare(a.date)),
      log: [...(raw.log ?? [])].reverse(),
    };
  }

  private itemView(i: any, byId: Map<string, any>, sampleDay: string) {
    const acc = byId.get(i.accountId);
    return {
      id: i._id as string, accountId: i.accountId as string, accountName: acc?.name as string, owner: acc?.accountOwner as string,
      lane: i.lane as 'cs' | 'owner', week: i.week as number, status: i.status as string, what: i.what as string,
      parentId: (i.parentId ?? null) as string | null, renewalWeek: planWeekForDays(daysBetween(sampleDay, acc.renewalDate)),
    };
  }

  /** Reads go through the write lock too, so nobody sees an empty or half-built portfolio during a reset. */
  portfolio() { return this.lock.run(async () => this.buildPortfolio(await this.load())); }

  private buildPortfolio(st: State) {
    const sampleDay = st.sampleDay;
    const byId = new Map(st.accounts.map((r) => [r._id as string, r]));
    const items = [...st.items].sort((a, b) => a.order - b.order);
    const views = st.accounts.map((r) => this.view(r, sampleDay)).sort((a, b) => a.daysToRenewal - b.daysToRenewal);
    return {
      sampleDay,
      csCap: CS_CAP,
      weeks: WEEKS.map((label, index) => ({ index, label })),
      buckets: BUCKETS,
      owners: OWNERS,
      interventions: INTERVENTIONS,
      items: items.map((i) => this.itemView(i, byId, sampleDay)),
      accounts: views,
    };
  }

  async listAccounts() {
    return (await this.portfolio()).accounts;
  }

  /** One operation: the account document alone. */
  getAccount(id: string) {
    return this.lock.run(async () => {
      const [sampleDay, raw] = await Promise.all([this.sampleDay(), this.accounts.findById(id).lean<any>()]);
      if (!raw) throw new NotFoundException(`Account "${id}" not found.`);
      return this.view(raw, sampleDay);
    });
  }

  // ---------- helpers ----------

  private account(st: State, id: string) {
    const raw = accountOf(st, id);
    if (!raw) throw new NotFoundException(`Account "${id}" not found.`);
    return raw;
  }

  /** Date rule shared by plan follow-up, task due and information-request due: required, real, within [sample day, renewal]. */
  private checkDue(errors: Record<string, string>, field: string, value: string | undefined, sampleDay: string, renewalDate: string, label: string) {
    const t = value ? parseDay(value) : null;
    if (!value || value.trim() === '') errors[field] = `${label} is required.`;
    else if (t === null) errors[field] = `${label} must be a real date (YYYY-MM-DD).`;
    else if (value < sampleDay) errors[field] = `${label} cannot be in the past. Data is as of ${sampleDay}.`;
    else if (value > renewalDate) errors[field] = `${label} must be on or before the renewal date (${renewalDate}). Later than that cannot influence the renewal.`;
  }

  // ---------- weekly plan actions ----------

  itemAction(id: string, action: 'approve' | 'owner-only' | 'needs-cs' | 'accept' | 'decline' | 'done', role: Role) {
    return this.mutate((st) => {
      const res =
        action === 'approve' ? this.items.approve(st, id, role)
        : action === 'owner-only' ? this.items.ownerOnly(st, id, role)
        : action === 'needs-cs' ? this.items.needsCs(st, id, role)
        : action === 'accept' ? this.items.respond(st, id, role, true)
        : action === 'decline' ? this.items.respond(st, id, role, false)
        : this.items.done(st, id, role);
      return this.afterItem(st, res, role);
    });
  }

  moveItem(id: string, week: number, role: Role) {
    return this.mutate((st) => this.afterItem(st, this.items.move(st, id, week, role), role));
  }

  private afterItem(st: State, res: { accountId: string; text: string; kind: string; message: string }, role: Role) {
    const raw = this.account(st, res.accountId);
    pushLog(raw, st.sampleDay, ROLE_LABEL[role], res.kind, res.text);
    touch(st, raw);
    return { message: `${raw.name}: ${res.message}` };
  }

  // ---------- plan, hypothesis ----------

  savePlan(accountId: string, dto: SavePlanDto, role: Role) {
    return this.mutate((st) => {
      requireRole(role, 'cs', 'save the plan');
      const raw = this.account(st, accountId);
      const sampleDay = st.sampleDay;
      const ev = evaluate(raw.signals);
      const errors: Record<string, string> = {};
      this.checkDue(errors, 'followUpDate', dto.followUpDate, sampleDay, raw.renewalDate, 'Follow-up date');
      if (Object.keys(errors).length) fail(errors);

      const warnings: string[] = [];
      const matches = ev.problems.some((p) => INTERVENTIONS[p.type] === dto.intervention);
      if (!matches) {
        const suggested = ev.problems.map((p) => INTERVENTIONS[p.type]);
        warnings.push(
          suggested.length
            ? `"${dto.intervention}" does not match identified problem (${ev.problems.map((p) => p.type).join(', ')}). Suggested: ${suggested.join(' / ')}.`
            : `"${dto.intervention}" does not match identified problem: ${raw.name} has no active problem right now.`,
        );
      }
      raw.plan = {
        kind: 'intervention', intervention: dto.intervention, owner: dto.owner, followUpDate: dto.followUpDate,
        commitment: (dto.commitment ?? '').trim(), missing: null, matchesProblem: matches, savedAt: new Date().toISOString(),
      };
      pushLog(raw, sampleDay, ROLE_LABEL[role], 'plan',
        `Plan saved: ${dto.intervention}, owner ${dto.owner}, follow-up ${dto.followUpDate}${raw.plan.commitment ? `, commitment: ${raw.plan.commitment}` : ''}.${matches ? '' : ' Warning: does not match identified problem.'}`);
      touch(st, raw);
      return { warnings, account: this.view(raw, sampleDay) };
    });
  }

  saveInfoRequest(accountId: string, dto: InfoRequestDto, role: Role) {
    return this.mutate((st) => {
      requireRole(role, 'cs', 'record a "More information needed" request');
      const raw = this.account(st, accountId);
      const sampleDay = st.sampleDay;
      const ev = evaluate(raw.signals);
      const errors: Record<string, string> = {};
      if (!dto.missing || dto.missing.trim().length < 5) errors.missing = 'Describe what information is missing (at least 5 characters).';
      else if (!ev.problems.some((p) => p.type === 'missing-data')) errors.missing = `${raw.name} has no missing data right now, so there is nothing to request.`;
      if (dto.owner !== raw.accountOwner) errors.owner = `The information task belongs to the account owner. ${raw.name}'s owner is ${raw.accountOwner}.`;
      this.checkDue(errors, 'due', dto.due, sampleDay, raw.renewalDate, 'Due date');
      if (Object.keys(errors).length) fail(errors);

      const missing = dto.missing.trim();
      raw.plan = { kind: 'info-request', intervention: INTERVENTIONS['missing-data'], owner: dto.owner, followUpDate: dto.due, commitment: '', missing, matchesProblem: true, savedAt: new Date().toISOString() };
      raw.tasks = [...(raw.tasks ?? []), {
        id: randomUUID(), title: `Get data: ${missing}`, assignee: 'owner', due: dto.due, done: false, source: 'info-request',
        createdAt: new Date().toISOString(), doneAt: null,
      }];
      pushLog(raw, sampleDay, ROLE_LABEL[role], 'plan', `More information needed: "${missing}". Task assigned to ${dto.owner}, due ${dto.due}. No intervention planned.`);
      touch(st, raw);
      return { warnings: [] as string[], account: this.view(raw, sampleDay) };
    });
  }

  setHypothesis(accountId: string, text: string, role: Role) {
    return this.mutate((st) => {
      requireRole(role, 'cs', 'edit the hypothesis');
      const raw = this.account(st, accountId);
      raw.hypothesis = text;
      pushLog(raw, st.sampleDay, ROLE_LABEL[role], 'hypothesis', text.trim() ? 'Hypothesis updated (not confirmed).' : 'Hypothesis cleared.');
      touch(st, raw);
      return { account: this.view(raw, st.sampleDay) };
    });
  }

  // ---------- tasks, meetings, comments ----------

  createTask(accountId: string, dto: CreateTaskDto, role: Role) {
    return this.mutate((st) => {
      const raw = this.account(st, accountId);
      const sampleDay = st.sampleDay;
      const errors: Record<string, string> = {};
      if (!dto.title || dto.title.trim() === '') errors.title = 'Task title is required.';
      this.checkDue(errors, 'due', dto.due, sampleDay, raw.renewalDate, 'Due date');
      if (Object.keys(errors).length) fail(errors);
      const task = { id: randomUUID(), title: dto.title.trim(), assignee: dto.assignee, due: dto.due, done: false, source: 'manual', createdAt: new Date().toISOString(), doneAt: null };
      raw.tasks = [...(raw.tasks ?? []), task];
      pushLog(raw, sampleDay, ROLE_LABEL[role], 'task', `Task created for ${dto.assignee === 'cs' ? 'Customer Success' : raw.accountOwner}: ${task.title} (due ${task.due}).`);
      touch(st, raw);
      return { task, account: this.view(raw, sampleDay) };
    });
  }

  toggleTask(accountId: string, taskId: string, done: boolean, role: Role) {
    return this.mutate((st) => {
      const raw = this.account(st, accountId);
      const task = (raw.tasks ?? []).find((t: any) => t.id === taskId);
      if (!task) throw new NotFoundException({ statusCode: 404, code: 'TASK_NOT_FOUND', message: 'Task not found.' });
      requireRole(role, task.assignee as Role, 'tick this task. It is assigned to the other role, and only the assignee can mark it done or reopen it');
      task.done = done;
      task.doneAt = done ? new Date().toISOString() : null;
      pushLog(raw, st.sampleDay, ROLE_LABEL[role], 'task', `Task ${done ? 'done' : 'reopened'}: ${task.title}.`);
      touch(st, raw);
      return { task, account: this.view(raw, st.sampleDay) };
    });
  }

  createMeeting(accountId: string, dto: MeetingDto, role: Role) {
    return this.mutate((st) => {
      const raw = this.account(st, accountId);
      const sampleDay = st.sampleDay;
      const errors: Record<string, string> = {};
      if (!dto.date || parseDay(dto.date) === null) errors.date = 'Meeting date is required (a real date).';
      else if (dto.date > raw.renewalDate) errors.date = `Meeting date cannot be after the renewal date (${raw.renewalDate}).`;
      if (!dto.notes || dto.notes.trim() === '') errors.notes = 'Describe what was discussed.';
      if (Object.keys(errors).length) fail(errors);

      const agreements = (dto.agreements ?? []).map((a) => a.trim()).filter(Boolean);
      const meeting = { id: randomUUID(), date: dto.date, attendees: (dto.attendees ?? '').trim(), notes: dto.notes.trim(), agreements, createdAt: new Date().toISOString() };
      raw.meetings = [...(raw.meetings ?? []), meeting];
      let created = 0;
      if (dto.createTasks && agreements.length) {
        // Agreements become tasks for the person logging the meeting. The due date is the meeting date, kept inside [sample day, renewal].
        const due = dto.date < sampleDay ? sampleDay : dto.date;
        for (const a of agreements) {
          raw.tasks = [...(raw.tasks ?? []), { id: randomUUID(), title: a, assignee: role, due, done: false, source: 'meeting', createdAt: new Date().toISOString(), doneAt: null }];
          created++;
        }
      }
      pushLog(raw, sampleDay, ROLE_LABEL[role], 'meeting', `Meeting logged (${dto.date})${created ? `: ${created} task${created > 1 ? 's' : ''} created from agreements` : ''}.`);
      touch(st, raw);
      return { meeting, tasksCreated: created, account: this.view(raw, sampleDay) };
    });
  }

  addComment(accountId: string, dto: CommentDto, role: Role) {
    return this.mutate((st) => {
      const raw = this.account(st, accountId);
      if (!dto.text || dto.text.trim() === '') fail({ text: 'Write a comment first.' }, 'Nothing was saved.');
      pushLog(raw, st.sampleDay, ROLE_LABEL[role], 'comment', dto.text.trim());
      touch(st, raw);
      return { account: this.view(raw, st.sampleDay) };
    });
  }

  // ---------- signals ----------

  updateSignals(accountId: string, dto: UpdateSignalsDto, role: Role) {
    return this.mutate((st) => {
      requireRole(role, 'cs', 'update signals or resolve issues');
      const raw = this.account(st, accountId);
      const sampleDay = st.sampleDay;
      const before: Evaluation = evaluate(raw.signals);
      const s = raw.signals as Signals;
      const errors: Record<string, string> = {};
      const causes: string[] = [];

      if (dto.adoptionPrevious !== undefined) s.adoptionPrevious = dto.adoptionPrevious;
      if (dto.adoptionCurrent !== undefined) {
        if (dto.adoptionCurrent === null) {
          const reason = (dto.adoptionUnknownReason ?? '').trim();
          if (!reason) errors.adoptionUnknownReason = 'Say why adoption is unknown (for example: report failed). Unknown is never recorded as 0.';
          else {
            s.adoptionCurrent = null;
            s.adoptionUnknownReason = reason;
            causes.push('adoption became unknown');
          }
        } else {
          s.adoptionCurrent = dto.adoptionCurrent;
          s.adoptionUnknownReason = null;
          causes.push(`adoption was entered (${dto.adoptionCurrent}%)`);
        }
      }
      if (dto.sponsorStatus !== undefined) {
        s.sponsorStatus = dto.sponsorStatus as Signals['sponsorStatus'];
        causes.push(`sponsor status is now ${dto.sponsorStatus}`);
      }
      if (dto.budgetApprovalPending !== undefined) {
        s.budgetApprovalPending = dto.budgetApprovalPending;
        causes.push(dto.budgetApprovalPending ? 'budget approval became pending' : 'budget approval is no longer pending');
      }
      for (const [ids, to] of [[dto.resolveIssueIds, 'resolved'], [dto.reopenIssueIds, 'open']] as const) {
        for (const issueId of ids ?? []) {
          const issue = s.issues.find((i) => i.id === issueId);
          if (!issue) { errors.issues = `Issue "${issueId}" does not exist on ${raw.name}.`; continue; }
          issue.status = to;
          causes.push(to === 'resolved'
            ? (issue.severity === 'critical' ? 'the critical issue was resolved' : `the issue "${issue.title}" was resolved`)
            : `the issue "${issue.title}" was reopened`);
        }
      }
      if (Object.keys(errors).length) fail(errors);
      if (causes.length === 0) fail({ signals: 'No signal change provided.' }, 'Nothing to update.');

      const after = evaluate(s);
      const beforeTypes = new Set(before.problems.map((p) => p.type));
      const afterTypes = new Set(after.problems.map((p) => p.type));
      const causeText = causes.join(' and ');
      const message = before.status !== after.status
        ? `${raw.name}: ${STATUS_LABEL[before.status]} → ${STATUS_LABEL[after.status]} because ${causeText}.`
        : `${raw.name}: status unchanged (${STATUS_LABEL[after.status]}) after ${causeText}.`;

      // A "More information needed" task closes itself once the data is present.
      const autoClosed: string[] = [];
      if (!afterTypes.has('missing-data')) {
        for (const t of raw.tasks ?? []) {
          if (t.source === 'info-request' && !t.done) { t.done = true; t.doneAt = new Date().toISOString(); autoClosed.push(t.id); }
        }
      }
      pushLog(raw, sampleDay, ROLE_LABEL[role], 'status',
        `${before.status !== after.status ? 'Status changed: ' : ''}${message.replace(`${raw.name}: `, '')}${autoClosed.length ? ' The "More information needed" task was closed automatically.' : ''}`);
      this.items.ensureSuggestions(st, raw, after);
      touch(st, raw);
      return {
        notice: {
          message, from: before.status, to: after.status, changed: before.status !== after.status,
          cleared: [...beforeTypes].filter((t) => !afterTypes.has(t)), raised: [...afterTypes].filter((t) => !beforeTypes.has(t)),
          autoClosedTaskIds: autoClosed,
        },
        account: this.view(raw, sampleDay),
      };
    });
  }
}
