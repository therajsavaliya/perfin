import { describe, expect, it } from 'vitest';
import { createInitialData } from '../src/lib/defaults';
import { periodSummary, totalBalance, dashboardSummary } from '../src/lib/finance';
import { newId } from '../src/lib/ids';
import {
  deleteLoan,
  deleteRepayment,
  LoanError,
  loansOverview,
  loanView,
  personLedger,
  saveLoan,
  saveRepayment,
  type LoanInput,
} from '../src/lib/loans';
import type { FinanceData } from '../src/lib/types';

const R = (rupees: number) => rupees * 100;
const REF = '2026-12-10';

function fresh(): FinanceData {
  return createInitialData();
}
const cash = (d: FinanceData) => d.accounts[0].id;

function loanInput(d: FinanceData, over: Partial<LoanInput>): LoanInput {
  return {
    id: newId(), direction: 'borrowed', personName: 'Amit', amount_paise: R(10000), started_on: '2026-12-01',
    due_on: null, purpose: null, notes: null, account_id: cash(d), ...over,
  };
}
function repay(d: FinanceData, loanId: string, rupees: number, date = '2026-12-05', id = newId()) {
  return saveRepayment(d, { id, loan_id: loanId, amount_paise: R(rupees), occurred_on: date, account_id: cash(d), notes: null });
}
function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(LoanError);
    expect((e as LoanError).code).toBe(code);
    return e as LoanError;
  }
  throw new Error(`expected LoanError ${code}`);
}

describe('borrowing', () => {
  it('borrow ₹10,000, repay ₹3,000 then ₹2,000 → ₹5,000 remaining', () => {
    let d = fresh();
    const inp = loanInput(d, {});
    d = saveLoan(d, inp);
    d = repay(d, inp.id, 3000, '2026-12-03');
    d = repay(d, inp.id, 2000, '2026-12-08');
    const v = loanView(d, d.loans[0], REF);
    expect(v.principal).toBe(R(10000));
    expect(v.repaid).toBe(R(5000));
    expect(v.outstanding).toBe(R(5000));
    expect(v.status).toBe('open');
    expect(v.repayments.map((t) => t.occurred_on)).toEqual(['2026-12-03', '2026-12-08']);
  });

  it('marks the loan Settled once fully repaid, with the settle date', () => {
    let d = fresh();
    const inp = loanInput(d, {});
    d = saveLoan(d, inp);
    d = repay(d, inp.id, 4000, '2026-12-03');
    d = repay(d, inp.id, 6000, '2026-12-09');
    const v = loanView(d, d.loans[0], REF);
    expect(v.outstanding).toBe(0);
    expect(v.status).toBe('settled');
    expect(v.settledOn).toBe('2026-12-09');
  });

  it('blocks paying back more than is outstanding (no negative balance)', () => {
    let d = fresh();
    const inp = loanInput(d, {});
    d = saveLoan(d, inp);
    d = repay(d, inp.id, 7000);
    const err = expectCode(() => repay(d, inp.id, 3001), 'overpay');
    expect(err.limitPaise).toBe(R(3000));
    d = repay(d, inp.id, 3000);
    expectCode(() => repay(d, inp.id, 1), 'settled');
  });

  it('saving the same repayment twice does not duplicate it', () => {
    let d = fresh();
    const inp = loanInput(d, {});
    d = saveLoan(d, inp);
    const id = newId();
    d = repay(d, inp.id, 1000, '2026-12-05', id);
    d = repay(d, inp.id, 1000, '2026-12-05', id);
    expect(loanView(d, d.loans[0], REF).repaid).toBe(R(1000));
    expect(d.transactions.filter((t) => t.id === id)).toHaveLength(1);
  });

  it('saving the same loan form twice does not duplicate the loan', () => {
    let d = fresh();
    const inp = loanInput(d, {});
    d = saveLoan(d, inp);
    d = saveLoan(d, inp);
    expect(d.loans).toHaveLength(1);
    expect(d.transactions.filter((t) => t.type === 'borrow')).toHaveLength(1);
  });

  it('editing a repayment recalculates, and cannot push past the principal', () => {
    let d = fresh();
    const inp = loanInput(d, {});
    d = saveLoan(d, inp);
    const id = newId();
    d = repay(d, inp.id, 3000, '2026-12-03', id);
    d = repay(d, inp.id, 2000);
    d = repay(d, inp.id, 4000, '2026-12-03', id); // edit 3000 → 4000
    expect(loanView(d, d.loans[0], REF).outstanding).toBe(R(4000));
    expectCode(() => repay(d, inp.id, 8001, '2026-12-03', id), 'overpay');
    d = repay(d, inp.id, 8000, '2026-12-03', id); // exactly settles
    expect(loanView(d, d.loans[0], REF).status).toBe('settled');
  });

  it('deleting a repayment puts it back into the balance', () => {
    let d = fresh();
    const inp = loanInput(d, {});
    d = saveLoan(d, inp);
    const id = newId();
    d = repay(d, inp.id, 3000, '2026-12-03', id);
    d = deleteRepayment(d, id);
    expect(loanView(d, d.loans[0], REF).outstanding).toBe(R(10000));
  });

  it('editing the loan amount below what is repaid is blocked', () => {
    let d = fresh();
    const inp = loanInput(d, {});
    d = saveLoan(d, inp);
    d = repay(d, inp.id, 6000);
    const err = expectCode(() => saveLoan(d, { ...inp, amount_paise: R(5000) }), 'below_repaid');
    expect(err.limitPaise).toBe(R(6000));
    d = saveLoan(d, { ...inp, amount_paise: R(12000) });
    expect(loanView(d, d.loans[0], REF).outstanding).toBe(R(6000));
  });

  it('rejects bad input', () => {
    const d = fresh();
    expectCode(() => saveLoan(d, loanInput(d, { personName: '   ' })), 'person');
    expectCode(() => saveLoan(d, loanInput(d, { amount_paise: 0 })), 'amount');
    expectCode(() => saveLoan(d, loanInput(d, { due_on: '2026-11-01' })), 'due_before_start');
    const inp = loanInput(d, {});
    const d2 = saveLoan(d, inp);
    expectCode(() => repay(d2, inp.id, 100, '2026-11-30'), 'date_before_start');
  });

  it('deleting a loan removes it and its repayments from every total', () => {
    let d = fresh();
    const inp = loanInput(d, {});
    d = saveLoan(d, inp);
    d = repay(d, inp.id, 1000);
    d = deleteLoan(d, inp.id);
    const o = loansOverview(d, REF);
    expect(o.totalBorrowed).toBe(0);
    expect(o.payable).toBe(0);
    expect(totalBalance(d.accounts, d.transactions)).toBe(0);
  });
});

