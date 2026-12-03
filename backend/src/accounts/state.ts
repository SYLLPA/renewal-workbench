/**
 * Everything one request needs, loaded in a single parallel read (accounts + items), mutated in memory,
 * then written back with bulk operations. The response is computed from this same object, so nothing is
 * re-read after a write.
 */
export interface State {
  sampleDay: string;
  accounts: any[];
  items: any[];
  /** Pending bulkWrite operations for the plan items. */
  itemOps: any[];
  /** Ids of accounts whose document changed and must be written back. */
  dirty: Set<string>;
}

export function accountOf(st: State, id: string): any | undefined {
  return st.accounts.find((a) => a._id === id);
}

export function touch(st: State, account: { _id: string }) {
  st.dirty.add(account._id);
}
