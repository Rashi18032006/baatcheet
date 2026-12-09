// Speed test for Baatcheet: how fast requests, messages and search are.
//
// Run it against a running server on a DEVELOPMENT database (it adds test users,
// chats and about 100,000 test messages; never run it on real data):
//
//   1. npm run dev            (in server/, starts the server on port 4000)
//   2. npm run bench          (in server/, in a second terminal)
//
// Results are printed and saved to bench/results.json.

const fs = require('fs');
const path = require('path');
const { io: ioClient } = require('socket.io-client');
const { pool } = require('../src/db');

const BASE = process.env.BASE_URL || 'http://localhost:4000';
const RUN = Date.now().toString(36); // makes usernames unique for this run

// ---------- small helpers ----------

const now = () => Number(process.hrtime.bigint()) / 1e6; // milliseconds, very precise

function stats(times) {
  const sorted = [...times].sort((a, b) => a - b);
  const mean = sorted.reduce((s, t) => s + t, 0) / sorted.length;
  const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
  return { count: sorted.length, mean: +mean.toFixed(2), p95: +p95.toFixed(2), max: +sorted.at(-1).toFixed(2) };
}

async function api(method, url, token, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} failed: ${JSON.stringify(data)}`);
  return data;
}

const register = (name) => api('POST', '/api/auth/register', null,
  { username: `${name}_${RUN}`, displayName: name, password: 'password123' });

function connect(token) {
  const socket = ioClient(BASE, { auth: { token }, transports: ['websocket'], forceNew: true });
  return new Promise((resolve, reject) => {
    socket.once('ready', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

const emitAck = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve));

// Time one async action many times.
async function timeIt(times, action) {
  const results = [];
  for (let i = 0; i < times; i += 1) {
    const start = now();
    await action(i);
    results.push(now() - start);
  }
  return stats(results);
}

// ---------- the tests ----------

async function main() {
  console.log(`Speed test against ${BASE}\n`);
  const results = {};

  // Two users and a one-to-one chat between them.
  const rashi = await register('Rashi');
  const deshana = await register('Deshana');
  const { conversation } = await api('POST', '/api/conversations/direct', rashi.token, { userId: deshana.user.id });
  const chatId = conversation.id;
  const sRashi = await connect(rashi.token);
  const sDeshana = await connect(deshana.token);

  // 1. Message delivery: Rashi sends, how long until Deshana's browser gets it?
  const sent = new Map();
  const deliveryTimes = [];
  const messageIds = [];
  for (let i = 0; i < 500; i += 1) {
    const text = `Speed test message ${i} about the exam`;
    const arrived = new Promise((resolve) => {
      const onNew = (m) => {
        if (m.body !== text) return;
        sDeshana.off('message:new', onNew);
        deliveryTimes.push(now() - sent.get(text));
        messageIds.push(m.id);
        resolve();
      };
      sDeshana.on('message:new', onNew);
    });
    sent.set(text, now());
    await emitAck(sRashi, 'message:send', { conversationId: chatId, body: text });
    await arrived;
  }
  results.delivery = stats(deliveryTimes);

  // 2. Read receipts: Deshana reads, how long until Rashi's browser knows?
  results.receipts = await timeIt(200, async (i) => {
    const update = new Promise((resolve) => {
      const onUpdate = (r) => {
        if (r.userId !== deshana.user.id || r.lastReadMessageId !== messageIds[i]) return;
        sRashi.off('receipt:update', onUpdate);
        resolve();
      };
      sRashi.on('receipt:update', onUpdate);
    });
    await emitAck(sDeshana, 'message:read', { conversationId: chatId, messageId: messageIds[i] });
    await update;
  });

  // 3. Normal requests (REST).
  results.rest = {
    login: await timeIt(50, () => api('POST', '/api/auth/login', null, { username: `rashi_${RUN}`, password: 'password123' })),
    chatList: await timeIt(200, () => api('GET', '/api/conversations', rashi.token)),
    history40: await timeIt(200, () => api('GET', `/api/conversations/${chatId}/messages?limit=40`, rashi.token)),
    search: await timeIt(200, () => api('GET', '/api/search?q=exam', rashi.token)),
  };
  sRashi.disconnect();
  sDeshana.disconnect();

  // 4. Load test: 200 users in 20 groups of 10, everyone sends 5 messages at once.
  const USERS = 200, GROUP_SIZE = 10, PER_USER = 5;
  const users = [];
  for (let i = 0; i < USERS; i += 10) { // register 10 at a time
    users.push(...await Promise.all(Array.from({ length: 10 }, (_, k) => register(`load${i + k}`))));
  }
  const groupOf = new Map();
  for (let g = 0; g < USERS / GROUP_SIZE; g += 1) {
    const members = users.slice(g * GROUP_SIZE, (g + 1) * GROUP_SIZE);
    const { conversation: group } = await api('POST', '/api/conversations/group', members[0].token,
      { name: `Load group ${g}`, memberIds: members.slice(1).map((u) => u.user.id) });
    members.forEach((u) => groupOf.set(u.user.id, group.id));
  }
  const connectStart = now();
  const sockets = await Promise.all(users.map((u) => connect(u.token)));
  const connectAllMs = now() - connectStart;

  const expected = USERS * PER_USER * (GROUP_SIZE - 1);
  const loadLatencies = [];
  const sendTimes = new Map();
  let lastArrival = 0;
  const allArrived = new Promise((resolve) => {
    sockets.forEach((s) => s.on('message:new', (m) => {
      const t = now();
      loadLatencies.push(t - sendTimes.get(m.body));
      lastArrival = t;
      if (loadLatencies.length === expected) resolve();
    }));
  });
  const loadStart = now();
  await Promise.all(users.flatMap((u, i) => Array.from({ length: PER_USER }, (_, k) => {
    const text = `load ${i} message ${k}`;
    sendTimes.set(text, now());
    return emitAck(sockets[i], 'message:send', { conversationId: groupOf.get(u.user.id), body: text });
  })));
  await Promise.race([allArrived, new Promise((r) => setTimeout(r, 30000))]);
  const totalMs = lastArrival - loadStart;
  const latency = stats(loadLatencies);
  results.load = {
    users: USERS, groups: USERS / GROUP_SIZE, messagesSent: USERS * PER_USER,
    deliveries: loadLatencies.length, expectedDeliveries: expected, lost: expected - loadLatencies.length,
    connectAllMs: +connectAllMs.toFixed(0), totalMs: +totalMs.toFixed(0),
    messagesPerSecond: +((USERS * PER_USER) / (totalMs / 1000)).toFixed(0),
    latency: { mean: latency.mean, p95: latency.p95, max: latency.max },
  };
  sockets.forEach((s) => s.disconnect());

  // 5. Search on a big table: add test messages until there are about 100,000.
  const words = ['exam', 'notes', 'lab', 'project', 'assignment', 'class', 'viva', 'report', 'library', 'canteen',
    'placement', 'timetable', 'deadline', 'group', 'meeting', 'today', 'tomorrow', 'please', 'send', 'share',
    'database', 'network', 'java', 'python', 'react', 'server', 'marks', 'teacher', 'hostel', 'bus'];
  const { rows: [{ count }] } = await pool.query('SELECT COUNT(*)::int AS count FROM messages');
  const toAdd = Math.max(0, 100000 - count);
  if (toAdd > 0) {
    await pool.query(
      `INSERT INTO messages (conversation_id, sender_id, body)
       SELECT $1, $2, (SELECT string_agg(($3::text[])[1 + floor(random() * 30)::int], ' ')
                         FROM generate_series(1, 6 + (g % 4)))
         FROM generate_series(1, $4) AS g`,
      [chatId, rashi.user.id, words, toAdd],
    );
  }
  await pool.query('ANALYZE messages');
  const { rows: [{ count: total }] } = await pool.query('SELECT COUNT(*)::int AS count FROM messages');
  const planTime = async (sql) => {
    const { rows } = await pool.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`);
    return rows[0]['QUERY PLAN'][0]['Execution Time'];
  };
  const median = async (sql) => {
    const t = [];
    for (let i = 0; i < 5; i += 1) t.push(await planTime(sql));
    return +t.sort((a, b) => a - b)[2].toFixed(1);
  };
  results.search = {
    totalMessages: total,
    withIndexMs: await median("SELECT id FROM messages WHERE search_vector @@ to_tsquery('simple', 'datab:*')"),
    withoutIndexMs: await median("SELECT id FROM messages WHERE body ILIKE '%datab%'"),
  };
  results.search.timesFaster = +(results.search.withoutIndexMs / results.search.withIndexMs).toFixed(1);

  // ---------- print and save ----------
  const row = (name, s) => console.log(`${name.padEnd(34)} average ${String(s.mean).padStart(7)} ms   95% within ${String(s.p95).padStart(7)} ms`);
  row('Message delivery', results.delivery);
  row('Read receipt back to sender', results.receipts);
  row('Login', results.rest.login);
  row('Chat list', results.rest.chatList);
  row('Load 40 old messages', results.rest.history40);
  row('Search', results.rest.search);
  const L = results.load;
  console.log(`\nLoad test: ${L.users} users, ${L.messagesSent} messages, ${L.deliveries} of ${L.expectedDeliveries} deliveries `
    + `in ${(L.totalMs / 1000).toFixed(2)} s (about ${L.messagesPerSecond} messages/s), ${L.lost} lost, `
    + `average delivery ${L.latency.mean} ms, slowest ${L.latency.max} ms`);
  const S = results.search;
  console.log(`Search on ${S.totalMessages} messages: ${S.withIndexMs} ms with the index, `
    + `${S.withoutIndexMs} ms without it (${S.timesFaster} times faster)`);
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 2));
  console.log('\nSaved to bench/results.json');
  await pool.end();
  process.exit(0);
}

main().catch(async (err) => {
  console.error('Speed test failed:', err.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
