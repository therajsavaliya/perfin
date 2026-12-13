// Shapes of the rows stored in Supabase. All money is whole paise (integer).

export type AccountKind = 'cash' | 'bank' | 'upi' | 'wallet' | 'custom';
export type CategoryKind = 'income' | 'expense';
export type LoanDirection = 'borrowed' | 'lent';
export type TxnType =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'borrow'
  | 'borrow_repayment'
  | 'lend'
  | 'lend_collection'
  | 'settlement'
  | 'adjustment_in'
  | 'adjustment_out';
export type TxnSource = 'quick' | 'form' | 'voice' | 'recurring' | 'import' | 'assistant';

/** ISO calendar date, e.g. "2026-12-10" */
export type ISODate = string;

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  opening_balance_paise: number;
  opening_date: ISODate;
  icon: string | null;
  sort_order: number;
  is_archived: boolean;
  deleted_at: string | null;
}

export interface Category {
  id: string;
  kind: CategoryKind;
  parent_id: string | null;
  name: string;
  name_gu: string | null;
  icon: string | null;
  color: string | null;
  sort_order: number;
  deleted_at: string | null;
}

export interface Person {
  id: string;
  name: string;
  aliases: string[];
  phone: string | null;
  created_at: string;
  deleted_at: string | null;
}

export interface Loan {
  id: string;
  person_id: string;
  direction: LoanDirection;
  purpose: string | null;
  started_on: ISODate;
  due_on: ISODate | null;
  notes: string | null;
  created_at: string;
  deleted_at: string | null;
}

export interface Transaction {
  id: string;
  type: TxnType;
  amount_paise: number;
  occurred_on: ISODate;
  account_id: string | null;
  to_account_id: string | null;
  category_id: string | null;
  person_id: string | null;
  loan_id: string | null;
  settlement_id: string | null;
  description: string | null;
  notes: string | null;
  source: TxnSource;
  created_at: string;
  deleted_at: string | null;
}

export interface Budget {
  id: string;
  category_id: string | null;
  month: ISODate; // first day of month
  amount_paise: number;
  deleted_at: string | null;
}

export interface RecurringRule {
  id: string;
  name: string;
  type: 'income' | 'expense';
  amount_paise: number;
  account_id: string | null;
  category_id: string | null;
  next_due_on: ISODate;
  remind_days_before: number;
  is_active: boolean;
  deleted_at: string | null;
}

/** A note about an expense expected in the future. NOT a transaction. */
export interface PlannedExpense {
  id: string;
  title: string;
  amount_paise: number;
  due_on: ISODate;
  category_id: string | null;
  notes: string | null;
  status: 'planned' | 'paid' | 'cancelled';
  paid_transaction_id: string | null;
  created_at: string;
  deleted_at: string | null;
}

export interface Profile {
  id: string;
  display_name: string | null;
  language: 'en' | 'gu';
  default_expense_account_id: string | null;
  default_income_account_id: string | null;
}

/** Everything the screens need, loaded once and kept in memory. */
export interface FinanceData {
  profile: Profile | null;
  accounts: Account[];
  categories: Category[];
  people: Person[];
  loans: Loan[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring: RecurringRule[];
  planned_expenses: PlannedExpense[];
}
