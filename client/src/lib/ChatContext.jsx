// The heart of the frontend: one place that holds all chat data, talks to the
// server (REST + Socket.IO) and gives components simple actions to call.
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import { io } from 'socket.io-client';
import { api } from './api';
import { conversationTitle } from './format';

const ChatContext = createContext(null);
export const useChat = () => useContext(ChatContext);

const TYPING_TTL_MS = 5000;

const initialState = {
  connected: false,
  listLoaded: false,
  conversations: [],     // chat list (each has members, lastMessage, unreadCount)
  messages: {},          // conversationId -> { items, hasMore, loaded }
  typing: {},            // conversationId -> { userId: { name, at } }
  activeId: null,        // the open chat
  highlightId: null,     // a message to scroll to (from search or a reply quote)
  toast: null,
};

// ---------- pure helpers for the reducer ----------

const preview = (m) => ({
  id: m.id, senderId: m.senderId, body: m.body, deleted: m.deleted,
  attachmentName: m.attachment?.name || null, createdAt: m.createdAt,
});

const mapConversation = (state, id, fn) => ({
  ...state,
  conversations: state.conversations.map((c) => (c.id === id ? fn(c) : c)),
});

function mapMessages(state, conversationId, fn) {
  const box = state.messages[conversationId];
  if (!box) return state;
  return { ...state, messages: { ...state.messages, [conversationId]: { ...box, items: fn(box.items) } } };
}

const dedupe = (items) => {
  const seen = new Set();
  return items.filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
};

function reducer(state, action) {
  switch (action.type) {
    case 'connected':
      return { ...state, connected: action.value };

    case 'conversations':
      return { ...state, conversations: action.list, listLoaded: true };

    case 'conversation': {
      const exists = state.conversations.some((c) => c.id === action.conversation.id);
      return {
        ...state,
        conversations: exists
          ? state.conversations.map((c) => (c.id === action.conversation.id ? action.conversation : c))
          : [action.conversation, ...state.conversations],
      };
    }

    case 'conversationRemoved': {
      const { [action.id]: _removed, ...messages } = state.messages;
      return {
        ...state,
        messages,
        conversations: state.conversations.filter((c) => c.id !== action.id),
        activeId: state.activeId === action.id ? null : state.activeId,
      };
    }

    case 'open':
      return { ...state, activeId: action.id, highlightId: action.highlightId ?? null };

    case 'highlightDone':
      return { ...state, highlightId: null };

    case 'messagesLoaded': {
      const prev = state.messages[action.conversationId];
      const pending = prev ? prev.items.filter((m) => m.tempId) : [];
      const items = action.older && prev
        ? dedupe([...action.items, ...prev.items])
        : dedupe([...action.items, ...pending]);
      return {
        ...state,
        messages: { ...state.messages, [action.conversationId]: { items, hasMore: action.hasMore, loaded: true } },
      };
    }

    // A message from someone else (or from my other tab).
    case 'messageNew': {
      const m = action.message;
      let next = mapMessages(state, m.conversationId, (items) =>
        items.some((x) => x.id === m.id) ? items : [...items, m]);
      next = mapConversation(next, m.conversationId, (c) => {
        // Already counted? (The chat list may have been fetched after this
        // message was saved.) Then don't count it twice.
        const known = typeof c.lastMessage?.id === 'number' && c.lastMessage.id >= m.id;
        if (known) return c;
        return {
          ...c,
          lastMessage: preview(m),
          unreadCount: action.countUnread ? c.unreadCount + 1 : c.unreadCount,
        };
      });
      return next;
    }

    // My own message, shown straight away while it's being sent.
    case 'messagePending':
      return mapConversation(
        mapMessages(state, action.message.conversationId, (items) => [...items, action.message]),
        action.message.conversationId,
        (c) => ({ ...c, lastMessage: preview(action.message) }),
      );

    case 'messageSent':
      return mapConversation(
        mapMessages(state, action.message.conversationId, (items) =>
          items.map((m) => (m.tempId === action.tempId ? action.message : m))),
        action.message.conversationId,
        (c) => ({ ...c, lastMessage: preview(action.message) }),
      );

    case 'messageFailed':
      return mapMessages(state, action.conversationId, (items) =>
        items.map((m) => (m.tempId === action.tempId ? { ...m, pending: false, failed: true } : m)));

    case 'messageDiscard':
      return mapMessages(state, action.conversationId, (items) => items.filter((m) => m.tempId !== action.tempId));

    // Edited or deleted: replace it, and fix any reply quotes that point to it.
    case 'messageUpdated': {
      const m = action.message;
      let next = mapMessages(state, m.conversationId, (items) =>
        items.map((x) => {
          if (x.id === m.id) return m;
          if (x.replyTo?.id === m.id) {
            return { ...x, replyTo: { ...x.replyTo, body: m.deleted ? null : m.body, deleted: m.deleted } };
          }
          return x;
        }));
      next = mapConversation(next, m.conversationId, (c) =>
        (c.lastMessage?.id === m.id ? { ...c, lastMessage: preview(m) } : c));
      return next;
    }

    case 'receipt':
      return mapConversation(state, action.receipt.conversationId, (c) => ({
        ...c,
        members: c.members.map((mem) => (mem.id === action.receipt.userId
          ? { ...mem,
              lastReadMessageId: action.receipt.lastReadMessageId,
              lastDeliveredMessageId: action.receipt.lastDeliveredMessageId }
          : mem)),
      }));

    case 'presence':
      return {
        ...state,
        conversations: state.conversations.map((c) => ({
          ...c,
          members: c.members.map((mem) => (mem.id === action.userId
            ? { ...mem, online: action.online, lastSeenAt: action.lastSeenAt ?? mem.lastSeenAt }
            : mem)),
        })),
      };

    case 'typing': {
      const { conversationId, userId, name, isTyping } = action;
      const forConv = { ...(state.typing[conversationId] || {}) };
      if (isTyping) forConv[userId] = { name, at: Date.now() };
      else delete forConv[userId];
      return { ...state, typing: { ...state.typing, [conversationId]: forConv } };
    }

    case 'typingExpire': {
      const now = Date.now();
      let changed = false;
      const typing = {};
      for (const [cid, people] of Object.entries(state.typing)) {
        typing[cid] = {};
        for (const [uid, t] of Object.entries(people)) {
          if (now - t.at < TYPING_TTL_MS) typing[cid][uid] = t;
          else changed = true;
        }
      }
      return changed ? { ...state, typing } : state;
    }

    case 'readLocally':
      return mapConversation(state, action.conversationId, (c) => ({ ...c, unreadCount: 0 }));

    case 'toast':
      return { ...state, toast: action.message ? { message: action.message, at: Date.now() } : null };

    default:
      return state;
  }
}

