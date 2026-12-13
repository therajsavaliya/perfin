// Talking to the cloud database (Supabase). Real data only — no mocks.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FinanceData, Transaction } from '../lib/types';
import type { ChangeSet } from './sync';

/** Supabase returns at most 1000 rows per request, so read in pages. */
async function fetchAll<T>(sb: SupabaseClient, table: string, order: string, includeDeleted = false): Promise<T[]> {
  const page = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += page) {
    let q = sb.from(table).select('*');
    if (!includeDeleted) q = q.is('deleted_at', null);
    const { data, error } = await q
      .order(order, { ascending: false })
      .order('id')
      .range(from, from + page - 1);
    if (error) throw error;
    out.push(...(data as T[]));
    if (!data || data.length < page) return out;
  }
}

const num = <T extends object>(rows: T[], keys: (keyof T)[]) =>
  rows.map((r) => {
    const c = { ...r };
    for (const k of keys) (c[k] as unknown) = Number(c[k]);
    return c;
  });

/** Load everything for the signed-in user (only their rows — enforced by the database). */
export async function loadFromCloud(sb: SupabaseClient): Promise<FinanceData> {
  // First sign-in: creates the starting Cash account (₹0) and the standard categories. Safe to repeat.
  const { error: bootErr } = await sb.rpc('bootstrap_user');
  if (bootErr) throw bootErr;
  const [profile, accounts, categories, people, loans, transactions, budgets, recurring, planned] = await Promise.all([
    sb.from('profiles').select('*').maybeSingle(),
    fetchAll<FinanceData['accounts'][number]>(sb, 'accounts', 'created_at'),
    // Removed categories are loaded too, so old transactions still show their name.
    fetchAll<FinanceData['categories'][number]>(sb, 'categories', 'created_at', true),
    fetchAll<FinanceData['people'][number]>(sb, 'people', 'created_at'),
    fetchAll<FinanceData['loans'][number]>(sb, 'loans', 'created_at'),
    fetchAll<Transaction>(sb, 'transactions', 'occurred_on'),
    fetchAll<FinanceData['budgets'][number]>(sb, 'budgets', 'month'),
    fetchAll<FinanceData['recurring'][number]>(sb, 'recurring_rules', 'next_due_on'),
    // Older databases may not have this table yet (migration 0003) — treat as empty.
    fetchAll<FinanceData['planned_expenses'][number]>(sb, 'planned_expenses', 'due_on').catch(() => []),
  ]);
  if (profile.error) throw profile.error;
  return {
    profile: profile.data,
    accounts: num(accounts, ['opening_balance_paise']).sort((a, b) => a.sort_order - b.sort_order),
    categories: categories.sort((a, b) => a.sort_order - b.sort_order),
    people,
    loans,
    transactions: num(transactions, ['amount_paise']),
    budgets: num(budgets, ['amount_paise']),
    recurring: num(recurring, ['amount_paise']),
    planned_expenses: num(planned, ['amount_paise']),
  };
}

export class SyncRejected extends Error {}

/**
 * Upload a batch of changes. Throws SyncRejected when the database refused
 * them (a rule was broken) and a normal Error when the network failed.
 */
export async function uploadChanges(sb: SupabaseClient, cs: ChangeSet): Promise<void> {
  const { error } = await sb.rpc('apply_changes', { payload: cs });
  if (!error) return;
  // PostgREST errors carry a code (e.g. P0001 raised by a rule, 23xxx constraint, 42501 security).
  const code = (error as { code?: string }).code ?? '';
  const temporary = !code || /fetch|network|timeout/i.test(error.message) || code.startsWith('PGRST3'); // no connection / login refresh
  if (temporary) throw new Error(error.message);
  throw new SyncRejected(error.message);
}

/**
 * First sign-in after using the app in phone mode: if this cloud account is
 * brand new (no accounts yet) and the phone has real records, upload them
 * all in one database transaction. Returns true when imported.
 * An account that already has data is never touched.
 */
export async function importPhoneData(sb: SupabaseClient, phone: FinanceData): Promise<boolean> {
  const hasRecords = phone.transactions.length > 0 || phone.loans.length > 0 || phone.people.length > 0;
  if (!hasRecords) return false;
  const { data, error } = await sb.from('accounts').select('id').limit(1);
  if (error) throw error;
  if (data && data.length > 0) return false;
  await uploadChanges(sb, {
    accounts: phone.accounts,
    categories: phone.categories,
    people: phone.people,
    loans: phone.loans,
    transactions: phone.transactions,
  });
  return true;
}
