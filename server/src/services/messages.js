const fs = require('fs');
const path = require('path');
const { query } = require('../db');
const { HttpError } = require('../errors');
const config = require('../config');
const { assertMember } = require('./conversations');

const MAX_BODY = 4000;
const EDIT_WINDOW_MS = 15 * 60 * 1000; // messages can be edited for 15 minutes

// One query shape for every message we send to the browser, including a short
// preview of the message it replies to.
const SELECT_MESSAGE = `
  SELECT m.*, u.display_name AS sender_name,
         r.id AS r_id, r.body AS r_body, r.deleted_at AS r_deleted_at,
         r.attachment_name AS r_attachment_name, r.sender_id AS r_sender_id,
         ru.display_name AS r_sender_name
    FROM messages m
    LEFT JOIN users u ON u.id = m.sender_id
    LEFT JOIN messages r ON r.id = m.reply_to_id
    LEFT JOIN users ru ON ru.id = r.sender_id`;

function toMessage(row) {
  const deleted = Boolean(row.deleted_at);
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    body: deleted ? null : row.body,
    attachment:
      !deleted && row.attachment_url
        ? { url: row.attachment_url, name: row.attachment_name, type: row.attachment_type, size: row.attachment_size }
        : null,
    replyTo: row.r_id
      ? {
          id: row.r_id,
          senderId: row.r_sender_id,
          senderName: row.r_sender_name,
          body: row.r_deleted_at ? null : (row.r_body || '').slice(0, 200),
          attachmentName: row.r_deleted_at ? null : row.r_attachment_name,
          deleted: Boolean(row.r_deleted_at),
        }
      : null,
    createdAt: row.created_at,
    editedAt: row.edited_at,
    deleted,
  };
}

async function getMessage(messageId) {
  const { rows } = await query(`${SELECT_MESSAGE} WHERE m.id = $1`, [messageId]);
  if (!rows.length) throw new HttpError(404, 'Message not found.');
  return toMessage(rows[0]);
}

// Chat history, newest page first. "before" = load messages older than this id.
async function list(conversationId, userId, { before, limit } = {}) {
  await assertMember(conversationId, userId);
  limit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const beforeId = Number(before) || null;
  const { rows } = await query(
    `${SELECT_MESSAGE}
      WHERE m.conversation_id = $1 AND ($2::bigint IS NULL OR m.id < $2)
      ORDER BY m.id DESC LIMIT $3`,
    [conversationId, beforeId, limit + 1],
  );
  const hasMore = rows.length > limit;
  return { messages: rows.slice(0, limit).reverse().map(toMessage), hasMore };
}

// Only accept attachments that were uploaded through our own upload endpoint.
function validateAttachment(attachment) {
  if (!attachment) return null;
  const url = String(attachment.url || '');
  const fileName = path.basename(url);
  if (!url.startsWith('/uploads/') || url !== `/uploads/${fileName}` || !fs.existsSync(path.join(config.uploadDir, fileName))) {
    throw new HttpError(400, 'Invalid attachment.');
  }
  return {
    url,
    name: String(attachment.name || fileName).slice(0, 200),
    type: String(attachment.type || 'application/octet-stream').slice(0, 100),
    size: Number(attachment.size) || null,
  };
}

