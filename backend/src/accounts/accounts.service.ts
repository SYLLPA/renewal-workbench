import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { CreateInfoRequestDto, CreatePlanDto, UpdatePlanDto, UpdateSignalsDto } from './dto';
import {
  BucketId, BUCKETS, bucketForDays, bucketLabel, daysBetween, evaluate, Evaluation, INTERVENTIONS,
  parseDay, ProblemType, routingForProblem, Signals, SLOTS_PER_COLUMN, slotsFor,
} from './rules';
import { MANAGER, OWNERS, renewalDateFor, SAMPLE_DAY, SEED_ACCOUNTS } from './seed';

const STATUS_LABEL = { hard: 'Hard', 'needs-info': 'Needs info', easy: 'Easy', healthy: 'Healthy' } as const;
const OPEN_PLAN = (p: any) => p.status === 'planned' || p.status === 'in-progress';
const OCCUPIES_SLOT = (p: any) => p.kind === 'intervention' && p.deliveryMode === 'in-person' && p.status !== 'cancelled';

function fail(errors: Record<string, string>, message = 'Please fix the highlighted fields. Nothing was saved.'): never {
  throw new BadRequestException({ statusCode: 400, message, errors });
}

@Injectable()
export class AccountsService implements OnModuleInit {
  /** Single-instance mutex: serialises writes so the slot limit cannot be raced. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    @InjectModel('Account') private readonly accounts: Model<any>,
    @InjectModel('Meta') private readonly meta: Model<any>,
  ) {}

  async onModuleInit() {
    if ((await this.accounts.countDocuments()) === 0) await this.seed();
  }

  private serialize<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async seed() {
    await this.accounts.deleteMany({});
    await this.meta.deleteMany({});
    await this.meta.create({ _id: 'meta', sampleDay: SAMPLE_DAY });
    await this.accounts.insertMany(
      SEED_ACCOUNTS.map((s) => ({
        _id: s.id,
        name: s.name,
        acvUsd: s.acvUsd,
        renewalDate: renewalDateFor(s),
        accountOwner: s.accountOwner,
        signals: structuredClone(s.signals),
        hypothesis: '',
        plans: [],
        log: [{ at: new Date().toISOString(), actor: 'system', text: `Seeded demo data (sample day ${SAMPLE_DAY}).` }],
      })),
    );
  }

  reset() {
    return this.serialize(async () => {
      await this.seed();
      return this.portfolio();
    });
  }

  private async sampleDay(): Promise<string> {
    const m = await this.meta.findById('meta').lean<any>();
    return m?.sampleDay ?? SAMPLE_DAY;
  }

  // ---------- read models ----------

  private view(raw: any, sampleDay: string) {
    const days = daysBetween(sampleDay, raw.renewalDate);
    const bucket = bucketForDays(days);
    const evaluation = evaluate(raw.signals as Signals);
    return {
      id: raw._id as string,
      name: raw.name as string,
      acvUsd: raw.acvUsd as number,
      renewalDate: raw.renewalDate as string,
      daysToRenewal: days,
      bucket,
      bucketLabel: bucketLabel(bucket),
      accountOwner: raw.accountOwner as string,
      signals: raw.signals,
      evaluation: {
        ...evaluation,
        problems: evaluation.problems.map((p) => ({
          ...p,
          recommendedIntervention: INTERVENTIONS[p.type],
          routing: routingForProblem(p.difficulty),
        })),
      },
      hypothesis: raw.hypothesis ?? '',
      plans: raw.plans ?? [],
      log: [...(raw.log ?? [])].reverse(),
    };
  }

  private async all() {
    const sampleDay = await this.sampleDay();
    const raws = await this.accounts.find().lean<any[]>();
    return { sampleDay, raws, views: raws.map((r) => this.view(r, sampleDay)) };
  }

  async listAccounts() {
    return (await this.all()).views;
  }

  async getAccount(id: string) {
    const sampleDay = await this.sampleDay();
    const raw = await this.accounts.findById(id).lean<any>();
    if (!raw) throw new NotFoundException(`Account "${id}" not found.`);
    return this.view(raw, sampleDay);
  }

  private slotBoard(raws: any[], sampleDay: string) {
    const used = new Map<BucketId, { accountId: string; accountName: string; planId: string; followUpDate: string; intervention: string }[]>();
    for (const r of raws) {
      for (const p of r.plans ?? []) {
        if (!OCCUPIES_SLOT(p)) continue;
        const b = bucketForDays(daysBetween(sampleDay, p.followUpDate));
        const list = used.get(b) ?? [];
        list.push({ accountId: r._id, accountName: r.name, planId: p.id, followUpDate: p.followUpDate, intervention: p.intervention });
        used.set(b, list);
      }
    }
    return { used };
  }

  async portfolio() {
    const { sampleDay, raws, views } = await this.all();
    const { used } = this.slotBoard(raws, sampleDay);
    return {
      sampleDay,
      slotsPerColumn: SLOTS_PER_COLUMN,
      columns: BUCKETS.map((b) => {
        const taken = used.get(b.id) ?? [];
        return {
          id: b.id,
          label: b.label,
          capacity: b.slots,
          used: taken.length,
          slots: Array.from({ length: b.slots }, (_v, i) => taken[i] ?? null),
          overCapacity: taken.length > b.slots,
          accountIds: views.filter((v) => v.bucket === b.id).map((v) => v.id),
        };
      }),
      accounts: views,
    };
  }

  meta_() {
    return this.sampleDay().then((sampleDay) => ({
      sampleDay,
      owners: OWNERS,
      manager: MANAGER,
      interventions: INTERVENTIONS,
      slotsPerColumn: SLOTS_PER_COLUMN,
      buckets: BUCKETS.map((b) => ({ id: b.id, label: b.label, slots: b.slots })),
    }));
  }

  // ---------- helpers ----------

  private async load(id: string) {
    const raw = await this.accounts.findById(id).lean<any>();
    if (!raw) throw new NotFoundException(`Account "${id}" not found.`);
    return raw;
  }

  private log(raw: any, actor: string, text: string) {
    raw.log = [...(raw.log ?? []), { at: new Date().toISOString(), actor, text }];
  }

  private async save(raw: any) {
    await this.accounts.replaceOne({ _id: raw._id }, raw);
  }

  /** Follow-up date rules: required, a real date, not before the sample day, not after renewal. */
  private checkFollowUp(errors: Record<string, string>, value: string, sampleDay: string, renewalDate: string, label: string) {
    const t = parseDay(value ?? '');
    if (!value || value.trim() === '') {
      errors.followUpDate = `${label} is required.`;
    } else if (t === null) {
      errors.followUpDate = `${label} must be a real date in YYYY-MM-DD format.`;
    } else if (value < sampleDay) {
      errors.followUpDate = `${label} cannot be in the past. Data is as of ${sampleDay}, so use ${sampleDay} or later.`;
    } else if (value > renewalDate) {
      errors.followUpDate = `${label} cannot be after the renewal date (${renewalDate}). A follow-up after renewal cannot influence it.`;
    }
  }

