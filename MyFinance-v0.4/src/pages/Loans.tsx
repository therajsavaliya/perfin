// Borrowing & Lending: overview, loan details and person-wise ledgers.
import { AlarmClock, ArrowDownLeft, ArrowLeft, ArrowUpRight, CalendarClock, ChevronRight, HandCoins, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ProgressBar } from '../components/charts';
import { Card, EmptyState, Money, shortDate, TxnRow, useToast } from '../components/common';
import { ConfirmSheet, LoanFormSheet, RepaymentSheet } from '../components/LoanForms';
import { useFinance } from '../data/store';
import { useI18n } from '../i18n';
import { today } from '../lib/dates';
import { loansOverview, loanView, loanViews, personLedger, type LoanView, type PersonLedger } from '../lib/loans';
import { formatPaise } from '../lib/money';
import type { LoanDirection, Transaction } from '../lib/types';

type Tab = 'overview' | 'borrowed' | 'lent' | 'people';

function StatusBadge({ v }: { v: LoanView }) {
  const { t } = useI18n();
  const cls = v.status === 'settled' ? 'badge-settled' : v.status === 'overdue' ? 'badge-overdue' : 'badge-open';
  const label = v.status === 'settled' ? t('settled') : v.status === 'overdue' ? t('overdueBadge') : t('open');
  return <span className={`badge ${cls}`}>{label}</span>;
}

function PersonAvatar({ name, size = 40 }: { name: string; size?: number }) {
  const initial = [...name.trim()][0]?.toUpperCase() ?? '?';
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {initial}
    </span>
  );
}

function dueText(v: LoanView, t: ReturnType<typeof useI18n>['t']): string | null {
  if (v.status === 'settled' || v.daysToDue === null) return null;
  const d = v.daysToDue;
  if (d < 0) return t('daysOverdue', { n: -d });
  if (d === 0) return t('dueToday');
  if (d === 1) return t('dueTomorrow');
  return t('dueIn', { n: d });
}

/** One loan in a list: person, purpose, progress and what is pending. */
function LoanRow({ v }: { v: LoanView }) {
  const { t, lang } = useI18n();
  const isB = v.loan.direction === 'borrowed';
  const pct = v.principal > 0 ? Math.floor((v.repaid * 100) / v.principal) : 0;
  const due = dueText(v, t);
  return (
    <li>
      <Link to={`/loans/${v.loan.id}`} className="loan-row">
        <PersonAvatar name={v.person?.name ?? '?'} />
        <div className="loan-main">
          <div className="loan-top">
            <span className="txn-title">{v.person?.name}</span>
            <StatusBadge v={v} />
          </div>
          <div className="txn-sub">
            {[v.loan.purpose, `${isB ? t('borrowedOn') : t('lentOn')} ${shortDate(v.loan.started_on, lang)}`].filter(Boolean).join(' · ')}
          </div>
          <ProgressBar percent={pct} />
          <div className="loan-nums">
            <span className="num muted">
              {formatPaise(v.repaid)} / {formatPaise(v.principal)}
            </span>
            {v.status === 'settled' ? (
              <span className="muted small">{v.settledOn && t('settledOn', { date: shortDate(v.settledOn, lang) })}</span>
            ) : (
              <span className="num loan-left">
                {t('remaining')} {formatPaise(v.outstanding)}
              </span>
            )}
          </div>
          {due && <div className={`small ${v.status === 'overdue' ? 'neg' : 'muted'}`}>{due}</div>}
        </div>
      </Link>
    </li>
  );
}

function PersonRow({ p }: { p: PersonLedger }) {
  const { t } = useI18n();
  return (
    <li>
      <Link to={`/loans/person/${p.person.id}`} className="person-row">
        <PersonAvatar name={p.person.name} />
        <div className="txn-main">
          <div className="txn-title">{p.person.name}</div>
          <div className="txn-sub">
            {p.iOwe > 0 && (
              <>
                {t('youOweName')} <b className="num">{formatPaise(p.iOwe)}</b>
              </>
            )}
            {p.iOwe > 0 && p.theyOwe > 0 && ' · '}
            {p.theyOwe > 0 && (
              <>
                {t('owesYou')} <b className="num">{formatPaise(p.theyOwe)}</b>
              </>
            )}
            {p.iOwe === 0 && p.theyOwe === 0 && t('netEven')}
          </div>
        </div>
        <ChevronRight size={18} className="muted" />
      </Link>
    </li>
  );
}

