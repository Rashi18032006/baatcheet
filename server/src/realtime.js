// Everything real-time: Socket.IO connections, rooms and events.
//
// Rooms are named groups of sockets:
//   user:<id>  -> every open tab/device of one user
//   conv:<id>  -> everyone in one conversation
// Sending to "conv:5" reaches every member of conversation 5 who is online.
const { Server } = require('socket.io');
const { verifyToken } = require('./auth');
const presence = require('./presence');
const users = require('./services/users');
const conversations = require('./services/conversations');
const messages = require('./services/messages');

const userRoom = (id) => `user:${id}`;
const convRoom = (id) => `conv:${id}`;

// Careful: io.to([]) with an empty list would broadcast to EVERYONE.
function emitTo(io, rooms, event, data) {
  if (rooms.length) io.to(rooms).emit(event, data);
}

function attach(httpServer, { corsOrigin } = {}) {
  const io = new Server(httpServer, { cors: corsOrigin ? { origin: corsOrigin } : undefined });

  // Every socket must log in with the same JWT the REST API uses.
  io.use(async (socket, next) => {
    try {
      const { id } = verifyToken(socket.handshake.auth?.token);
      const user = await users.getById(id);
      socket.data.user = { id: user.id, displayName: user.displayName };
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', async (socket) => {
    const me = socket.data.user;

    // Register event handlers first, so no early events are missed.
    // handle() runs the work and answers through the "ack" callback with
    // { ok: true, ... } or { ok: false, error }.
    const handle = (event, work) => {
      socket.on(event, async (payload, ack) => {
        try {
          const result = await work(payload || {});
          if (typeof ack === 'function') ack({ ok: true, ...(result || {}) });
        } catch (err) {
          if (!err.status) console.error(`[socket ${event}]`, err);
          if (typeof ack === 'function') ack({ ok: false, error: err.status ? err.message : 'Something went wrong.' });
        }
      });
    };

    handle('message:send', async ({ conversationId, body, replyToId, attachment }) => {
      const message = await messages.send({ conversationId: Number(conversationId), senderId: me.id, body, replyToId, attachment });
      // Everyone else gets "message:new"; the sending tab gets the message in the ack
      // (it already shows a "sending..." copy, which the ack replaces).
      socket.to(convRoom(message.conversationId)).emit('message:new', message);
      return { message };
    });

    handle('message:edit', async ({ messageId, body }) => {
      const message = await messages.edit(Number(messageId), me.id, body);
      io.to(convRoom(message.conversationId)).emit('message:updated', message);
      return { message };
    });

    handle('message:delete', async ({ messageId }) => {
      const message = await messages.remove(Number(messageId), me.id);
      io.to(convRoom(message.conversationId)).emit('message:updated', message);
      return { message };
    });

    // Receipts: the browser says "I received / read up to message N".
    for (const kind of ['delivered', 'read']) {
      handle(`message:${kind}`, async ({ conversationId, messageId }) => {
        const receipt = await messages.updateReceipt(Number(conversationId), me.id, messageId, kind);
        if (receipt) io.to(convRoom(receipt.conversationId)).emit('receipt:update', receipt);
        return { receipt };
      });
    }

    // Typing indicator. Only forwarded if this socket is in that conversation's room.
    socket.on('typing', ({ conversationId, isTyping } = {}) => {
      const room = convRoom(Number(conversationId));
      if (!socket.rooms.has(room)) return;
      socket.to(room).emit('typing', {
        conversationId: Number(conversationId),
        userId: me.id,
        displayName: me.displayName,
        isTyping: Boolean(isTyping),
      });
    });

    socket.on('disconnect', async () => {
      try {
        if (!presence.disconnect(me.id)) return; // still connected in another tab
        const lastSeenAt = await users.touchLastSeen(me.id);
        const ids = await conversations.conversationIdsForUser(me.id);
        emitTo(io, ids.map(convRoom), 'presence:update', { userId: me.id, online: false, lastSeenAt });
      } catch (err) {
        console.error('[socket disconnect]', err);
      }
    });

    // Join this user's rooms, announce they're online, mark messages delivered.
    try {
      const ids = await conversations.conversationIdsForUser(me.id);
      socket.join([userRoom(me.id), ...ids.map(convRoom)]);
      if (presence.connect(me.id)) {
        emitTo(io, ids.map(convRoom), 'presence:update', { userId: me.id, online: true, lastSeenAt: null });
      }
      for (const receipt of await messages.markAllDelivered(me.id)) {
        io.to(convRoom(receipt.conversationId)).emit('receipt:update', receipt);
      }
      socket.emit('ready');
    } catch (err) {
      console.error('[socket connect]', err);
      socket.disconnect(true);
    }
  });

  return io;
}

// ----- helpers used by the REST routes -----

// A new chat or group: put every member's open sockets into its room and tell them.
async function conversationCreated(io, conversationId) {
  if (!io) return;
  const memberIds = await conversations.getMemberIds(conversationId);
  const rooms = memberIds.map(userRoom);
  if (!rooms.length) return;
  io.in(rooms).socketsJoin(convRoom(conversationId));
  io.to(rooms).emit('conversation:new', { conversationId });
}

async function membersAdded(io, conversationId, addedUserIds) {
  if (!io || !addedUserIds.length) return;
  const rooms = addedUserIds.map(userRoom);
  io.in(rooms).socketsJoin(convRoom(conversationId));
  io.to(rooms).emit('conversation:new', { conversationId });
  io.to(convRoom(conversationId)).emit('conversation:updated', { conversationId });
}

async function memberLeft(io, conversationId, userId) {
  if (!io) return;
  io.in(userRoom(userId)).socketsLeave(convRoom(conversationId));
  io.to(userRoom(userId)).emit('conversation:removed', { conversationId });
  io.to(convRoom(conversationId)).emit('conversation:updated', { conversationId });
}

module.exports = { attach, conversationCreated, membersAdded, memberLeft };
