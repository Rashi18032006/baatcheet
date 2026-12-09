import { useState } from 'react';
import { api } from '../lib/api';

export default function AuthPage({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ username: '', displayName: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isRegister = mode === 'register';

  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await api(isRegister ? '/auth/register' : '/auth/login', { method: 'POST', body: form });
      onLogin(data);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <form className="auth__card" onSubmit={submit} noValidate>
        <div className="airmail" aria-hidden="true" />
        <div className="auth__brand">
          <span className="wordmark" lang="hi">बातचीत</span>
          <span className="auth__name">Baatcheet</span>
        </div>
        <h1 className="auth__title">{isRegister ? 'Create your account' : 'Log in to your chats'}</h1>

        <label className="field">
          <span>Username</span>
          <input autoFocus autoComplete="username" value={form.username} onChange={update('username')}
            placeholder="e.g. rashi.k" required />
        </label>
        {isRegister && (
          <label className="field">
            <span>Your name</span>
            <input autoComplete="name" value={form.displayName} onChange={update('displayName')}
              placeholder="How friends will see you" required />
          </label>
        )}
        <label className="field">
          <span>Password</span>
          <input type="password" autoComplete={isRegister ? 'new-password' : 'current-password'}
            value={form.password} onChange={update('password')}
            placeholder={isRegister ? 'At least 8 characters' : ''} required />
        </label>

        {error && <p className="form-error" role="alert">{error}</p>}

        <button className="btn btn--primary btn--wide" disabled={busy}>
          {busy ? 'Please wait…' : isRegister ? 'Create account' : 'Log in'}
        </button>

        <p className="auth__switch">
          {isRegister ? 'Already have an account?' : 'New here?'}{' '}
          <button type="button" className="link" onClick={() => { setMode(isRegister ? 'login' : 'register'); setError(''); }}>
            {isRegister ? 'Log in' : 'Create an account'}
          </button>
        </p>
      </form>
    </main>
  );
}
