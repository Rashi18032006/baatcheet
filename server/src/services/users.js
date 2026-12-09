const { query } = require('../db');
const { HttpError } = require('../errors');
const { hashPassword, checkPassword, createToken } = require('../auth');
const presence = require('../presence');

const USERNAME_RE = /^[a-zA-Z0-9_.]{3,30}$/;

// The safe, public version of a user (never send password_hash to the browser).
const toPublicUser = (row) => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  online: presence.isOnline(row.id),
  lastSeenAt: row.last_seen_at,
});

async function register({ username, displayName, password }) {
  username = String(username || '').trim();
  displayName = String(displayName || '').trim();
  password = String(password || '');

  if (!USERNAME_RE.test(username)) {
    throw new HttpError(400, 'Username must be 3–30 characters: letters, numbers, _ or .');
  }
  if (displayName.length < 1 || displayName.length > 60) {
    throw new HttpError(400, 'Display name must be 1–60 characters.');
  }
  if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters.');

  const existing = await query('SELECT 1 FROM users WHERE LOWER(username) = LOWER($1)', [username]);
  if (existing.rowCount) throw new HttpError(409, 'That username is taken.');

  const passwordHash = await hashPassword(password);
  const { rows } = await query(
    `INSERT INTO users (username, display_name, password_hash)
     VALUES ($1, $2, $3) RETURNING *`,
    [username, displayName, passwordHash],
  );
  const user = toPublicUser(rows[0]);
  return { user, token: createToken(user) };
}

async function login({ username, password }) {
  const { rows } = await query('SELECT * FROM users WHERE LOWER(username) = LOWER($1)', [
    String(username || '').trim(),
  ]);
  // Same message for "no such user" and "wrong password", so attackers
  // can't find out which usernames exist.
  if (!rows.length || !(await checkPassword(String(password || ''), rows[0].password_hash))) {
    throw new HttpError(401, 'Wrong username or password.');
  }
  const user = toPublicUser(rows[0]);
  return { user, token: createToken(user) };
}

async function getById(id) {
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [id]);
  if (!rows.length) throw new HttpError(404, 'User not found.');
  return toPublicUser(rows[0]);
}

// Find people to start a chat with (excludes yourself).
async function search(q, excludeUserId) {
  const term = `%${String(q || '').trim().replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  const { rows } = await query(
    `SELECT * FROM users
     WHERE id <> $1 AND (username ILIKE $2 OR display_name ILIKE $2)
     ORDER BY display_name LIMIT 20`,
    [excludeUserId, term],
  );
  return rows.map(toPublicUser);
}

async function touchLastSeen(userId) {
  const { rows } = await query('UPDATE users SET last_seen_at = now() WHERE id = $1 RETURNING last_seen_at', [userId]);
  return rows[0] && rows[0].last_seen_at;
}

module.exports = { register, login, getById, search, touchLastSeen, toPublicUser };