  // ---------- plans ----------

  createPlan(accountId: string, dto: CreatePlanDto) {
    return this.serialize(async () => {
      const raw = await this.load(accountId);
      const sampleDay = await this.sampleDay();
      const evaluation = evaluate(raw.signals);
      const errors: Record<string, string> = {};
      const warnings: string[] = [];

      const problem = evaluation.problems.find((p) => p.type === dto.problemType);
      if (dto.problemType === 'missing-data') {
        errors.problemType = 'Missing data is not an intervention. Use "More information needed" so the account owner gets a task to obtain it.';
      } else if (!problem) {
        errors.problemType = `${raw.name} has no active ${dto.problemType} problem to plan for.`;
      }
      this.checkFollowUp(errors, dto.followUpDate, sampleDay, raw.renewalDate, 'Follow-up date');
      if (problem?.difficulty === 'easy' && dto.deliveryMode === 'in-person') {
        errors.deliveryMode = 'Easy problems are executed by the account owner; the manager only tracks them. Choose owner follow-through.';
      }
      if (Object.keys(errors).length) fail(errors);

      const matches = INTERVENTIONS[dto.problemType as ProblemType] === dto.intervention;
      if (!matches) {
        warnings.push(`Intervention "${dto.intervention}" does not match identified problem (${dto.problemType}). Suggested: "${INTERVENTIONS[dto.problemType as ProblemType]}".`);
      }
      if (problem!.difficulty === 'hard' && dto.deliveryMode === 'owner') {
        warnings.push('This is a hard problem: it is normally handled by the manager in person. Saved as owner follow-through.');
      }

      if (dto.deliveryMode === 'in-person') {
        const existing = (raw.plans ?? []).find((p: any) => OCCUPIES_SLOT(p));
        if (existing) {
          throw new ConflictException({
            statusCode: 409, code: 'ACCOUNT_ALREADY_HAS_SLOT',
            message: `${raw.name} already has an in-person plan (${existing.intervention}, ${existing.followUpDate}). One in-person slot per account: cancel it first.`,
          });
        }
        const bucket = bucketForDays(daysBetween(sampleDay, dto.followUpDate));
        if (slotsFor(bucket) === 0) {
          throw new ConflictException({
            statusCode: 409, code: 'NO_SLOTS_IN_WINDOW',
            message: `In-person slots are planned only up to 35 days out. ${dto.followUpDate} falls in "${bucketLabel(bucket)}". Pick an earlier date or choose owner follow-through.`,
          });
        }
        const { raws } = await this.all();
        const taken = (this.slotBoard(raws, sampleDay).used.get(bucket) ?? []);
        if (taken.length >= slotsFor(bucket)) {
          throw new ConflictException({
            statusCode: 409, code: 'SLOT_LIMIT',
            message: `No in-person slots left in "${bucketLabel(bucket)}": both are used by ${taken.map((t) => `${t.accountName} (${t.followUpDate})`).join(' and ')}. Cancel one of those plans, move the date to another week, or choose owner follow-through.`,
            column: bucket,
          });
        }
      }

      const plan = {
        id: randomUUID(), kind: 'intervention', problemType: dto.problemType, intervention: dto.intervention,
        deliveryMode: dto.deliveryMode, owner: dto.owner, followUpDate: dto.followUpDate, status: dto.status,
        missing: null, matchesProblem: matches, outcomeNote: null, createdAt: new Date().toISOString(), completedAt: null,
      };
      raw.plans = [...(raw.plans ?? []), plan];
      this.log(raw, MANAGER, `Saved plan "${plan.intervention}" (${plan.deliveryMode === 'in-person' ? 'in-person slot' : 'owner follow-through'}), owner ${plan.owner}, follow-up ${plan.followUpDate}.`);
      await this.save(raw);
      return { plan, warnings, account: await this.getAccount(accountId) };
    });
  }

