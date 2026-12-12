// The MyFinance calculation engine.
// Pure functions over the stored rows — the same rules as the database
// views in supabase/migrations/0001_foundation.sql. All maths is done on
// integer paise, so there is never any floating-point rounding error.

import { addDays, addMonths, daysBetween, daysInMonth, isBetween, monthEnd, monthStart } from './dates';
import type { Account, Budget, Category, FinanceData, ISODate, Loan, LoanDirection, Transaction, TxnType } from './types';

const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);

/** How a transaction changes the balance of `accountId` (paise, signed). */
export function accountEffect(t: Transaction, accountId: string): number {
  if (t.deleted_at) return 0;
  let delta = 0;
  if (t.account_id === accountId) {
    switch (t.type) {
      case 'income':
      case 'borrow':
      case 'lend_collection':
      case 'adjustment_in':
        delta += t.amount_paise;
        break;
      case 'expense':
      case 'lend':
      case 'borrow_repayment':
      case 'adjustment_out':
      case 'transfer':
        delta -= t.amount_paise;
        break;
      case 'settlement':
        break; // settlements never move money
    }
  }
  if (t.type === 'transfer' && t.to_account_id === accountId) delta += t.amount_paise;
  return delta;
}

export function accountBalance(account: Account, txns: Transaction[]): number {
  let bal = account.opening_balance_paise;
  for (const t of txns) bal += accountEffect(t, account.id);
  return bal;
}

export function accountBalances(accounts: Account[], txns: Transaction[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const a of live(accounts)) map.set(a.id, a.opening_balance_paise);
  for (const t of live(txns)) {
    for (const id of [t.account_id, t.to_account_id]) {
      if (id && map.has(id)) map.set(id, map.get(id)! + accountEffect(t, id));
    }
  }
  return map;
}

export function totalBalance(accounts: Account[], txns: Transaction[]): number {
  let sum = 0;
  for (const v of accountBalances(accounts, txns).values()) sum += v;
  return sum;
}

/** Sum of one transaction type inside a date range (inclusive). */
export function sumType(txns: Transaction[], type: TxnType, from: ISODate, to: ISODate): number {
  let sum = 0;
  for (const t of txns) {
    if (!t.deleted_at && t.type === type && isBetween(t.occurred_on, from, to)) sum += t.amount_paise;
  }
  return sum;
}

export interface PeriodSummary {
  income: number;
  expense: number;
  net: number; // income − expense (loans, transfers & adjustments excluded)
  borrowed: number;
  repaid: number;
  lent: number;
  collected: number;
}

export function periodSummary(txns: Transaction[], from: ISODate, to: ISODate): PeriodSummary {
  const income = sumType(txns, 'income', from, to);
  const expense = sumType(txns, 'expense', from, to);
  return {
    income,
    expense,
    net: income - expense,
    borrowed: sumType(txns, 'borrow', from, to),
    repaid: sumType(txns, 'borrow_repayment', from, to),
    lent: sumType(txns, 'lend', from, to),
    collected: sumType(txns, 'lend_collection', from, to),
  };
}

export interface LoanBalance {
  loan: Loan;
  principal: number;
  repaid: number;
  settled: number;
  outstanding: number;
}

export function loanBalance(loan: Loan, txns: Transaction[]): LoanBalance {
  let principal = 0;
  let repaid = 0;
  let settled = 0;
  for (const t of txns) {
    if (t.deleted_at || t.loan_id !== loan.id) continue;
    if (t.type === 'borrow' || t.type === 'lend') principal += t.amount_paise;
    else if (t.type === 'borrow_repayment' || t.type === 'lend_collection') repaid += t.amount_paise;
    else if (t.type === 'settlement') settled += t.amount_paise;
  }
  return { loan, principal, repaid, settled, outstanding: principal - repaid - settled };
}

/** Total still outstanding across all loans in one direction. */
export function outstandingTotal(loans: Loan[], txns: Transaction[], direction: LoanDirection): number {
  let sum = 0;
  for (const l of live(loans)) if (l.direction === direction) sum += loanBalance(l, txns).outstanding;
  return sum;
}

/** Net worth = money in accounts + money others owe me − money I owe. */
export function netWorth(data: Pick<FinanceData, 'accounts' | 'loans' | 'transactions'>): number {
  return (
    totalBalance(data.accounts, data.transactions) +
    outstandingTotal(data.loans, data.transactions, 'lent') -
    outstandingTotal(data.loans, data.transactions, 'borrowed')
  );
}

export interface CategorySlice {
  categoryId: string | null;
  amount: number;
}

