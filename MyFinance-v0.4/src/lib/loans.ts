// Borrowing & Lending — all rules in one place, as pure functions.
//
// A loan (one "I Borrowed" or "I Lent" record) is stored as:
//   • a Loan row: person, direction, dates, purpose, notes
//   • one principal transaction: type 'borrow' or 'lend'
//   • any number of repayment transactions:
//       'borrow_repayment' (I paid back) or 'lend_collection' (I got back)
// Outstanding = principal − repayments, always worked out from these rows,
// so editing or deleting anything recalculates every balance automatically.
//
// None of these types is income or expense, so loans never change the
// income/expense figures — only account balances (money really moved).

import { daysBetween } from './dates';
import { loanBalance } from './finance';
import { newId } from './ids';
import type { FinanceData, ISODate, Loan, LoanDirection, Person, Transaction } from './types';

export type LoanErrorCode =
  | 'amount'
  | 'person'
  | 'account'
  | 'overpay'
  | 'below_repaid'
  | 'not_found'
  | 'date_before_start'
  | 'due_before_start'
  | 'settled';

export class LoanError extends Error {
  code: LoanErrorCode;
  /** the most that is allowed, when relevant (paise) */
  limitPaise?: number;
  constructor(code: LoanErrorCode, limitPaise?: number) {
    super(code);
    this.code = code;
    this.limitPaise = limitPaise;
  }
}

const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);
const principalType = (d: LoanDirection) => (d === 'borrowed' ? 'borrow' : 'lend');
const repayType = (d: LoanDirection) => (d === 'borrowed' ? 'borrow_repayment' : 'lend_collection');

