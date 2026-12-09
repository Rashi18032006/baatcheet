import { useState } from 'react';
import { useChat } from '../lib/ChatContext';
import { formatLastSeen, otherMember } from '../lib/format';
import Avatar from './Avatar';
import MessageList from './MessageList';
import Composer from './Composer';
import GroupInfoModal from './GroupInfoModal';
import { IconBack, IconInfo } from './Icons';

export default function ChatWindow({ conversation }) {
  const { me, state, actions, title } = useChat();
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [showInfo, setShowInfo] = useState(false);

  const isGroup = conversation.type === 'group';
  const other = isGroup ? null : otherMember(conversation, me.id);
  const typers = Object.values(state.typing[conversation.id] || {});

  let status;
  if (typers.length) {
    status = isGroup
      ? `${typers.map((t) => t.name.split(' ')[0]).join(' and ')} ${typers.length > 1 ? 'are' : 'is'} typing…`
      : 'typing…';
  } else if (isGroup) {
    status = conversation.members.map((m) => (m.id === me.id ? 'You' : m.displayName.split(' ')[0])).join(', ');
  } else {
    status = other?.online ? 'online' : formatLastSeen(other?.lastSeenAt);
  }

  return (
    <section className="chat" aria-label={`Chat with ${title(conversation)}`}>
      <header className="chat__head">
        <button className="icon-btn chat__back" onClick={actions.closeConversation} aria-label="Back to chats"><IconBack /></button>
        <button className="chat__who" onClick={() => isGroup && setShowInfo(true)} disabled={!isGroup}>
          <Avatar id={isGroup ? conversation.id + 3 : other?.id} name={title(conversation)} group={isGroup} online={other?.online} size={40} />
          <span className="chat__who-text">
            <span className="chat__name">{title(conversation)}</span>
            <span className={`chat__status ${typers.length ? 'chat__status--typing' : ''}`}>{status}</span>
          </span>
        </button>
        {isGroup && (
          <button className="icon-btn" onClick={() => setShowInfo(true)} aria-label="Group info" title="Group info"><IconInfo /></button>
        )}
      </header>

      <MessageList
        conversation={conversation}
        onReply={(m) => { setEditing(null); setReplyTo(m); }}
        onEdit={(m) => { setReplyTo(null); setEditing(m); }}
      />

      <Composer
        conversation={conversation}
        replyTo={replyTo}
        editing={editing}
        onCancelReply={() => setReplyTo(null)}
        onCancelEdit={() => setEditing(null)}
      />

      {showInfo && <GroupInfoModal conversation={conversation} onClose={() => setShowInfo(false)} />}
    </section>
  );
}
