const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');

let t;
before(async () => { t = await startServer(); });
after(async () => { await t.close(); });

test('register returns a token and a public user (no password hash)', async () => {
  const res = await t.api().post('/api/auth/register')
    .send({ username: 'rashi', displayName: 'Rashi K', password: 'password123' });
  assert.equal(res.status, 201);
  assert.ok(res.body.token);
  assert.equal(res.body.user.username, 'rashi');
  assert.equal(res.body.user.password_hash, undefined);
  assert.equal(res.body.user.passwordHash, undefined);
});

test('usernames are unique, ignoring case', async () => {
  const res = await t.api().post('/api/auth/register')
    .send({ username: 'RASHI', displayName: 'Copy', password: 'password123' });
  assert.equal(res.status, 409);
});

test('register validates input', async () => {
  const short = await t.api().post('/api/auth/register').send({ username: 'ab', displayName: 'x', password: 'password123' });
  assert.equal(short.status, 400);
  const weak = await t.api().post('/api/auth/register').send({ username: 'abcd', displayName: 'x', password: '123' });
  assert.equal(weak.status, 400);
});

test('login works with the right password and fails with the wrong one', async () => {
  const ok = await t.api().post('/api/auth/login').send({ username: 'Rashi', password: 'password123' });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);

  const bad = await t.api().post('/api/auth/login').send({ username: 'rashi', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  const missing = await t.api().post('/api/auth/login').send({ username: 'nobody', password: 'password123' });
  assert.equal(missing.status, 401);
  assert.equal(bad.body.error, missing.body.error, 'same message, so usernames cannot be guessed');
});

test('protected routes need a valid token', async () => {
  assert.equal((await t.api().get('/api/conversations')).status, 401);
  assert.equal((await t.api().get('/api/conversations').set('Authorization', 'Bearer not-a-token')).status, 401);

  const { body } = await t.api().post('/api/auth/login').send({ username: 'rashi', password: 'password123' });
  const me = await t.api().get('/api/auth/me').set('Authorization', `Bearer ${body.token}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.displayName, 'Rashi K');
});
