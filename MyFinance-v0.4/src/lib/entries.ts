// v0.6: edit / delete income & expense entries, Cash + UPI accounts, search.
import { newId } from './ids';
import type { Account, FinanceData, ISODate, Transaction } from './types';

export type EntryErrorCode = 'not_found' | 'not_editable' | 'amount' | 'category' | 'account' | 'date';
export class EntryError extends Error {
  code: EntryErrorCode;
  constructor(code: EntryErrorCode) {
    super(code);
    this.code = code;
  }
}

/** Only plain income / expense entries are edited here (loans have their own screens). */
export const isEditable = (t: Transaction) => !t.deleted_at && (t.type === 'income' || t.type === 'expense') && !t.loan_id;

export interface EntryEdit {
  id: string;
  type: 'income' | 'expense';
  amount_paise: number;
  occurred_on: ISODate;
  account_id: string;
  category_id: string;
  description: string | null;
  notes: string | null;
}

function liveTxn(data: FinanceData, id: string): Transaction {
  const t = data.transactions.find((x) => x.id === id && !x.deleted_at);
  if (!t) throw new EntryError('not_found');
  if (!isEditable(t)) throw new EntryError('not_editable');
  return t;
}

export function updateEntry(data: FinanceData, e: EntryEdit): FinanceData {
  liveTxn(data, e.id);
  if (!Number.isSafeInteger(e.amount_paise) || e.amount_paise <= 0) throw new EntryError('amount');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.occurred_on)) throw new EntryError('date');
  if (!data.accounts.some((a) => a.id === e.account_id && !a.deleted_at)) throw new EntryError('account');
  const cat = data.categories.find((c) => c.id === e.category_id);
  if (!cat || cat.kind !== e.type) throw new EntryError('category');
  return {
    ...data,
    transactions: data.transactions.map((t) =>
      t.id === e.id
        ? {
            ...t, type: e.type, amount_paise: e.amount_paise, occurred_on: e.occurred_on, account_id: e.account_id,
            category_id: e.category_id, description: e.description?.trim() || null, notes: e.notes?.trim() || null,
          }
        : t,
    ),
  };
}

/** Soft delete. If the entry came from a planned expense, that plan goes back to "planned". */
export function deleteEntry(data: FinanceData, id: string, now = new Date().toISOString()): FinanceData {
  liveTxn(data, id);
  return {
    ...data,
    transactions: data.transactions.map((t) => (t.id === id ? { ...t, deleted_at: now } : t)),
    planned_expenses: data.planned_expenses.map((p) =>
      p.paid_transaction_id === id && !p.deleted_at ? { ...p, status: 'planned', paid_transaction_id: null } : p,
    ),
  };
}

const live = (a: Account) => !a.deleted_at && !a.is_archived;

/** Make sure a Cash and a UPI account exist. Returns the same object when nothing is missing. */
export function ensureCashUpi(data: FinanceData, today: ISODate): FinanceData {
  const accts = data.accounts.filter(live);
  const hasCash = accts.some((a) => a.kind === 'cash');
  const hasUpi = accts.some((a) => a.kind === 'upi' || a.name.trim().toLowerCase() === 'upi');
  if (hasCash && hasUpi) return data;
  const add: Account[] = [];
  const next = Math.max(0, ...data.accounts.map((a) => a.sort_order)) + 1;
  if (!hasCash) add.push({ id: newId(), name: 'Cash', kind: 'cash', opening_balance_paise: 0, opening_date: today, icon: 'wallet', sort_order: 0, is_archived: false, deleted_at: null });
  if (!hasUpi) add.push({ id: newId(), name: 'UPI', kind: 'upi', opening_balance_paise: 0, opening_date: today, icon: 'phone', sort_order: next, is_archived: false, deleted_at: null });
  return { ...data, accounts: [...data.accounts, ...add] };
}

/** Cash first, then UPI, then anything else. */
export function entryAccounts(data: FinanceData): Account[] {
  const rank = (a: Account) => (a.kind === 'cash' ? 0 : a.kind === 'upi' ? 1 : 2);
  return data.accounts.filter(live).sort((a, b) => rank(a) - rank(b) || a.sort_order - b.sort_order);
}

/** Free-text search over description, notes, category (both languages), account, person, amount and date. */
export function searchEntries(data: FinanceData, query: string): Transaction[] {
  const q = query.normalize('NFC').trim().toLowerCase();
  const all = data.transactions.filter((t) => !t.deleted_at);
  if (!q) return all;
  const words = q.split(/\s+/);
  const digits = q.replace(/[₹,\s]/g, '');
  const amountQuery = /^\d+(\.\d{1,2})?$/.test(digits) ? Math.round(parseFloat(digits) * 100) : null;
  return all.filter((t) => {
    if (amountQuery !== null && t.amount_paise === amountQuery) return true;
    const cat = data.categories.find((c) => c.id === t.category_id);
    const acc = data.accounts.find((a) => a.id === t.account_id);
    const person = data.people.find((p) => p.id === t.person_id);
    const hay = [t.description, t.notes, cat?.name, cat?.name_gu, acc?.name, person?.name, t.occurred_on, String(t.amount_paise / 100)]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
