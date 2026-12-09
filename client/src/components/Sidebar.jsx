import { useEffect, useMemo, useState } from 'react';
import { useChat } from '../lib/ChatContext';
import { api } from '../lib/api';
import { formatListTime, otherMember } from '../lib/format';
import { messageStatus } from '../lib/receipts';
import Avatar from './Avatar';
import { Highlighted } from './RichText';
import { IconBell, IconClose, IconFile, IconGroup, IconLogout, IconSearch, Ticks } from './Icons';

export default function Sidebar({ onNewGroup }) {
  const { me, state, conversations, actions, onLogout, title } = useChat();
  const [q, setQ] = useState('');
  const [people, setPeople] = useState([]);
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [permission, setPermission] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));

  const query = q.trim();

  // Search people and message text as you type (waits 250 ms after the last key).
  useEffect(() => {
    if (query.length < 2) { setPeople([]); setResults([]); return undefined; }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const [u, s] = await Promise.all([
          api(`/users?q=${encodeURIComponent(query)}`),
          api(`/search?q=${encodeURIComponent(query)}`),
        ]);
        setPeople(u.users);
        setResults(s.results);
      } catch (err) {
        actions.toast(err.message);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, actions]);

  const matchingChats = useMemo(() => (query
    ? conversations.filter((c) => title(c).toLowerCase().includes(query.toLowerCase()))
    : conversations), [query, conversations, title]);

  // People you don't already have a direct chat with.
  const directWith = new Set(conversations.filter((c) => c.type === 'direct').map((c) => otherMember(c, me.id)?.id));
  const newPeople = people.filter((p) => !directWith.has(p.id));

  async function enableNotifications() {
    const result = await Notification.requestPermission();
    setPermission(result);
  }

  return (
    <aside className="sidebar" aria-label="Chats">
      <header className="sidebar__head">
        <div className="sidebar__me">
          <Avatar id={me.id} name={me.displayName} size={36} />
          <div>
            <span className="wordmark wordmark--small" lang="hi">बातचीत</span>
            <span className="sidebar__me-name">{me.displayName}</span>
          </div>
        </div>
        <div className="sidebar__tools">
          {permission === 'default' && (
            <button className="icon-btn" onClick={enableNotifications} title="Turn on notifications" aria-label="Turn on notifications">
              <IconBell />
            </button>
          )}
          <button className="icon-btn" onClick={onNewGroup} title="New group" aria-label="New group"><IconGroup /></button>
          <button className="icon-btn" onClick={onLogout} title="Log out" aria-label="Log out"><IconLogout /></button>
        </div>
      </header>

      <div className="search">
        <IconSearch size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats, people and messages"
          aria-label="Search chats, people and messages" />
        {q && <button className="icon-btn icon-btn--small" onClick={() => setQ('')} aria-label="Clear search"><IconClose size={16} /></button>}
      </div>

      <div className="sidebar__scroll">
        {query && matchingChats.length > 0 && <h2 className="list-heading">Chats</h2>}
        {matchingChats.map((c) => (
          <ChatRow key={c.id} conversation={c} active={c.id === state.activeId}
            typing={state.typing[c.id]} onOpen={() => { actions.openConversation(c.id); setQ(''); }} />
        ))}

        {!query && state.listLoaded && !conversations.length && (
          <div className="list-empty">
            <p>No chats yet.</p>
            <p>Search for a classmate above to start a conversation, or create a group.</p>
          </div>
        )}

        {query.length >= 2 && (
          <>
            {newPeople.length > 0 && <h2 className="list-heading">People</h2>}
            {newPeople.map((p) => (
              <button key={p.id} className="row" onClick={() => { actions.startDirect(p.id); setQ(''); }}>
                <Avatar id={p.id} name={p.displayName} online={p.online} />
                <span className="row__main">
                  <span className="row__title">{p.displayName}</span>
                  <span className="row__sub">@{p.username}</span>
                </span>
              </button>
            ))}
            {results.length > 0 && <h2 className="list-heading">Messages</h2>}
            {results.map((r) => {
              const conv = conversations.find((c) => c.id === r.conversationId);
              return (
                <button key={r.messageId} className="row row--result"
                  onClick={() => { actions.openConversation(r.conversationId, { highlightId: r.messageId }); setQ(''); }}>
                  <span className="row__main">
                    <span className="row__title">
                      {conv ? title(conv) : 'Chat'}
                      <span className="row__time">{formatListTime(r.createdAt)}</span>
                    </span>
                    <span className="row__sub">
                      {r.senderId === me.id ? 'You: ' : r.conversationType === 'group' ? `${r.senderName}: ` : ''}
                      <Highlighted text={r.snippet} />
                    </span>
                  </span>
                </button>
              );
            })}
            {searching && <p className="list-note">Searching…</p>}
            {!searching && !matchingChats.length && !newPeople.length && !results.length && (
              <p className="list-note">Nothing matches "{query}". Try a name, a username or a word from a message.</p>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

function ChatRow({ conversation: c, active, typing, onOpen }) {
  const { me, title } = useChat();
  const other = c.type === 'direct' ? otherMember(c, me.id) : null;
  const typers = Object.values(typing || {});
  const last = c.lastMessage;
  const mine = last && last.senderId === me.id;
  const sender = last && !mine && c.type === 'group' ? `${c.members.find((m) => m.id === last.senderId)?.displayName?.split(' ')[0] || 'Someone'}: ` : '';

  let preview;
  if (typers.length) {
    preview = <span className="row__typing">{c.type === 'group' ? `${typers[0].name.split(' ')[0]} is typing…` : 'typing…'}</span>;
  } else if (!last) {
    preview = <span className="row__muted">{c.type === 'group' ? 'Group created. Say hello!' : 'No messages yet'}</span>;
  } else if (last.deleted) {
    preview = <span className="row__muted">{mine ? 'You deleted this message' : 'This message was deleted'}</span>;
  } else {
    preview = (
      <>
        {mine && typeof last.id === 'number' && <Ticks status={messageStatus(last, c, me.id)} size={14} />}
        {sender}
        {last.attachmentName && !last.body && <><IconFile size={14} /> {last.attachmentName}</>}
        {last.body}
      </>
    );
  }

  return (
    <button className={`row ${active ? 'row--active' : ''}`} onClick={onOpen} aria-current={active ? 'true' : undefined}>
      <Avatar id={c.type === 'group' ? c.id + 3 : other?.id} name={title(c)}
        group={c.type === 'group'} online={other?.online} />
      <span className="row__main">
        <span className="row__title">
          <span className="row__name">{title(c)}</span>
          {last && <span className={`row__time ${c.unreadCount ? 'row__time--unread' : ''}`}>{formatListTime(last.createdAt)}</span>}
        </span>
        <span className="row__sub">
          <span className="row__preview">{preview}</span>
          {c.unreadCount > 0 && <span className="badge" aria-label={`${c.unreadCount} unread`}>{c.unreadCount > 99 ? '99+' : c.unreadCount}</span>}
        </span>
      </span>
    </button>
  );
}