/** Expense (or income) per top-level category, largest first. */
export function byCategory(
  txns: Transaction[],
  categories: Category[],
  type: 'expense' | 'income',
  from: ISODate,
  to: ISODate,
): CategorySlice[] {
  const parentOf = new Map(categories.map((c) => [c.id, c.parent_id ?? c.id]));
  const sums = new Map<string | null, number>();
  for (const t of txns) {
    if (t.deleted_at || t.type !== type || !isBetween(t.occurred_on, from, to)) continue;
    const key = t.category_id ? (parentOf.get(t.category_id) ?? t.category_id) : null;
    sums.set(key, (sums.get(key) ?? 0) + t.amount_paise);
  }
  return [...sums.entries()].map(([categoryId, amount]) => ({ categoryId, amount })).sort((a, b) => b.amount - a.amount);
}

/** Expense per day for every day in [from, to]. */
export function dailyExpenses(txns: Transaction[], from: ISODate, to: ISODate): { date: ISODate; amount: number }[] {
  const n = daysBetween(from, to) + 1;
  const out = Array.from({ length: n }, (_, i) => ({ date: addDays(from, i), amount: 0 }));
  const index = new Map(out.map((d, i) => [d.date, i]));
  for (const t of txns) {
    if (t.deleted_at || t.type !== 'expense') continue;
    const i = index.get(t.occurred_on);
    if (i !== undefined) out[i].amount += t.amount_paise;
  }
  return out;
}

/** Income & expense for the last `count` months ending with the month of `ref`. */
export function monthlyTotals(txns: Transaction[], ref: ISODate, count: number) {
  const out: { month: ISODate; income: number; expense: number }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const m = addMonths(ref, -i);
    const s = periodSummary(txns, m, monthEnd(m));
    out.push({ month: m, income: s.income, expense: s.expense });
  }
  return out;
}

export interface BudgetProgress {
  budget: Budget;
  spent: number;
  remaining: number;
  /** 0–100+ (can exceed 100 when over budget) */
  percent: number;
  /** Expected % used by today if spending evenly through the month */
  pacePercent: number;
}

export function budgetProgress(
  budgets: Budget[],
  txns: Transaction[],
  categories: Category[],
  ref: ISODate,
): BudgetProgress[] {
  const month = monthStart(ref);
  const end = monthEnd(ref);
  const parentOf = new Map(categories.map((c) => [c.id, c.parent_id ?? c.id]));
  const pacePercent = Math.round((Number(ref.slice(8, 10)) / daysInMonth(ref)) * 100);
  return live(budgets)
    .filter((b) => b.month === month)
    .map((b) => {
      let spent = 0;
      for (const t of txns) {
        if (t.deleted_at || t.type !== 'expense' || !isBetween(t.occurred_on, month, end)) continue;
        const top = t.category_id ? (parentOf.get(t.category_id) ?? t.category_id) : null;
        if (b.category_id === null || b.category_id === top) spent += t.amount_paise;
      }
      // integer maths: percent rounded down
      const percent = Math.floor((spent * 100) / b.amount_paise);
      return { budget: b, spent, remaining: b.amount_paise - spent, percent, pacePercent };
    });
}

/** Everything the Home screen shows, computed from real records. */
export function dashboardSummary(data: FinanceData, ref: ISODate) {
  const from = monthStart(ref);
  const to = monthEnd(ref);
  const month = periodSummary(data.transactions, from, to);
  return {
    totalBalance: totalBalance(data.accounts, data.transactions),
    todayExpense: sumType(data.transactions, 'expense', ref, ref),
    month,
    borrowedOutstanding: outstandingTotal(data.loans, data.transactions, 'borrowed'),
    lentOutstanding: outstandingTotal(data.loans, data.transactions, 'lent'),
    netWorth: netWorth(data),
    categories: byCategory(data.transactions, data.categories, 'expense', from, to),
    daily: dailyExpenses(data.transactions, from, ref),
    budgets: budgetProgress(data.budgets, data.transactions, data.categories, ref),
    recent: live(data.transactions)
      .slice()
      .sort((a, b) => (a.occurred_on === b.occurred_on ? b.created_at.localeCompare(a.created_at) : b.occurred_on.localeCompare(a.occurred_on)))
      .slice(0, 6),
    upcoming: live(data.recurring)
      .filter((r) => r.is_active && daysBetween(ref, r.next_due_on) <= 14)
      .sort((a, b) => a.next_due_on.localeCompare(b.next_due_on))
      .slice(0, 4),
  };
}
