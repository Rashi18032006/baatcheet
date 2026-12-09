import { useEffect } from 'react';
import { useChat } from '../lib/ChatContext';

// Short error/info message at the bottom of the screen.
export default function Toast() {
  const { state, actions } = useChat();
  const toast = state.toast;

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => actions.toast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast, actions]);

  if (!toast) return null;
  return <div className="toast" role="alert" key={toast.at}>{toast.message}</div>;
}
