import { ConflictException, Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { fail, forbidRole, pushLog, Role, ROLE_LABEL } from './common';
import { CS_CAP, daysBetween, Evaluation, planWeekForDays, WEEKS } from './rules';
import { accountOf, State } from './state';

type Raw = any;
const ACTIVE = ['suggested', 'approved'];
const DATA_WHATS = ['Get usage data', 'Get sponsor sentiment'];
const EASY_WHATS = ['Training session', 'Follow the open issue'];

function hardWhat(ev: Evaluation): string {
  const w: Record<string, string> = { commercial: 'Budget commitment', sponsor: 'Find new sponsor', technical: 'Agree fix date' };
  return ev.problems.filter((p) => p.difficulty === 'hard').map((p) => w[p.type]).filter(Boolean).join(' + ') || 'Visit';
}
function easyWhat(ev: Evaluation): string {
  const p = ev.problems.find((x) => x.difficulty === 'easy');
  return p?.type === 'adoption' ? 'Training session' : 'Follow the open issue';
}

/**
 * The weekly plan: cards in two lanes (Customer Success, Account owner) by week.
 * Every method works on the in-memory State of the request and queues its writes in st.itemOps.
 * An existing card is only ever patched in place: its id never changes.
 */
@Injectable()
export class ItemsService {
  private order = 0;

  private csCount(st: State, week: number): number {
    return st.items.filter((i) => i.lane === 'cs' && i.week === week).length;
  }

  private create(st: State, fields: Raw) {
    const doc = { _id: randomUUID(), parentId: null, order: Date.now() * 1000 + (this.order++ % 1000), ...fields };
    st.items.push(doc);
    st.itemOps.push({ insertOne: { document: doc } });
    return doc;
  }

  private patch(st: State, item: Raw, set: Raw) {
    Object.assign(item, set);
    st.itemOps.push({ updateOne: { filter: { _id: item._id }, update: { $set: set } } });
  }

  private remove(st: State, item: Raw) {
    st.items.splice(st.items.indexOf(item), 1);
    st.itemOps.push({ deleteOne: { filter: { _id: item._id } } });
  }

  private weekLabel(w: number) { return WEEKS[w].toLowerCase(); }

  /**
   * Creates (never approves) the suggestions an account needs and drops suggestions that no longer apply.
   * Mutates raw.log; the caller marks the account dirty. Nothing is approved automatically.
   */
  ensureSuggestions(st: State, raw: Raw, evaluation: Evaluation) {
    const sampleDay = st.sampleDay;
    const days = daysBetween(sampleDay, raw.renewalDate);
    const renewalWeek = planWeekForDays(days);
    const mine = st.items.filter((i) => i.accountId === raw._id && !i.parentId);
    const status = evaluation.status;
    const hasMissing = evaluation.problems.some((p) => p.type === 'missing-data');
    const isData = (i: any) => DATA_WHATS.includes(i.what);
    const isEasy = (i: any) => EASY_WHATS.includes(i.what);

    // Drop stale suggestions (never approved work). Handed-over visits (owner lane, hard what) are kept on purpose.
    const staleOf = (i: any) =>
      i.status === 'suggested' && (
        status === 'healthy' ||
        (i.lane === 'cs' && status !== 'hard') ||
        (i.lane === 'owner' && isEasy(i) && status !== 'easy') ||
        (i.lane === 'owner' && isData(i) && !hasMissing));
    for (const i of mine.filter(staleOf)) {
      this.remove(st, i);
      pushLog(raw, sampleDay, 'System', 'plan', `Suggestion removed (${i.what}, ${this.weekLabel(i.week)}): it no longer applies.`);
    }
    const left = mine.filter((i) => !staleOf(i));

    // A finished visit counts as an existing visit: no second suggestion appears after "done".
    const csExisting = left.filter((i) => i.lane === 'cs');
    const ownerWork = left.filter((i) => i.lane === 'owner' && !isData(i));
    const dataItems = left.filter((i) => i.lane === 'owner' && isData(i));

    // A visit the manager handed to the owner (Owner only) also covers the hard problem.
    const handedOver = left.some((i) => i.lane === 'owner' && !isData(i) && !isEasy(i));

    if (status === 'hard' && csExisting.length === 0 && !handedOver) {
      let week = -1;
      for (let w = renewalWeek; w >= 0; w--) {
        if (this.csCount(st, w) < CS_CAP) { week = w; break; }
      }
      if (week < 0) {
        pushLog(raw, sampleDay, 'System', 'plan', 'No Customer Success week with a free slot before renewal: nothing suggested. Free a slot first.');
      } else {
        this.create(st, { accountId: raw._id, lane: 'cs', week, status: 'suggested', what: hardWhat(evaluation) });
        pushLog(raw, sampleDay, 'System', 'plan', `Visit suggested for ${this.weekLabel(week)}.`);
      }
    } else if (status === 'easy' && ownerWork.length === 0 && csExisting.length === 0) {
      const week = Math.min(renewalWeek, 3);
      this.create(st, { accountId: raw._id, lane: 'owner', week, status: 'suggested', what: easyWhat(evaluation) });
      pushLog(raw, sampleDay, 'System', 'plan', `Owner task suggested for ${this.weekLabel(week)}.`);
    }

    // Missing data always needs its owner task, whatever the overall status (a hard account can also lack data).
    if (hasMissing && dataItems.length === 0) {
      const adoptionUnknown = evaluation.problems.some((p) => p.reasons.some((r) => r.ruleId === 'R-MISSING-ADOPT'));
      this.create(st, { accountId: raw._id, lane: 'owner', week: 0, status: 'suggested', what: adoptionUnknown ? 'Get usage data' : 'Get sponsor sentiment' });
      pushLog(raw, sampleDay, 'System', 'plan', 'Owner task suggested for this week: get the missing data.');
    }
  }

  // ---------- actions. Each returns the log text; the caller writes it to the account's log. ----------

  private find(st: State, id: string) {
    const item = st.items.find((i) => i._id === id);
    if (!item) throw new NotFoundException({ statusCode: 404, code: 'ITEM_NOT_FOUND', message: 'Plan item not found.' });
    return item;
  }

  approve(st: State, id: string, role: Role) {
    const item = this.find(st, id);
    const need: Role = item.lane === 'cs' ? 'cs' : 'owner';
    if (role !== need) forbidRole(need, item.lane === 'cs' ? 'approve a Customer Success visit' : 'approve an account-owner task');
    if (item.status !== 'suggested') throw new ConflictException({ statusCode: 409, code: 'NOT_SUGGESTED', message: 'Only a suggestion can be approved.' });
    this.patch(st, item, { status: 'approved' });
    let text = `Task approved for ${this.weekLabel(item.week)}.`;
    if (item.lane === 'cs') {
      this.create(st, { accountId: item.accountId, lane: 'owner', week: item.week, status: 'joining', what: 'Joins the visit', parentId: id });
      text = `Visit approved for ${this.weekLabel(item.week)}. The account owner joins unless they decline.`;
    }
    return { accountId: item.accountId, text, kind: 'plan', message: text };
  }

  ownerOnly(st: State, id: string, role: Role) {
    if (role !== 'cs') forbidRole('cs', 'hand a visit to the account owner');
    const item = this.find(st, id);
    if (item.lane !== 'cs' || item.status !== 'suggested') {
      throw new ConflictException({ statusCode: 409, code: 'NOT_A_CS_SUGGESTION', message: 'Only a Customer Success suggestion can be handed to the account owner.' });
    }
    this.patch(st, item, { lane: 'owner' });
    const text = `Handed to the account owner only (${this.weekLabel(item.week)}). The Customer Success slot is free.`;
    return { accountId: item.accountId, text, kind: 'plan', message: text };
  }

  needsCs(st: State, id: string, role: Role) {
    if (role !== 'owner') forbidRole('owner', 'ask for Customer Success');
    const item = this.find(st, id);
    if (item.lane !== 'owner' || item.parentId || !ACTIVE.includes(item.status)) {
      throw new ConflictException({ statusCode: 409, code: 'CANNOT_ESCALATE', message: 'Only your own suggested or approved task can be escalated.' });
    }
    if (this.csCount(st, item.week) >= CS_CAP) {
      throw new ConflictException({
        statusCode: 409, code: 'CS_CAP',
        message: `${WEEKS[item.week]} already has ${CS_CAP} in-person visits. Customer Success has to free one or move this to another week first.`,
      });
    }
    this.patch(st, item, { lane: 'cs', status: 'suggested' });
    const text = `Account owner asked for Customer Success (${this.weekLabel(item.week)}). It is now a suggestion awaiting approval.`;
    return { accountId: item.accountId, text, kind: 'plan', message: text };
  }

  respond(st: State, id: string, role: Role, accept: boolean) {
    if (role !== 'owner') forbidRole('owner', accept ? 'accept a visit' : 'decline a visit');
    const item = this.find(st, id);
    if (item.status !== 'joining') throw new ConflictException({ statusCode: 409, code: 'NOT_JOINING', message: 'Nothing to answer: this is not a pending invitation.' });
    this.patch(st, item, { status: accept ? 'accepted' : 'declined' });
    const text = accept ? 'Account owner accepted to join the visit.' : 'Account owner declined to join the visit. Customer Success goes alone.';
    return { accountId: item.accountId, text, kind: 'plan', message: text };
  }

  done(st: State, id: string, role: Role) {
    const item = this.find(st, id);
    const need: Role = item.lane === 'cs' ? 'cs' : 'owner';
    if (role !== need) forbidRole(need, 'mark this item done');
    if (!['approved', 'accepted'].includes(item.status)) {
      throw new ConflictException({ statusCode: 409, code: 'NOT_APPROVED', message: 'Approve it first: only approved work can be marked done.' });
    }
    this.patch(st, item, { status: 'done' });
    const text = `${ROLE_LABEL[need]}: marked done (${item.what}).`;
    return { accountId: item.accountId, text, kind: 'plan', message: text };
  }

  move(st: State, id: string, week: number, role: Role) {
    if (role !== 'cs') forbidRole('cs', 'move items between weeks');
    const item = this.find(st, id);
    if (item.parentId) throw new ConflictException({ statusCode: 409, code: 'COMPANION', message: 'This item moves together with the visit it joins. Move the visit instead.' });
    if (['done', 'declined'].includes(item.status)) throw new ConflictException({ statusCode: 409, code: 'CLOSED', message: 'Finished or declined items cannot be moved.' });
    if (week === item.week) fail({ week: 'It is already in that week.' }, 'Nothing to move.');
    const account = accountOf(st, item.accountId);
    const renewalWeek = planWeekForDays(daysBetween(st.sampleDay, account.renewalDate));
    if (week > renewalWeek) {
      throw new BadRequestException({
        statusCode: 400, code: 'AFTER_RENEWAL',
        message: `${account.name} renews ${renewalWeek === 0 ? 'this week' : `in ${WEEKS[renewalWeek].toLowerCase()} at the latest`}, before ${WEEKS[week].toLowerCase()}. Pick an earlier week.`,
        errors: { week: 'After the renewal week.' },
      });
    }
    if (item.lane === 'cs' && this.csCount(st, week) >= CS_CAP) {
      const names = st.items.filter((t) => t.lane === 'cs' && t.week === week).map((t) => accountOf(st, t.accountId)?.name);
      throw new ConflictException({
        statusCode: 409, code: 'CS_CAP',
        message: `${WEEKS[week]} already has ${CS_CAP} in-person visits (${names.join(' and ')}). Free one first or choose another week.`,
      });
    }
    const from = item.week;
    for (const x of st.items) if (x._id === id || x.parentId === id) x.week = week;
    st.itemOps.push({ updateMany: { filter: { $or: [{ _id: id }, { parentId: id }] }, update: { $set: { week } } } });
    const text = `Moved from ${this.weekLabel(from)} to ${this.weekLabel(week)} (${item.what}).`;
    return { accountId: item.accountId, text, kind: 'plan', message: text };
  }
}