describe('lending, people and overview', () => {
  function sample() {
    let d = fresh();
    const rahul = loanInput(d, { direction: 'lent', personName: 'Rahul', amount_paise: R(5000), due_on: '2026-12-05' });
    d = saveLoan(d, rahul);
    d = repay(d, rahul.id, 2000);
    const amit = loanInput(d, { direction: 'borrowed', personName: 'Amit', amount_paise: R(10000), due_on: '2026-12-25' });
    d = saveLoan(d, amit);
    d = repay(d, amit.id, 4000);
    return { d, rahul, amit };
  }

  it('Rahul ledger: lent 5,000, returned 2,000, owes 3,000', () => {
    const { d } = sample();
    const p = d.people.find((x) => x.name === 'Rahul')!;
    const l = personLedger(d, p.id, REF)!;
    expect([l.lent, l.received, l.theyOwe]).toEqual([R(5000), R(2000), R(3000)]);
    expect(l.borrowed).toBe(0);
    expect(l.history).toHaveLength(2);
  });

  it('Amit ledger: borrowed 10,000, repaid 4,000, I owe 6,000', () => {
    const { d } = sample();
    const p = d.people.find((x) => x.name === 'Amit')!;
    const l = personLedger(d, p.id, REF)!;
    expect([l.borrowed, l.repaid, l.iOwe, l.net]).toEqual([R(10000), R(4000), R(6000), -R(6000)]);
  });

  it('same person typed differently is one person; both directions allowed', () => {
    let { d } = sample();
    d = saveLoan(d, loanInput(d, { personName: '  rahul ', direction: 'borrowed', amount_paise: R(1000) }));
    expect(d.people.filter((p) => p.name.toLowerCase() === 'rahul')).toHaveLength(1);
    const p = d.people.find((x) => x.name === 'Rahul')!;
    const l = personLedger(d, p.id, REF)!;
    expect(l.theyOwe).toBe(R(3000));
    expect(l.iOwe).toBe(R(1000));
    expect(l.net).toBe(R(2000)); // shown, never auto-offset
  });

  it('summary cards, overdue and upcoming', () => {
    const { d } = sample();
    const o = loansOverview(d, REF);
    expect(o.totalBorrowed).toBe(R(10000));
    expect(o.totalLent).toBe(R(5000));
    expect(o.payable).toBe(R(6000));
    expect(o.receivable).toBe(R(3000));
    expect(o.overdue.map((v) => v.person?.name)).toEqual(['Rahul']); // due 5 Dec
    expect(o.upcoming.map((v) => v.person?.name)).toEqual(['Amit']); // due 25 Dec
    expect(o.people).toHaveLength(2);
  });

  it('borrowing/lending never counts as income or expense, and repayments are not counted again', () => {
    const { d } = sample();
    const s = periodSummary(d.transactions, '2026-12-01', '2026-12-31');
    expect(s.income).toBe(0);
    expect(s.expense).toBe(0);
    // Cash: −5000 lent +2000 back +10000 borrowed −4000 repaid = 3000
    expect(totalBalance(d.accounts, d.transactions)).toBe(R(3000));
    const dash = dashboardSummary(d, REF);
    expect(dash.borrowedOutstanding).toBe(R(6000));
    expect(dash.lentOutstanding).toBe(R(3000));
  });

  it('Gujarati names are stored exactly', () => {
    let d = fresh();
    d = saveLoan(d, loanInput(d, { personName: 'ભાઈ' }));
    expect(d.people[0].name).toBe('ભાઈ');
  });
});
