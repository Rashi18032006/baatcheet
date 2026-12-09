// Works out the ticks for one of my messages from each member's pointers:
// "member X has received / read everything up to message id N".
//   sending  -> clock      sent -> one tick
//   delivered -> two grey ticks      read -> two blue ticks
export function messageStatus(message, conversation, meId) {
  if (message.failed) return 'failed';
  if (message.pending) return 'sending';
  const others = (conversation?.members || []).filter((m) => m.id !== meId);
  if (!others.length) return 'sent';
  if (others.every((m) => m.lastReadMessageId >= message.id)) return 'read';
  if (others.every((m) => m.lastDeliveredMessageId >= message.id)) return 'delivered';
  return 'sent';
}

// For groups: how many people have read this message.
export function readBy(message, conversation, meId) {
  const others = (conversation?.members || []).filter((m) => m.id !== meId);
  return { read: others.filter((m) => m.lastReadMessageId >= message.id).length, total: others.length };
}