async function send({ conversationId, senderId, body, replyToId, attachment }) {
  await assertMember(conversationId, senderId);
  body = typeof body === 'string' ? body.trim() : '';
  const file = validateAttachment(attachment);
  if (!body && !file) throw new HttpError(400, 'Message is empty.');
  if (body.length > MAX_BODY) throw new HttpError(400, `Messages can be at most ${MAX_BODY} characters.`);

  let replyId = null;
  if (replyToId) {
    const r = await query('SELECT id FROM messages WHERE id = $1 AND conversation_id = $2', [replyToId, conversationId]);
    if (!r.rowCount) throw new HttpError(400, 'The message you are replying to was not found.');
    replyId = r.rows[0].id;
  }

  const { rows } = await query(
    `INSERT INTO messages (conversation_id, sender_id, body, reply_to_id,
                           attachment_url, attachment_name, attachment_type, attachment_size)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [conversationId, senderId, body || null, replyId, file?.url ?? null, file?.name ?? null, file?.type ?? null, file?.size ?? null],
  );
  const messageId = rows[0].id;
  // The sender has obviously "received" and "read" their own message.
  await query(
    `UPDATE conversation_members
        SET last_read_message_id = GREATEST(last_read_message_id, $3),
            last_delivered_message_id = GREATEST(last_delivered_message_id, $3)
      WHERE conversation_id = $1 AND user_id = $2`,
    [conversationId, senderId, messageId],
  );
  return getMessage(messageId);
}

async function loadOwnMessage(messageId, userId) {
  const { rows } = await query('SELECT * FROM messages WHERE id = $1', [messageId]);
  if (!rows.length) throw new HttpError(404, 'Message not found.');
  const msg = rows[0];
  await assertMember(msg.conversation_id, userId);
  if (msg.sender_id !== userId) throw new HttpError(403, 'You can only change your own messages.');
  if (msg.deleted_at) throw new HttpError(400, 'This message was deleted.');
  return msg;
}

async function edit(messageId, userId, body) {
  const msg = await loadOwnMessage(messageId, userId);
  body = typeof body === 'string' ? body.trim() : '';
  if (!body) throw new HttpError(400, 'Message is empty.');
  if (body.length > MAX_BODY) throw new HttpError(400, `Messages can be at most ${MAX_BODY} characters.`);
  if (Date.now() - new Date(msg.created_at).getTime() > EDIT_WINDOW_MS) {
    throw new HttpError(400, 'Messages can only be edited within 15 minutes of sending.');
  }
  await query('UPDATE messages SET body = $2, edited_at = now() WHERE id = $1', [messageId, body]);
  return getMessage(messageId);
}

// "Delete for everyone": we keep the row (so replies and receipts still work)
// but wipe its content.
async function remove(messageId, userId) {
  await loadOwnMessage(messageId, userId);
  await query(
    `UPDATE messages
        SET body = NULL, attachment_url = NULL, attachment_name = NULL,
            attachment_type = NULL, attachment_size = NULL, deleted_at = now()
      WHERE id = $1`,
    [messageId],
  );
  return getMessage(messageId);
}

// Move this member's delivered/read pointer forward (never backwards).
// Returns the new pointers, or null if nothing changed.
async function updateReceipt(conversationId, userId, messageId, kind) {
  await assertMember(conversationId, userId);
  messageId = Number(messageId);
  if (!Number.isInteger(messageId) || messageId < 1) throw new HttpError(400, 'Invalid message id.');

  const setRead = kind === 'read';
  const { rows } = await query(
    `UPDATE conversation_members cm
        SET last_delivered_message_id = GREATEST(cm.last_delivered_message_id, t.target),
            last_read_message_id = CASE WHEN $4 THEN GREATEST(cm.last_read_message_id, t.target)
                                        ELSE cm.last_read_message_id END
       FROM (SELECT LEAST($3::bigint, COALESCE(MAX(id), 0)) AS target
               FROM messages WHERE conversation_id = $1) t
      WHERE cm.conversation_id = $1 AND cm.user_id = $2
        AND (t.target > cm.last_delivered_message_id OR ($4 AND t.target > cm.last_read_message_id))
      RETURNING cm.last_delivered_message_id, cm.last_read_message_id`,
    [conversationId, userId, messageId, setRead],
  );
  if (!rows.length) return null;
  return {
    conversationId,
    userId,
    lastDeliveredMessageId: rows[0].last_delivered_message_id,
    lastReadMessageId: rows[0].last_read_message_id,
  };
}

// When a user comes online, everything sent to them so far has now been delivered.
async function markAllDelivered(userId) {
  const { rows } = await query(
    `UPDATE conversation_members cm
        SET last_delivered_message_id = latest.max_id
       FROM (SELECT conversation_id, MAX(id) AS max_id FROM messages GROUP BY conversation_id) latest
      WHERE cm.user_id = $1 AND latest.conversation_id = cm.conversation_id
        AND latest.max_id > cm.last_delivered_message_id
      RETURNING cm.conversation_id, cm.last_delivered_message_id, cm.last_read_message_id`,
    [userId],
  );
  return rows.map((r) => ({
    conversationId: r.conversation_id,
    userId,
    lastDeliveredMessageId: r.last_delivered_message_id,
    lastReadMessageId: r.last_read_message_id,
  }));
}

// Turn "hello wor" into the full-text query "hello:* & wor:*" (prefix matching).
function toTsQuery(q) {
  const terms = String(q || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return terms.slice(0, 6).map((t) => `${t}:*`).join(' & ');
}

// Search all of the user's chats (or one chat). Matches are wrapped in
// [[ and ]] so the browser can highlight them safely.
async function search(userId, q, conversationId = null) {
  const tsq = toTsQuery(q);
  if (!tsq) return [];
  if (conversationId) await assertMember(conversationId, userId);
  const { rows } = await query(
    `SELECT m.id, m.conversation_id, m.sender_id, m.created_at, u.display_name AS sender_name,
            c.type AS conversation_type, c.name AS conversation_name,
            ts_headline('simple', m.body, to_tsquery('simple', $2),
                        'StartSel=[[, StopSel=]], MaxWords=18, MinWords=6, MaxFragments=1') AS snippet
       FROM messages m
       JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
       JOIN conversations c ON c.id = m.conversation_id
       LEFT JOIN users u ON u.id = m.sender_id
      WHERE m.deleted_at IS NULL
        AND m.search_vector @@ to_tsquery('simple', $2)
        AND ($3::int IS NULL OR m.conversation_id = $3)
      ORDER BY m.id DESC LIMIT 50`,
    [userId, tsq, conversationId],
  );
  return rows.map((r) => ({
    messageId: r.id,
    conversationId: r.conversation_id,
    conversationType: r.conversation_type,
    conversationName: r.conversation_name,
    senderId: r.sender_id,
    senderName: r.sender_name,
    snippet: r.snippet,
    createdAt: r.created_at,
  }));
}

module.exports = { list, send, edit, remove, updateReceipt, markAllDelivered, search, getMessage, toTsQuery, EDIT_WINDOW_MS };
