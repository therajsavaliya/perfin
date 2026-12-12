import { describe, expect, it } from 'vitest';
import {
  accountBalances,
  budgetProgress,
  byCategory,
  dashboardSummary,
  loanBalance,
  netWorth,
  outstandingTotal,
  periodSummary,
  totalBalance,
} from '../src/lib/finance';
import { formatPaise, formatPaiseCompact, parseRupeesToPaise } from '../src/lib/money';
import type { Account, Budget, Category, FinanceData, Loan, Transaction, TxnType } from '../src/lib/types';

let n = 0;
const acc = (id: string, opening = 0): Account => ({
  id, name: id, kind: 'cash', opening_balance_paise: opening, opening_date: '2026-01-01',
  icon: null, sort_order: 0, is_archived: false, deleted_at: null,
});
const txn = (type: TxnType, rupees: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: `t${++n}`, type, amount_paise: Math.round(rupees * 100), occurred_on: '2026-12-05',
  account_id: 'cash', to_account_id: null, category_id: null, person_id: null, loan_id: null,
  settlement_id: null, description: null, notes: null, source: 'form',
  created_at: `2026-12-05T10:00:${String(n % 60).padStart(2, '0')}Z`, deleted_at: null, ...extra,
});
const loan = (id: string, direction: 'borrowed' | 'lent'): Loan => ({
  id, person_id: 'brother', direction, purpose: null, started_on: '2026-12-01', due_on: null, deleted_at: null,
});

describe('money parsing & formatting', () => {
  it('parses rupees to integer paise without floating point', () => {
    expect(parseRupeesToPaise('500')).toBe(50000);
    expect(parseRupeesToPaise('1,250.5')).toBe(125050);
    expect(parseRupeesToPaise('₹ 0.10')).toBe(10);
    expect(parseRupeesToPaise('0.1')).toBe(10);
    expect(parseRupeesToPaise('૫૦૦')).toBe(50000); // Gujarati digits
    expect(parseRupeesToPaise('19.99')).toBe(1999);
  });
  it('rejects invalid amounts', () => {
    for (const bad of ['', '0', '-5', 'abc', '1.234', '1e5', '12.3.4']) expect(parseRupeesToPaise(bad)).toBeNull();
  });
  it('formats with Indian comma grouping', () => {
    expect(formatPaise(123456789)).toBe('₹12,34,567.89');
    expect(formatPaise(500000)).toBe('₹5,000');
    expect(formatPaise(10000000000)).toBe('₹10,00,00,000');
    expect(formatPaise(-25050)).toBe('−₹250.50');
    expect(formatPaise(99)).toBe('₹0.99');
    expect(formatPaiseCompact(12500000)).toBe('₹1.3L');
  });
  it('adds paise exactly (0.1 + 0.2 problem)', () => {
    const a = parseRupeesToPaise('0.1')!;
    const b = parseRupeesToPaise('0.2')!;
    expect(a + b).toBe(parseRupeesToPaise('0.3'));
  });
});

