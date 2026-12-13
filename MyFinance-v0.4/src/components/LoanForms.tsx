// Forms for Borrowing & Lending: add/edit a loan, record/edit a repayment,
// and a small confirm sheet for deletions.
import { useMemo, useRef, useState } from 'react';
import { useFinance } from '../data/store';
import { useI18n, type TKey } from '../i18n';
import { today } from '../lib/dates';
import { newId } from '../lib/ids';
import { LoanError, repayable, type LoanView } from '../lib/loans';
import { formatPaise, paiseToInput, parseRupeesToPaise } from '../lib/money';
import type { LoanDirection, Transaction } from '../lib/types';
import { Sheet } from './common';

export function useLoanErrorText() {
  const { t } = useI18n();
  return (e: unknown): string => {
    if (e instanceof LoanError) {
      const amount = e.limitPaise !== undefined ? formatPaise(e.limitPaise) : '';
      const map: Record<LoanError['code'], TKey> = {
        amount: 'enterAmount',
        person: 'errPerson',
        account: 'errAccount',
        overpay: 'errOverpay',
        below_repaid: 'errBelowRepaid',
        not_found: 'errNotFound',
        date_before_start: 'errDateBeforeStart',
        due_before_start: 'errDueBeforeStart',
        settled: 'errSettled',
      };
      return t(map[e.code], { amount });
    }
    return t('errSave');
  };
}

export function AmountInput({ value, onChange, label, invalid }: { value: string; onChange: (v: string) => void; label: string; invalid?: boolean }) {
  return (
    <label className={`amount-field ${invalid ? 'invalid' : ''}`}>
      <span className="sr">{label}</span>
      <span className="rupee">₹</span>
      <input
        inputMode="decimal"
        enterKeyHint="done"
        autoComplete="off"
        placeholder="0"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,૦-૯]/g, ''))}
        aria-invalid={invalid}
        aria-label={label}
        className="num"
      />
    </label>
  );
}

export function AccountChips({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const { data } = useFinance();
  return (
    <div className="chips">
      {data.accounts
        .filter((a) => !a.deleted_at && !a.is_archived)
        .map((a) => (
          <button type="button" key={a.id} className={`chip ${value === a.id ? 'on' : ''}`} onClick={() => onChange(a.id)}>
            {a.name}
          </button>
        ))}
    </div>
  );
}

export function defaultAccount(data: ReturnType<typeof useFinance>['data']): string | null {
  const live = data.accounts.filter((a) => !a.deleted_at && !a.is_archived);
  const pref = data.profile?.default_expense_account_id;
  return live.find((a) => a.id === pref)?.id ?? live[0]?.id ?? null;
}

// ---------------------------------------------------------------------
// I Borrowed / I Lent form
// ---------------------------------------------------------------------
export function LoanFormSheet({
  open,
  onClose,
  direction,
  editing,
  presetPerson,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  direction: LoanDirection;
  editing?: LoanView;
  presetPerson?: string;
  onSaved?: (loanId: string) => void;
}) {
  const { t } = useI18n();
  const title = editing ? `${t('edit')} · ${direction === 'borrowed' ? t('iBorrowed') : t('iLent')}` : direction === 'borrowed' ? t('iBorrowed') : t('iLent');
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {open && <LoanForm direction={direction} editing={editing} presetPerson={presetPerson} onDone={(id) => { onSaved?.(id); onClose(); }} />}
    </Sheet>
  );
}

function LoanForm({ direction, editing, presetPerson, onDone }: { direction: LoanDirection; editing?: LoanView; presetPerson?: string; onDone: (loanId: string) => void }) {
  const { t, lang } = useI18n();
  const { data, saveLoan } = useFinance();
  const errText = useLoanErrorText();
  const idRef = useRef(editing?.loan.id ?? newId());
  const [person, setPerson] = useState(editing?.person?.name ?? presetPerson ?? '');
  const [amount, setAmount] = useState(editing ? paiseToInput(editing.principal) : '');
  const [date, setDate] = useState(editing?.loan.started_on ?? today());
  const [due, setDue] = useState(editing?.loan.due_on ?? '');
  const [purpose, setPurpose] = useState(editing?.loan.purpose ?? '');
  const [notes, setNotes] = useState(editing?.loan.notes ?? '');
  const [account, setAccount] = useState<string | null>(editing?.principalTxn?.account_id ?? defaultAccount(data));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const paise = parseRupeesToPaise(amount);
  const isB = direction === 'borrowed';

  const suggestions = useMemo(() => {
    const q = person.trim().toLowerCase();
    return data.people
      .filter((p) => !p.deleted_at)
      .filter((p) => (q ? p.name.toLowerCase().includes(q) && p.name.toLowerCase() !== q : true))
      .slice(0, 6);
  }, [data.people, person]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (!person.trim() || paise === null || !account || saving) return;
    setSaving(true);
    try {
      await saveLoan({
        id: idRef.current, direction, personName: person, amount_paise: paise, started_on: date,
        due_on: due || null, purpose, notes, account_id: account,
      });
      onDone(idRef.current);
    } catch (err) {
      setError(errText(err));
      setSaving(false);
    }
  }

  return (
    <form className="qa" onSubmit={submit} noValidate>
      <label className="field">
        <span>{t('personName')}</span>
        <input value={person} onChange={(e) => setPerson(e.target.value)} placeholder={t('personPh')} autoComplete="off" maxLength={80} lang={lang} aria-invalid={tried && !person.trim()} />
      </label>
      {suggestions.length > 0 && (
        <div className="chips">
          {suggestions.map((p) => (
            <button type="button" key={p.id} className="chip" onClick={() => setPerson(p.name)}>
              {p.name}
            </button>
          ))}
        </div>
      )}
      {tried && !person.trim() && <p className="field-error">{t('errPerson')}</p>}

      <div className="field-label">{isB ? t('amountBorrowed') : t('amountLent')}</div>
      <AmountInput value={amount} onChange={setAmount} label={isB ? t('amountBorrowed') : t('amountLent')} invalid={tried && paise === null} />
      {tried && paise === null && <p className="field-error">{t('enterAmount')}</p>}

      <div className="two-col">
        <label className="field">
          <span>{isB ? t('borrowDate') : t('lendDate')}</span>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <label className="field">
          <span>
            {isB ? t('expectedRepay') : t('expectedCollect')} <small className="muted">({t('optional')})</small>
          </span>
          <input type="date" value={due} min={date} onChange={(e) => setDue(e.target.value)} />
        </label>
      </div>

      <label className="field">
        <span>
          {t('purpose')} <small className="muted">({t('optional')})</small>
        </span>
        <input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder={t('purposePh')} maxLength={200} lang={lang} />
      </label>

      <div className="field-label">{isB ? t('moneyCameInto') : t('moneyWentFrom')}</div>
      <AccountChips value={account} onChange={setAccount} />

      <label className="field">
        <span>
          {t('notes')} <small className="muted">({t('optional')})</small>
        </span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} />
      </label>

      {error && <p className="form-error">{error}</p>}
      <div className="qa-footer">
        <button type="submit" className="btn btn-primary btn-block" disabled={saving}>
          {saving ? t('saving') : paise ? `${t('save')} ${formatPaise(paise)}` : t('save')}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------
// Repayment (I paid back) / collection (I received back)
// ---------------------------------------------------------------------
export function RepaymentSheet({ open, onClose, view, editing, onSaved }: { open: boolean; onClose: () => void; view: LoanView; editing?: Transaction; onSaved?: (msg: string) => void }) {
  const { t } = useI18n();
  const isB = view.loan.direction === 'borrowed';
  const title = editing ? (isB ? t('editRepayment') : t('editCollection')) : isB ? t('recordRepayment') : t('recordCollection');
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {open && <RepaymentForm view={view} editing={editing} onDone={(m) => { onSaved?.(m); onClose(); }} />}
    </Sheet>
  );
}

