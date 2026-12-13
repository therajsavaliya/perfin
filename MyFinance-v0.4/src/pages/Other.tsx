import { ArrowLeft, Bot, ChevronRight, ClipboardList, Cloud, Hourglass, ReceiptText, Tags } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Card, EmptyState, TxnRow, useRelativeDate } from '../components/common';
import { useFinance } from '../data/store';
import { useI18n, type TKey } from '../i18n';

export function Activity() {
  const { t } = useI18n();
  const { data } = useFinance();
  const rel = useRelativeDate();
  const sorted = data.transactions
    .filter((x) => !x.deleted_at)
    .slice()
    .sort((a, b) => (a.occurred_on === b.occurred_on ? b.created_at.localeCompare(a.created_at) : b.occurred_on.localeCompare(a.occurred_on)))
    .slice(0, 150);
  const groups = new Map<string, typeof sorted>();
  for (const tx of sorted) groups.set(tx.occurred_on, [...(groups.get(tx.occurred_on) ?? []), tx]);
  return (
    <div className="page">
      <header className="top">
        <h1 className="top-title">{t('activityTitle')}</h1>
      </header>
      <p className="note">
        <Hourglass size={14} /> {t('comingTitle', { n: 2 })}: {t('comingActivity')}
      </p>
      {sorted.length === 0 ? (
        <Card>
          <EmptyState icon={<ReceiptText size={28} strokeWidth={1.5} />} title={t('noActivity')} />
        </Card>
      ) : (
        [...groups.entries()].map(([date, txns]) => (
          <Card key={date} title={rel(date)}>
            <ul className="txn-list">
              {txns.map((tx) => (
                <TxnRow key={tx.id} txn={tx} data={data} />
              ))}
            </ul>
          </Card>
        ))
      )}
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
  const { t, lang, setLang } = useI18n();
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
      <Card title={t('language')}>
        <div className="segmented">
          <button aria-selected={lang === 'en'} className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>
            {t('english')}
          </button>
          <button aria-selected={lang === 'gu'} className={lang === 'gu' ? 'on' : ''} onClick={() => setLang('gu')}>
            {t('gujarati')}
          </button>
        </div>
      </Card>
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
        {t('appName')} · {t('version')} 0.5
      </p>
    </div>
  );
}
