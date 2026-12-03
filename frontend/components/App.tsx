'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errMessage, fmtDayLong } from '@/lib/api';
import type { Account, ApiError, PlanItem, Portfolio, ProblemType, Role, Status } from '@/lib/types';
import { Action, applyMove, applyOptimistic } from '@/lib/plan';
import AccountModal from './AccountModal';
import Board from './Board';
import ConfirmDialog from './ConfirmDialog';
import WeeklyPlan from './WeeklyPlan';
import { useRole } from '@/lib/role';

const PROBLEM_OPTIONS: [ProblemType | '', string][] = [
  ['', 'Any problem'], ['technical', 'Technical'], ['adoption', 'Adoption'], ['commercial', 'Commercial'], ['sponsor', 'Sponsor'], ['missing-data', 'Missing data'],
];
const STATUS_OPTIONS: [Status | '', string][] = [['', 'Any status'], ['hard', 'Hard'], ['needs-info', 'Needs info'], ['easy', 'Easy'], ['healthy', 'Healthy']];

export default function App() {
  const [role, storeRole] = useRole();
  const [data, setData] = useState<Portfolio | null>(null);
  const [loadError, setLoadError] = useState('');
  const [msg, setMsg] = useState<{ text: string; bad: boolean }>({ text: '', bad: false });
  const [toast, setToast] = useState('');
  const [search, setSearch] = useState('');
  const [problem, setProblem] = useState<ProblemType | ''>('');
  const [status, setStatus] = useState<Status | ''>('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const focusAfter = useRef<string | null>(null);

  // After a move the card is re-created in another cell: give it focus back so keyboard users can keep going.
  useEffect(() => {
    if (!focusAfter.current) return;
    document.querySelector<HTMLElement>(`[data-item-id="${focusAfter.current}"]`)?.focus();
    focusAfter.current = null;
  }, [data]);

  const say = useCallback((text: string, bad = false) => {
    setMsg({ text, bad });
    if (!bad && text) { setToast(text); window.setTimeout(() => setToast(''), 5000); }
  }, []);

  // The latest portfolio lives in a ref too, so an optimistic change can be rolled back to exactly what was shown before.
  const dataRef = useRef<Portfolio | null>(null);
  const put = useCallback((d: Portfolio | null) => { dataRef.current = d; setData(d); }, []);
  // seq: the newest write. A slower, older answer never overwrites a newer state. inflight: writes still travelling.
  const seq = useRef(0);
  const inflight = useRef(0);

  // The server is the truth. A refresh never overwrites a newer state: it is dropped if a write started or answered meanwhile.
  // A message that is only true once the refresh has landed ("the board was refreshed").
  const afterRefresh = useRef<string | null>(null);
  const load = useCallback(async () => {
    const mark = seq.current;
    try {
      const d = await api<Portfolio>('/portfolio');
      if (seq.current === mark && inflight.current === 0) {
        put(d);
        setLoadError('');
        if (afterRefresh.current) { say(afterRefresh.current); afterRefresh.current = null; }
      }
    } catch (e) {
      setLoadError(errMessage(e));
    }
  }, [put, say]);
  // A refresh is owed; it runs as soon as no write is travelling.
  const stale = useRef(false);
  const refreshWhenIdle = useCallback(() => {
    stale.current = true;
    if (inflight.current > 0) return;
    stale.current = false;
    void load();
  }, [load]);
  useEffect(() => {
    let live = true;
    api<Portfolio>('/portfolio').then((d) => { if (live) put(d); }).catch((e) => { if (live) setLoadError(errMessage(e)); });
    return () => { live = false; };
  }, [put]);

  // Another reviewer (or a reset) can change the shared demo while this tab sits idle: catch up when the tab is shown again.
  useEffect(() => {
    function onShow() {
      if (document.visibilityState !== 'visible' || inflight.current > 0 || !dataRef.current) return;
      const mark = seq.current;
      api<Portfolio>('/portfolio').then((d) => { if (inflight.current === 0 && seq.current === mark) put(d); }).catch(() => undefined);
    }
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [put]);

  function setRole(r: Role) {
    storeRole(r);
    say(r === 'cs' ? 'Viewing as Customer Success.' : 'Viewing as the account owner (demo).');
  }

  /**
   * One write on the weekly plan. The card changes at once (optimistic); the server's answer, which already holds
   * the whole new portfolio, replaces it. After any failure the board is refreshed from the server once no write is
   * still travelling (overlapping writes cannot be rolled back one by one).
   */
  async function planWrite(optimistic: (d: Portfolio) => Portfolio, call: () => Promise<{ message: string; portfolio: Portfolio }>, focusId?: string) {
    const snapshot = dataRef.current;
    const mine = ++seq.current;
    inflight.current++;
    if (focusId) focusAfter.current = focusId; // the card is re-created in its new cell: give it focus back so keyboard users can keep going
    if (snapshot) put(optimistic(snapshot));
    try {
      const res = await call();
      if (mine === seq.current) put(res.portfolio);
      say(res.message);
    } catch (e) {
      if (mine === seq.current) put(snapshot);
      const err = e as ApiError;
      const changed = err.status === 404 || (err.status === 409 && err.code !== 'CS_CAP');
      if (changed) {
        afterRefresh.current = 'The plan changed in the meantime. The board was refreshed.';
        say('The plan changed in the meantime. Refreshing the board…');
      } else say(errMessage(e), true);
      stale.current = true; // after any failure the server decides what the board shows, once the other writes landed
    } finally {
      inflight.current--;
      if (inflight.current === 0 && stale.current) refreshWhenIdle();
    }
  }

  const withItems = (d: Portfolio, items: PlanItem[]): Portfolio => ({ ...d, items });

  const itemAction = (item: PlanItem, action: Action) => planWrite(
    (d) => withItems(d, applyOptimistic(d.items, item, action)),
    () => api<{ message: string; portfolio: Portfolio }>(`/items/${item.id}/${action}`, { method: 'POST', role }),
  );

  const moveItem = (item: PlanItem, week: number) => planWrite(
    (d) => withItems(d, applyMove(d.items, item, week)),
    () => api<{ message: string; portfolio: Portfolio }>(`/items/${item.id}/move`, { method: 'PATCH', role, body: { week } }),
    item.id,
  );

  /** A write from the account modal already returns the whole portfolio: use it as is, no refetch. */
  const applied = useCallback((message: string, portfolio: Portfolio) => {
    if (inflight.current > 0) refreshWhenIdle(); // plan writes are still travelling: do not discard their answers
    else { seq.current++; put(portfolio); }
    say(message);
  }, [put, say, refreshWhenIdle]);

  async function doReset() {
    setResetting(true);
    try {
      const fresh = await api<Portfolio>('/reset', { method: 'POST', role });
      seq.current++;
      put(fresh);
      setOpenId(null);
      setSearch(''); setProblem(''); setStatus('');
      setConfirmReset(false);
      say('Demo data restored.');
    } catch (e) {
      setConfirmReset(false);
      say(errMessage(e), true);
    } finally { setResetting(false); }
  }

  const filtered = useMemo(() => {
    if (!data) return [] as Account[];
    const q = search.trim().toLowerCase();
    return data.accounts.filter((a) =>
      (!q || a.name.toLowerCase().includes(q)) &&
      (!problem || a.evaluation.problems.some((p) => p.type === problem)) &&
      (!status || a.evaluation.status === status));
  }, [data, search, problem, status]);
  const filtering = !!(search.trim() || problem || status);
  const open = data?.accounts.find((a) => a.id === openId) ?? null;

  const closeModal = useCallback(() => setOpenId(null), []);

  return (
    <div className="shell">
      <header className="top">
        <h1>Renewals</h1>
        <span className="mono">{data ? `Data as of ${fmtDayLong(data.sampleDay)}` : 'Loading…'}</span>
        <div>
          <label htmlFor="q" className="sr">Search account</label>
          <input id="q" className="search" type="search" placeholder="Search account" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <button className="gbtn" style={{ margin: 0 }} onClick={() => setConfirmReset(true)} disabled={!data}>Reset demo data</button>
        <div className="seg" role="group" aria-label="View as">
          <span className="mono">View as</span>
          <button aria-pressed={role === 'cs'} onClick={() => setRole('cs')}>Customer Success</button>
          <button aria-pressed={role === 'owner'} onClick={() => setRole('owner')}>Account owner</button>
        </div>
      </header>
      {role === 'owner' ? (
        <div className="simbar" role="note">DEMO · You are viewing as the account owner. There is no login in this prototype: this switch stands in for a second user.</div>
      ) : null}

      {loadError ? (
        <div className="banner" role="alert">
          {loadError} <button className="linkbtn" onClick={load}>Retry</button>
        </div>
      ) : null}
      {!data && !loadError ? <div className="empty" role="status">Loading the portfolio. The free-tier server can take up to a minute to wake up.</div> : null}

      {data ? (
        <>
          <section className="agenda" aria-label="Weekly plan">
            <h2>Weekly plan <span className="mono">Dashed = suggested · Amber = awaiting owner · Green = approved</span></h2>
            <WeeklyPlan portfolio={data} role={role} onAction={(i, a) => itemAction(i, a)} onMove={moveItem} onOpen={setOpenId} onNote={(t) => say(t, true)} />
            <div className="hint">
              {role === 'cs'
                ? 'Drag a card to another week of the same row, or focus it and press ← / →. Nothing is scheduled until you approve it.'
                : 'Approve your own tasks, answer invitations to visits, or ask for Customer Success. Only Customer Success moves cards.'}
            </div>
            <div className={`msg${msg.bad ? ' bad' : ''}`} role="status" aria-live="polite" data-testid="status">{msg.text}</div>
          </section>

          <div className="filters" role="search" aria-label="Filter accounts">
            <label>Problem
              <select value={problem} onChange={(e) => setProblem(e.target.value as ProblemType | '')}>
                {PROBLEM_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label>Status
              <select value={status} onChange={(e) => setStatus(e.target.value as Status | '')}>
                {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            {filtering ? <button className="linkbtn" onClick={() => { setSearch(''); setProblem(''); setStatus(''); }}>Clear filters</button> : null}
            <span className="mono" aria-live="polite">{filtering ? `${filtered.length} of ${data.accounts.length} accounts` : `${data.accounts.length} accounts`}</span>
          </div>

          {filtered.length === 0 ? (
            <div className="empty">
              <h3>No accounts match these filters</h3>
              <p>Try a different name or problem type.</p>
              <button className="pbtn" onClick={() => { setSearch(''); setProblem(''); setStatus(''); }}>Clear filters</button>
            </div>
          ) : (
            <Board accounts={filtered} buckets={data.buckets} onOpen={setOpenId} />
          )}
          <div className="foot mono">All data is fictional. Statuses are rule outputs on observed signals, not predictions.</div>
        </>
      ) : null}

      {data && open ? <AccountModal key={open.id} account={open} portfolio={data} role={role} onClose={closeModal} onChanged={applied} onStale={refreshWhenIdle} onItemAction={itemAction} /> : null}
      {confirmReset ? (
        <ConfirmDialog
          title="Reset demo data"
          text="This restores all accounts, suggestions, plans, tasks, meetings and comments to the initial demo state. Continue?"
          confirmLabel="Reset" busy={resetting}
          onCancel={() => setConfirmReset(false)} onConfirm={doReset}
        />
      ) : null}
      {toast ? <div aria-hidden="true" style={{ position: 'fixed', right: 16, bottom: 16, background: '#111', color: '#fff', padding: '10px 14px', borderRadius: 8, fontSize: 13, maxWidth: 360, zIndex: 80 }}>{toast}</div> : null}
    </div>
  );
}
