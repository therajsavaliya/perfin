// Home = Quick Add. The app opens straight to the entry form; no totals are
// shown here, so nobody glancing at the phone sees your money.
import { Settings as SettingsIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useToast } from '../components/common';
import { QuickAddForm } from '../components/QuickAdd';
import { useFinance } from '../data/store';
import { useI18n } from '../i18n';

export function Home() {
  const { t } = useI18n();
  const { data } = useFinance();
  const toast = useToast();
  const [round, setRound] = useState(0); // new blank form after every save
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('goodMorning') : hour < 17 ? t('goodAfternoon') : t('goodEvening');

  return (
    <div className="page home">
      <header className="top">
        <div>
          <p className="top-kicker">{greeting}</p>
          <h1 className="top-title">{data.profile?.display_name || t('appName')}</h1>
        </div>
        <Link to="/settings" className="icon-btn round" aria-label={t('settings')}>
          <SettingsIcon size={20} strokeWidth={1.8} />
        </Link>
      </header>

      <section className="card home-qa">
        <h2 className="home-qa-title">{t('quickAdd')}</h2>
        <QuickAddForm
          key={round}
          inline
          initialKind="expense"
          onDone={(m) => {
            toast(m);
            setRound((r) => r + 1);
          }}
        />
      </section>
    </div>
  );
}