// =====================================================================
// Main Borrowing & Lending screen
// =====================================================================
export function Loans() {
  const { t } = useI18n();
  const { data } = useFinance();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const [form, setForm] = useState<LoanDirection | null>(null);
  const navigate = useNavigate();
  const ref = today();
  const o = loansOverview(data, ref);
  const list = (dir: LoanDirection) => loanViews(data, ref, dir);
  const allPeople = [...new Set(data.loans.filter((l) => !l.deleted_at).map((l) => l.person_id))]
    .map((id) => personLedger(data, id, ref))
    .filter((p): p is PersonLedger => !!p)
    .sort((a, b) => b.iOwe + b.theyOwe - (a.iOwe + a.theyOwe) || a.person.name.localeCompare(b.person.name));

  const tabs: [Tab, string][] = [
    ['overview', t('tabOverview')],
    ['borrowed', t('tabBorrowed')],
    ['lent', t('tabLent')],
    ['people', t('tabPeople')],
  ];

  return (
    <div className="page">
      <header className="top">
        <h1 className="top-title">{t('loansTitle')}</h1>
      </header>

      <div className="action-pair">
        <button className="action-btn borrow" onClick={() => setForm('borrowed')}>
          <span className="action-icon">
            <ArrowDownLeft size={20} />
          </span>
          {t('iBorrowed')}
        </button>
        <button className="action-btn lend" onClick={() => setForm('lent')}>
          <span className="action-icon">
            <ArrowUpRight size={20} />
          </span>
          {t('iLent')}
        </button>
      </div>

      <div className="summary-grid">
        <div className="tile">
          <p className="tile-label">{t('totalBorrowed')}</p>
          <p className="tile-value num">{formatPaise(o.totalBorrowed)}</p>
        </div>
        <div className="tile">
          <p className="tile-label">{t('totalLent')}</p>
          <p className="tile-value num">{formatPaise(o.totalLent)}</p>
        </div>
        <div className="tile tile-pay">
          <p className="tile-label">{t('toPay')}</p>
          <p className="tile-value num">{formatPaise(o.payable)}</p>
        </div>
        <div className="tile tile-get">
          <p className="tile-label">{t('toReceive')}</p>
          <p className="tile-value num">{formatPaise(o.receivable)}</p>
        </div>
      </div>

      <div className="segmented tabs4" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setParams(k === 'overview' ? {} : { tab: k }, { replace: true })}>
            {label}
          </button>
        ))}
      </div>

      {o.count === 0 ? (
        <Card>
          <EmptyState icon={<HandCoins size={28} strokeWidth={1.5} />} title={t('loansEmptyTitle')} body={t('loansEmptyBody')} />
        </Card>
      ) : tab === 'overview' ? (
        <>
          {o.overdue.length > 0 && (
            <Card title={<span className="title-icon neg"><AlarmClock size={16} /> {t('overdueTitle')}</span>} className="card-overdue">
              <ul className="loan-list">{o.overdue.map((v) => <LoanRow key={v.loan.id} v={v} />)}</ul>
            </Card>
          )}
          <Card title={<span className="title-icon"><CalendarClock size={16} /> {t('upcomingDates')}</span>}>
            {o.upcoming.length === 0 ? <p className="muted">{t('nothingHere')}</p> : <ul className="loan-list">{o.upcoming.map((v) => <LoanRow key={v.loan.id} v={v} />)}</ul>}
          </Card>
          <Card title={t('personBalances')}>
            {o.people.length === 0 ? <p className="muted">{t('netEven')}</p> : <ul className="person-list">{o.people.map((p) => <PersonRow key={p.person.id} p={p} />)}</ul>}
          </Card>
          <Card title={t('recentLoanTxns')}>
            <ul className="txn-list">
              {o.recent.map((tx) => (
                <TxnRow key={tx.id} txn={tx} data={data} />
              ))}
            </ul>
          </Card>
        </>
      ) : tab === 'people' ? (
        <Card>
          <ul className="person-list">{allPeople.map((p) => <PersonRow key={p.person.id} p={p} />)}</ul>
        </Card>
      ) : (
        <Card>
          {list(tab).length === 0 ? (
            <p className="muted">{t('nothingHere')}</p>
          ) : (
            <ul className="loan-list">{list(tab).map((v) => <LoanRow key={v.loan.id} v={v} />)}</ul>
          )}
        </Card>
      )}

      <LoanFormSheet open={form !== null} direction={form ?? 'borrowed'} onClose={() => setForm(null)} onSaved={(id) => navigate(`/loans/${id}`)} />
    </div>
  );
}

