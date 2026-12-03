import type { ItemStatus, PlanItem, Role } from './types';

export type Action = 'approve' | 'owner-only' | 'needs-cs' | 'accept' | 'decline' | 'done';

/** Green only means confirmed: an invitation nobody answered yet is amber. */
export const ITEM_LABEL: Record<ItemStatus, string> = {
  suggested: 'suggested', approved: 'approved', joining: 'awaiting owner', accepted: 'joins visit', declined: 'declined', done: 'done',
};
export const ITEM_CLASS: Record<ItemStatus, string> = {
  suggested: 'sug', approved: 'ok', joining: 'join', accepted: 'ok', declined: 'declined', done: 'ok',
};

/** The actions a role may take on a card. The server enforces the same rules (403/409). */
export function itemButtons(role: Role, i: PlanItem): { a: Action; label: string }[] {
  const out: { a: Action; label: string }[] = [];
  if (i.id.startsWith('pending-')) return out; // the companion card exists only until the server answers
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

/** Where the owner stands on a Customer Success visit: shown on the visit's own card. */
export function ownerAnswer(items: PlanItem[], visit: PlanItem): { text: string; cls: 'pending' | 'accepted' | 'declined' } | null {
  if (visit.lane !== 'cs' || (visit.status !== 'approved' && visit.status !== 'done')) return null;
  const c = items.find((x) => x.parentId === visit.id);
  if (!c) return null;
  if (c.status === 'accepted') return { text: 'Owner: accepted', cls: 'accepted' };
  if (c.status === 'declined') return { text: 'Owner: declined — you go alone', cls: 'declined' };
  return { text: 'Owner: pending', cls: 'pending' };
}

/** The same transition the server will apply, shown at once. The server's answer replaces it. */
export function applyOptimistic(items: PlanItem[], item: PlanItem, action: Action): PlanItem[] {
  const patch = (id: string, p: Partial<PlanItem>) => items.map((x) => (x.id === id ? { ...x, ...p } : x));
  switch (action) {
    case 'approve': {
      const next = patch(item.id, { status: 'approved' });
      if (item.lane !== 'cs') return next;
      const companion: PlanItem = { ...item, id: `pending-${item.id}`, lane: 'owner', status: 'joining', what: 'Joins the visit', parentId: item.id };
      return [...next, companion];
    }
    case 'owner-only': return patch(item.id, { lane: 'owner' });
    case 'needs-cs': return patch(item.id, { lane: 'cs', status: 'suggested' });
    case 'accept': return patch(item.id, { status: 'accepted' });
    case 'decline': return patch(item.id, { status: 'declined' });
    case 'done': return patch(item.id, { status: 'done' });
  }
}

export function applyMove(items: PlanItem[], item: PlanItem, week: number): PlanItem[] {
  return items.map((x) => (x.id === item.id || x.parentId === item.id ? { ...x, week } : x));
}
