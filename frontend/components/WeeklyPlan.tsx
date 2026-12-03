'use client';

import { useState } from 'react';
import type { Lane, PlanItem, Portfolio, Role } from '@/lib/types';

type Action = 'approve' | 'owner-only' | 'needs-cs' | 'accept' | 'decline' | 'done';

const LABEL: Record<PlanItem['status'], string> = {
  suggested: 'suggested', approved: 'approved', joining: 'joins visit', accepted: 'accepted', declined: 'declined', done: 'done',
};
const CLASS: Record<PlanItem['status'], string> = {
  suggested: 'sug', approved: 'ok', joining: 'join', accepted: 'ok', declined: 'declined', done: 'ok',
};

interface Props {
  portfolio: Portfolio;
  role: Role;
  onAction: (item: PlanItem, action: Action) => void;
  onMove: (item: PlanItem, week: number) => void;
  onOpen: (accountId: string) => void;
  onNote: (text: string) => void;
}

export default function WeeklyPlan({ portfolio, role, onAction, onMove, onOpen, onNote }: Props) {
  const [over, setOver] = useState<string | null>(null);
  const lanes: { lane: Lane; name: string; sub: string }[] = [
    { lane: 'cs', name: 'Customer Success', sub: `In person · max ${portfolio.csCap} per week` },
    { lane: 'owner', name: 'Account owner', sub: 'Follows through' },
  ];

  const movable = (i: PlanItem) => role === 'cs' && !i.parentId && (i.status === 'suggested' || i.status === 'approved');

  function buttons(i: PlanItem) {
    const out: { a: Action; label: string }[] = [];
    if (role === 'cs') {
      if (i.lane === 'cs' && i.status === 'suggested') out.push({ a: 'approve', label: 'Approve' }, { a: 'owner-only', label: 'Owner only' });
      if (i.lane === 'cs' && i.status === 'approved') out.push({ a: 'done', label: 'Mark done' });
    } else {
      if (i.lane === 'owner' && i.status === 'suggested' && !i.parentId) out.push({ a: 'approve', label: 'Approve' });
      if (i.status === 'joining') out.push({ a: 'accept', label: 'Accept' }, { a: 'decline', label: 'Decline' });
      if (i.lane === 'owner' && !i.parentId && (i.status === 'suggested' || i.status === 'approved')) out.push({ a: 'needs-cs', label: 'Needs Customer Success' });
      if (i.lane === 'owner' && (i.status === 'approved' || i.status === 'accepted')) out.push({ a: 'done', label: 'Mark done' });
    }
    return out;
  }

  function drop(e: React.DragEvent, lane: Lane, week: number) {
    e.preventDefault();
    setOver(null);
    const item = portfolio.items.find((x) => x.id === e.dataTransfer.getData('text/plain'));
    if (!item || item.week === week) return;
    if (item.lane !== lane) {
      onNote(item.lane === 'cs' ? 'Use "Owner only" to hand a visit to the account owner.' : 'Use "Needs Customer Success" (account owner view) to ask for a visit.');
      return;
    }
    onMove(item, week);
  }

  function card(i: PlanItem) {
    const can = movable(i);
    const btns = buttons(i);
    const who = i.lane === 'owner' ? `${i.owner} · ` : '';
    return (
      <div
        key={i.id}
        data-item-id={i.id}
        className={`item ${CLASS[i.status]}`}
        tabIndex={0}
        draggable={can}
        data-movable={can}
        aria-label={`${i.accountName}: ${who}${i.what}, ${LABEL[i.status]}${can ? '. Press left or right arrow to move to another week.' : ''}`}
        onDragStart={(e) => e.dataTransfer.setData('text/plain', i.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || !can) return;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            const week = i.week + (e.key === 'ArrowLeft' ? -1 : 1);
            if (week < 0 || week > 3) {
              onNote(`${i.accountName} is already in the ${week < 0 ? 'first' : 'last'} week shown.`);
              return;
            }
            onMove(i, week);
          }
        }}
      >
        <div className="t">
          <button className="nm" onClick={() => onOpen(i.accountId)} aria-label={`Open ${i.accountName}`}>{i.accountName}</button>
          <span className="tag">{LABEL[i.status]}</span>
        </div>
        <div className="d">{who}{i.what}</div>
        {btns.length ? (
          <div className="btns">
            {btns.map((b) => (
              <button key={b.a} className="b" onClick={() => onAction(i, b.a)}>{b.label}</button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid" role="group" aria-label="Weekly plan grid">
      <div />
      {portfolio.weeks.map((w) => <div key={w.index} className="wkh">{w.label}</div>)}
      {lanes.map(({ lane, name, sub }) => (
        <LaneRow key={lane} lane={lane} name={name} sub={sub}>
          {portfolio.weeks.map((w) => {
            const here = portfolio.items.filter((i) => i.lane === lane && i.week === w.index);
            const key = `${lane}-${w.index}`;
            const free = lane === 'cs' ? Math.max(0, portfolio.csCap - here.length) : 0;
            return (
              <div
                key={key}
                className={`cell${over === key ? ' over' : ''}`}
                role="group"
                aria-label={`${name}, ${w.label}`}
                onDragOver={(e) => { e.preventDefault(); setOver(key); }}
                onDragLeave={() => setOver(null)}
                onDrop={(e) => drop(e, lane, w.index)}
              >
                {here.map(card)}
                {Array.from({ length: free }, (_v, k) => <div key={k} className="free">Free</div>)}
              </div>
            );
          })}
        </LaneRow>
      ))}
    </div>
  );
}

function LaneRow({ name, sub, children }: { lane: Lane; name: string; sub: string; children: React.ReactNode }) {
  return (
    <>
      <div className="lane">{name}<small>{sub}</small></div>
      {children}
    </>
  );
}
