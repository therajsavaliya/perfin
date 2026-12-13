// Planned (future) expenses — notes about money you expect to spend.
// They never change balances or expense totals until "Mark as paid",
// which creates one real expense transaction and links it.
import { daysBetween } from './dates';
import { newId } from './ids';
import type { FinanceData, ISODate, PlannedExpense, Transaction } from './types';

export type PlannedErrorCode = 'title' | 'amount' | 'date' | 'account' | 'not_found' | 'already_paid';
export class PlannedError extends Error {
  code: PlannedErrorCode;
  constructor(code: PlannedErrorCode) {
    super(code);
    this.code = code;
  }
}

export interface PlannedInput {
  id: string;
  title: string;
  amount_paise: number;
  due_on: ISODate;
  category_id: string | null;
  notes: string | null;
}

export function savePlanned(data: FinanceData, input: PlannedInput, now = new Date().toISOString()): FinanceData {
  const title = input.title.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!title) throw new PlannedError('title');
  if (!Number.isSafeInteger(input.amount_paise) || input.amount_paise <= 0) throw new PlannedError('amount');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.due_on)) throw new PlannedError('date');
  const notes = input.notes?.trim() || null;
  const existing = data.planned_expenses.find((p) => p.id === input.id && !p.deleted_at);
  if (existing) {
    if (existing.status === 'paid') throw new PlannedError('already_paid');
    return {
      ...data,
      planned_expenses: data.planned_expenses.map((p) =>
        p.id === input.id ? { ...p, title, amount_paise: input.amount_paise, due_on: input.due_on, category_id: input.category_id, notes } : p,
      ),
    };
  }
  const row: PlannedExpense = {
    id: input.id, title, amount_paise: input.amount_paise, due_on: input.due_on, category_id: input.category_id,
    notes, status: 'planned', paid_transaction_id: null, created_at: now, deleted_at: null,
  };
  return { ...data, planned_expenses: [...data.planned_expenses, row] };
}

export function deletePlanned(data: FinanceData, id: string, now = new Date().toISOString()): FinanceData {
  if (!data.planned_expenses.some((p) => p.id === id)) throw new PlannedError('not_found');
  return { ...data, planned_expenses: data.planned_expenses.map((p) => (p.id === id ? { ...p, deleted_at: now } : p)) };
}

/** Turn a plan into a real expense. Saving twice never creates two expenses. */
export function markPlannedPaid(
  data: FinanceData,
  id: string,
  pay: { account_id: string; occurred_on: ISODate; amount_paise: number },
  now = new Date().toISOString(),
): FinanceData {
  const plan = data.planned_expenses.find((p) => p.id === id && !p.deleted_at);
  if (!plan) throw new PlannedError('not_found');
  if (plan.status === 'paid') return data;
  if (!Number.isSafeInteger(pay.amount_paise) || pay.amount_paise <= 0) throw new PlannedError('amount');
  if (!data.accounts.some((a) => a.id === pay.account_id && !a.deleted_at)) throw new PlannedError('account');
  const txn: Transaction = {
    id: newId(), type: 'expense', amount_paise: pay.amount_paise, occurred_on: pay.occurred_on, account_id: pay.account_id,
    to_account_id: null, category_id: plan.category_id, person_id: null, loan_id: null, settlement_id: null,
    description: plan.title, notes: plan.notes, source: 'form', created_at: now, deleted_at: null,
  };
  return {
    ...data,
    transactions: [txn, ...data.transactions],
    planned_expenses: data.planned_expenses.map((p) => (p.id === id ? { ...p, status: 'paid', paid_transaction_id: txn.id } : p)),
  };
}

export interface PlannedView {
  plan: PlannedExpense;
  daysToDue: number;
  overdue: boolean;
}

/** Open plans, soonest first. */
export function openPlans(data: FinanceData, ref: ISODate): PlannedView[] {
  return data.planned_expenses
    .filter((p) => !p.deleted_at && p.status === 'planned')
    .map((plan) => {
      const daysToDue = daysBetween(ref, plan.due_on);
      return { plan, daysToDue, overdue: daysToDue < 0 };
    })
    .sort((a, b) => a.plan.due_on.localeCompare(b.plan.due_on));
}

export function paidPlans(data: FinanceData): PlannedExpense[] {
  return data.planned_expenses
    .filter((p) => !p.deleted_at && p.status === 'paid')
    .sort((a, b) => b.due_on.localeCompare(a.due_on));
}

/** Total of open plans due on or before `until`. */
export function plannedTotal(data: FinanceData, ref: ISODate, until: ISODate): number {
  return openPlans(data, ref).filter((v) => v.plan.due_on <= until).reduce((s, v) => s + v.plan.amount_paise, 0);
}
