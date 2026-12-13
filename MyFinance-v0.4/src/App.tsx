import { Bot, ChartPie, CloudUpload, HandCoins, House, ListOrdered, Plus, TriangleAlert, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import { QuickAdd } from './components/QuickAdd';
import { FinanceProvider, useFinance } from './data/store';
import { I18nProvider, useI18n } from './i18n';
import { ToastContext } from './components/common';
import { SetNewPassword, SignIn } from './pages/Auth';
import { Home } from './pages/Home';
import { LoanDetail, Loans, PersonDetail } from './pages/Loans';
import { Categories } from './pages/Categories';
import { Insights } from './pages/Insights';
import { Activity, Assistant, Settings } from './pages/Other';
import { Planned } from './pages/Planned';

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

function Shell() {
  const { t } = useI18n();
  const { status, error, reload, sync } = useFinance();
  const [qaOpen, setQaOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const online = useOnline();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // After signing out, the next sign-in always starts on the dashboard.
  useEffect(() => {
    if (status === 'signed_out' && pathname !== '/') navigate('/', { replace: true });
  }, [status, pathname, navigate]);
  const openQA = useCallback(() => setQaOpen(true), []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(id);
  }, [toast]);

  if (status === 'signed_out') return <SignIn />;
  if (status === 'recovery') return <SetNewPassword />;
  if (status === 'loading')
    return (
      <div className="splash">
        <img src="/icons/icon-192.png" width="56" height="56" alt="" />
      </div>
    );
  if (status === 'error')
    return (
      <div className="splash">
        <p>{t('loadError')}</p>
        <p className="muted small">{error}</p>
        <button className="btn btn-primary" onClick={() => void reload()}>
          {t('retry')}
        </button>
      </div>
    );

  const tabs = [
    { to: '/', label: t('navHome'), icon: House },
    { to: '/activity', label: t('navActivity'), icon: ListOrdered },
    { to: '/loans', label: t('navLoans'), icon: HandCoins },
    { to: '/insights', label: t('navInsights'), icon: ChartPie },
    { to: '/assistant', label: t('navAssistant'), icon: Bot },
  ];

  return (
    <ToastContext.Provider value={setToast}>
    <div className="app">
      {!online ? (
        <div className="offline-banner">
          <WifiOff size={14} /> {sync.pending > 0 ? t('syncOffline', { n: sync.pending }) : t('syncOfflineNone')}
        </div>
      ) : sync.state === 'error' && sync.message ? (
        <div className="offline-banner error-banner">
          <TriangleAlert size={14} /> {t('syncError', { msg: sync.message })}
        </div>
      ) : sync.pending > 0 ? (
        <div className="offline-banner">
          <CloudUpload size={14} /> {t('syncPending', { n: sync.pending })}
        </div>
      ) : null}
      <main>
        <Routes>
          <Route path="/" element={<Home onQuickAdd={openQA} />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="/loans" element={<Loans />} />
          <Route path="/loans/person/:personId" element={<PersonDetail />} />
          <Route path="/loans/:loanId" element={<LoanDetail />} />
          <Route path="/people" element={<Navigate to="/loans?tab=people" replace />} />
          <Route path="/insights" element={<Insights />} />
          <Route path="/assistant" element={<Assistant />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/settings/categories" element={<Categories />} />
          <Route path="/planned" element={<Planned />} />
          <Route path="*" element={<Home onQuickAdd={openQA} />} />
        </Routes>
      </main>

      <button className={`fab ${/^\/(loans|planned|settings)/.test(pathname) ? 'fab-hidden' : ''}`} onClick={openQA} aria-label={t('quickAdd')}>
        <Plus size={26} strokeWidth={2.2} />
      </button>

      <nav className="bottom-nav" aria-label="Main">
        {tabs.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
            <span className="nav-pill">
              <Icon size={21} strokeWidth={1.8} />
            </span>
            <span className="nav-label">{label}</span>
          </NavLink>
        ))}
      </nav>

      <QuickAdd open={qaOpen} onClose={() => setQaOpen(false)} onSaved={setToast} />
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
    </ToastContext.Provider>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <FinanceProvider>
        <BrowserRouter>
          <Shell />
        </BrowserRouter>
      </FinanceProvider>
    </I18nProvider>
  );
}