function RepaymentForm({ view, editing, onDone }: { view: LoanView; editing?: Transaction; onDone: (msg: string) => void }) {
  const { t } = useI18n();
  const { data, saveRepayment } = useFinance();
  const errText = useLoanErrorText();
  const idRef = useRef(editing?.id ?? newId());
  const isB = view.loan.direction === 'borrowed';
  const max = repayable(data, view.loan.id, editing?.id);
  const [amount, setAmount] = useState(editing ? paiseToInput(editing.amount_paise) : '');
  const [date, setDate] = useState(editing?.occurred_on ?? (today() < view.loan.started_on ? view.loan.started_on : today()));
  const [account, setAccount] = useState<string | null>(editing?.account_id ?? view.principalTxn?.account_id ?? defaultAccount(data));
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paise = parseRupeesToPaise(amount);
  const tooMuch = paise !== null && paise > max;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (paise === null || tooMuch || !account || saving) return;
    setSaving(true);
    try {
      await saveRepayment({ id: idRef.current, loan_id: view.loan.id, amount_paise: paise, occurred_on: date, account_id: account, notes });
      onDone(`${t('saved')} · ${formatPaise(paise)}`);
    } catch (err) {
      setError(errText(err));
      setSaving(false);
    }
  }

  return (
    <form className="qa" onSubmit={submit} noValidate>
      <div className="repay-head">
        <span className="muted">{view.person?.name}</span>
        <span>
          {isB ? t('remainingOwe') : t('remainingGet')}: <b className="num">{formatPaise(max)}</b>
        </span>
      </div>
      <AmountInput value={amount} onChange={setAmount} label={isB ? t('repaymentAmount') : t('collectionAmount')} invalid={tried && (paise === null || tooMuch)} />
      {max > 0 && (
        <div className="chips center-chips">
          <button type="button" className={`chip ${paise === max ? 'on' : ''}`} onClick={() => setAmount(paiseToInput(max))}>
            {t('payFull', { amount: formatPaise(max) })}
          </button>
        </div>
      )}
      {tried && paise === null && <p className="field-error">{t('enterAmount')}</p>}
      {tooMuch && <p className="field-error">{t('errOverpay', { amount: formatPaise(max) })}</p>}

      <label className="field">
        <span>{t('date')}</span>
        <input type="date" value={date} min={view.loan.started_on} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </label>

      <div className="field-label">{isB ? t('moneyWentFromRepay') : t('moneyCameIntoCollect')}</div>
      <AccountChips value={account} onChange={setAccount} />

      <label className="field">
        <span>
          {t('notes')} <small className="muted">({t('optional')})</small>
        </span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} />
      </label>

      {error && <p className="form-error">{error}</p>}
      <div className="qa-footer">
        <button type="submit" className="btn btn-primary btn-block" disabled={saving || tooMuch}>
          {saving ? t('saving') : paise ? `${t('save')} ${formatPaise(paise)}` : t('save')}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------
export function ConfirmSheet({ open, onClose, message, onConfirm }: { open: boolean; onClose: () => void; message: string; onConfirm: () => Promise<void> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title={t('delete')}>
      <p className="confirm-msg">{message}</p>
      <div className="confirm-actions">
        <button className="btn btn-soft" onClick={onClose}>
          {t('keep')}
        </button>
        <button
          className="btn btn-danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
            } finally {
              setBusy(false);
              onClose();
            }
          }}
        >
          {t('yesDelete')}
        </button>
      </div>
    </Sheet>
  );
}
