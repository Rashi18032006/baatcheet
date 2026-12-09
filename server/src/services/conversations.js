const { query, transaction } = require('../db');
const { HttpError } = require('../errors');
const presence = require('../presence');

// ---------- helpers ----------

async function assertMember(conversationId, userId) {
  const { rows } = await query(
    'SELECT role FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
    [conversationId, userId],
  );
  if (!rows.length) throw new HttpError(404, 'Conversation not found.');
  return rows[0].role;
}

async function getMemberIds(conversationId) {
  const { rows } = await query('SELECT user_id FROM conversation_members WHERE conversation_id = $1', [conversationId]);
  return rows.map((r) => r.user_id);
}

function lastMessagePreview(row) {
  if (!row.lm_id) return null;
  return {
    id: row.lm_id,
    senderId: row.lm_sender_id,
    body: row.lm_deleted_at ? null : row.lm_body,
    attachmentName: row.lm_deleted_at ? null : row.lm_attachment_name,
    deleted: Boolean(row.lm_deleted_at),
    createdAt: row.lm_created_at,
  };
}

// ---------- reading ----------

// Every conversation the user is in, newest activity first, each with its
// members, last message and the user's unread count.
async function listForUser(userId, onlyConversationId = null) {
  const { rows } = await query(
    `SELECT c.id, c.type, c.name, c.created_at, cm.role AS my_role,
            lm.id AS lm_id, lm.body AS lm_body, lm.sender_id AS lm_sender_id,
            lm.attachment_name AS lm_attachment_name, lm.deleted_at AS lm_deleted_at,
            lm.created_at AS lm_created_at,
            (SELECT COUNT(*) FROM messages m2
              WHERE m2.conversation_id = c.id
                AND m2.id > cm.last_read_message_id
                AND m2.sender_id IS DISTINCT FROM $1
                AND m2.deleted_at IS NULL) AS unread_count
       FROM conversation_members cm
       JOIN conversations c ON c.id = cm.conversation_id
       LEFT JOIN LATERAL (
         SELECT id, body, sender_id, attachment_name, deleted_at, created_at
           FROM messages WHERE conversation_id = c.id
          ORDER BY id DESC LIMIT 1
       ) lm ON true
      WHERE cm.user_id = $1 AND ($2::int IS NULL OR c.id = $2)
      ORDER BY COALESCE(lm.created_at, c.created_at) DESC`,
    [userId, onlyConversationId],
  );
  if (!rows.length) return [];

  const ids = rows.map((r) => r.id);
  const members = await query(
    `SELECT cm.conversation_id, cm.user_id, cm.role, cm.last_read_message_id,
            cm.last_delivered_message_id, u.username, u.display_name, u.last_seen_at
       FROM conversation_members cm JOIN users u ON u.id = cm.user_id
      WHERE cm.conversation_id = ANY($1)
      ORDER BY u.display_name`,
    [ids],
  );
  const byConversation = new Map(ids.map((id) => [id, []]));
  for (const m of members.rows) {
    byConversation.get(m.conversation_id).push({
      id: m.user_id,
      username: m.username,
      displayName: m.display_name,
      role: m.role,
      online: presence.isOnline(m.user_id),
      lastSeenAt: m.last_seen_at,
      lastReadMessageId: m.last_read_message_id,
      lastDeliveredMessageId: m.last_delivered_message_id,
    });
  }

  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    name: r.name,
    createdAt: r.created_at,
    myRole: r.my_role,
    members: byConversation.get(r.id),
    lastMessage: lastMessagePreview(r),
    unreadCount: r.unread_count,
  }));
}

async function getForUser(conversationId, userId) {
  await assertMember(conversationId, userId);
  const [conversation] = await listForUser(userId, conversationId);
  return conversation;
}

// ---------- creating and changing ----------

