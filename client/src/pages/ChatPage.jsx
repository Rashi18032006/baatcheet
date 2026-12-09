import { useEffect, useState } from 'react';
import { useChat } from '../lib/ChatContext';
import Sidebar from '../components/Sidebar';
import ChatWindow from '../components/ChatWindow';
import NewGroupModal from '../components/NewGroupModal';
import Toast from '../components/Toast';

export default function ChatPage() {
  const { state } = useChat();
  const [showNewGroup, setShowNewGroup] = useState(false);
  const active = state.conversations.find((c) => c.id === state.activeId) || null;

  // Phones show one pane at a time: the list, or the open chat.
  useEffect(() => {
    document.body.dataset.chatOpen = active ? 'true' : 'false';
  }, [active]);

  return (
    <div className={`app ${active ? 'app--chat-open' : ''}`}>
      <div className="airmail airmail--app" aria-hidden="true" />
      <Sidebar onNewGroup={() => setShowNewGroup(true)} />
      {active ? (
        <ChatWindow key={active.id} conversation={active} />
      ) : (
        <section className="empty-pane">
          <span className="wordmark wordmark--large" lang="hi">बातचीत</span>
          <p>Pick a chat on the left, or search for a classmate to start a new one.</p>
        </section>
      )}
      {showNewGroup && <NewGroupModal onClose={() => setShowNewGroup(false)} />}
      <Toast />
      {!state.connected && state.listLoaded && <div className="offline-bar" role="status">Reconnecting…</div>}
    </div>
  );
}
