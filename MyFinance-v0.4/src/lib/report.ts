// Report for any date range — the numbers that go into the PDF.
import { addDays } from './dates';
import { accountBalances, byCategory, loanBalance, periodSummary } from './finance';
import type { FinanceData, ISODate, Transaction } from './types';

export interface ReportData {
  from: ISODate;
  to: ISODate;
  summary: ReturnType<typeof periodSummary>;
  expenseByCategory: { categoryId: string | null; amount: number }[];
  incomeByCategory: { categoryId: string | null; amount: number }[];
  /** every transaction in the range, oldest first */
  transactions: Transaction[];
  /** per person, what is still pending at the end of the range */
  loans: { personId: string; iOwe: number; theyOwe: number }[];
  /** only filled when the user chooses to include balances */
  balances: { accountId: string; balance: number }[] | null;
  totalBalance: number | null;
}

export function buildReport(data: FinanceData, from: ISODate, to: ISODate, includeBalances: boolean): ReportData {
  const live = data.transactions.filter((t) => !t.deleted_at);
  const upToEnd = live.filter((t) => t.occurred_on <= to);
  const transactions = live
    .filter((t) => t.occurred_on >= from && t.occurred_on <= to && t.type !== 'settlement')
    .sort((a, b) => a.occurred_on.localeCompare(b.occurred_on) || a.created_at.localeCompare(b.created_at));

  const perPerson = new Map<string, { iOwe: number; theyOwe: number }>();
  for (const l of data.loans) {
    if (l.deleted_at || l.started_on > to) continue;
    const out = loanBalance(l, upToEnd).outstanding;
    if (out <= 0) continue;
    const e = perPerson.get(l.person_id) ?? { iOwe: 0, theyOwe: 0 };
    if (l.direction === 'borrowed') e.iOwe += out;
    else e.theyOwe += out;
    perPerson.set(l.person_id, e);
  }

  let balances: ReportData['balances'] = null;
  let totalBalance: number | null = null;
  if (includeBalances) {
    const map = accountBalances(
      data.accounts.filter((a) => a.opening_date <= to),
      upToEnd,
    );
    balances = [...map.entries()].map(([accountId, balance]) => ({ accountId, balance }));
    totalBalance = balances.reduce((s, b) => s + b.balance, 0);
  }

  return {
    from,
    to,
    summary: periodSummary(live, from, to),
    expenseByCategory: byCategory(live, data.categories, 'expense', from, to),
    incomeByCategory: byCategory(live, data.categories, 'income', from, to),
    transactions,
    loans: [...perPerson.entries()].map(([personId, v]) => ({ personId, ...v })).sort((a, b) => b.iOwe + b.theyOwe - (a.iOwe + a.theyOwe)),
    balances,
    totalBalance,
  };
}

/** Handy ranges for the report screen. */
export function presetRange(preset: 'this_month' | 'last_month' | 'last_7' | 'last_30' | 'this_year', today: ISODate): [ISODate, ISODate] {
  const y = today.slice(0, 4);
  const m = today.slice(0, 7);
  switch (preset) {
    case 'this_month':
      return [`${m}-01`, today];
    case 'last_month': {
      const firstThis = `${m}-01`;
      const lastPrev = addDays(firstThis, -1);
      return [`${lastPrev.slice(0, 7)}-01`, lastPrev];
    }
    case 'last_7':
      return [addDays(today, -6), today];
    case 'last_30':
      return [addDays(today, -29), today];
    case 'this_year':
      return [`${y}-01-01`, today];
  }
}
