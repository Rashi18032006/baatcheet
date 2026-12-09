import { useCallback, useEffect, useState } from 'react';
import { api, getToken, setToken } from './lib/api';
import { ChatProvider } from './lib/ChatContext';
import AuthPage from './pages/AuthPage';
import ChatPage from './pages/ChatPage';

export default function App() {
  const [session, setSession] = useState(() => (getToken() ? 'checking' : null));
  // session: null (logged out) | 'checking' | { user, token }

  useEffect(() => {
    if (session !== 'checking') return;
    api('/auth/me')
      .then(({ user }) => setSession({ user, token: getToken() }))
      .catch(() => { setToken(null); setSession(null); });
  }, [session]);

  const login = ({ user, token }) => {
    setToken(token);
    setSession({ user, token });
  };

  const logout = useCallback(() => {
    setToken(null);
    setSession(null);
  }, []);

  if (session === 'checking') return <div className="splash"><span className="wordmark" lang="hi">बातचीत</span></div>;
  if (!session) return <AuthPage onLogin={login} />;

  return (
    <ChatProvider me={session.user} token={session.token} onLogout={logout}>
      <ChatPage />
    </ChatProvider>
  );
}
