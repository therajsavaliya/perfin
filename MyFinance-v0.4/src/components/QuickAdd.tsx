// Quick Add: amount → category → Save. Everything else is optional and
// tucked under "More details".
import { Check, ChevronDown, Smartphone, Trash2, Wallet } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useFinance } from '../data/store';
import { useI18n } from '../i18n';
import { addDays, today } from '../lib/dates';
import { formatPaise, parseRupeesToPaise } from '../lib/money';
import { entryAccounts } from '../lib/entries';
import type { Category, Transaction } from '../lib/types';
import { ConfirmSheet } from './LoanForms';
import { splitSpeech, VoiceButton } from './Voice';
import { catName, Sheet } from './common';
import { CategoryIcon } from './icons';

type Kind = 'expense' | 'income';

export function QuickAdd({ open, onClose, onSaved, initialKind = 'expense' }: { open: boolean; onClose: () => void; onSaved: (msg: string) => void; initialKind?: Kind }) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onClose={onClose} title={t('quickAdd')}>
      {open && <QuickAddForm initialKind={initialKind} onDone={(m) => { onSaved(m); onClose(); }} />}
    </Sheet>
  );
}

/** Tap an entry → this sheet: change anything, or delete it. */
export function EditEntry({ txn, onClose, onSaved }: { txn: Transaction | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const { t } = useI18n();
  return (
    <Sheet open={txn !== null} onClose={onClose} title={t('editEntry')}>
      {txn && <QuickAddForm key={txn.id} initialKind={txn.type === 'income' ? 'income' : 'expense'} edit={txn} onDone={(m) => { onSaved(m); onClose(); }} />}
    </Sheet>
  );
}

const amountToText = (p: number) => (p % 100 === 0 ? String(p / 100) : (p / 100).toFixed(2));

export function QuickAddForm({ initialKind, onDone, edit, inline = false }: { initialKind: Kind; onDone: (msg: string) => void; edit?: Transaction; inline?: boolean }) {
  const { t, lang } = useI18n();
  const { data, addTransaction, updateEntry, deleteEntry } = useFinance();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [amountText, setAmountText] = useState(edit ? amountToText(edit.amount_paise) : '');
  const [categoryId, setCategoryId] = useState<string | null>(edit?.category_id ?? null);
  const [accountId, setAccountId] = useState<string | null>(edit?.account_id ?? null);
  const [date, setDate] = useState(edit?.occurred_on ?? today());
  const [description, setDescription] = useState(edit?.description ?? '');
  const [notes, setNotes] = useState(edit?.notes ?? '');
  const [showMore, setShowMore] = useState(!!edit?.notes);
  const [confirmDel, setConfirmDel] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const idRef = useRef(crypto.randomUUID()); // one id per form — retries never duplicate

  // Categories, most-used (last 90 days) first.
  const categories = useMemo(() => {
    const since = addDays(today(), -90);
    const usage = new Map<string, number>();
    for (const tx of data.transactions) {
      if (tx.type === kind && tx.category_id && tx.occurred_on >= since) usage.set(tx.category_id, (usage.get(tx.category_id) ?? 0) + 1);
    }
    return data.categories
      .filter((c) => c.kind === kind && !c.parent_id && !c.deleted_at)
      .sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) || a.sort_order - b.sort_order);
  }, [data, kind]);

  const accounts = entryAccounts(data);

  // Default account: profile default, else most used for this kind, else first.
  const defaultAccount = useMemo(() => {
    const pref = kind === 'expense' ? data.profile?.default_expense_account_id : data.profile?.default_income_account_id;
    if (pref && accounts.some((a) => a.id === pref)) return pref;
    const counts = new Map<string, number>();
    for (const tx of data.transactions.slice(0, 200)) if (tx.type === kind && tx.account_id) counts.set(tx.account_id, (counts.get(tx.account_id) ?? 0) + 1);
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return best ?? accounts[0]?.id ?? null;
  }, [data, kind, accounts]);
  const effectiveAccount = accountId ?? defaultAccount;

  const paise = parseRupeesToPaise(amountText);
  const amountError = tried && paise === null ? t('enterAmount') : null;
  const categoryError = tried && !categoryId ? t('chooseCategory') : null;
  const accountError = tried && !effectiveAccount ? t('chooseAccount') : null;

  async function save() {
    setTried(true);
    setError(null);
    if (paise === null || !categoryId || !effectiveAccount || saving) return;
    setSaving(true);
    try {
      if (edit) {
        await updateEntry({
          id: edit.id, type: kind, amount_paise: paise, occurred_on: date, account_id: effectiveAccount, category_id: categoryId,
          description: description.trim() || null, notes: notes.trim() || null,
        });
        onDone(`${t('entryUpdated')} · ${formatPaise(paise)}`);
        return;
      }
      await addTransaction({
        id: idRef.current,
        type: kind,
        amount_paise: paise,
        occurred_on: date,
        account_id: effectiveAccount,
        category_id: categoryId,
        description: description.trim() || null,
        notes: notes.trim() || null,
        source: showMore ? 'form' : 'quick',
      });
      const cat = data.categories.find((c) => c.id === categoryId);
      onDone(`${t('saved')} · ${formatPaise(paise)} · ${catName(cat, lang)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  const switchKind = (k: Kind) => {
    setKind(k);
    setCategoryId(null);
    setAccountId(null);
  };

  return (
    <form
      className="qa"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      noValidate
    >
      <div className="segmented" role="tablist">
        {(['expense', 'income'] as Kind[]).map((k) => (
          <button type="button" key={k} role="tab" aria-selected={kind === k} className={kind === k ? `on ${k}` : ''} onClick={() => switchKind(k)}>
            {k === 'expense' ? t('expense') : t('incomeOne')}
          </button>
        ))}
      </div>

      <label className={`amount-field ${amountError ? 'invalid' : ''}`}>
        <span className="sr">{t('amount')}</span>
        <span className="rupee">₹</span>
        <input
          autoFocus={!inline}
          inputMode="decimal"
          enterKeyHint="done"
          autoComplete="off"
          placeholder="0"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value.replace(/[^\d.,૦-૯]/g, ''))}
          aria-invalid={!!amountError}
          className="num"
        />
      </label>
      {amountError && <p className="field-error">{amountError}</p>}

      <label className="field field-whatfor">
        <span>{t('whatFor')}</span>
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('whatForPh')} maxLength={200} />
      </label>
      <VoiceButton
        label={t('speak')}
        onText={(text) => {
          const { words, amount } = splitSpeech(text);
          if (words) setDescription(words.slice(0, 200));
          if (amount && !amountText) setAmountText(amount);
        }}
      />

      <div className="field-label">{t('category')}</div>
      <div className="cat-grid" role="radiogroup" aria-label={t('category')}>
        {categories.map((c: Category) => (
          <button
            type="button"
            key={c.id}
            role="radio"
            aria-checked={categoryId === c.id}
            className={`cat-chip ${categoryId === c.id ? 'on' : ''}`}
            onClick={() => setCategoryId(c.id)}
          >
            <CategoryIcon cat={c} size={36} />
            <span>{catName(c, lang)}</span>
            {categoryId === c.id && <Check className="cat-check" size={14} strokeWidth={3} />}
          </button>
        ))}
      </div>
      {categoryError && <p className="field-error">{categoryError}</p>}

      <div className="field-label">{kind === 'expense' ? t('paidWith') : t('receivedIn')}</div>
      <div className="chips">
        {accounts.map((a) => (
          <button type="button" key={a.id} className={`chip chip-acc ${effectiveAccount === a.id ? 'on' : ''}`} onClick={() => setAccountId(a.id)}>
            {a.kind === 'upi' ? <Smartphone size={16} /> : <Wallet size={16} />} {a.name}
          </button>
        ))}
      </div>
      {accountError && <p className="field-error">{accountError}</p>}

      <div className="field-label">{t('date')}</div>
      <div className="chips">
        <button type="button" className={`chip ${date === today() ? 'on' : ''}`} onClick={() => setDate(today())}>
          {t('today')}
        </button>
        <button type="button" className={`chip ${date === addDays(today(), -1) ? 'on' : ''}`} onClick={() => setDate(addDays(today(), -1))}>
          {t('yesterday')}
        </button>
        <label className={`chip chip-date ${date < addDays(today(), -1) || date > today() ? 'on' : ''}`}>
          <input type="date" value={date} max={addDays(today(), 365)} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label={t('date')} />
        </label>
      </div>

      <button type="button" className="more-toggle" onClick={() => setShowMore((s) => !s)} aria-expanded={showMore}>
        {showMore ? t('fewerDetails') : t('moreDetails')}
        <ChevronDown size={16} style={{ transform: showMore ? 'rotate(180deg)' : undefined }} />
      </button>

      {showMore && (
        <div className="more">
          <label className="field">
            <span>{t('notes')}</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('notesPh')} rows={2} maxLength={1000} />
          </label>
        </div>
      )}

      {error && <p className="form-error">{error}</p>}

      <div className={`qa-footer ${inline ? 'static' : ''}`}>
        <button type="submit" className={`btn btn-primary btn-block ${kind}`} disabled={saving}>
          {saving ? t('saving') : edit ? t('saveChanges') : paise ? `${t('save')} ${formatPaise(paise)}` : t('save')}
        </button>
        {edit && (
          <button type="button" className="btn btn-soft btn-block btn-del" onClick={() => setConfirmDel(true)}>
            <Trash2 size={16} /> {t('deleteEntry')}
          </button>
        )}
      </div>
      {edit && (
        <ConfirmSheet
          open={confirmDel}
          onClose={() => setConfirmDel(false)}
          message={t('confirmDeleteEntry')}
          onConfirm={async () => {
            await deleteEntry(edit.id);
            onDone(t('entryDeleted'));
          }}
        />
      )}
    </form>
  );
}
