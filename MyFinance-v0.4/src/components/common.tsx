import { X } from 'lucide-react';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useI18n, type Lang, type TKey } from '../i18n';
import { addDays, today } from '../lib/dates';
import { formatPaise } from '../lib/money';
import type { Category, FinanceData, Transaction } from '../lib/types';
import { CategoryIcon, TxnIcon } from './icons';

export function catName(c: Category | undefined | null, lang: Lang): string {
  if (!c) return '—';
  return lang === 'gu' && c.name_gu ? c.name_gu : c.name;
}

const MONTHS_GU = ['જાન્યુ', 'ફેબ્રુ', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઑગસ્ટ', 'સપ્ટે', 'ઑક્ટો', 'નવે', 'ડિસે'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shortDate(iso: string, lang: Lang): string {
  const m = Number(iso.slice(5, 7)) - 1;
  const d = Number(iso.slice(8, 10));
  return `${d} ${(lang === 'gu' ? MONTHS_GU : MONTHS_EN)[m]}`;
}

export function monthName(iso: string, lang: Lang): string {
  const m = Number(iso.slice(5, 7)) - 1;
  return (lang === 'gu' ? MONTHS_GU : MONTHS_EN)[m];
}

export function useRelativeDate() {
  const { t, lang } = useI18n();
  return (iso: string) => {
    const t0 = today();
    if (iso === t0) return t('today');
    if (iso === addDays(t0, -1)) return t('yesterday');
    return shortDate(iso, lang);
  };
}

/** Money with colour meaning: green in, red out (sparingly), neutral else. */
export function Money({ paise, tone = 'neutral', plus, className = '' }: { paise: number; tone?: 'in' | 'out' | 'neutral'; plus?: boolean; className?: string }) {
  return <span className={`num money money-${tone} ${className}`}>{formatPaise(paise, { showPlus: plus })}</span>;
}

const IN_TYPES = new Set(['income', 'borrow', 'lend_collection', 'adjustment_in']);

export function TxnRow({ txn, data, showPerson = true, onOpen }: { txn: Transaction; data: FinanceData; showPerson?: boolean; onOpen?: (t: Transaction) => void }) {
  const { lang, t } = useI18n();
  const rel = useRelativeDate();
  const cat = data.categories.find((c) => c.id === txn.category_id);
  const acc = data.accounts.find((a) => a.id === txn.account_id);
  const to = data.accounts.find((a) => a.id === txn.to_account_id);
  const person = data.people.find((p) => p.id === txn.person_id);
  const loanEvent: Partial<Record<Transaction['type'], TKey>> = {
    borrow: 'borrowedEvent', lend: 'lentEvent', borrow_repayment: 'repaidEvent', lend_collection: 'collectedEvent',
  };
  const eventKey = loanEvent[txn.type];
  const title = eventKey
    ? showPerson && person ? `${t(eventKey)} · ${person.name}` : t(eventKey)
    : txn.description?.trim() || (txn.type === 'transfer' ? `${acc?.name ?? ''} → ${to?.name ?? ''}` : person ? person.name : catName(cat, lang));
  const sub = [
    eventKey ? (txn.type === 'borrow' || txn.type === 'lend' ? txn.description || txn.notes : txn.notes) : txn.type === 'transfer' ? null : cat ? catName(cat, lang) : person?.name,
    acc && txn.type !== 'transfer' ? acc.name : null,
    rel(txn.occurred_on),
  ]
    .filter(Boolean)
    .join(' · ');
  const isIn = IN_TYPES.has(txn.type);
  const tone = txn.type === 'income' ? 'in' : txn.type === 'expense' ? 'out' : 'neutral';
  const body = (
    <>
      {cat ? <CategoryIcon cat={cat} /> : <TxnIcon txn={txn} />}
      <div className="txn-main">
        <div className="txn-title">{title}</div>
        <div className="txn-sub">{sub}</div>
      </div>
      <Money paise={txn.type === 'transfer' || txn.type === 'settlement' ? txn.amount_paise : isIn ? txn.amount_paise : -txn.amount_paise} tone={tone} plus={isIn} />
    </>
  );
  return (
    <li className="txn-row">
      {txn.loan_id ? (
        <Link to={`/loans/${txn.loan_id}`} className="txn-link">
          {body}
        </Link>
      ) : onOpen && (txn.type === 'income' || txn.type === 'expense') ? (
        <button type="button" className="txn-link txn-btn" onClick={() => onOpen(txn)} aria-label={t('editEntry')}>
          {body}
        </button>
      ) : (
        body
      )}
    </li>
  );
}

export function Card({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="card-head">
          {title && <h2 className="card-title">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-art">{icon}</div>
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}

// ---------- Toast (short confirmation message) ----------
export const ToastContext = createContext<(msg: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);
