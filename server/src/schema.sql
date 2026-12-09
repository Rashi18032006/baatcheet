-- Baatcheet database schema (PostgreSQL)
-- Run with: npm run migrate   (safe to run more than once)

-- People who can log in.
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      VARCHAR(30)  NOT NULL,
  display_name  VARCHAR(60)  NOT NULL,
  password_hash TEXT         NOT NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ
);
-- Usernames are unique regardless of case ("Rashi" and "rashi" are the same).
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (LOWER(username));

-- A conversation is either a one-to-one chat ("direct") or a group.
CREATE TABLE IF NOT EXISTS conversations (
  id          SERIAL PRIMARY KEY,
  type        VARCHAR(10) NOT NULL CHECK (type IN ('direct', 'group')),
  name        VARCHAR(80),                 -- only used for groups
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- For direct chats: "smallerUserId:largerUserId", so the same two people
  -- can never end up with two separate direct chats.
  direct_key  VARCHAR(30) UNIQUE
);

-- Who is in which conversation, plus each member's read/delivery progress.
-- Instead of storing a receipt row for every message, we store a pointer:
-- "this member has received / read everything up to message id N".
CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id           INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id                   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role                      VARCHAR(10) NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  joined_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_delivered_message_id BIGINT NOT NULL DEFAULT 0,
  last_read_message_id      BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS conversation_members_user_idx ON conversation_members (user_id);

CREATE TABLE IF NOT EXISTS messages (
  id              BIGSERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  body            TEXT,                                      -- NULL for file-only or deleted messages
  reply_to_id     BIGINT REFERENCES messages(id) ON DELETE SET NULL,
  attachment_url  TEXT,
  attachment_name TEXT,
  attachment_type VARCHAR(100),
  attachment_size INTEGER,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_at       TIMESTAMPTZ,
  deleted_at      TIMESTAMPTZ,
  -- Full-text search column, kept up to date automatically by PostgreSQL.
  search_vector   TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', COALESCE(body, ''))) STORED
);
-- Loading a chat = "latest messages in conversation X", so index exactly that.
CREATE INDEX IF NOT EXISTS messages_conversation_id_idx ON messages (conversation_id, id DESC);
-- GIN index makes full-text search fast.
CREATE INDEX IF NOT EXISTS messages_search_idx ON messages USING GIN (search_vector);
