'use client';

import type { Account, Portfolio } from '@/lib/types';
import { money } from '@/lib/api';

const STATUS_TAG: Record<Account['evaluation']['status'], { cls: string; text: string }> = {
  hard: { cls: 'red', text: 'Hard' },
  'needs-info': { cls: 'yel', text: 'Needs info' },
  easy: { cls: 'blue', text: 'Easy' },
  healthy: { cls: 'grn', text: 'Healthy' },
};
export { STATUS_TAG };
const ORDER = { cs: 0, owner: 1, 'owner-data': 2 } as const;

export default function Board({ accounts, buckets, onOpen }: { accounts: Account[]; buckets: Portfolio['buckets']; onOpen: (id: string) => void }) {
  return (
    <div className="board">
      {buckets.map((b) => {
        const list = accounts.filter((a) => a.bucket === b.id);
        const later = b.id === 'later';
        return (
          <section className="col" key={b.id} aria-label={`${b.label}, ${b.range}`}>
            <h3>{b.label} <span className="mono">{b.range}</span></h3>
            {list.length === 0 ? <span className="mono">None</span> : null}
            {list.map((a) => {
              const tag = STATUS_TAG[a.evaluation.status];
              if (later) {
                return (
                  <button key={a.id} className="quiet" onClick={() => onOpen(a.id)} aria-label={`Open ${a.name}, ${tag.text}, renews in ${a.daysToRenewal} days`}>
                    <span>{a.name} <span className={`who ${tag.cls}`}>{tag.text}</span></span>
                    <span className="mono">{a.daysToRenewal}d</span>
                  </button>
                );
              }
              return (
                <button key={a.id} className="card" onClick={() => onOpen(a.id)} aria-label={`Open ${a.name}, ${tag.text}`}>
                  <span className="l1"><span className="name">{a.name}</span><span className="mono">{money(a.acvUsd)} · {a.daysToRenewal}d</span></span>
                  {a.evaluation.problems.length === 0 ? <span className={`who ${tag.cls}`}>{tag.text}</span> : null}
                  {[...a.evaluation.problems].sort((x, y) => ORDER[x.actor] - ORDER[y.actor]).map((p) => (
                    <span className="act" key={p.type}>
                      <span className={`who ${p.actor === 'cs' ? 'red' : p.actor === 'owner' ? 'blue' : 'yel'}`}>
                        {p.actor === 'cs' ? 'Customer Success' : p.actor === 'owner' ? `Owner · ${a.accountOwner}` : 'Owner · get data'}
                      </span>
                      <span className="why">{p.action}</span>
                    </span>
                  ))}
                </button>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
