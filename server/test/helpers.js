// Shared test setup: a fresh test database, a running server and socket clients.
process.env.NODE_ENV = 'test';

const request = require('supertest');
const { io: ioClient } = require('socket.io-client');
const { pool } = require('../src/db');
const { migrate } = require('../src/migrate');
const { createServer } = require('../src/app');
const presence = require('../src/presence');

async function startServer() {
  await migrate();
  await pool.query('TRUNCATE messages, conversation_members, conversations, users RESTART IDENTITY CASCADE');
  presence.reset();
  const { app, server, io } = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  const url = `http://localhost:${server.address().port}`;
  const sockets = [];

  return {
    app,
    url,
    api: () => request(app),

    async register(username, displayName = username) {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ username, displayName, password: 'password123' });
      if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
      return res.body; // { user, token }
    },

    // Opens a socket for a user and waits until the server says it's ready.
    async connect(token) {
      const socket = ioClient(url, { auth: { token }, transports: ['websocket'], forceNew: true });
      sockets.push(socket);
      await new Promise((resolve, reject) => {
        socket.once('ready', resolve);
        socket.once('connect_error', reject);
      });
      return socket;
    },

    async close() {
      sockets.forEach((s) => s.disconnect());
      await new Promise((r) => setTimeout(r, 300)); // let disconnect handlers finish
      io.close();
      await new Promise((resolve) => server.close(resolve));
      await pool.end();
    },
  };
}

// socket.emit with an acknowledgement, as a promise.
const emitAck = (socket, event, payload) =>
  new Promise((resolve) => socket.emit(event, payload, resolve));

// Wait for the next event that matches, or fail after a timeout.
function waitFor(socket, event, match = () => true, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for "${event}"`));
    }, timeoutMs);
    function handler(data) {
      if (!match(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    }
    socket.on(event, handler);
  });
}

// Resolves true if the event does NOT arrive within the time window.
function expectNoEvent(socket, event, match = () => true, windowMs = 400) {
  return new Promise((resolve, reject) => {
    function handler(data) {
      if (match(data)) {
        socket.off(event, handler);
        reject(new Error(`Did not expect "${event}"`));
      }
    }
    socket.on(event, handler);
    setTimeout(() => { socket.off(event, handler); resolve(true); }, windowMs);
  });
}

module.exports = { startServer, emitAck, waitFor, expectNoEvent };
