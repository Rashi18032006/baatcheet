import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useChat } from '../lib/ChatContext';
import { formatDay, isSameDay } from '../lib/format';
import MessageItem from './MessageItem';
import { IconDown } from './Icons';

const NEAR_BOTTOM_PX = 120;
const GROUP_GAP_MS = 5 * 60 * 1000; // messages from one person within 5 min are grouped

export default function MessageList({ conversation, onReply, onEdit }) {
  const { me, state, actions } = useChat();
  const box = state.messages[conversation.id];
  const items = box?.items || [];
  const scrollRef = useRef(null);
  const nearBottom = useRef(true);
  const prevFirstId = useRef(null);
  const prevLastId = useRef(null);
  const heightBeforeOlder = useRef(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [newBelow, setNewBelow] = useState(false);

  const scrollToBottom = (smooth = false) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    setNewBelow(false);
  };

  // Keep the view steady when older messages are added on top,
  // and follow new messages when the user is already at the bottom.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !items.length) return;
    const firstId = items[0].id;
    const last = items.at(-1);

    if (heightBeforeOlder.current != null && firstId !== prevFirstId.current) {
      el.scrollTop += el.scrollHeight - heightBeforeOlder.current;
      heightBeforeOlder.current = null;
    } else if (prevLastId.current == null) {
      if (!state.highlightId) scrollToBottom();
    } else if (last.id !== prevLastId.current) {
      if (last.senderId === me.id || nearBottom.current) scrollToBottom(true);
      else setNewBelow(true);
    }
    prevFirstId.current = firstId;
    prevLastId.current = last.id;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // Jump to a highlighted message (from search or a reply quote).
  useEffect(() => {
    if (!state.highlightId) return undefined;
    const el = document.getElementById(`msg-${state.highlightId}`);
    if (!el) return undefined;
    el.scrollIntoView({ block: 'center' });
    const timer = setTimeout(actions.highlightDone, 2200);
    return () => clearTimeout(timer);
  }, [state.highlightId, items, actions]);

  async function onScroll() {
    const el = scrollRef.current;
    nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (nearBottom.current) setNewBelow(false);
    if (el.scrollTop < 80 && box?.hasMore && !loadingOlder) {
      setLoadingOlder(true);
      heightBeforeOlder.current = el.scrollHeight;
      await actions.loadOlder(conversation.id);
      setLoadingOlder(false);
    }
  }

  async function jumpTo(messageId) {
    await actions.openConversation(conversation.id, { highlightId: messageId });
  }

  return (
    <div className="messages" ref={scrollRef} onScroll={onScroll} role="log" aria-live="polite">
      {!box?.loaded && <p className="messages__note">Loading messages…</p>}
      {box?.loaded && box.hasMore && <p className="messages__note">{loadingOlder ? 'Loading older messages…' : 'Scroll up for older messages'}</p>}
      {box?.loaded && !items.length && (
        <p className="messages__note messages__note--start">
          This is the start of your chat. Messages you send appear here instantly.
        </p>
      )}

      {items.map((m, i) => {
        const prev = items[i - 1];
        const newDay = !prev || !isSameDay(prev.createdAt, m.createdAt);
        const grouped = !newDay && prev && prev.senderId === m.senderId
          && new Date(m.createdAt) - new Date(prev.createdAt) < GROUP_GAP_MS;
        return (
          <Fragment key={m.tempId || m.id}>
            {newDay && <div className="day"><span>{formatDay(m.createdAt)}</span></div>}
            <MessageItem
              message={m}
              conversation={conversation}
              mine={m.senderId === me.id}
              grouped={grouped}
              highlighted={state.highlightId === m.id}
              onReply={onReply}
              onEdit={onEdit}
              onJump={jumpTo}
            />
          </Fragment>
        );
      })}

      {newBelow && (
        <button className="jump-latest" onClick={() => scrollToBottom(true)}>
          New messages <IconDown size={16} />
        </button>
      )}
    </div>
  );
}