describe('accounting rules', () => {
  it('the borrow / spend / repay example from the requirements', () => {
    const L = loan('L1', 'borrowed');
    const txns = [
      txn('borrow', 5000, { loan_id: 'L1', person_id: 'brother' }),
      txn('expense', 1200, { category_id: 'petrol' }),
      txn('expense', 800, { category_id: 'food' }),
      txn('borrow_repayment', 1000, { loan_id: 'L1', person_id: 'brother' }),
    ];
    const s = periodSummary(txns, '2026-12-01', '2026-12-31');
    expect(s.borrowed).toBe(500000);
    expect(s.expense).toBe(200000); // ₹2,000 — not 3,000 or 6,000
    expect(s.repaid).toBe(100000);
    expect(s.income).toBe(0); // borrowing is NOT income
    expect(loanBalance(L, txns).outstanding).toBe(400000);
    // Cash: +5000 −2000 −1000 = 2000
    expect(totalBalance([acc('cash')], txns)).toBe(200000);
    // Net worth: 2000 cash − 4000 owed = −2000
    expect(netWorth({ accounts: [acc('cash')], loans: [L], transactions: txns })).toBe(-200000);
  });

  it('opening balance is not income', () => {
    const s = periodSummary([], '2026-01-01', '2026-12-31');
    expect(s.income).toBe(0);
    expect(totalBalance([acc('cash', 1000000)], [])).toBe(1000000);
  });

  it('transfers move money but are neither income nor expense', () => {
    const txns = [txn('transfer', 3000, { account_id: 'bank', to_account_id: 'cash' })];
    const bal = accountBalances([acc('cash', 0), acc('bank', 1000000)], txns);
    expect(bal.get('bank')).toBe(700000);
    expect(bal.get('cash')).toBe(300000);
    const s = periodSummary(txns, '2026-12-01', '2026-12-31');
    expect(s.income).toBe(0);
    expect(s.expense).toBe(0);
    expect(totalBalance([acc('cash'), acc('bank', 1000000)], txns)).toBe(1000000);
  });

  it('lending and partial collection', () => {
    const L = loan('L2', 'lent');
    const txns = [
      txn('lend', 2000, { loan_id: 'L2', person_id: 'brother' }),
      txn('lend_collection', 500, { loan_id: 'L2', person_id: 'brother' }),
    ];
    expect(loanBalance(L, txns).outstanding).toBe(150000);
    expect(periodSummary(txns, '2026-12-01', '2026-12-31').expense).toBe(0); // lending is NOT expense
    expect(totalBalance([acc('cash', 1000000)], txns)).toBe(850000);
  });

  it('settlement reduces both sides without moving money and without auto-offsetting', () => {
    const B = loan('B', 'borrowed');
    const Le = loan('Le', 'lent');
    const base = [
      txn('borrow', 5000, { loan_id: 'B', person_id: 'brother' }),
      txn('lend', 2000, { loan_id: 'Le', person_id: 'brother' }),
    ];
    // Before settlement both balances are shown separately
    expect(outstandingTotal([B, Le], base, 'borrowed')).toBe(500000);
    expect(outstandingTotal([B, Le], base, 'lent')).toBe(200000);
    const settled = [
      ...base,
      txn('settlement', 2000, { account_id: null, loan_id: 'B', person_id: 'brother', settlement_id: 'S1' }),
      txn('settlement', 2000, { account_id: null, loan_id: 'Le', person_id: 'brother', settlement_id: 'S1' }),
    ];
    expect(outstandingTotal([B, Le], settled, 'borrowed')).toBe(300000);
    expect(outstandingTotal([B, Le], settled, 'lent')).toBe(0);
    // cash unchanged by settlement
    expect(totalBalance([acc('cash')], settled)).toBe(totalBalance([acc('cash')], base));
  });

  it('reconciliation adjustments change balance but not income/expense', () => {
    const txns = [txn('adjustment_out', 50), txn('adjustment_in', 10)];
    expect(totalBalance([acc('cash', 10000)], txns)).toBe(6000);
    const s = periodSummary(txns, '2026-12-01', '2026-12-31');
    expect(s.income + s.expense).toBe(0);
  });

  it('deleted transactions are ignored everywhere', () => {
    const txns = [txn('expense', 100), txn('expense', 900, { deleted_at: '2026-12-06T00:00:00Z' })];
    expect(periodSummary(txns, '2026-12-01', '2026-12-31').expense).toBe(10000);
    expect(totalBalance([acc('cash', 100000)], txns)).toBe(90000);
  });

  it('respects date ranges', () => {
    const txns = [txn('expense', 100, { occurred_on: '2026-11-30' }), txn('expense', 200, { occurred_on: '2026-12-01' })];
    expect(periodSummary(txns, '2026-12-01', '2026-12-31').expense).toBe(20000);
  });
});

describe('categories & budgets', () => {
  const cats: Category[] = [
    { id: 'food', kind: 'expense', parent_id: null, name: 'Food', name_gu: null, icon: null, color: null, sort_order: 1, deleted_at: null },
    { id: 'snacks', kind: 'expense', parent_id: 'food', name: 'Snacks', name_gu: null, icon: null, color: null, sort_order: 1, deleted_at: null },
    { id: 'petrol', kind: 'expense', parent_id: null, name: 'Petrol', name_gu: null, icon: null, color: null, sort_order: 2, deleted_at: null },
  ];
  const txns = [
    txn('expense', 300, { category_id: 'food' }),
    txn('expense', 200, { category_id: 'snacks' }),
    txn('expense', 1000, { category_id: 'petrol' }),
  ];
  it('rolls sub-categories into their parent', () => {
    const slices = byCategory(txns, cats, 'expense', '2026-12-01', '2026-12-31');
    expect(slices).toEqual([
      { categoryId: 'petrol', amount: 100000 },
      { categoryId: 'food', amount: 50000 },
    ]);
  });
  it('computes budget usage', () => {
    const budgets: Budget[] = [
      { id: 'b1', category_id: 'food', month: '2026-12-01', amount_paise: 100000, deleted_at: null },
      { id: 'b2', category_id: null, month: '2026-12-01', amount_paise: 1000000, deleted_at: null },
    ];
    const [food, overall] = budgetProgress(budgets, txns, cats, '2026-12-10');
    expect(food.spent).toBe(50000);
    expect(food.percent).toBe(50);
    expect(food.remaining).toBe(50000);
    expect(overall.spent).toBe(150000);
    expect(overall.percent).toBe(15);
  });
});

describe('dashboard', () => {
  it('is all zero with no data', () => {
    const empty: FinanceData = { profile: null, accounts: [], categories: [], people: [], loans: [], transactions: [], budgets: [], recurring: [] };
    const d = dashboardSummary(empty, '2026-12-10');
    expect(d.totalBalance).toBe(0);
    expect(d.month.net).toBe(0);
    expect(d.recent).toEqual([]);
    expect(d.daily).toHaveLength(10);
  });
});