  createInfoRequest(accountId: string, dto: CreateInfoRequestDto) {
    return this.serialize(async () => {
      const raw = await this.load(accountId);
      const sampleDay = await this.sampleDay();
      const evaluation = evaluate(raw.signals);
      const errors: Record<string, string> = {};
      if (!dto.missing || dto.missing.trim().length < 5) errors.missing = 'Describe what information is missing (at least 5 characters).';
      if (!evaluation.problems.some((p) => p.type === 'missing-data')) {
        errors.missing = `${raw.name} has no missing data right now, so there is nothing to request.`;
      }
      if (dto.owner !== raw.accountOwner) {
        errors.owner = `More-information tasks belong to the account owner. ${raw.name}'s owner is ${raw.accountOwner}.`;
      }
      this.checkFollowUp(errors, dto.followUpDate, sampleDay, raw.renewalDate, 'Due date');
      if ((raw.plans ?? []).some((p: any) => p.kind === 'info-request' && OPEN_PLAN(p))) {
        errors.missing = errors.missing ?? `${raw.name} already has an open information request.`;
      }
      if (Object.keys(errors).length) fail(errors);

      const plan = {
        id: randomUUID(), kind: 'info-request', problemType: 'missing-data', intervention: INTERVENTIONS['missing-data'],
        deliveryMode: 'owner', owner: dto.owner, followUpDate: dto.followUpDate, status: 'planned',
        missing: dto.missing.trim(), matchesProblem: true, outcomeNote: null, createdAt: new Date().toISOString(), completedAt: null,
      };
      raw.plans = [...(raw.plans ?? []), plan];
      this.log(raw, MANAGER, `More information needed: "${plan.missing}". Task assigned to ${plan.owner}, due ${plan.followUpDate}. No intervention planned.`);
      await this.save(raw);
      return { plan, warnings: [] as string[], account: await this.getAccount(accountId) };
    });
  }

