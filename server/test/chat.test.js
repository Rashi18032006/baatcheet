const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, emitAck, waitFor, expectNoEvent } = require('./helpers');

let t, rashi, deshana, neha, outsider;
let sRashi, sDeshana;
let directId, groupId;

const auth = (u) => ({ Authorization: `Bearer ${u.token}` });

before(async () => {
  t = await startServer();
  rashi = await t.register('rashi', 'Rashi');
  deshana = await t.register('deshana', 'Deshana');
  neha = await t.register('neha', 'Neha');
  outsider = await t.register('outsider', 'Outsider');
  sRashi = await t.connect(rashi.token);
});
after(async () => { await t.close(); });

// ---------- Phase 1 ----------

test('user search finds other people but not yourself', async () => {
  const res = await t.api().get('/api/users?q=a').set(auth(rashi));
  const names = res.body.users.map((u) => u.username);
  assert.ok(names.includes('deshana'));
  assert.ok(!names.includes('rashi'));
});

test('opening a direct chat twice returns the same conversation', async () => {
  const first = await t.api().post('/api/conversations/direct').set(auth(rashi)).send({ userId: deshana.user.id });
  assert.equal(first.status, 201);
  directId = first.body.conversation.id;

  const again = await t.api().post('/api/conversations/direct').set(auth(deshana)).send({ userId: rashi.user.id });
  assert.equal(again.status, 200);
  assert.equal(again.body.conversation.id, directId);
  assert.equal(again.body.conversation.members.length, 2);
});

test('messages arrive in real time and are saved', async () => {
  sDeshana = await t.connect(deshana.token);
  const arrived = waitFor(sDeshana, 'message:new', (m) => m.conversationId === directId);
  const ack = await emitAck(sRashi, 'message:send', { conversationId: directId, body: 'Hi Deshana!' });
  assert.equal(ack.ok, true);
  const msg = await arrived;
  assert.equal(msg.body, 'Hi Deshana!');
  assert.equal(msg.senderName, 'Rashi');

  const history = await t.api().get(`/api/conversations/${directId}/messages`).set(auth(deshana));
  assert.equal(history.body.messages.at(-1).body, 'Hi Deshana!');
});

test('empty and oversized messages are rejected', async () => {
  assert.equal((await emitAck(sRashi, 'message:send', { conversationId: directId, body: '   ' })).ok, false);
  assert.equal((await emitAck(sRashi, 'message:send', { conversationId: directId, body: 'x'.repeat(4001) })).ok, false);
});

test('non-members cannot read or post in a conversation', async () => {
  const res = await t.api().get(`/api/conversations/${directId}/messages`).set(auth(outsider));
  assert.equal(res.status, 404);
  const sOut = await t.connect(outsider.token);
  const ack = await emitAck(sOut, 'message:send', { conversationId: directId, body: 'sneaky' });
  assert.equal(ack.ok, false);
});

test('history is paginated with "before"', async () => {
  for (let i = 1; i <= 5; i++) await emitAck(sRashi, 'message:send', { conversationId: directId, body: `msg ${i}` });
  const page1 = await t.api().get(`/api/conversations/${directId}/messages?limit=3`).set(auth(rashi));
  assert.equal(page1.body.messages.length, 3);
  assert.equal(page1.body.hasMore, true);
  assert.equal(page1.body.messages.at(-1).body, 'msg 5');
  const oldest = page1.body.messages[0].id;
  const page2 = await t.api().get(`/api/conversations/${directId}/messages?limit=3&before=${oldest}`).set(auth(rashi));
  assert.ok(page2.body.messages.every((m) => m.id < oldest));
});

// ---------- Phase 2 ----------

