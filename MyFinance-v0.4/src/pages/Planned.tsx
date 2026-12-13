// Planned (future) expenses: note them now, mark as paid later.
import { ArrowLeft, CircleCheck, ClipboardList, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Card, catName, EmptyState, Money, Sheet, shortDate, useToast } from '../components/common';
import { CategoryIcon } from '../components/icons';
import { AccountChips, AmountInput, ConfirmSheet, defaultAccount } from '../components/LoanForms';
import { useFinance } from '../data/store';
import { useI18n } from '../i18n';
import { addDays, today } from '../lib/dates';
import { newId } from '../lib/ids';
import { liveCategories } from '../lib/categories';
import { formatPaise, paiseToInput, parseRupeesToPaise } from '../lib/money';
import { openPlans, paidPlans, PlannedError } from '../lib/planned';
import type { PlannedExpense } from '../lib/types';

export function Planned() {
  const { t, lang } = useI18n();
  const { data, deletePlanned } = useFinance();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<{ editing?: PlannedExpense } | null>(null);
  const [paying, setPaying] = useState<PlannedExpense | null>(null);
  const [confirmDel, setConfirmDel] = useState<PlannedExpense | null>(null);
  const ref = today();
  const open = openPlans(data, ref);
  const paid = paidPlans(data).slice(0, 20);
  const total = open.reduce((s, v) => s + v.plan.amount_paise, 0);

  useEffect(() => {
    if (params.get('add') === '1') {
      setForm({});
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const cat = (id: string | null) => data.categories.find((c) => c.id === id);

  return (
    <div className="page">
      <header className="top">
        <Link to="/" className="icon-btn round" aria-label="Back">
          <ArrowLeft size={20} />
        </Link>
        <h1 className="top-title">{t('plannedTitle')}</h1>
        <span style={{ width: 40 }} />
      </header>

      <p className="note">{t('plannedIntro')}</p>

      <button className="btn btn-primary btn-block" onClick={() => setForm({})}>
        <Plus size={18} /> {t('addPlan')}
      </button>

      {open.length === 0 ? (
        <Card>
          <EmptyState icon={<ClipboardList size={28} strokeWidth={1.5} />} title={t('noPlans')} />
        </Card>
      ) : (
        <Card title={t('plannedTitle')} action={<span className="card-meta num">{t('totalPlanned')} {formatPaise(total)}</span>}>
          <ul className="plan-list">
            {open.map(({ plan, daysToDue, overdue }) => (
              <li key={plan.id} className="plan-row">
                <CategoryIcon cat={cat(plan.category_id)} />
                <div className="txn-main">
                  <div className="txn-title">{plan.title}</div>
                  <div className={`txn-sub ${overdue ? 'neg' : ''}`}>
                    {[
                      shortDate(plan.due_on, lang),
                      overdue ? t('daysOverdue', { n: -daysToDue }) : daysToDue === 0 ? t('dueToday') : daysToDue === 1 ? t('dueTomorrow') : t('dueIn', { n: daysToDue }),
                      plan.category_id ? catName(cat(plan.category_id), lang) : null,
                    ].filter(Boolean).join(' · ')}
                  </div>
                  {plan.notes && <div className="txn-sub">{plan.notes}</div>}
                  <div className="plan-actions">
                    <button className="chip chip-pay" onClick={() => setPaying(plan)}>
                      <CircleCheck size={16} /> {t('markPaid')}
                    </button>
                    <button className="icon-btn small-btn" aria-label={t('edit')} onClick={() => setForm({ editing: plan })}>
                      <Pencil size={16} />
                    </button>
                    <button className="icon-btn small-btn" aria-label={t('delete')} onClick={() => setConfirmDel(plan)}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <Money paise={plan.amount_paise} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {paid.length > 0 && (
        <Card title={t('paidHistory')}>
          <ul className="plan-list">
            {paid.map((plan) => (
              <li key={plan.id} className="plan-row done">
                <CategoryIcon cat={cat(plan.category_id)} size={34} />
                <div className="txn-main">
                  <div className="txn-title">{plan.title}</div>
                  <div className="txn-sub">{shortDate(plan.due_on, lang)}</div>
                </div>
                <Money paise={plan.amount_paise} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <PlanFormSheet open={form !== null} editing={form?.editing} onClose={() => setForm(null)} onSaved={() => toast(t('saved'))} />
      <PaySheet plan={paying} onClose={() => setPaying(null)} onSaved={() => toast(t('paidSaved'))} />
      <ConfirmSheet
        open={confirmDel !== null}
        onClose={() => setConfirmDel(null)}
        message={t('confirmDeletePlan')}
        onConfirm={async () => {
          if (confirmDel) await deletePlanned(confirmDel.id);
          toast(t('deleted'));
        }}
      />
    </div>
  );
}

function PlanFormSheet({ open, editing, onClose, onSaved }: { open: boolean; editing?: PlannedExpense; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onClose={onClose} title={editing ? t('editPlan') : t('addPlan')}>
      {open && <PlanForm editing={editing} onDone={() => { onSaved(); onClose(); }} />}
    </Sheet>
  );
}

function PlanForm({ editing, onDone }: { editing?: PlannedExpense; onDone: () => void }) {
  const { t, lang } = useI18n();
  const { data, savePlanned } = useFinance();
  const idRef = useRef(editing?.id ?? newId());
  const [title, setTitle] = useState(editing?.title ?? '');
  const [amount, setAmount] = useState(editing ? paiseToInput(editing.amount_paise) : '');
  const [due, setDue] = useState(editing?.due_on ?? addDays(today(), 30));
  const [categoryId, setCategoryId] = useState<string | null>(editing?.category_id ?? null);
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cats = useMemo(() => liveCategories(data, 'expense'), [data]);
  const paise = parseRupeesToPaise(amount);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (!title.trim() || paise === null || saving) return;
    setSaving(true);
    try {
      await savePlanned({ id: idRef.current, title, amount_paise: paise, due_on: due, category_id: categoryId, notes });
      onDone();
    } catch (err) {
      setError(err instanceof PlannedError && err.code === 'title' ? t('errTitle') : t('errSave'));
      setSaving(false);
    }
  }

  return (
    <form className="qa" onSubmit={submit} noValidate>
      <label className="field">
        <span>{t('planTitle')}</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('planTitlePh')} maxLength={120} lang={lang} />
      </label>
      {tried && !title.trim() && <p className="field-error">{t('errTitle')}</p>}
      <div className="field-label">{t('expectedAmount')}</div>
      <AmountInput value={amount} onChange={setAmount} label={t('expectedAmount')} invalid={tried && paise === null} />
      {tried && paise === null && <p className="field-error">{t('enterAmount')}</p>}
      <label className="field">
        <span>{t('expectedDate')}</span>
        <input type="date" value={due} onChange={(e) => e.target.value && setDue(e.target.value)} />
      </label>
      <div className="field-label">
        {t('category')} <small className="muted">({t('optional')})</small>
      </div>
      <div className="cat-grid">
        {cats.map((c) => (
          <button type="button" key={c.id} className={`cat-chip ${categoryId === c.id ? 'on' : ''}`} onClick={() => setCategoryId(categoryId === c.id ? null : c.id)} aria-pressed={categoryId === c.id}>
            <CategoryIcon cat={c} size={36} />
            <span>{catName(c, lang)}</span>
          </button>
        ))}
      </div>
      <label className="field">
        <span>
          {t('notes')} <small className="muted">({t('optional')})</small>
        </span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} lang={lang} />
      </label>
      <p className="qa-hint">{t('notCounted')}</p>
      {error && <p className="form-error">{error}</p>}
      <div className="qa-footer">
        <button type="submit" className="btn btn-primary btn-block" disabled={saving}>
          {saving ? t('saving') : paise ? `${t('save')} ${formatPaise(paise)}` : t('save')}
        </button>
      </div>
    </form>
  );
}

function PaySheet({ plan, onClose, onSaved }: { plan: PlannedExpense | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  return (
    <Sheet open={plan !== null} onClose={onClose} title={t('markPaid')}>
      {plan && <PayForm plan={plan} onDone={() => { onSaved(); onClose(); }} />}
    </Sheet>
  );
}

function PayForm({ plan, onDone }: { plan: PlannedExpense; onDone: () => void }) {
  const { t } = useI18n();
  const { data, markPlannedPaid } = useFinance();
  const [amount, setAmount] = useState(paiseToInput(plan.amount_paise));
  const [date, setDate] = useState(today());
  const [account, setAccount] = useState<string | null>(defaultAccount(data));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paise = parseRupeesToPaise(amount);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (paise === null || !account || saving) return;
    setSaving(true);
    try {
      await markPlannedPaid(plan.id, { account_id: account, occurred_on: date, amount_paise: paise });
      onDone();
    } catch {
      setError(t('errSave'));
      setSaving(false);
    }
  }

  return (
    <form className="qa" onSubmit={submit} noValidate>
      <div className="repay-head">
        <span className="muted">{plan.title}</span>
        <b className="num">{formatPaise(plan.amount_paise)}</b>
      </div>
      <div className="field-label">{t('paidAmount')}</div>
      <AmountInput value={amount} onChange={setAmount} label={t('paidAmount')} invalid={paise === null} />
      {paise === null && <p className="field-error">{t('enterAmount')}</p>}
      <label className="field">
        <span>{t('paidOn')}</span>
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </label>
      <div className="field-label">{t('paidFrom')}</div>
      <AccountChips value={account} onChange={setAccount} />
      {error && <p className="form-error">{error}</p>}
      <div className="qa-footer">
        <button type="submit" className="btn btn-primary btn-block" disabled={saving || paise === null}>
          <CircleCheck size={18} /> {saving ? t('saving') : `${t('markPaid')} ${paise ? formatPaise(paise) : ''}`}
        </button>
      </div>
    </form>
  );
}