// ---------- provider ----------

export function ChatProvider({ me, token, onLogout, children }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const socketRef = useRef(null);
  const actionsRef = useRef(null);

  const toast = useCallback((message) => dispatch({ type: 'toast', message }), []);

  // socket.emit with a reply, plus a timeout so the UI never waits forever.
  const emitAck = useCallback((event, payload) => new Promise((resolve) => {
    const socket = socketRef.current;
    if (!socket?.connected) return resolve({ ok: false, error: "You're offline. Reconnecting…" });
    socket.timeout(8000).emit(event, payload, (err, res) =>
      resolve(err ? { ok: false, error: 'The server did not respond. Try again.' } : res));
  }), []);

  const refreshList = useCallback(async () => {
    try {
      const { conversations } = await api('/conversations');
      dispatch({ type: 'conversations', list: conversations });
    } catch (err) {
      if (err.status === 401) onLogout(); else toast(err.message);
    }
  }, [onLogout, toast]);

  // If two refreshes of the same chat overlap, only the newest answer is used,
  // so an older (stale) response can't overwrite fresher data.
  const refreshSeq = useRef({});
  const refreshConversation = useCallback(async (id) => {
    const seq = (refreshSeq.current[id] || 0) + 1;
    refreshSeq.current[id] = seq;
    try {
      const { conversation } = await api(`/conversations/${id}`);
      if (refreshSeq.current[id] === seq) dispatch({ type: 'conversation', conversation });
      return conversation;
    } catch {
      return null;
    }
  }, []);

  const loadMessages = useCallback(async (conversationId, { older = false } = {}) => {
    const box = stateRef.current.messages[conversationId];
    const firstReal = box?.items.find((m) => !m.tempId);
    const before = older && firstReal ? `&before=${firstReal.id}` : '';
    const data = await api(`/conversations/${conversationId}/messages?limit=40${before}`);
    dispatch({ type: 'messagesLoaded', conversationId, items: data.messages, hasMore: data.hasMore, older });
    return data;
  }, []);

  // Tell the server "I've read everything up to the newest message here".
  const markRead = useCallback((conversationId) => {
    const conv = stateRef.current.conversations.find((c) => c.id === conversationId);
    const lastId = conv?.lastMessage?.id;
    if (!lastId || typeof lastId !== 'number') return;
    dispatch({ type: 'readLocally', conversationId });
    const mine = conv.members.find((m) => m.id === me.id);
    if (!mine || mine.lastReadMessageId < lastId) {
      socketRef.current?.emit('message:read', { conversationId, messageId: lastId });
    }
  }, [me.id]);

  const isViewing = (conversationId) =>
    stateRef.current.activeId === conversationId && document.visibilityState === 'visible';

  // ----- browser notifications -----
  const notify = useCallback((message) => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const conv = stateRef.current.conversations.find((c) => c.id === message.conversationId);
    const title = conv?.type === 'group' ? `${message.senderName} in ${conv.name}` : message.senderName;
    const body = message.body || (message.attachment ? `Sent a file: ${message.attachment.name}` : 'New message');
    try {
      const n = new Notification(title, { body, tag: `conv-${message.conversationId}`, icon: '/favicon.svg' });
      n.onclick = () => {
        window.focus();
        actionsRef.current?.openConversation(message.conversationId);
        n.close();
      };
    } catch { /* some browsers only allow notifications from a service worker */ }
  }, []);

  // ----- connect the socket once per login -----
  useEffect(() => {
    const socket = io({ auth: { token }, transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    // "ready" is sent after the server has put us in our rooms. It also fires
    // after a reconnect, so we re-sync anything we missed while offline.
    socket.on('ready', async () => {
      dispatch({ type: 'connected', value: true });
      await refreshList();
      const active = stateRef.current.activeId;
      if (active) {
        await loadMessages(active).catch(() => {});
        if (isViewing(active)) markRead(active);
      }
    });
    socket.on('disconnect', () => dispatch({ type: 'connected', value: false }));
    socket.on('connect_error', (err) => {
      dispatch({ type: 'connected', value: false });
      if (err.message === 'unauthorized') onLogout();
    });

    socket.on('message:new', async (message) => {
      const s = stateRef.current;
      if (!s.conversations.some((c) => c.id === message.conversationId)) {
        await refreshConversation(message.conversationId);
      }
      const mine = message.senderId === me.id;
      const viewing = isViewing(message.conversationId);
      dispatch({ type: 'messageNew', message, countUnread: !mine && !viewing });
      dispatch({ type: 'typing', conversationId: message.conversationId, userId: message.senderId, isTyping: false });
      if (mine) return;
      if (viewing) socket.emit('message:read', { conversationId: message.conversationId, messageId: message.id });
      else {
        socket.emit('message:delivered', { conversationId: message.conversationId, messageId: message.id });
        notify(message);
      }
    });

    socket.on('message:updated', (message) => dispatch({ type: 'messageUpdated', message }));
    socket.on('receipt:update', (receipt) => dispatch({ type: 'receipt', receipt }));
    socket.on('presence:update', (p) => dispatch({ type: 'presence', ...p }));
    socket.on('typing', (t) => {
      if (t.userId === me.id) return;
      dispatch({ type: 'typing', conversationId: t.conversationId, userId: t.userId, name: t.displayName, isTyping: t.isTyping });
    });
    socket.on('conversation:new', ({ conversationId }) => refreshConversation(conversationId));
    socket.on('conversation:updated', ({ conversationId }) => refreshConversation(conversationId));
    socket.on('conversation:removed', ({ conversationId }) => dispatch({ type: 'conversationRemoved', id: conversationId }));

    const expire = setInterval(() => dispatch({ type: 'typingExpire' }), 1000);
    return () => {
      clearInterval(expire);
      socket.disconnect();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Coming back to the tab counts as reading the open chat.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && stateRef.current.activeId) markRead(stateRef.current.activeId);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [markRead]);

  // Unread count in the browser tab title, e.g. "(3) Baatcheet".
  const totalUnread = state.conversations.reduce((n, c) => n + (c.unreadCount || 0), 0);
  useEffect(() => {
    document.title = totalUnread ? `(${totalUnread}) Baatcheet` : 'Baatcheet';
  }, [totalUnread]);

  // ----- actions for components -----
  const actions = useMemo(() => ({
    toast,

    async openConversation(id, { highlightId = null } = {}) {
      dispatch({ type: 'open', id, highlightId });
      if (id == null) return;
      try {
        if (!stateRef.current.messages[id]?.loaded) await loadMessages(id);
        // Jumping to an older message (from search): keep loading until we have it.
        if (highlightId) {
          for (let i = 0; i < 25; i++) {
            const box = stateRef.current.messages[id];
            if (!box || box.items.some((m) => m.id === highlightId) || !box.hasMore) break;
            await loadMessages(id, { older: true });
          }
        }
        if (document.visibilityState === 'visible') markRead(id);
      } catch (err) {
        toast(err.message);
      }
    },

    closeConversation: () => dispatch({ type: 'open', id: null }),
    highlightDone: () => dispatch({ type: 'highlightDone' }),

    async loadOlder(id) {
      try { await loadMessages(id, { older: true }); } catch (err) { toast(err.message); }
    },

    async sendMessage(conversationId, { body = '', replyTo = null, attachment = null }) {
      const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const temp = {
        id: tempId, tempId, conversationId, senderId: me.id, senderName: me.displayName,
        body: body.trim() || null, attachment, pending: true, deleted: false, editedAt: null,
        createdAt: new Date().toISOString(),
        replyTo: replyTo
          ? { id: replyTo.id, senderId: replyTo.senderId, senderName: replyTo.senderName,
              body: replyTo.body, attachmentName: replyTo.attachment?.name || null, deleted: replyTo.deleted }
          : null,
      };
      dispatch({ type: 'messagePending', message: temp });
      const res = await emitAck('message:send', {
        conversationId, body, replyToId: replyTo?.id || null, attachment,
      });
      if (res.ok) dispatch({ type: 'messageSent', tempId, message: res.message });
      else {
        dispatch({ type: 'messageFailed', tempId, conversationId });
        toast(res.error);
      }
    },

    async retryMessage(message) {
      dispatch({ type: 'messageDiscard', tempId: message.tempId, conversationId: message.conversationId });
      await actions.sendMessage(message.conversationId, {
        body: message.body || '', replyTo: message.replyTo, attachment: message.attachment,
      });
    },

    discardMessage: (message) =>
      dispatch({ type: 'messageDiscard', tempId: message.tempId, conversationId: message.conversationId }),

    async editMessage(messageId, body) {
      const res = await emitAck('message:edit', { messageId, body });
      if (res.ok) dispatch({ type: 'messageUpdated', message: res.message });
      else toast(res.error);
      return res.ok;
    },

    async deleteMessage(messageId) {
      const res = await emitAck('message:delete', { messageId });
      if (res.ok) dispatch({ type: 'messageUpdated', message: res.message });
      else toast(res.error);
    },

    sendTyping(conversationId, isTyping) {
      socketRef.current?.emit('typing', { conversationId, isTyping });
    },

    async startDirect(userId) {
      try {
        const { conversation } = await api('/conversations/direct', { method: 'POST', body: { userId } });
        dispatch({ type: 'conversation', conversation });
        await actions.openConversation(conversation.id);
      } catch (err) { toast(err.message); }
    },

    async createGroup(name, memberIds) {
      const { conversation } = await api('/conversations/group', { method: 'POST', body: { name, memberIds } });
      dispatch({ type: 'conversation', conversation });
      await actions.openConversation(conversation.id);
      return conversation;
    },

    async addMembers(conversationId, userIds) {
      const { conversation } = await api(`/conversations/${conversationId}/members`, { method: 'POST', body: { userIds } });
      dispatch({ type: 'conversation', conversation });
    },

    async leaveGroup(conversationId) {
      try {
        await api(`/conversations/${conversationId}/leave`, { method: 'POST' });
        dispatch({ type: 'conversationRemoved', id: conversationId });
      } catch (err) { toast(err.message); }
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [emitAck, loadMessages, markRead, me.id, me.displayName, toast]);
  actionsRef.current = actions;

  const sortedConversations = useMemo(() => [...state.conversations].sort((a, b) =>
    new Date(b.lastMessage?.createdAt || b.createdAt) - new Date(a.lastMessage?.createdAt || a.createdAt)),
  [state.conversations]);

  const value = useMemo(() => ({
    me, state, conversations: sortedConversations, actions, onLogout,
    title: (c) => conversationTitle(c, me.id),
  }), [me, state, sortedConversations, actions, onLogout]);

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}