test('read receipts and unread counts', async () => {
  let list = await t.api().get('/api/conversations').set(auth(deshana));
  const before = list.body.conversations.find((c) => c.id === directId);
  assert.equal(before.unreadCount, 6);

  const update = waitFor(sRashi, 'receipt:update', (r) => r.userId === deshana.user.id && r.lastReadMessageId > 0);
  const lastId = before.lastMessage.id;
  const ack = await emitAck(sDeshana, 'message:read', { conversationId: directId, messageId: lastId });
  assert.equal(ack.ok, true);
  const receipt = await update;
  assert.equal(receipt.lastReadMessageId, lastId);
  assert.equal(receipt.lastDeliveredMessageId, lastId);

  list = await t.api().get('/api/conversations').set(auth(deshana));
  assert.equal(list.body.conversations.find((c) => c.id === directId).unreadCount, 0);
});

test('a receipt cannot point past the newest message or move backwards', async () => {
  const ack = await emitAck(sDeshana, 'message:read', { conversationId: directId, messageId: 999999 });
  assert.equal(ack.receipt, null, 'already at the newest message, so nothing changes');
  const back = await emitAck(sDeshana, 'message:read', { conversationId: directId, messageId: 1 });
  assert.equal(back.receipt, null);
});

test('typing indicator reaches the other person only', async () => {
  const seen = waitFor(sDeshana, 'typing', (e) => e.conversationId === directId);
  const notEchoed = expectNoEvent(sRashi, 'typing');
  sRashi.emit('typing', { conversationId: directId, isTyping: true });
  const e = await seen;
  assert.equal(e.userId, rashi.user.id);
  assert.equal(e.isTyping, true);
  await notEchoed;
});

test('presence: going offline and online is broadcast with last seen', async () => {
  const offline = waitFor(sRashi, 'presence:update', (p) => p.userId === deshana.user.id && !p.online);
  sDeshana.disconnect();
  const p = await offline;
  assert.ok(p.lastSeenAt);

  const online = waitFor(sRashi, 'presence:update', (x) => x.userId === deshana.user.id && x.online);
  sDeshana = await t.connect(deshana.token);
  await online;
});

test('messages sent while offline are marked delivered when the user reconnects', async () => {
  sDeshana.disconnect();
  await new Promise((r) => setTimeout(r, 100));
  const { message } = await emitAck(sRashi, 'message:send', { conversationId: directId, body: 'Are you there?' });
  const delivered = waitFor(sRashi, 'receipt:update',
    (r) => r.userId === deshana.user.id && r.lastDeliveredMessageId >= message.id);
  sDeshana = await t.connect(deshana.token);
  const r = await delivered;
  assert.ok(r.lastReadMessageId < message.id, 'delivered but not yet read');
});

test('groups: create, members get it live, messages reach everyone', async () => {
  const sNeha = await t.connect(neha.token);
  const announced = waitFor(sNeha, 'conversation:new');
  const res = await t.api().post('/api/conversations/group').set(auth(rashi))
    .send({ name: 'Project Team', memberIds: [deshana.user.id, neha.user.id] });
  assert.equal(res.status, 201);
  groupId = res.body.conversation.id;
  assert.equal(res.body.conversation.members.length, 3);
  assert.equal(res.body.conversation.myRole, 'admin');
  assert.equal((await announced).conversationId, groupId);

  const toNeha = waitFor(sNeha, 'message:new', (m) => m.conversationId === groupId);
  const toDeshana = waitFor(sDeshana, 'message:new', (m) => m.conversationId === groupId);
  await emitAck(sRashi, 'message:send', { conversationId: groupId, body: 'Welcome team' });
  assert.equal((await toNeha).body, 'Welcome team');
  assert.equal((await toDeshana).body, 'Welcome team');
});

test('groups: only admins can add people; members can leave', async () => {
  const notAdmin = await t.api().post(`/api/conversations/${groupId}/members`).set(auth(deshana))
    .send({ userIds: [outsider.user.id] });
  assert.equal(notAdmin.status, 403);

  const added = await t.api().post(`/api/conversations/${groupId}/members`).set(auth(rashi))
    .send({ userIds: [outsider.user.id] });
  assert.equal(added.body.conversation.members.length, 4);

  const left = await t.api().post(`/api/conversations/${groupId}/leave`).set(auth(outsider));
  assert.equal(left.status, 200);
  const after = await t.api().get(`/api/conversations/${groupId}/messages`).set(auth(outsider));
  assert.equal(after.status, 404);
});

