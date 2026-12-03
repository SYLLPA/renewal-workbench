'use client';

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, errMessage, fmtDay, fmtDayLong, moneyFull } from '@/lib/api';
import type { Account, ApiError, PlanItem, Portfolio, Problem, Role } from '@/lib/types';
import { Action, ITEM_CLASS, ITEM_LABEL, itemButtons, ownerAnswer } from '@/lib/plan';
import { STATUS_TAG } from './Board';
import { Field } from './Field';

type Tab = 'overview' | 'tasks' | 'meetings' | 'activity';
const WEEK_NAMES = ['This week', 'Next week', 'In 2 weeks', 'In 3 weeks'];
const weekName = (w: number) => WEEK_NAMES[w] ?? `Week ${w}`;
type Tone = 'bad' | 'ok' | 'neu';
const SPONSOR: Record<string, string> = { positive: 'Positive', neutral: 'Neutral', unreachable: 'Unreachable', unknown: 'Unknown' };

interface Props {
  account: Account;
  portfolio: Portfolio;
  role: Role;
  onClose: () => void;
  /** Every write answers with the whole new portfolio; the app swaps it in, nothing is refetched. */
  onChanged: (message: string, portfolio: Portfolio) => void;
  onItemAction: (item: PlanItem, action: Action) => void;
  /** A write found the account or the plan changed under it (404/409): the app refreshes the board from the server. */
  onStale: () => void;
}

const StaleContext = createContext<() => void>(() => undefined);

/** Runs a write, turns an API error into field errors, hands the returned portfolio to the app on success. */
function useSubmit(role: Role, onChanged: Props['onChanged']) {
  const onStale = useContext(StaleContext);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState('');
  async function submit<T>(path: string, method: string, body: unknown, okMessage: (r: T) => string): Promise<T | null> {
    setErrors({});
    setGeneral('');
    try {
      const res = await api<T & { portfolio: Portfolio }>(path, { method, role, body });
      onChanged(okMessage(res), res.portfolio);
      return res;
    } catch (e) {
      const err = e as ApiError;
      setErrors(err.errors ?? {});
      setGeneral(errMessage(e));
      if (err.status === 404 || err.status === 409) onStale();
      return null;
    }
  }
  return { errors, general, submit, clear: () => { setErrors({}); setGeneral(''); } };
}

export default function AccountModal({ account, portfolio, role, onClose, onChanged, onItemAction, onStale }: Props) {
  // The owner's work is the weekly-plan items and tasks: start there. Customer Success starts at the evidence.
  const [tab, setTab] = useState<Tab>(role === 'owner' ? 'tasks' : 'overview');
  const dlg = useRef<HTMLDivElement>(null);
  const tag = STATUS_TAG[account.evaluation.status];

  // Focus trap, Esc, scroll lock, focus restore.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const root = dlg.current!;
    document.body.style.overflow = 'hidden';
    root.querySelector<HTMLElement>('[data-close]')?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const f = Array.from(root.querySelectorAll<HTMLElement>('button,[href],input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus(); };
  }, [onClose]);

  const myItems = planItemsFor(portfolio, account, role);
  const openCount = myItems.filter((i) => i.status !== 'done' && i.status !== 'declined').length + account.tasks.filter((t) => !t.done).length;
  const tabs: [Tab, string][] = [['overview', 'Overview'], ['tasks', `Tasks (${openCount})`], ['meetings', 'Meetings'], ['activity', 'Activity']];

  return (
    <StaleContext.Provider value={onStale}>
    <div className="ov" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="md" role="dialog" aria-modal="true" aria-labelledby="mtitle" ref={dlg}>
        <div className="mh">
          <div>
            <h2 id="mtitle">{account.name}</h2>
            <div className="mono">{moneyFull(account.acvUsd)} / yr · renews {fmtDayLong(account.renewalDate)} ({account.daysToRenewal}d) · Owner: {account.accountOwner}</div>
          </div>
          <span className={`who ${tag.cls}`} style={{ marginTop: 6 }}>{tag.text}</span>
          <button className="x" data-close aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="tabsb" role="tablist" aria-label="Account sections">
          {tabs.map(([id, label]) => (
            <button
              key={id} role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(e) => {
                const i = tabs.findIndex(([t]) => t === id);
                const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
                if (n === null) return;
                const next = tabs[(n + tabs.length) % tabs.length][0];
                setTab(next);
                requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus());
              }}
            >{label}</button>
          ))}
        </div>
        <div className="mscroll" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === 'overview' && <Overview account={account} portfolio={portfolio} role={role} onChanged={onChanged} />}
          {tab === 'tasks' && <Tasks account={account} role={role} onChanged={onChanged} sampleDay={portfolio.sampleDay} planItems={myItems} allItems={portfolio.items} onItemAction={onItemAction} />}
          {tab === 'meetings' && <Meetings account={account} role={role} onChanged={onChanged} />}
          {tab === 'activity' && <Activity account={account} role={role} onChanged={onChanged} />}
        </div>
      </div>
    </div>
    </StaleContext.Provider>
  );
}

