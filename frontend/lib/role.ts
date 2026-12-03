import { useSyncExternalStore } from 'react';
import type { Role } from './types';

const KEY = 'rw-role';
const listeners = new Set<() => void>();

function read(): Role {
  const v = typeof window === 'undefined' ? null : window.localStorage.getItem(KEY);
  return v === 'owner' ? 'owner' : 'cs';
}
function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener('storage', cb);
  return () => { listeners.delete(cb); window.removeEventListener('storage', cb); };
}

/** The simulated role, persisted in localStorage. The server snapshot is "cs" so hydration matches. */
export function useRole(): [Role, (r: Role) => void] {
  const role = useSyncExternalStore(subscribe, read, () => 'cs' as Role);
  return [role, (r) => { window.localStorage.setItem(KEY, r); listeners.forEach((l) => l()); }];
}