// Returns the existing direct chat between two people, or creates it.
async function getOrCreateDirect(userId, otherUserId) {
  otherUserId = Number(otherUserId);
  if (!Number.isInteger(otherUserId) || otherUserId === userId) {
    throw new HttpError(400, 'Choose another person to chat with.');
  }
  const other = await query('SELECT id FROM users WHERE id = $1', [otherUserId]);
  if (!other.rowCount) throw new HttpError(404, 'User not found.');

  const key = [userId, otherUserId].sort((a, b) => a - b).join(':');
  return transaction(async (client) => {
    const existing = await client.query('SELECT id FROM conversations WHERE direct_key = $1', [key]);
    if (existing.rowCount) return { id: existing.rows[0].id, created: false };

    const { rows } = await client.query(
      `INSERT INTO conversations (type, created_by, direct_key) VALUES ('direct', $1, $2) RETURNING id`,
      [userId, key],
    );
    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)`,
      [rows[0].id, userId, otherUserId],
    );
    return { id: rows[0].id, created: true };
  });
}

async function createGroup(userId, { name, memberIds }) {
  name = String(name || '').trim();
  if (name.length < 1 || name.length > 80) throw new HttpError(400, 'Group name must be 1–80 characters.');
  const ids = [...new Set((memberIds || []).map(Number).filter((id) => Number.isInteger(id) && id !== userId))];
  if (ids.length < 1) throw new HttpError(400, 'Add at least one other person to the group.');
  if (ids.length > 255) throw new HttpError(400, 'A group can have at most 256 members.');

  const found = await query('SELECT id FROM users WHERE id = ANY($1)', [ids]);
  if (found.rowCount !== ids.length) throw new HttpError(400, 'Some selected users do not exist.');

  return transaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO conversations (type, name, created_by) VALUES ('group', $1, $2) RETURNING id`,
      [name, userId],
    );
    const conversationId = rows[0].id;
    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id, role) VALUES ($1, $2, 'admin')`,
      [conversationId, userId],
    );
    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id)
       SELECT $1, unnest($2::int[])`,
      [conversationId, ids],
    );
    return { id: conversationId, memberIds: [userId, ...ids] };
  });
}

// Only group admins can add people. New members can see the earlier history.
async function addMembers(conversationId, userId, memberIds) {
  const role = await assertMember(conversationId, userId);
  const { rows } = await query('SELECT type FROM conversations WHERE id = $1', [conversationId]);
  if (rows[0].type !== 'group') throw new HttpError(400, 'You can only add people to groups.');
  if (role !== 'admin') throw new HttpError(403, 'Only group admins can add people.');

  const ids = [...new Set((memberIds || []).map(Number).filter(Number.isInteger))];
  if (!ids.length) throw new HttpError(400, 'Choose at least one person to add.');
  const found = await query('SELECT id FROM users WHERE id = ANY($1)', [ids]);
  if (found.rowCount !== ids.length) throw new HttpError(400, 'Some selected users do not exist.');

  const inserted = await query(
    `INSERT INTO conversation_members (conversation_id, user_id)
     SELECT $1, unnest($2::int[])
     ON CONFLICT DO NOTHING RETURNING user_id`,
    [conversationId, ids],
  );
  return inserted.rows.map((r) => r.user_id);
}

// Leave a group. If the last admin leaves, the longest-standing member becomes admin.
async function leaveGroup(conversationId, userId) {
  await assertMember(conversationId, userId);
  const { rows } = await query('SELECT type FROM conversations WHERE id = $1', [conversationId]);
  if (rows[0].type !== 'group') throw new HttpError(400, 'You can only leave groups.');

  return transaction(async (client) => {
    await client.query('DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [
      conversationId,
      userId,
    ]);
    const admins = await client.query(
      `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND role = 'admin'`,
      [conversationId],
    );
    if (!admins.rowCount) {
      await client.query(
        `UPDATE conversation_members SET role = 'admin'
          WHERE conversation_id = $1 AND user_id = (
            SELECT user_id FROM conversation_members WHERE conversation_id = $1
             ORDER BY joined_at LIMIT 1)`,
        [conversationId],
      );
    }
  });
}

async function conversationIdsForUser(userId) {
  const { rows } = await query('SELECT conversation_id FROM conversation_members WHERE user_id = $1', [userId]);
  return rows.map((r) => r.conversation_id);
}

module.exports = {
  assertMember,
  getMemberIds,
  listForUser,
  getForUser,
  getOrCreateDirect,
  createGroup,
  addMembers,
  leaveGroup,
  conversationIdsForUser,
};