// =====================================================================
// One loan: totals, repayments, edit/delete
// =====================================================================
export function LoanDetail() {
  const { t, lang } = useI18n();
  const { loanId } = useParams();
  const { data, deleteLoan, deleteRepayment } = useFinance();
  const toast = useToast();
  const navigate = useNavigate();
  const [repayOpen, setRepayOpen] = useState(false);
  const [editingRepay, setEditingRepay] = useState<Transaction | undefined>();
  const [editOpen, setEditOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'loan' } | { kind: 'repay'; id: string } | null>(null);

  const loan = data.loans.find((l) => l.id === loanId && !l.deleted_at);
  if (!loan) {
    return (
      <div className="page">
        <BackHeader title={t('loansTitle')} to="/loans" />
        <Card>
          <EmptyState icon={<HandCoins size={28} strokeWidth={1.5} />} title={t('errNotFound')} />
        </Card>
      </div>
    );
  }
  const v = loanView(data, loan, today());
  const isB = loan.direction === 'borrowed';
  const pct = v.principal > 0 ? Math.floor((v.repaid * 100) / v.principal) : 0;
  const due = dueText(v, t);
  const acc = (id: string | null) => data.accounts.find((a) => a.id === id)?.name;

  return (
    <div className="page">
      <BackHeader title={isB ? t('iBorrowed') : t('iLent')} to={`/loans?tab=${isB ? 'borrowed' : 'lent'}`} />

      <section className={`loan-hero ${isB ? 'borrow' : 'lend'}`}>
        <Link to={`/loans/person/${loan.person_id}`} className="loan-hero-person">
          <PersonAvatar name={v.person?.name ?? '?'} size={44} />
          <div>
            <div className="loan-hero-name">{v.person?.name}</div>
            <div className="small muted">{v.loan.purpose || (isB ? t('borrowFrom', { name: v.person?.name ?? '' }) : t('lendTo', { name: v.person?.name ?? '' }))}</div>
          </div>
          <StatusBadge v={v} />
        </Link>
        <p className="hero-label">{isB ? t('remainingOwe') : t('remainingGet')}</p>
        <p className="hero-amount num">{formatPaise(v.outstanding)}</p>
        <ProgressBar percent={pct} />
        <dl className="loan-facts">
          <div>
            <dt>{isB ? t('amountBorrowed') : t('amountLent')}</dt>
            <dd className="num">{formatPaise(v.principal)}</dd>
          </div>
          <div>
            <dt>{isB ? t('repaid') : t('receivedBack')}</dt>
            <dd className="num">{formatPaise(v.repaid)}</dd>
          </div>
          <div>
            <dt>{isB ? t('borrowedOn') : t('lentOn')}</dt>
            <dd>{shortDate(loan.started_on, lang)} {loan.started_on.slice(0, 4)}</dd>
          </div>
          <div>
            <dt>{t('dueOn')}</dt>
            <dd className={v.status === 'overdue' ? 'neg' : ''}>{loan.due_on ? `${shortDate(loan.due_on, lang)} ${loan.due_on.slice(0, 4)}` : '—'}</dd>
          </div>
        </dl>
        {due && <p className={`small ${v.status === 'overdue' ? 'neg' : 'muted'}`}>{due}</p>}
        {v.settledOn && <p className="small settled-text">{t('settledOn', { date: shortDate(v.settledOn, lang) })}</p>}
        {loan.notes && <p className="loan-notes">{loan.notes}</p>}
      </section>

      {v.status !== 'settled' && (
        <button className="btn btn-primary btn-block" onClick={() => { setEditingRepay(undefined); setRepayOpen(true); }}>
          <Plus size={18} /> {isB ? t('recordRepayment') : t('recordCollection')}
        </button>
      )}

      <Card title={t('history')}>
        <ul className="history">
          {v.principalTxn && (
            <li className="history-row">
              <span className={`hist-dot ${isB ? 'borrow' : 'lend'}`} />
              <div className="txn-main">
                <div className="txn-title">{isB ? t('borrowedEvent') : t('lentEvent')}</div>
                <div className="txn-sub">{[shortDate(v.principalTxn.occurred_on, lang), acc(v.principalTxn.account_id)].filter(Boolean).join(' · ')}</div>
              </div>
              <Money paise={v.principalTxn.amount_paise} />
            </li>
          )}
          {v.repayments.map((r) => (
            <li className="history-row" key={r.id}>
              <span className="hist-dot repay" />
              <div className="txn-main">
                <div className="txn-title">{isB ? t('repaidEvent') : t('collectedEvent')}</div>
                <div className="txn-sub">{[shortDate(r.occurred_on, lang), acc(r.account_id), r.notes].filter(Boolean).join(' · ')}</div>
              </div>
              <Money paise={r.amount_paise} tone={isB ? 'neutral' : 'in'} />
              <button className="icon-btn small-btn" aria-label={t('edit')} onClick={() => { setEditingRepay(r); setRepayOpen(true); }}>
                <Pencil size={16} />
              </button>
              <button className="icon-btn small-btn" aria-label={t('delete')} onClick={() => setConfirm({ kind: 'repay', id: r.id })}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      </Card>

      <div className="row-actions">
        <button className="btn btn-soft" onClick={() => setEditOpen(true)}>
          <Pencil size={16} /> {t('editLoan')}
        </button>
        <button className="btn btn-soft danger-text" onClick={() => setConfirm({ kind: 'loan' })}>
          <Trash2 size={16} /> {t('deleteLoan')}
        </button>
      </div>

      <RepaymentSheet open={repayOpen} onClose={() => setRepayOpen(false)} view={v} editing={editingRepay} onSaved={toast} />
      <LoanFormSheet open={editOpen} onClose={() => setEditOpen(false)} direction={loan.direction} editing={v} onSaved={() => toast(t('saved'))} />
      <ConfirmSheet
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        message={confirm?.kind === 'loan' ? t('confirmDeleteLoan') : t('confirmDeleteRepayment')}
        onConfirm={async () => {
          if (confirm?.kind === 'loan') {
            await deleteLoan(loan.id);
            toast(t('deleted'));
            navigate('/loans', { replace: true });
          } else if (confirm?.kind === 'repay') {
            await deleteRepayment(confirm.id);
            toast(t('deleted'));
          }
        }}
      />
    </div>
  );
}

// =====================================================================
// Person-wise ledger
// =====================================================================
export function PersonDetail() {
  const { t } = useI18n();
  const { personId } = useParams();
  const { data } = useFinance();
  const navigate = useNavigate();
  const [form, setForm] = useState<LoanDirection | null>(null);
  const l = personId ? personLedger(data, personId, today()) : null;
  if (!l) {
    return (
      <div className="page">
        <BackHeader title={t('loansTitle')} to="/loans" />
        <Card>
          <EmptyState icon={<HandCoins size={28} strokeWidth={1.5} />} title={t('errNotFound')} />
        </Card>
      </div>
    );
  }
  const name = l.person.name;
  return (
    <div className="page">
      <BackHeader title={name} to="/loans?tab=people" />

      <section className="person-hero">
        <PersonAvatar name={name} size={56} />
        <p className="hero-label">{t('netPosition')}</p>
        <p className={`hero-amount num ${l.net < 0 ? 'neg-soft' : l.net > 0 ? 'pos' : ''}`}>{formatPaise(Math.abs(l.net))}</p>
        <p className="muted small">{l.net > 0 ? t('netTheyOwe', { name }) : l.net < 0 ? t('netIOwe', { name }) : t('netEven')}</p>
      </section>

      {l.lent > 0 && (
        <Card>
          <table className="ledger">
            <tbody>
              <tr><td>{t('ledgerLentTo', { name })}</td><td className="num">{formatPaise(l.lent)}</td></tr>
              <tr><td>{t('ledgerReturned', { name })}</td><td className="num">{formatPaise(l.received)}</td></tr>
              <tr className="ledger-total"><td>{t('ledgerTheyOwe', { name })}</td><td className="num pos">{formatPaise(l.theyOwe)}</td></tr>
            </tbody>
          </table>
        </Card>
      )}
      {l.borrowed > 0 && (
        <Card>
          <table className="ledger">
            <tbody>
              <tr><td>{t('ledgerBorrowedFrom', { name })}</td><td className="num">{formatPaise(l.borrowed)}</td></tr>
              <tr><td>{t('ledgerRepaidTo', { name })}</td><td className="num">{formatPaise(l.repaid)}</td></tr>
              <tr className="ledger-total"><td>{t('ledgerIOwe', { name })}</td><td className="num neg-soft">{formatPaise(l.iOwe)}</td></tr>
            </tbody>
          </table>
        </Card>
      )}

      <div className="action-pair">
        <button className="action-btn borrow" onClick={() => setForm('borrowed')}>
          <span className="action-icon"><ArrowDownLeft size={20} /></span>
          {t('iBorrowed')}
        </button>
        <button className="action-btn lend" onClick={() => setForm('lent')}>
          <span className="action-icon"><ArrowUpRight size={20} /></span>
          {t('iLent')}
        </button>
      </div>

      <Card title={t('records')}>
        <ul className="loan-list">{l.loans.map((v) => <LoanRow key={v.loan.id} v={v} />)}</ul>
      </Card>

      <Card title={t('history')}>
        <ul className="txn-list">
          {l.history.map((tx) => (
            <TxnRow key={tx.id} txn={tx} data={data} showPerson={false} />
          ))}
        </ul>
      </Card>

      <LoanFormSheet open={form !== null} direction={form ?? 'borrowed'} presetPerson={name} onClose={() => setForm(null)} onSaved={(id) => navigate(`/loans/${id}`)} />
    </div>
  );
}

function BackHeader({ title, to }: { title: string; to: string }) {
  return (
    <header className="top">
      <Link to={to} className="icon-btn round" aria-label="Back">
        <ArrowLeft size={20} />
      </Link>
      <h1 className="top-title">{title}</h1>
      <span style={{ width: 40 }} />
    </header>
  );
}
