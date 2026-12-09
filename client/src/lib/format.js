// Formatting helpers: times, names, sizes, colours.

const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function daysAgo(date) {
  const start = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((start(new Date()) - start(date)) / 86400000);
}

export const formatTime = (iso) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// "Today", "Yesterday", "Monday", "12 Nov 2026" — for the separators between days.
export function formatDay(iso) {
  const d = new Date(iso);
  const ago = daysAgo(d);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  if (ago < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

// Short time for the chat list.
export function formatListTime(iso) {
  const d = new Date(iso);
  const ago = daysAgo(d);
  if (ago === 0) return formatTime(iso);
  if (ago === 1) return 'Yesterday';
  if (ago < 7) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function formatLastSeen(iso) {
  if (!iso) return 'offline';
  const d = new Date(iso);
  const ago = daysAgo(d);
  if (ago === 0) return `last seen today at ${formatTime(iso)}`;
  if (ago === 1) return `last seen yesterday at ${formatTime(iso)}`;
  return `last seen ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
}

export const isSameDay = (a, b) => sameDay(new Date(a), new Date(b));

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts.at(-1)[0] : '')).toUpperCase();
}

// Each person and group gets a steady colour based on their id.
const AVATAR_COLOURS = ['#2A4A92', '#7A3B69', '#1F6F5C', '#9A5B13', '#5B4FA8', '#A23B3B', '#2F6E8F', '#5E6B2E'];
export const avatarColour = (id) => AVATAR_COLOURS[Math.abs(Number(id) || 0) % AVATAR_COLOURS.length];

// The other person in a direct chat.
export const otherMember = (conversation, meId) =>
  conversation.members.find((m) => m.id !== meId) || conversation.members[0];

export function conversationTitle(conversation, meId) {
  if (!conversation) return '';
  if (conversation.type === 'group') return conversation.name;
  return otherMember(conversation, meId)?.displayName || 'Unknown';
}

export const isImage = (attachment) => /^image\//.test(attachment?.type || '');