export function normaliseName(s: string): string {
  return s.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/** Existing person whose name (or alias) matches, ignoring case and extra spaces. */
export function findPerson(data: FinanceData, name: string): Person | undefined {
  const n = normaliseName(name).toLowerCase();
  return live(data.people).find(
    (p) => normaliseName(p.name).toLowerCase() === n || p.aliases.some((a) => normaliseName(a).toLowerCase() === n),
  );
}

function blankTxn(): Omit<Transaction, 'id' | 'type' | 'amount_paise' | 'occurred_on' | 'created_at'> {
  return {
    account_id: null, to_account_id: null, category_id: null, person_id: null, loan_id: null,
    settlement_id: null, description: null, notes: null, source: 'form', deleted_at: null,
  };
}

// ---------------------------------------------------------------------
// Create / edit a loan
// ---------------------------------------------------------------------
export interface LoanInput {
  /** Created once when the form opens — saving twice can't duplicate. */
  id: string;
  direction: LoanDirection;
  personName: string;
  amount_paise: number;
  started_on: ISODate;
  due_on: ISODate | null;
  purpose: string | null;
  notes: string | null;
  account_id: string;
}

export function saveLoan(data: FinanceData, input: LoanInput, now = new Date().toISOString()): FinanceData {
  const name = normaliseName(input.personName);
  if (!name) throw new LoanError('person');
  if (!Number.isSafeInteger(input.amount_paise) || input.amount_paise <= 0) throw new LoanError('amount');
  if (!live(data.accounts).some((a) => a.id === input.account_id)) throw new LoanError('account');
  if (input.due_on && input.due_on < input.started_on) throw new LoanError('due_before_start');

  let people = data.people;
  let person = findPerson(data, name);
  if (!person) {
    person = { id: newId(), name, aliases: [], phone: null, created_at: now, deleted_at: null };
    people = [...people, person];
  }
  const personId = person.id;
  const purpose = input.purpose?.trim() || null;
  const notes = input.notes?.trim() || null;
  const existing = data.loans.find((l) => l.id === input.id && !l.deleted_at);

  if (!existing) {
    const loan: Loan = {
      id: input.id, person_id: personId, direction: input.direction, purpose, notes,
      started_on: input.started_on, due_on: input.due_on, created_at: now, deleted_at: null,
    };
    const principal: Transaction = {
      ...blankTxn(), id: newId(), type: principalType(input.direction), amount_paise: input.amount_paise,
      occurred_on: input.started_on, account_id: input.account_id, person_id: personId, loan_id: loan.id,
      description: purpose, notes, created_at: now,
    };
    return { ...data, people, loans: [...data.loans, loan], transactions: [principal, ...data.transactions] };
  }

  // Editing: the new amount may not fall below what is already repaid.
  const bal = loanBalance(existing, data.transactions);
  if (input.amount_paise < bal.repaid + bal.settled) throw new LoanError('below_repaid', bal.repaid + bal.settled);
  const loanTxns = live(data.transactions).filter((t) => t.loan_id === existing.id);
  if (loanTxns.some((t) => t.type === repayType(existing.direction) && t.occurred_on < input.started_on)) {
    throw new LoanError('date_before_start');
  }
  const loans = data.loans.map((l) =>
    l.id === existing.id ? { ...l, person_id: personId, purpose, notes, started_on: input.started_on, due_on: input.due_on } : l,
  );
  const transactions = data.transactions.map((t) => {
    if (t.loan_id !== existing.id || t.deleted_at) return t;
    if (t.type === principalType(existing.direction)) {
      return { ...t, amount_paise: input.amount_paise, occurred_on: input.started_on, account_id: input.account_id, person_id: personId, description: purpose, notes };
    }
    return { ...t, person_id: personId };
  });
  return { ...data, people, loans, transactions };
}

// ---------------------------------------------------------------------
// Repayments (I paid back) and collections (I received back)
// ---------------------------------------------------------------------
export interface RepaymentInput {
  id: string;
  loan_id: string;
  amount_paise: number;
  occurred_on: ISODate;
  account_id: string;
  notes: string | null;
}

/** How much more can be repaid on this loan, ignoring one repayment being edited. */
export function repayable(data: FinanceData, loanId: string, excludingTxnId?: string): number {
  const loan = data.loans.find((l) => l.id === loanId);
  if (!loan) return 0;
  return loanBalance(loan, data.transactions.filter((t) => t.id !== excludingTxnId)).outstanding;
}

export function saveRepayment(data: FinanceData, input: RepaymentInput, now = new Date().toISOString()): FinanceData {
  const loan = data.loans.find((l) => l.id === input.loan_id && !l.deleted_at);
  if (!loan) throw new LoanError('not_found');
  if (!Number.isSafeInteger(input.amount_paise) || input.amount_paise <= 0) throw new LoanError('amount');
  if (!live(data.accounts).some((a) => a.id === input.account_id)) throw new LoanError('account');
  if (input.occurred_on < loan.started_on) throw new LoanError('date_before_start');
  const max = repayable(data, loan.id, input.id);
  if (max <= 0 && !data.transactions.some((t) => t.id === input.id && !t.deleted_at)) throw new LoanError('settled');
  if (input.amount_paise > max) throw new LoanError('overpay', max);

  const notes = input.notes?.trim() || null;
  const existing = data.transactions.find((t) => t.id === input.id && !t.deleted_at);
  if (existing) {
    return {
      ...data,
      transactions: data.transactions.map((t) =>
        t.id === input.id ? { ...t, amount_paise: input.amount_paise, occurred_on: input.occurred_on, account_id: input.account_id, notes } : t,
      ),
    };
  }
  const txn: Transaction = {
    ...blankTxn(), id: input.id, type: repayType(loan.direction), amount_paise: input.amount_paise,
    occurred_on: input.occurred_on, account_id: input.account_id, person_id: loan.person_id, loan_id: loan.id,
    notes, created_at: now,
  };
  return { ...data, transactions: [txn, ...data.transactions] };
}

/** Deleting a repayment simply puts that amount back into the outstanding balance. */
export function deleteRepayment(data: FinanceData, txnId: string, now = new Date().toISOString()): FinanceData {
  const t = data.transactions.find((x) => x.id === txnId);
  if (!t || (t.type !== 'borrow_repayment' && t.type !== 'lend_collection')) throw new LoanError('not_found');
  return { ...data, transactions: data.transactions.map((x) => (x.id === txnId ? { ...x, deleted_at: now } : x)) };
}

/** Deleting a loan removes it and all of its repayments together. */
export function deleteLoan(data: FinanceData, loanId: string, now = new Date().toISOString()): FinanceData {
  if (!data.loans.some((l) => l.id === loanId)) throw new LoanError('not_found');
  return {
    ...data,
    loans: data.loans.map((l) => (l.id === loanId ? { ...l, deleted_at: now } : l)),
    transactions: data.transactions.map((t) => (t.loan_id === loanId && !t.deleted_at ? { ...t, deleted_at: now } : t)),
  };
}

// ---------------------------------------------------------------------
// Read-side views
// ---------------------------------------------------------------------
export type LoanStatus = 'settled' | 'overdue' | 'open';

export interface LoanView {
  loan: Loan;
  person: Person | undefined;
  principal: number;
  repaid: number;
  outstanding: number;
  status: LoanStatus;
  /** date of the last repayment, when settled */
  settledOn: ISODate | null;
  principalTxn: Transaction | undefined;
  /** oldest first */
  repayments: Transaction[];
  daysToDue: number | null;
}

export function loanView(data: FinanceData, loan: Loan, ref: ISODate): LoanView {
  const b = loanBalance(loan, data.transactions);
  const txns = live(data.transactions).filter((t) => t.loan_id === loan.id);
  const repayments = txns
    .filter((t) => t.type === repayType(loan.direction) || t.type === 'settlement')
    .sort((a, c) => a.occurred_on.localeCompare(c.occurred_on) || a.created_at.localeCompare(c.created_at));
  const outstanding = b.outstanding;
  const daysToDue = loan.due_on ? daysBetween(ref, loan.due_on) : null;
  const status: LoanStatus = outstanding <= 0 ? 'settled' : daysToDue !== null && daysToDue < 0 ? 'overdue' : 'open';
  return {
    loan,
    person: data.people.find((p) => p.id === loan.person_id),
    principal: b.principal,
    repaid: b.repaid + b.settled,
    outstanding,
    status,
    settledOn: status === 'settled' ? (repayments.at(-1)?.occurred_on ?? null) : null,
    principalTxn: txns.find((t) => t.type === principalType(loan.direction)),
    repayments,
    daysToDue,
  };
}

export function loanViews(data: FinanceData, ref: ISODate, direction?: LoanDirection): LoanView[] {
  return live(data.loans)
    .filter((l) => !direction || l.direction === direction)
    .map((l) => loanView(data, l, ref))
    .sort((a, b) => {
      // open/overdue first, then newest
      const s = (v: LoanView) => (v.status === 'settled' ? 1 : 0);
      return s(a) - s(b) || b.loan.started_on.localeCompare(a.loan.started_on) || b.loan.created_at.localeCompare(a.loan.created_at);
    });
}

export interface PersonLedger {
  person: Person;
  borrowed: number; // total I borrowed from them
  repaid: number; // total I paid back
  iOwe: number;
  lent: number; // total I lent them
  received: number; // total they returned
  theyOwe: number;
  /** positive = they owe me overall, negative = I owe them overall */
  net: number;
  loans: LoanView[];
  /** every borrowing/lending transaction with them, newest first */
  history: Transaction[];
}

export function personLedger(data: FinanceData, personId: string, ref: ISODate): PersonLedger | null {
  const person = data.people.find((p) => p.id === personId && !p.deleted_at);
  if (!person) return null;
  const views = loanViews(data, ref).filter((v) => v.loan.person_id === personId);
  const sum = (dir: LoanDirection, f: (v: LoanView) => number) => views.filter((v) => v.loan.direction === dir).reduce((s, v) => s + f(v), 0);
  const loanIds = new Set(views.map((v) => v.loan.id));
  const history = live(data.transactions)
    .filter((t) => t.loan_id && loanIds.has(t.loan_id))
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at));
  const iOwe = sum('borrowed', (v) => v.outstanding);
  const theyOwe = sum('lent', (v) => v.outstanding);
  return {
    person,
    borrowed: sum('borrowed', (v) => v.principal),
    repaid: sum('borrowed', (v) => v.repaid),
    iOwe,
    lent: sum('lent', (v) => v.principal),
    received: sum('lent', (v) => v.repaid),
    theyOwe,
    net: theyOwe - iOwe,
    loans: views,
    history,
  };
}

