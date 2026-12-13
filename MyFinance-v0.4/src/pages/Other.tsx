import { ArrowLeft, Bot, ChevronRight, ClipboardList, Cloud, ReceiptText, Search, Tags, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Card, EmptyState, TxnRow, useRelativeDate, useToast } from '../components/common';
import { EditEntry } from '../components/QuickAdd';
import { searchEntries } from '../lib/entries';
import type { Transaction } from '../lib/types';
import { useFinance } from '../data/store';
import { useI18n, type TKey } from '../i18n';

export function Activity() {
  const { t } = useI18n();
  const { data } = useFinance();
  const rel = useRelativeDate();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [limit, setLimit] = useState(200);
  const searching = query.trim().length > 0;
  const all = searchEntries(data, query)
    .sort((a, b) => (a.occurred_on === b.occurred_on ? b.created_at.localeCompare(a.created_at) : b.occurred_on.localeCompare(a.occurred_on)))
    ;
  const sorted = searching ? all : all.slice(0, limit);
  const hidden = all.length - sorted.length;
  const groups = new Map<string, typeof sorted>();
  for (const tx of sorted) groups.set(tx.occurred_on, [...(groups.get(tx.occurred_on) ?? []), tx]);
  return (
    <div className="page">
      <header className="top">
        <h1 className="top-title">{t('activityTitle')}</h1>
      </header>
      <label className="search-box">
        <Search size={18} />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('searchPh')} aria-label={t('search')} />
        {searching && (
          <button type="button" className="icon-btn small-btn" onClick={() => setQuery('')} aria-label={t('clear')}>
            <X size={16} />
          </button>
        )}
      </label>
      {searching ? <p className="note">{t('searchCount', { n: all.length })}</p> : <p className="note">{t('tapToEdit')}</p>}
      {sorted.length === 0 ? (
        <Card>
          <EmptyState icon={<ReceiptText size={28} strokeWidth={1.5} />} title={searching ? t('noMatches') : t('noActivity')} />
        </Card>
      ) : (
        [...groups.entries()].map(([date, txns]) => (
          <Card key={date} title={rel(date)}>
            <ul className="txn-list">
              {txns.map((tx) => (
                <TxnRow key={tx.id} txn={tx} data={data} onOpen={setEditing} />
              ))}
            </ul>
          </Card>
        ))
      )}
      {hidden > 0 && (
        <button type="button" className="btn btn-soft btn-block" onClick={() => setLimit((l) => l + 300)}>
          {t('showOlder', { n: hidden })}
        </button>
      )}
      <EditEntry txn={editing} onClose={() => setEditing(null)} onSaved={toast} />
    </div>
  );
}

function Coming({ titleKey, n, bodyKey, icon }: { titleKey: TKey; n: number; bodyKey: TKey; icon: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="page">
      <header className="top">
        <h1 className="top-title">{t(titleKey)}</h1>
      </header>
      <Card>
        <EmptyState icon={icon} title={t('comingTitle', { n })} body={t(bodyKey)} />
      </Card>
    </div>
  );
}

export const Assistant = () => <Coming titleKey="navAssistant" n={5} bodyKey="comingAssistant" icon={<Bot size={28} strokeWidth={1.5} />} />;

export function Settings() {
  const { t } = useI18n();
  const { mode, email, sync, syncNow, signOut } = useFinance();
  const [confirmOut, setConfirmOut] = useState(false);
  const [persisted, setPersisted] = useState(false);
  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted).catch(() => {});
  }, []);
  const statusText =
    sync.state === 'syncing'
      ? t('syncSyncing')
      : sync.state === 'offline'
        ? sync.pending > 0 ? t('syncOffline', { n: sync.pending }) : t('syncOfflineNone')
        : sync.pending > 0
          ? t('syncPending', { n: sync.pending })
          : t('syncSynced');
  return (
    <div className="page">
      <header className="top">
        <Link to="/" className="icon-btn round" aria-label="Back">
          <ArrowLeft size={20} />
        </Link>
        <h1 className="top-title">{t('settings')}</h1>
        <span style={{ width: 40 }} />
      </header>
      <Card>
        <ul className="settings-links">
          <li>
            <Link to="/settings/categories">
              <Tags size={18} /> <span>{t('manageCategories')}</span> <ChevronRight size={18} className="muted" />
            </Link>
          </li>
          <li>
            <Link to="/planned">
              <ClipboardList size={18} /> <span>{t('plannedTitle')}</span> <ChevronRight size={18} className="muted" />
            </Link>
          </li>
        </ul>
      </Card>
      <Card title={<span className="title-icon"><Cloud size={16} /> {t('dataTitle')}</span>}>
        <p className="small">{mode === 'phone' ? t('dataPhone') : t('dataCloud')}</p>
        {persisted && <p className="small muted" style={{ marginTop: 6 }}>{t('dataProtected')}</p>}
        {mode === 'cloud' && <p className={`small sync-line ${sync.state === 'error' ? 'neg' : sync.pending > 0 ? 'muted' : 'pos'}`}>{statusText}</p>}
        {sync.state === 'error' && sync.message && <p className="small neg">{t('syncError', { msg: sync.message })}</p>}
        {sync.pending > 0 && (
          <button className="btn btn-soft btn-block" style={{ marginTop: 10 }} onClick={() => void syncNow()}>
            {t('syncNow')}
          </button>
        )}
      </Card>
      {mode === 'cloud' && (
      <Card>
        {email && <p className="muted small" style={{ marginBottom: 12 }}>{t('signedInAs', { email })}</p>}
        {confirmOut && sync.pending > 0 && <p className="form-error" style={{ marginBottom: 10 }}>{t('signOutWarn')}</p>}
        <button
          className="btn btn-soft btn-block"
          onClick={() => {
            if (sync.pending > 0 && !confirmOut) {
              setConfirmOut(true);
              return;
            }
            void signOut();
          }}
        >
          {confirmOut && sync.pending > 0 ? t('signOutAnyway') : t('signOut')}
        </button>
      </Card>
      )}
      <p className="center muted small">
        {t('appName')} · {t('version')} 0.6
      </p>
    </div>
  );
}
