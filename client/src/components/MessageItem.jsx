import { memo } from 'react';
import { useChat } from '../lib/ChatContext';
import { formatBytes, formatTime, isImage } from '../lib/format';
import { messageStatus, readBy } from '../lib/receipts';
import { RichText } from './RichText';
import { IconEdit, IconFile, IconReply, IconRetry, IconTrash, Ticks } from './Icons';

const EDIT_WINDOW_MS = 15 * 60 * 1000; // same rule as the server

function MessageItem({ message: m, conversation, mine, grouped, highlighted, onReply, onEdit, onJump }) {
  const { me, actions } = useChat();
  const isGroup = conversation.type === 'group';
  const real = typeof m.id === 'number';
  const canEdit = mine && real && !m.deleted && m.body && !m.attachment
    && Date.now() - new Date(m.createdAt).getTime() < EDIT_WINDOW_MS;
  const status = mine ? messageStatus(m, conversation, me.id) : null;
  const reads = mine && isGroup && real ? readBy(m, conversation, me.id) : null;

  const classes = [
    'msg', mine ? 'msg--mine' : 'msg--theirs', grouped && 'msg--grouped',
    highlighted && 'msg--highlight', m.deleted && 'msg--deleted', m.failed && 'msg--failed',
  ].filter(Boolean).join(' ');

  function confirmDelete() {
    if (window.confirm('Delete this message for everyone?')) actions.deleteMessage(m.id);
  }

  return (
    <div className={classes} id={real ? `msg-${m.id}` : undefined}>
      <div className="msg__bubble" tabIndex={real && !m.deleted ? 0 : undefined}>
        {isGroup && !mine && !grouped && <div className="msg__sender">{m.senderName}</div>}

        {m.replyTo && !m.deleted && (
          <button className="quote" onClick={() => onJump(m.replyTo.id)} title="Go to the original message">
            <span className="quote__name">{m.replyTo.senderId === me.id ? 'You' : m.replyTo.senderName}</span>
            <span className="quote__text">
              {m.replyTo.deleted ? 'This message was deleted' : m.replyTo.body || m.replyTo.attachmentName || 'File'}
            </span>
          </button>
        )}

        {m.deleted ? (
          <p className="msg__text msg__text--deleted">{mine ? 'You deleted this message' : 'This message was deleted'}</p>
        ) : (
          <>
            {m.attachment && (isImage(m.attachment) ? (
              <a className="msg__image" href={m.attachment.url} target="_blank" rel="noopener noreferrer">
                <img src={m.attachment.url} alt={m.attachment.name} loading="lazy" />
              </a>
            ) : (
              <a className="msg__file" href={m.attachment.url} download={m.attachment.name}>
                <IconFile size={22} />
                <span>
                  <span className="msg__file-name">{m.attachment.name}</span>
                  <span className="msg__file-size">{formatBytes(m.attachment.size)}</span>
                </span>
              </a>
            ))}
            {m.body && <p className="msg__text"><RichText text={m.body} /></p>}
          </>
        )}

        <span className="msg__meta">
          {m.editedAt && !m.deleted && <span className="msg__edited">edited</span>}
          <time dateTime={m.createdAt}>{formatTime(m.createdAt)}</time>
          {mine && !m.deleted && (
            <span title={reads ? `Read by ${reads.read} of ${reads.total}` : undefined}><Ticks status={status} size={14} /></span>
          )}
        </span>
      </div>

      {m.failed && (
        <div className="msg__failed">
          Not sent.
          <button className="link" onClick={() => actions.retryMessage(m)}><IconRetry size={14} /> Try again</button>
          <button className="link" onClick={() => actions.discardMessage(m)}>Discard</button>
        </div>
      )}

      {real && !m.deleted && (
        <div className="msg__actions">
          <button className="icon-btn icon-btn--small" onClick={() => onReply(m)} aria-label="Reply" title="Reply"><IconReply size={16} /></button>
          {canEdit && <button className="icon-btn icon-btn--small" onClick={() => onEdit(m)} aria-label="Edit" title="Edit"><IconEdit size={16} /></button>}
          {mine && <button className="icon-btn icon-btn--small" onClick={confirmDelete} aria-label="Delete" title="Delete for everyone"><IconTrash size={16} /></button>}
        </div>
      )}
    </div>
  );
}

export default memo(MessageItem);
