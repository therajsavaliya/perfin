// Sign in / create account / forgot password / set new password.
// No demo mode: without an account nothing is shown or saved.
import { useState } from 'react';
import { useFinance } from '../data/store';
import { useI18n } from '../i18n';
import { supabase } from '../lib/supabase';

function Brand() {
  const { t } = useI18n();
  return (
    <div className="brand">
      <img src="/icons/icon-192.png" width="64" height="64" alt="" className="brand-mark" />
      <h1>{t('appName')}</h1>
      <p>{t('welcome')}</p>
    </div>
  );
}

function LangSwitch() {
  const { lang, setLang } = useI18n();
  return (
    <button className="lang-switch" onClick={() => setLang(lang === 'en' ? 'gu' : 'en')}>
      {lang === 'en' ? 'ગુજરાતી' : 'English'}
    </button>
  );
}

type Mode = 'in' | 'up' | 'forgot';

export function SignIn() {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    const mail = email.trim();
    if (mode === 'forgot') {
      const { error } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: window.location.origin });
      setBusy(false);
      if (error) setErr(error.message);
      else setMsg(t('resetSent'));
      return;
    }
    const res =
      mode === 'in'
        ? await supabase.auth.signInWithPassword({ email: mail, password })
        : await supabase.auth.signUp({ email: mail, password, options: { emailRedirectTo: window.location.origin } });
    setBusy(false);
    if (res.error) setErr(res.error.message);
    else if (mode === 'up' && !res.data.session) setMsg(t('checkEmail'));
  }

  const switchTo = (m: Mode) => {
    setMode(m);
    setErr(null);
    setMsg(null);
  };

  return (
    <div className="auth">
      <LangSwitch />
      <Brand />
      <form className="auth-card" onSubmit={submit}>
        <label className="field">
          <span>{t('email')}</span>
          <input type="email" inputMode="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode !== 'forgot' && (
          <label className="field">
            <span>{t('password')}</span>
            <input
              type="password"
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mode === 'up' && <small className="muted">{t('passwordHint')}</small>}
          </label>
        )}
        {err && <p className="form-error">{err}</p>}
        {msg && <p className="form-ok">{msg}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {mode === 'in' ? t('signIn') : mode === 'up' ? t('createAccount') : t('sendReset')}
        </button>
        {mode === 'in' && (
          <>
            <button type="button" className="btn btn-link" onClick={() => switchTo('up')}>
              {t('noAccount')}
            </button>
            <button type="button" className="btn btn-link muted-link" onClick={() => switchTo('forgot')}>
              {t('forgotPassword')}
            </button>
          </>
        )}
        {mode !== 'in' && (
          <button type="button" className="btn btn-link" onClick={() => switchTo('in')}>
            {mode === 'up' ? t('haveAccount') : t('backToSignIn')}
          </button>
        )}
      </form>
    </div>
  );
}

export function SetNewPassword() {
  const { t } = useI18n();
  const { finishRecovery } = useFinance();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) setErr(error.message);
    else finishRecovery();
  }
  return (
    <div className="auth">
      <Brand />
      <form className="auth-card" onSubmit={submit}>
        <label className="field">
          <span>{t('newPassword')}</span>
          <input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          <small className="muted">{t('passwordHint')}</small>
        </label>
        {err && <p className="form-error">{err}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {t('setPassword')}
        </button>
      </form>
    </div>
  );
}
