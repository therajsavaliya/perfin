// What a brand-new MyFinance starts with: one Cash account and the
// default income/expense categories. Same as bootstrap_user() in the
// database migration, so a future cloud sync can line up with it.
import { today } from './dates';
import { newId } from './ids';
import type { Category, FinanceData } from './types';

/** Make sure data saved by an older version has every list (missing → empty). */
export function withAllFields(d: Partial<FinanceData>): FinanceData {
  return {
    profile: d.profile ?? null,
    accounts: d.accounts ?? [],
    categories: d.categories ?? [],
    people: (d.people ?? []).map((p) => ({ ...p, aliases: p.aliases ?? [], created_at: p.created_at ?? new Date().toISOString() })),
    loans: (d.loans ?? []).map((l) => ({ ...l, notes: l.notes ?? null, created_at: l.created_at ?? new Date().toISOString() })),
    transactions: d.transactions ?? [],
    budgets: d.budgets ?? [],
    recurring: d.recurring ?? [],
    planned_expenses: d.planned_expenses ?? [],
  };
}

const EXPENSE: [string, string, string][] = [
  ['Food', 'ખોરાક', 'food'],
  ['Petrol', 'પેટ્રોલ', 'fuel'],
  ['Travel', 'મુસાફરી', 'travel'],
  ['Shopping', 'ખરીદી', 'shopping'],
  ['Rent', 'ભાડું', 'home'],
  ['Education', 'શિક્ષણ', 'education'],
  ['Bills', 'બિલ', 'bills'],
  ['Entertainment', 'મનોરંજન', 'entertainment'],
  ['Healthcare', 'આરોગ્ય', 'health'],
  ['Personal', 'વ્યક્તિગત', 'personal'],
  ['Other', 'અન્ય', 'other'],
];
const INCOME: [string, string, string][] = [
  ['Salary', 'પગાર', 'salary'],
  ['Freelancing', 'ફ્રીલાન્સિંગ', 'freelance'],
  ['Business', 'વ્યવસાય', 'business'],
  ['Gift', 'ભેટ', 'gift'],
  ['Interest', 'વ્યાજ', 'interest'],
  ['Other', 'અન્ય', 'other'],
];

export function createInitialData(): FinanceData {
  const cashId = newId();
  const cat = (kind: 'income' | 'expense') => ([name, name_gu, icon]: [string, string, string], i: number): Category => ({
    id: newId(), kind, parent_id: null, name, name_gu, icon, color: null, sort_order: icon === 'other' ? 99 : i + 1, deleted_at: null,
  });
  return {
    profile: { id: 'local', display_name: null, language: 'en', default_expense_account_id: cashId, default_income_account_id: cashId },
    accounts: [
      { id: cashId, name: 'Cash', kind: 'cash', opening_balance_paise: 0, opening_date: today(), icon: 'wallet', sort_order: 0, is_archived: false, deleted_at: null },
    ],
    categories: [...EXPENSE.map(cat('expense')), ...INCOME.map(cat('income'))],
    people: [],
    loans: [],
    transactions: [],
    budgets: [],
    recurring: [],
    planned_expenses: [],
  };
}
