// Insights: balance & accounts (hidden until you tap Show) and PDF reports.
import { Eye, EyeOff, FileDown, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Card, catName, shortDate, useToast } from '../components/common';
import { useFinance } from '../data/store';
import { useI18n, type TKey } from '../i18n';
import { today } from '../lib/dates';
import { accountBalances, netWorth, outstandingTotal, totalBalance } from '../lib/finance';
import { formatPaise } from '../lib/money';
import { buildReport, presetRange } from '../lib/report';
import type { Transaction } from '../lib/types';

const SHOW_KEY = 'myfinance.showBalance';

export function Insights() {
  const { t } = useI18n();
  return (
    <div className="page">
      <header className="top">
        <h1 className="top-title">{t('navInsights')}</h1>
      </header>
      <ReportCard />
      <BalanceCard />
    </div>
  );
}

function BalanceCard() {
  const { t } = useI18n();
  const { data } = useFinance();
  const [show, setShow] = useState(() => {
    try {
      return localStorage.getItem(SHOW_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setShow((s) => {
      try {
        localStorage.setItem(SHOW_KEY, s ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !s;
    });
  };
  const balances = accountBalances(data.accounts, data.transactions);
  const accounts = data.accounts.filter((a) => !a.deleted_at && !a.is_archived);
  const owe = outstandingTotal(data.loans, data.transactions, 'borrowed');
  const owed = outstandingTotal(data.loans, data.transactions, 'lent');
  return (
    <Card
      title={
        <span className="title-icon">
          <Wallet size={16} /> {t('balanceTitle')}
        </span>
      }
      action={
        <button className="chip" onClick={toggle} aria-pressed={show}>
          {show ? <EyeOff size={16} /> : <Eye size={16} />}&nbsp;{show ? t('hideBalance') : t('showBalance')}
        </button>
      }
    >
      {!show ? (
        <p className="muted small">{t('balanceHiddenNote')}</p>
      ) : (
        <>
          <div className="bal-total">
            <span className="muted small">{t('totalBalance')}</span>
            <b className="num">{formatPaise(totalBalance(data.accounts, data.transactions))}</b>
          </div>
          <ul className="bal-list">
            {accounts.map((a) => (
              <li key={a.id}>
                <span>{a.name}</span>
                <b className="num">{formatPaise(balances.get(a.id) ?? 0)}</b>
              </li>
            ))}
            {(owe > 0 || owed > 0) && (
              <>
                <li className="muted">
                  <span>{t('youOwe')}</span>
                  <span className="num">−{formatPaise(owe)}</span>
                </li>
                <li className="muted">
                  <span>{t('owedToYou')}</span>
                  <span className="num">+{formatPaise(owed)}</span>
                </li>
                <li className="bal-net">
                  <span>{t('netWorth')}</span>
                  <b className="num">{formatPaise(netWorth(data))}</b>
                </li>
              </>
            )}
          </ul>
        </>
      )}
    </Card>
  );
}

type Preset = 'this_month' | 'last_month' | 'last_7' | 'last_30' | 'this_year';

function ReportCard() {
  const { t, lang } = useI18n();
  const { data, email } = useFinance();
  const toast = useToast();
  const t0 = today();
  const [preset, setPreset] = useState<Preset | null>('this_month');
  const [[from, to], setRange] = useState<[string, string]>(() => presetRange('this_month', t0));
  const [withBalances, setWithBalances] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = from <= to;
  const count = useMemo(
    () => data.transactions.filter((x) => !x.deleted_at && x.type !== 'settlement' && x.occurred_on >= from && x.occurred_on <= to).length,
    [data.transactions, from, to],
  );

  const presets: [Preset, TKey][] = [
    ['this_month', 'pThisMonth'],
    ['last_month', 'pLastMonth'],
    ['last_7', 'pLast7'],
    ['last_30', 'pLast30'],
    ['this_year', 'pThisYear'],
  ];

  const typeKey: Record<Transaction['type'], TKey> = {
    income: 'tIncome', expense: 'tExpense', transfer: 'tTransfer', borrow: 'tBorrow', borrow_repayment: 'tBorrowRepay',
    lend: 'tLend', lend_collection: 'tLendColl', settlement: 'tAdjust', adjustment_in: 'tAdjust', adjustment_out: 'tAdjust',
  };

  async function make() {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { makeReportPdf, shareOrDownload } = await import('../lib/reportPdf');
      const rep = buildReport(data, from, to, withBalances);
      const fullDate = (iso: string) => `${shortDate(iso, lang)} ${iso.slice(0, 4)}`;
      const blob = await makeReportPdf(
        rep,
        data,
        {
          title: t('rTitle'), period: t('rPeriod'), generated: t('rGenerated', { date: fullDate(t0) }), owner: email,
          summary: t('rSummary'), income: t('income'), expenses: t('expenses'), net: t('rNet'), borrowed: t('tBorrow'),
          repaid: t('tBorrowRepay'), lent: t('tLend'), collected: t('tLendColl'), expenseByCategory: t('rExpenseByCat'),
          incomeByCategory: t('rIncomeByCat'), pending: t('rPending'), person: t('rPerson'), iOwe: t('rIOwe'), theyOwe: t('rTheyOwe'),
          balances: t('rBalances'), account: t('rAccount'), balance: t('rBalance'), total: t('rTotal'), transactions: t('rTransactions'),
          date: t('date'), details: t('rDetails'), type: t('rType'), amount: t('amount'), none: t('rNone'), page: t('rPage'),
          typeName: (ty) => t(typeKey[ty]),
          categoryName: (id) => (id ? catName(data.categories.find((c) => c.id === id), lang) : t('rNoCategory')),
          dateText: fullDate,
        },
        '/icons/logo-wide.png',
      );
      const name = `MyFinance-Report-${from}-to-${to}.pdf`;
      const res = await shareOrDownload(blob, name);
      if (res !== 'cancelled') toast(t('pdfDone'));
    } catch (e) {
      console.error(e);
      setError(t('pdfFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title={
        <span className="title-icon">
          <FileDown size={16} /> {t('reportsTitle')}
        </span>
      }
    >
      <p className="muted small" style={{ marginBottom: 10 }}>{t('reportIntro')}</p>
      <div className="chips">
        {presets.map(([p, label]) => (
          <button
            key={p}
            className={`chip ${preset === p ? 'on' : ''}`}
            onClick={() => {
              setPreset(p);
              setRange(presetRange(p, t0));
            }}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className="two-col">
        <label className="field">
          <span>{t('fromDate')}</span>
          <input type="date" value={from} max={t0} onChange={(e) => { if (e.target.value) { setPreset(null); setRange([e.target.value, to]); } }} />
        </label>
        <label className="field">
          <span>{t('toDate')}</span>
          <input type="date" value={to} onChange={(e) => { if (e.target.value) { setPreset(null); setRange([from, e.target.value]); } }} />
        </label>
      </div>
      <label className="check-row">
        <input type="checkbox" checked={withBalances} onChange={(e) => setWithBalances(e.target.checked)} />
        <span>{t('includeBalances')}</span>
      </label>
      {!valid ? <p className="field-error">{t('errRange')}</p> : <p className="muted small">{t('inRange', { n: count })}</p>}
      {error && <p className="form-error">{error}</p>}
      <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => void make()} disabled={!valid || busy}>
        <FileDown size={18} /> {busy ? t('makingPdf') : t('makePdf')}
      </button>
    </Card>
  );
}
