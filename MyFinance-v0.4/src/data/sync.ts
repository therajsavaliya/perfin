// Pure helpers for cloud sync (no network, no storage — easy to test).
//
// Every change in the app produces a new FinanceData where unchanged rows
// are the very same objects. diffData() picks out the rows that are new or
// different; those rows are queued and uploaded with apply_changes().
import type { FinanceData } from '../lib/types';

/** Tables the app writes to, in the order the database needs them. */
export const SYNC_TABLES = ['accounts', 'categories', 'people', 'loans', 'transactions', 'planned_expenses'] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

type Row = { id: string };
export type ChangeSet = Partial<Record<SyncTable, Row[]>>;

export function isEmpty(cs: ChangeSet): boolean {
  return SYNC_TABLES.every((t) => !cs[t]?.length);
}

export function countRows(cs: ChangeSet): number {
  return SYNC_TABLES.reduce((n, t) => n + (cs[t]?.length ?? 0), 0);
}

/** Rows in `next` that are new or changed compared with `prev`. */
export function diffData(prev: FinanceData, next: FinanceData): ChangeSet {
  const out: ChangeSet = {};
  for (const t of SYNC_TABLES) {
    const before = new Map((prev[t] as Row[]).map((r) => [r.id, r]));
    const changed = (next[t] as Row[]).filter((r) => before.get(r.id) !== r);
    if (changed.length) out[t] = changed;
  }
  return out;
}

/** Combine queued change sets; for the same row the latest version wins. */
export function mergeChanges(list: ChangeSet[]): ChangeSet {
  const out: ChangeSet = {};
  for (const t of SYNC_TABLES) {
    const byId = new Map<string, Row>();
    for (const cs of list) for (const r of cs[t] ?? []) byId.set(r.id, r);
    if (byId.size) out[t] = [...byId.values()];
  }
  return out;
}

/** Put not-yet-uploaded rows on top of fresh data from the cloud. */
export function overlay(base: FinanceData, pending: ChangeSet): FinanceData {
  const out = { ...base };
  for (const t of SYNC_TABLES) {
    const rows = pending[t];
    if (!rows?.length) continue;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const merged = (base[t] as Row[]).map((r) => byId.get(r.id) ?? r);
    const existing = new Set((base[t] as Row[]).map((r) => r.id));
    for (const r of rows) if (!existing.has(r.id)) merged.unshift(r);
    // Removed rows stay (marked deleted_at); every screen already skips them.
    (out as Record<string, unknown>)[t] = merged;
  }
  return out;
}