  updatePlan(accountId: string, planId: string, dto: UpdatePlanDto) {
    return this.serialize(async () => {
      const raw = await this.load(accountId);
      const plan = (raw.plans ?? []).find((p: any) => p.id === planId);
      if (!plan) throw new NotFoundException('Plan not found.');
      const errors: Record<string, string> = {};
      if (!OPEN_PLAN(plan)) errors.status = `This plan is already ${plan.status}.`;
      if (dto.status === undefined && dto.outcomeNote === undefined) errors.status = 'Nothing to update.';
      if (dto.status === 'cancelled' && dto.actor === 'owner') errors.status = 'Only the manager can cancel a plan.';
      if (dto.status === 'done' && (!dto.outcomeNote || dto.outcomeNote.trim() === '')) {
        errors.outcomeNote = 'Add an outcome note before marking the plan done.';
      }
      if (Object.keys(errors).length) fail(errors);

      const who = dto.actor === 'owner' ? `${plan.owner} (simulated owner)` : MANAGER;
      if (dto.status) plan.status = dto.status;
      if (dto.outcomeNote !== undefined) plan.outcomeNote = dto.outcomeNote.trim();
      if (dto.status === 'done') plan.completedAt = new Date().toISOString();
      this.log(raw, who, `Plan "${plan.intervention}" -> ${plan.status}${dto.status === 'done' ? `. Outcome: ${plan.outcomeNote}` : ''}.`);
      await this.save(raw);
      return { plan, account: await this.getAccount(accountId) };
    });
  }

  setHypothesis(accountId: string, text: string) {
    return this.serialize(async () => {
      const raw = await this.load(accountId);
      raw.hypothesis = text;
      this.log(raw, MANAGER, text.trim() ? 'Updated hypothesis (not confirmed).' : 'Cleared hypothesis.');
      await this.save(raw);
      return this.getAccount(accountId);
    });
  }

  // ---------- signals ----------

  updateSignals(accountId: string, dto: UpdateSignalsDto) {
    return this.serialize(async () => {
      const raw = await this.load(accountId);
      const before: Evaluation = evaluate(raw.signals);
      const s = raw.signals as Signals;
      const errors: Record<string, string> = {};
      const causes: string[] = [];

      if (dto.adoptionPrevious !== undefined) s.adoptionPrevious = dto.adoptionPrevious;
      if (dto.adoptionCurrent !== undefined) {
        if (dto.adoptionCurrent === null) {
          const reason = (dto.adoptionUnknownReason ?? '').trim();
          if (!reason) errors.adoptionUnknownReason = 'Say why adoption is unknown (for example: reporting failed). Unknown is never recorded as 0.';
          s.adoptionCurrent = null;
          s.adoptionUnknownReason = reason || null;
          if (!errors.adoptionUnknownReason) causes.push('adoption became unknown');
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
          if (!issue) {
            errors.issues = `Issue "${issueId}" does not exist on ${raw.name}.`;
            continue;
          }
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
      const cleared = [...beforeTypes].filter((t) => !afterTypes.has(t));
      const raised = [...afterTypes].filter((t) => !beforeTypes.has(t));
      const causeText = causes.join(' and ');
      const message = before.status !== after.status
        ? `${raw.name}: ${STATUS_LABEL[before.status]} → ${STATUS_LABEL[after.status]} because ${causeText}.`
        : `${raw.name}: status unchanged (${STATUS_LABEL[after.status]}) after ${causeText}.`;

      // A fulfilled info request closes itself once the missing data is present.
      const autoClosed: string[] = [];
      if (!afterTypes.has('missing-data')) {
        for (const p of raw.plans ?? []) {
          if (p.kind === 'info-request' && OPEN_PLAN(p)) {
            p.status = 'done';
            p.outcomeNote = 'Auto-closed: the missing data is now present.';
            p.completedAt = new Date().toISOString();
            autoClosed.push(p.id);
          }
        }
      }
      // Open intervention plans whose problem no longer exists are flagged for review, not silently closed.
      const plansToReview = (raw.plans ?? [])
        .filter((p: any) => p.kind === 'intervention' && OPEN_PLAN(p) && !afterTypes.has(p.problemType))
        .map((p: any) => p.id);

      this.log(raw, MANAGER, `${message}${autoClosed.length ? ' Information request closed automatically.' : ''}${plansToReview.length ? ' Review open plans whose problem is gone.' : ''}`);
      await this.save(raw);
      return {
        notice: { message, from: before.status, to: after.status, changed: before.status !== after.status, cleared, raised, autoClosedPlanIds: autoClosed, plansToReview },
        account: await this.getAccount(accountId),
      };
    });
  }
}