test('chat list is sorted by latest activity', async () => {
  await emitAck(sRashi, 'message:send', { conversationId: directId, body: 'bump' });
  const list = await t.api().get('/api/conversations').set(auth(rashi));
  assert.equal(list.body.conversations[0].id, directId);
});

// ---------- Phase 3 ----------

test('replies include a preview of the original message', async () => {
  const { message: original } = await emitAck(sRashi, 'message:send', { conversationId: groupId, body: 'Meeting at 5?' });
  const { message: reply } = await emitAck(sDeshana, 'message:send',
    { conversationId: groupId, body: 'Yes!', replyToId: original.id });
  assert.equal(reply.replyTo.id, original.id);
  assert.equal(reply.replyTo.body, 'Meeting at 5?');
  assert.equal(reply.replyTo.senderName, 'Rashi');
});

test('edit: only your own message, and everyone sees the change', async () => {
  const { message } = await emitAck(sRashi, 'message:send', { conversationId: directId, body: 'Teh plan' });
  const notMine = await emitAck(sDeshana, 'message:edit', { messageId: message.id, body: 'hacked' });
  assert.equal(notMine.ok, false);

  const updated = waitFor(sDeshana, 'message:updated', (m) => m.id === message.id);
  const ack = await emitAck(sRashi, 'message:edit', { messageId: message.id, body: 'The plan' });
  assert.equal(ack.ok, true);
  const m = await updated;
  assert.equal(m.body, 'The plan');
  assert.ok(m.editedAt);
});

test('delete for everyone wipes the content but keeps the message slot', async () => {
  const { message } = await emitAck(sRashi, 'message:send', { conversationId: directId, body: 'oops wrong chat' });
  const updated = waitFor(sDeshana, 'message:updated', (m) => m.id === message.id);
  await emitAck(sRashi, 'message:delete', { messageId: message.id });
  const m = await updated;
  assert.equal(m.deleted, true);
  assert.equal(m.body, null);
  const again = await emitAck(sRashi, 'message:edit', { messageId: message.id, body: 'undo' });
  assert.equal(again.ok, false);
});

test('file upload: allowed types work, blocked types and fake URLs are rejected', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' +
    '1f15c4890000000d49444154789c6360000002000100e221bc330000000049454e44ae426082', 'hex');
  const up = await t.api().post('/api/uploads').set(auth(rashi)).attach('file', png, { filename: 'dot.png', contentType: 'image/png' });
  assert.equal(up.status, 201);
  const { attachment } = up.body;
  assert.match(attachment.url, /^\/uploads\/[a-f0-9]{32}\.png$/);

  const { message } = await emitAck(sRashi, 'message:send', { conversationId: directId, attachment });
  assert.equal(message.attachment.name, 'dot.png');
  assert.equal(message.body, null);

  const file = await t.api().get(attachment.url);
  assert.equal(file.status, 200);
  assert.equal(file.headers['x-content-type-options'], 'nosniff');

  const html = await t.api().post('/api/uploads').set(auth(rashi))
    .attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'x.html', contentType: 'text/html' });
  assert.equal(html.status, 400);

  const fake = await emitAck(sRashi, 'message:send',
    { conversationId: directId, attachment: { url: 'https://evil.example/x.png', name: 'x.png' } });
  assert.equal(fake.ok, false);
});

test('search finds words (and word prefixes) only in your own chats', async () => {
  await emitAck(sRashi, 'message:send', { conversationId: directId, body: 'The database exam is on Monday' });
  const res = await t.api().get('/api/search?q=datab').set(auth(deshana));
  assert.equal(res.status, 200);
  assert.ok(res.body.results.length >= 1);
  assert.match(res.body.results[0].snippet, /\[\[database\]\]/);

  const theirs = await t.api().get('/api/search?q=database').set(auth(outsider));
  assert.equal(theirs.body.results.length, 0);
  const deleted = await t.api().get('/api/search?q=oops').set(auth(deshana));
  assert.equal(deleted.body.results.length, 0, 'deleted messages are not searchable');
});