export interface LoansOverview {
  totalBorrowed: number;
  totalLent: number;
  payable: number; // still to pay back
  receivable: number; // still to receive
  overdue: LoanView[];
  /** due within the next 30 days */
  upcoming: LoanView[];
  /** people with something outstanding, biggest first */
  people: PersonLedger[];
  recent: Transaction[];
  count: number;
}

export function loansOverview(data: FinanceData, ref: ISODate): LoansOverview {
  const views = loanViews(data, ref);
  const by = (d: LoanDirection, f: (v: LoanView) => number) => views.filter((v) => v.loan.direction === d).reduce((s, v) => s + f(v), 0);
  const loanIds = new Set(views.map((v) => v.loan.id));
  const peopleIds = [...new Set(views.map((v) => v.loan.person_id))];
  return {
    totalBorrowed: by('borrowed', (v) => v.principal),
    totalLent: by('lent', (v) => v.principal),
    payable: by('borrowed', (v) => v.outstanding),
    receivable: by('lent', (v) => v.outstanding),
    overdue: views.filter((v) => v.status === 'overdue').sort((a, b) => a.daysToDue! - b.daysToDue!),
    upcoming: views
      .filter((v) => v.status === 'open' && v.daysToDue !== null && v.daysToDue <= 30)
      .sort((a, b) => a.daysToDue! - b.daysToDue!),
    people: peopleIds
      .map((id) => personLedger(data, id, ref))
      .filter((p): p is PersonLedger => !!p && (p.iOwe > 0 || p.theyOwe > 0))
      .sort((a, b) => b.iOwe + b.theyOwe - (a.iOwe + a.theyOwe)),
    recent: live(data.transactions)
      .filter((t) => t.loan_id && loanIds.has(t.loan_id))
      .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at))
      .slice(0, 6),
    count: views.length,
  };
}