// ---------------------------------------------------------------- Overview

function Overview({ account, portfolio, role, onChanged }: Omit<Props, 'onClose' | 'onItemAction' | 'onStale'>) {
  const isCs = role === 'cs';
  const s = account.signals;
  const status = account.evaluation.status;
  const statusName = STATUS_TAG[status].text;
  const [notice, setNotice] = useState('');
  const sig = useSubmit(role, onChanged);
  const [sigOpen, setSigOpen] = useState(false);
  const [adopt, setAdopt] = useState('');
  const [adoptUnknown, setAdoptUnknown] = useState(false);
  const [adoptReason, setAdoptReason] = useState('');
  const [sponsor, setSponsor] = useState(s.sponsorStatus);
  const [budget, setBudget] = useState(s.budgetApprovalPending);

  async function updateSignals(body: object) {
    setNotice('');
    const res = await sig.submit<{ notice: { message: string } }>(`/accounts/${account.id}/signals`, 'PATCH', body, (r) => r.notice.message);
    if (res) setNotice(res.notice.message);
    return res;
  }

  async function sendSignal(e: React.FormEvent) {
    e.preventDefault();
    const body: Record<string, unknown> = {};
    if (adoptUnknown) { body.adoptionCurrent = null; body.adoptionUnknownReason = adoptReason; }
    else if (adopt.trim() !== '') body.adoptionCurrent = Number(adopt);
    if (sponsor !== s.sponsorStatus) body.sponsorStatus = sponsor;
    if (budget !== s.budgetApprovalPending) body.budgetApprovalPending = budget;
    if (Object.keys(body).length === 0) { setNotice(''); sig.clear(); return; }
    const res = await updateSignals(body);
    if (res) { setSigOpen(false); setAdopt(''); setAdoptUnknown(false); }
  }

  // hypothesis
  const hyp = useSubmit(role, onChanged);
  const [hypText, setHypText] = useState(account.hypothesis);
  const [hypOk, setHypOk] = useState('');
  const hypRef = useRef<HTMLTextAreaElement>(null);
  // Starts about two lines tall and grows with the text (the user can still drag it taller).
  useLayoutEffect(() => {
    const el = hypRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [hypText]);

  // plan
  const planSub = useSubmit(role, onChanged);
  const suggested = account.evaluation.problems.find((p) => p.actor === 'cs') ?? account.evaluation.problems[0];
  const [intervention, setIntervention] = useState(account.plan?.kind === 'intervention' ? account.plan.intervention : suggested?.recommendedIntervention ?? '');
  const [planOwner, setPlanOwner] = useState(account.plan?.owner ?? account.accountOwner);
  const [followUp, setFollowUp] = useState(account.plan?.followUpDate ?? '');
  const [commitment, setCommitment] = useState(account.plan?.commitment ?? '');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [planOk, setPlanOk] = useState('');
  const hasMissing = account.evaluation.problems.some((p) => p.type === 'missing-data');
  const [infoMode, setInfoMode] = useState(false);
  const [missing, setMissing] = useState('');
  const [infoDue, setInfoDue] = useState('');

  const recommendedAll = Object.values(portfolio.interventions);
  const matches = account.evaluation.problems.some((p) => p.recommendedIntervention === intervention);
  const minDay = portfolio.sampleDay;
  const issues = s.issues;

  async function savePlan(e: React.FormEvent) {
    e.preventDefault();
    setPlanOk(''); setWarnings([]);
    const res = await planSub.submit<{ warnings: string[] }>(`/accounts/${account.id}/plan`, 'POST', { intervention, owner: planOwner, followUpDate: followUp, commitment }, () => 'Plan saved.');
    if (res) { setWarnings(res.warnings); setPlanOk('Plan saved. It stays after reload.'); }
  }
  async function saveInfo(e: React.FormEvent) {
    e.preventDefault();
    setPlanOk(''); setWarnings([]);
    const res = await planSub.submit(`/accounts/${account.id}/info-request`, 'POST', { missing, owner: account.accountOwner, due: infoDue }, () => 'Information task created for the account owner.');
    if (res) { setPlanOk(`Task created for ${account.accountOwner}. They can see it in the owner view.`); setInfoMode(false); }
  }

  const planTag = account.plan ? 'Saved' : 'No plan yet';
  const isSuggested = !!intervention && intervention === suggested?.recommendedIntervention;

  const planSection = (
    <section className="ovw-plan" aria-label="Plan">
      <div className="ovw-h"><h3>Plan · what we agreed</h3><span className={`ovw-state${account.plan ? ' on' : ''}`}>{planTag}</span></div>
      <div className="note2 ovw-lead">The action for this account before renewal: what, when to check back, and any commitment made to the customer.</div>
      {account.plan ? (
        <div className="notice ovw-saved">
          <b>Saved plan:</b>{' '}
          {account.plan.kind === 'info-request'
            ? `More information needed: “${account.plan.missing}”. Task for ${account.plan.owner}, due ${fmtDay(account.plan.followUpDate)}.`
            : `${account.plan.intervention}. Owner ${account.plan.owner}, follow-up ${fmtDay(account.plan.followUpDate)}${account.plan.commitment ? `, commitment: ${account.plan.commitment}` : ''}.`}
          {!account.plan.matchesProblem ? <div className="warn">This intervention does not match the identified problem.</div> : null}
        </div>
      ) : null}
      {isCs && !infoMode ? (
        <form onSubmit={savePlan} noValidate>
          <Field id="pl-int" label="Intervention" error={planSub.errors.intervention} aside={isSuggested ? <span className="ovw-chip">Suggested</span> : undefined}>
            <select id="pl-int" value={intervention} onChange={(e) => setIntervention(e.target.value)} aria-invalid={!!planSub.errors.intervention}>
              <option value="">Choose an intervention</option>
              {recommendedAll.map((v) => <option key={v} value={v}>{v}{v === suggested?.recommendedIntervention ? ' (suggested)' : ''}</option>)}
            </select>
          </Field>
          {intervention && !matches ? <div className="warn" role="status">Does not match identified problem. {suggested ? `Suggested: ${suggested.recommendedIntervention}.` : `${account.name} has no active problem.`} You can still save it.</div> : null}
          <div className="ovw-two">
            <Field id="pl-owner" label="Owner" error={planSub.errors.owner}>
              <select id="pl-owner" value={planOwner} onChange={(e) => setPlanOwner(e.target.value)} aria-invalid={!!planSub.errors.owner}>
                {portfolio.owners.map((o) => <option key={o}>{o}</option>)}
              </select>
            </Field>
            <Field id="pl-date" label="Follow-up date" error={planSub.errors.followUpDate}>
              <input id="pl-date" type="date" min={minDay} max={account.renewalDate} value={followUp} onChange={(e) => setFollowUp(e.target.value)} aria-invalid={!!planSub.errors.followUpDate} aria-describedby="pl-date-hint" />
              <div className="note2" id="pl-date-hint">Between {fmtDay(minDay)} and renewal ({fmtDay(account.renewalDate)})</div>
            </Field>
          </div>
          <Field id="pl-com" label="Commitment (optional)" error={planSub.errors.commitment}>
            <input id="pl-com" type="text" value={commitment} onChange={(e) => setCommitment(e.target.value)} placeholder="e.g. fix ETA agreed; extras negotiated after renewal" />
          </Field>
          <div className="ovw-actions">
            <button className="pbtn" type="submit">Save plan</button>
            {hasMissing ? <button className="gbtn" type="button" onClick={() => { setInfoMode(true); planSub.clear(); setPlanOk(''); }}>More information needed instead</button> : null}
          </div>
          {planSub.general ? <div className="err" role="alert">{planSub.general}</div> : null}
        </form>
      ) : null}
      {isCs && infoMode ? (
        <form onSubmit={saveInfo} noValidate>
          <div className="note2">Missing data is not an intervention. This creates a task for the account owner to obtain it; nothing else is invented.</div>
          <Field id="in-missing" label="What is missing?" error={planSub.errors.missing}>
            <input id="in-missing" type="text" value={missing} onChange={(e) => setMissing(e.target.value)} placeholder="e.g. Weekly active users for the last 4 weeks" aria-invalid={!!planSub.errors.missing} />
          </Field>
          <div className="kv"><span>Assigned to</span><span>{account.accountOwner} (account owner)</span></div>
          {planSub.errors.owner ? <div className="err" role="alert">{planSub.errors.owner}</div> : null}
          <Field id="in-due" label="Due date" error={planSub.errors.due}>
            <input id="in-due" type="date" min={minDay} max={account.renewalDate} value={infoDue} onChange={(e) => setInfoDue(e.target.value)} aria-invalid={!!planSub.errors.due} />
          </Field>
          <div className="ovw-actions">
            <button className="pbtn" type="submit">Create task for the owner</button>
            <button className="gbtn" type="button" onClick={() => { setInfoMode(false); planSub.clear(); }}>Cancel</button>
          </div>
          {planSub.general ? <div className="err" role="alert">{planSub.general}</div> : null}
        </form>
      ) : null}
      {warnings.map((w) => <div className="warn" role="status" key={w}>{w}</div>)}
      {planOk ? <div className="okmsg" role="status">{planOk}</div> : null}
    </section>
  );

  const ownerPlan = (
    <section className="ovw-plan" data-testid="owner-plan" aria-label="Plan">
      <div className="ovw-h"><h3>Plan</h3><span className={`ovw-state${account.plan ? ' on' : ''}`}>{planTag}</span></div>
      {account.plan ? (
        <div>
          {account.plan.kind === 'info-request'
            ? <>More information needed: “{account.plan.missing}”. Task for {account.plan.owner}, due {fmtDay(account.plan.followUpDate)}.</>
            : <><b>{account.plan.intervention}</b> · Owner {account.plan.owner} · Follow-up {fmtDay(account.plan.followUpDate)}{account.plan.commitment ? <> · Commitment: {account.plan.commitment}</> : null}</>}
          {!account.plan.matchesProblem ? <div className="warn">This intervention does not match the identified problem.</div> : null}
        </div>
      ) : <div className="note2">No plan saved yet. Customer Success saves it.</div>}
    </section>
  );

  // Signal tiles: the dot says what the RULES concluded, never a guess. Unknown stays neutral, not green.
  const problemOf = (t: Problem['type']) => account.evaluation.problems.some((p) => p.type === t);
  const adoptionUnknown = s.adoptionCurrent === null;
  const drop = s.adoptionCurrent !== null && s.adoptionPrevious !== null ? s.adoptionPrevious - s.adoptionCurrent : 0;
  const openIssue = issues.some((i) => i.status === 'open');
  const tiles: { key: string; label: string; tone: Tone; value: React.ReactNode }[] = [
    {
      key: 'adoption', label: 'Adoption · weekly', tone: adoptionUnknown ? 'neu' : problemOf('adoption') ? 'bad' : 'ok',
      value: adoptionUnknown
        ? <span className="unk">Unknown{s.adoptionUnknownReason ? ` (${s.adoptionUnknownReason})` : ''}</span>
        : <>{s.adoptionCurrent}%{drop !== 0 ? <small className={drop > 0 ? 'ovw-down' : 'ovw-up'}>{drop > 0 ? '↓' : '↑'} {Math.abs(drop)} pts<span className="sr"> (was {s.adoptionPrevious}%)</span></small> : null}</>,
    },
    {
      key: 'support', label: 'Support', tone: problemOf('technical') ? 'bad' : openIssue ? 'neu' : 'ok',
      value: issues.length === 0 ? 'No issues' : issues.map((i) => (i.status === 'open' ? `1 ${i.severity} issue open` : `resolved: ${i.title}`)).join('; '),
    },
    {
      key: 'sponsor', label: 'Sponsor', tone: s.sponsorStatus === 'unreachable' ? 'bad' : s.sponsorStatus === 'positive' ? 'ok' : 'neu',
      value: s.sponsorStatus === 'unknown' ? <span className="unk">Unknown</span> : SPONSOR[s.sponsorStatus],
    },
    {
      key: 'budget', label: 'Budget approval', tone: s.budgetApprovalPending ? 'bad' : 'ok',
      value: s.budgetApprovalPending ? 'Pending' : 'Nothing pending reported',
    },
  ];
  const checks = account.evaluation.checks;
  const failed = checks.filter((c) => c.outcome === 'problem').length;
  const problems = account.evaluation.problems;

  return (
    <div className="ovw">
      <section className={`ovw-why ${status}`} aria-label={`Why ${statusName}`}>
        <span className="ovw-k">Why {statusName}</span>
        {problems.length === 0 ? <span className="ovw-none">No problem found</span> : problems.map((p, i) => {
          const at = p.action.indexOf(': ');
          const head = at > 0 ? p.action.slice(0, at) : p.action;
          const to = at > 0 ? p.action.slice(at + 2) : '';
          return (
            <span className="ovw-p" key={p.type}>
              <span className="ovw-n" aria-hidden="true">{i + 1}</span>
              <span><b>{head}</b>{to ? <span className="ovw-to">{to}</span> : null}</span>
            </span>
          );
        })}
      </section>

      <div className="ovw-cols">
        <div className="ovw-left">
          <div className="ovw-h">
            <h3>Evidence · observed</h3>
            {isCs ? <button className="gbtn ovw-act" aria-expanded={sigOpen} onClick={() => { setSigOpen(!sigOpen); sig.clear(); }}>Update a signal</button> : null}
          </div>
          {notice ? <div className="notice" role="status">{notice}</div> : null}
          <div className="ovw-tiles">
            {tiles.map((t) => (
              <div key={t.key} className={`ovw-tile ${t.tone}`}>
                <div className="ovw-tl"><i className="ovw-dot" aria-hidden="true" />{t.label}</div>
                <div className="ovw-tv">{t.value}</div>
              </div>
            ))}
          </div>
          {isCs ? (
            <div className="ovw-issues">
              {issues.filter((i) => i.status === 'open').map((i) => (
                <button key={i.id} className="gbtn" onClick={() => updateSignals({ resolveIssueIds: [i.id] })}>Resolve {i.severity} issue</button>
              ))}
              {issues.filter((i) => i.status === 'resolved').map((i) => (
                <button key={i.id} className="gbtn" onClick={() => updateSignals({ reopenIssueIds: [i.id] })}>Reopen “{i.title}”</button>
              ))}
            </div>
          ) : <div className="note2">Only Customer Success updates signals.</div>}
          {sig.general && !sigOpen ? <div className="err" role="alert">{sig.general}</div> : null}
          {isCs && sigOpen ? (
            <form className="formbox" onSubmit={sendSignal} noValidate>
              <Field id="sg-adopt" label="Adoption, weekly active licensed users % (0 to 100)" error={sig.errors.adoptionCurrent}>
                <input id="sg-adopt" type="number" min={0} max={100} value={adopt} disabled={adoptUnknown} onChange={(e) => setAdopt(e.target.value)} aria-invalid={!!sig.errors.adoptionCurrent} />
              </Field>
              <label className="tk"><input type="checkbox" checked={adoptUnknown} onChange={(e) => setAdoptUnknown(e.target.checked)} /> Adoption is unknown (this is never stored as 0%)</label>
              {adoptUnknown ? (
                <Field id="sg-reason" label="Why is it unknown?" error={sig.errors.adoptionUnknownReason}>
                  <input id="sg-reason" type="text" value={adoptReason} onChange={(e) => setAdoptReason(e.target.value)} placeholder="e.g. report failed" aria-invalid={!!sig.errors.adoptionUnknownReason} />
                </Field>
              ) : null}
              <Field id="sg-sponsor" label="Sponsor" error={sig.errors.sponsorStatus}>
                <select id="sg-sponsor" value={sponsor} onChange={(e) => setSponsor(e.target.value as typeof sponsor)}>
                  {Object.entries(SPONSOR).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <label className="tk" style={{ marginTop: 8 }}><input type="checkbox" checked={budget} onChange={(e) => setBudget(e.target.checked)} /> Budget approval is pending</label>
              <button className="pbtn" type="submit">Save signal</button>
              <button className="gbtn" type="button" onClick={() => { setSigOpen(false); sig.clear(); }}>Cancel</button>
              {sig.general ? <div className="err" role="alert">{sig.general}</div> : null}
            </form>
          ) : null}

          <details className="ovw-rules">
            <summary>How the status was computed · {failed} of {checks.length} rules failed</summary>
            <ul className="why-list" aria-label={`Rules behind ${statusName}`}>
              {checks.map((c, i) => (
                <li key={i} className={c.outcome === 'problem' ? 'p' : c.outcome === 'unknown' ? 'u' : ''}>
                  <span className="ovw-ic" aria-hidden="true">{c.outcome === 'problem' ? '✕' : c.outcome === 'unknown' ? '?' : '✓'}</span>{c.text}
                </li>
              ))}
            </ul>
          </details>

          <div className="ovw-hyp">
            <div className="ovw-h"><h3>Likely cause · hypothesis</h3><span className="ovw-tag">Not confirmed</span></div>
            <label htmlFor="hyp" className="sr">Hypothesis</label>
            <textarea id="hyp" ref={hypRef} rows={2} value={hypText} readOnly={!isCs} placeholder={isCs ? 'Your reading of the situation…' : ''} onChange={(e) => { setHypText(e.target.value); setHypOk(''); }} aria-describedby="hyp-note" aria-invalid={!!hyp.errors.text} />
            {hyp.errors.text ? <div className="err" role="alert">{hyp.errors.text}</div> : null}
            <div className="ovw-hrow">
              <span className="note2" id="hyp-note">Never shown as a fact.{!isCs ? ' Only Customer Success edits it.' : ''}</span>
              {isCs ? <button className="gbtn" onClick={async () => { const r = await hyp.submit(`/accounts/${account.id}/hypothesis`, 'PATCH', { text: hypText }, () => 'Hypothesis saved (not confirmed).'); if (r) setHypOk('Hypothesis saved.'); }}>Save hypothesis</button> : null}
            </div>
            {hypOk ? <div className="okmsg" role="status">{hypOk}</div> : null}
            {hyp.general && !hyp.errors.text ? <div className="err" role="alert">{hyp.general}</div> : null}
          </div>
        </div>

        {isCs ? planSection : ownerPlan}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Tasks

/** The weekly-plan cards of this account that belong to the role's lane, in week order. */
function planItemsFor(portfolio: Portfolio, account: Account, role: Role): PlanItem[] {
  return portfolio.items.filter((i) => i.accountId === account.id && i.lane === role).sort((a, b) => a.week - b.week);
}

function Tasks({ account, role, onChanged, sampleDay, planItems, allItems, onItemAction }: {
  account: Account; role: Role; onChanged: Props['onChanged']; sampleDay: string; planItems: PlanItem[]; allItems: PlanItem[]; onItemAction: Props['onItemAction'];
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState<Role>(role);
  const [due, setDue] = useState('');
  const sub = useSubmit(role, onChanged);
  const toggle = useSubmit(role, onChanged);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const r = await sub.submit(`/accounts/${account.id}/tasks`, 'POST', { title, assignee, due }, () => 'Task added.');
    if (r) { setTitle(''); setDue(''); setOpen(false); }
  }
  const who = (r: Role) => (r === 'cs' ? 'Customer Success' : account.accountOwner);

  return (
    <div className="ms" style={{ border: 0 }}>
      <h3>Weekly plan · {role === 'cs' ? 'your visits' : 'your items'}</h3>
      {planItems.length === 0 ? <div className="note2">Nothing in the weekly plan for this account yet.</div> : null}
      <ul className="log" aria-label="Weekly plan items">
        {planItems.map((i) => {
          const btns = itemButtons(role, i);
          const answer = ownerAnswer(allItems, i);
          return (
            <li key={i.id} className="pitem">
              <span className="when">{weekName(i.week)}</span>
              <span className="tx">{i.what}</span>
              <span className={`pbadge ${ITEM_CLASS[i.status]}`}>{ITEM_LABEL[i.status]}</span>
              {answer ? <span className={`owner-line ${answer.cls}`}>{answer.text}</span> : null}
              {btns.length ? (
                <span className="btns">
                  {btns.map((b) => <button key={b.a} className="b" onClick={() => onItemAction(i, b.a)}>{b.label}</button>)}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {role === 'owner' && account.evaluation.problems.some((p) => p.actor !== 'cs') ? (
        <>
          <h3 style={{ marginTop: 18 }}>Needed from the account owner</h3>
          <ul className="log" aria-label="Needed from the account owner">
            {account.evaluation.problems.filter((p) => p.actor !== 'cs').map((p) => <li key={p.type}><span className="tx">{p.action}</span></li>)}
          </ul>
        </>
      ) : null}
      <h3 style={{ marginTop: 18 }}>Tasks</h3>
      {account.tasks.length === 0 ? <div className="note2">No tasks yet.</div> : null}
      <ul className="log">
        {account.tasks.map((t) => {
          const mine = t.assignee === role;
          return (
            <li key={t.id} className={t.done ? 'done' : ''}>
              <label className={`tk${mine ? '' : ' off'}`} title={mine ? undefined : `Assigned to ${who(t.assignee)}. Only the assignee can tick it.`}>
                <input type="checkbox" checked={t.done} disabled={!mine} onChange={(e) => { const next = e.target.checked; toggle.submit(`/accounts/${account.id}/tasks/${t.id}`, 'PATCH', { done: next }, () => (next ? 'Task marked done.' : 'Task reopened.')); }} />
                <span className="when">{fmtDay(t.due)}</span>
                <span className="tx"><b>{who(t.assignee)}</b> · {t.title}</span>
              </label>
            </li>
          );
        })}
      </ul>
      {toggle.general ? <div className="err" role="alert">{toggle.general}</div> : null}
      {!open ? <button className="gbtn" onClick={() => { setOpen(true); setAssignee(role); }}>+ New task</button> : (
        <form className="formbox" onSubmit={add} noValidate>
          <Field id="tk-title" label="Task" error={sub.errors.title}>
            <input id="tk-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Send the fix timeline to the sponsor" aria-invalid={!!sub.errors.title} />
          </Field>
          <Field id="tk-as" label="Assigned to" error={sub.errors.assignee}>
            <select id="tk-as" value={assignee} onChange={(e) => setAssignee(e.target.value as Role)}>
              <option value="cs">Customer Success</option>
              <option value="owner">{account.accountOwner} (account owner)</option>
            </select>
          </Field>
          <Field id="tk-due" label="Due" error={sub.errors.due}>
            <input id="tk-due" type="date" max={account.renewalDate} min={sampleDay} value={due} onChange={(e) => setDue(e.target.value)} aria-invalid={!!sub.errors.due} />
          </Field>
          <div className="note2">Due on or before the renewal date ({fmtDay(account.renewalDate)}).</div>
          <button className="pbtn" type="submit">Add task</button>
          <button className="gbtn" type="button" onClick={() => { setOpen(false); setTitle(''); setDue(''); sub.clear(); }}>Cancel</button>
          {sub.general ? <div className="err" role="alert">{sub.general}</div> : null}
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Meetings

function Meetings({ account, role, onChanged }: { account: Account; role: Role; onChanged: Props['onChanged'] }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [who, setWho] = useState('');
  const [notes, setNotes] = useState('');
  const [agr, setAgr] = useState('');
  const [mk, setMk] = useState(true);
  const sub = useSubmit(role, onChanged);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const agreements = agr.split('\n').map((x) => x.trim()).filter(Boolean);
    const r = await sub.submit<{ tasksCreated: number }>(`/accounts/${account.id}/meetings`, 'POST', { date, attendees: who, notes, agreements, createTasks: mk }, (x) => `Meeting saved${x.tasksCreated ? `, ${x.tasksCreated} task(s) created` : ''}.`);
    if (r) { setDate(''); setWho(''); setNotes(''); setAgr(''); setOpen(false); }
  }
  return (
    <div className="ms" style={{ border: 0 }}>
      <h3>Meetings</h3>
      {!open ? <button className="gbtn" style={{ marginTop: 0 }} onClick={() => setOpen(true)}>+ Log a meeting</button> : (
        <form className="formbox" onSubmit={save} noValidate>
          <Field id="mt-date" label="Date" error={sub.errors.date}>
            <input id="mt-date" type="date" max={account.renewalDate} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!sub.errors.date} />
          </Field>
          <Field id="mt-who" label="Attendees" error={sub.errors.attendees}>
            <input id="mt-who" type="text" value={who} onChange={(e) => setWho(e.target.value)} placeholder="e.g. Sponsor (CFO), Maya Chen, you" />
          </Field>
          <Field id="mt-notes" label="What was discussed" error={sub.errors.notes}>
            <textarea id="mt-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} aria-invalid={!!sub.errors.notes} />
          </Field>
          <Field id="mt-agr" label="Agreements" error={sub.errors.agreements}>
            <textarea id="mt-agr" rows={2} value={agr} onChange={(e) => setAgr(e.target.value)} placeholder="One per line. Each one can become a task." />
          </Field>
          <label className="tk" style={{ marginTop: 8 }}><input type="checkbox" checked={mk} onChange={(e) => setMk(e.target.checked)} /> Create a task for each agreement</label>
          <button className="pbtn" type="submit">Save meeting</button>
          <button className="gbtn" type="button" onClick={() => { setOpen(false); sub.clear(); }}>Cancel</button>
          {sub.general ? <div className="err" role="alert">{sub.general}</div> : null}
        </form>
      )}
      <div style={{ marginTop: 12 }}>
        {account.meetings.length === 0 ? <div className="note2">No meetings logged.</div> : null}
        {account.meetings.map((m) => (
          <div className="meet" key={m.id}>
            <div className="mt"><b>{fmtDay(m.date)}</b> · Meeting {m.attendees ? <span className="mono">{m.attendees}</span> : null}</div>
            <div className="mn">{m.notes}</div>
            {m.agreements.length ? <div className="ma"><b>Agreed:</b> {m.agreements.join(' · ')}</div> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Activity

function Activity({ account, role, onChanged }: { account: Account; role: Role; onChanged: Props['onChanged'] }) {
  const [text, setText] = useState('');
  const sub = useSubmit(role, onChanged);
  async function post(e: React.FormEvent) {
    e.preventDefault();
    const r = await sub.submit(`/accounts/${account.id}/comments`, 'POST', { text }, () => 'Comment posted.');
    if (r) setText('');
  }
  return (
    <div className="ms" style={{ border: 0 }}>
      <h3>Activity log</h3>
      <form onSubmit={post} noValidate>
        <label htmlFor="cm" style={{ marginTop: 0 }}>Add a comment</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <input id="cm" type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Sponsor confirmed by phone, waiting on engineering" aria-invalid={!!sub.errors.text} style={{ flex: 1 }} />
          <button className="pbtn" type="submit" style={{ marginTop: 0 }}>Post</button>
        </div>
        {sub.general ? <div className="err" role="alert">{sub.general}</div> : null}
      </form>
      <ul className="log" style={{ marginTop: 8 }}>
        {account.log.map((l, i) => (
          <li key={i}>
            <span className="when">{fmtDay(l.day)}</span>
            <span>{l.kind === 'comment' ? <b>Comment: </b> : null}{l.text} <span className="by">· {l.actor}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}
