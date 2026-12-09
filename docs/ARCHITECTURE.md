# How Baatcheet works

## The big picture

```
 Browser (React)                                  Server (Node.js)                    PostgreSQL
┌──────────────────────┐   HTTP (REST, JSON)   ┌───────────────────────────┐      ┌──────────────┐
│ Login, chat list,    │ ────────────────────▶ │ Express routes            │      │ users        │
│ history, uploads,    │ ◀──────────────────── │   auth, conversations,    │ ───▶ │ conversations│
│ search               │                       │   uploads, search         │      │ members      │
│                      │   WebSocket           │            │              │      │ messages     │
│ Live messages,       │ ◀═══════════════════▶ │ Socket.IO (realtime.js)   │      └──────────────┘
│ typing, ticks,       │   (Socket.IO)         │   rooms, presence,        │
│ online status        │                       │   receipts, typing        │      uploads/ folder
└──────────────────────┘                       │            │              │ ───▶ (files on disk)
                                               │   services/ (the logic)   │
                                               └───────────────────────────┘
```

There are two ways the browser talks to the server, each used for what it does best:

| | REST (HTTP) | WebSocket (Socket.IO) |
|---|---|---|
| Who starts | Browser asks, server answers | Either side can send at any time |
| Used for | Logging in, loading the chat list and history, creating groups, uploading files, search | Sending messages, receiving new messages instantly, typing, ticks, online status |
| Why | Simple, cacheable, easy to test | The server can *push* new messages without the browser asking |

Both go through the same **services** layer, so the rules (for example "only members can post") live in one place.

## Database

```
users                      conversations               conversation_members                 messages
──────────────             ──────────────              ───────────────────────────          ────────────────────────
id (PK)                    id (PK)                     conversation_id (PK, FK)             id (PK, BIGSERIAL)
username (unique, any case) type: direct | group       user_id (PK, FK)                     conversation_id (FK)
display_name               name (groups only)          role: admin | member                 sender_id (FK)
password_hash (bcrypt)     created_by (FK)             joined_at                            body
created_at                 created_at                  last_delivered_message_id            reply_to_id (FK → messages)
last_seen_at               direct_key (unique)         last_read_message_id                 attachment_url/name/type/size
                                                                                            created_at, edited_at, deleted_at
                                                                                            search_vector (generated, GIN index)
```

Key design decisions:

- **One table for both kinds of chat.** A direct chat is just a conversation with two members. `direct_key` ("3:7") stops the same two people from ending up with two separate chats.
- **Receipts are pointers, not rows.** Storing "Deshana read message 12" for every person and every message would need one row per message per member, which is huge for a busy group. Instead each member has two numbers: *I have received everything up to message N* and *I have read everything up to message M*. Because message ids only go up, one number covers every earlier message. Ticks are then worked out from these:
  - **Read** (two blue ticks): every other member's `last_read_message_id ≥ message.id`.
  - **Delivered** (two grey ticks): every other member's `last_delivered_message_id ≥ message.id`.
  - **Sent** (one tick): otherwise.
- **Unread count** = messages in the chat with `id > my last_read_message_id` that someone else sent.
- **Soft delete.** "Delete for everyone" wipes the text and file but keeps the row, so replies and receipts still make sense.
- **Full-text search.** `search_vector` is a generated column that PostgreSQL keeps up to date by itself, with a GIN index for speed. A search for "datab" becomes the query `datab:*` (prefix match). `ts_headline` marks the matching words.
- **Indexes match the queries.** `(conversation_id, id DESC)` makes "latest 40 messages of chat X" fast.

## REST API

All endpoints except register and login need the header `Authorization: Bearer <token>`.

| Method | Path | What it does |
|---|---|---|
| POST | `/api/auth/register` | `{ username, displayName, password }` → `{ user, token }` |
| POST | `/api/auth/login` | `{ username, password }` → `{ user, token }` |
| GET | `/api/auth/me` | The logged-in user |
| GET | `/api/users?q=` | Find people to chat with |
| GET | `/api/conversations` | Chat list: members, last message, unread count |
| GET | `/api/conversations/:id` | One chat |
| POST | `/api/conversations/direct` | `{ userId }` → open or create a one-to-one chat |
| POST | `/api/conversations/group` | `{ name, memberIds }` → create a group (you become admin) |
| POST | `/api/conversations/:id/members` | `{ userIds }` → add people (admins only) |
| POST | `/api/conversations/:id/leave` | Leave a group |
| GET | `/api/conversations/:id/messages?before=&limit=` | History, newest page first |
| POST | `/api/uploads` | Multipart form with a `file` field → `{ attachment }` |
| GET | `/api/search?q=&conversationId=` | Search message text in your chats |

## Socket events

The socket logs in with the same JWT (`io({ auth: { token } })`). Each socket joins:
- `user:<id>`, which reaches all of that user's tabs and devices;
- `conv:<id>`, one for every conversation they're in, which reaches everyone in that chat.

**Browser → server** (most reply through an acknowledgement callback with `{ ok, ... }` or `{ ok: false, error }`):

| Event | Payload | Effect |
|---|---|---|
| `message:send` | `{ conversationId, body, replyToId?, attachment? }` | Saves it, sends `message:new` to the others, and replies with the saved message |
| `message:edit` | `{ messageId, body }` | Own messages, within 15 minutes; triggers `message:updated` |
| `message:delete` | `{ messageId }` | Own messages; triggers `message:updated` |
| `message:delivered` | `{ conversationId, messageId }` | Moves my delivered pointer forward; triggers `receipt:update` |
| `message:read` | `{ conversationId, messageId }` | Moves my read (and delivered) pointer forward; triggers `receipt:update` |
| `typing` | `{ conversationId, isTyping }` | Forwarded to the others as `typing` |

**Server → browser:**

| Event | Meaning |
|---|---|
| `ready` | You're connected and in your rooms (also fires after a reconnect, so the app re-syncs) |
| `message:new` | A new message in one of your chats |
| `message:updated` | A message was edited or deleted |
| `receipt:update` | `{ conversationId, userId, lastDeliveredMessageId, lastReadMessageId }` |
| `typing` | `{ conversationId, userId, displayName, isTyping }` |
| `presence:update` | `{ userId, online, lastSeenAt }` |
| `conversation:new` / `conversation:updated` / `conversation:removed` | Chat list changes (new chat, members added, you left) |

## How a message travels

```
Rashi types "Hi" and presses Enter
  1. React shows the message at once with a clock icon (an "optimistic" copy with a temporary id).
  2. socket.emit('message:send', {...}, ack)
  3. Server: is Rashi a member? Is the text valid? → INSERT into messages.
     Rashi's own read/delivered pointers move to this message.
  4. Server → room conv:5 except Rashi's socket: 'message:new'
  5. Server → Rashi: ack { ok: true, message }   → the clock becomes ✓ (sent)

Deshana's browser receives 'message:new'
  6a. Chat is open and the tab is visible → emit 'message:read'
  6b. Otherwise → emit 'message:delivered', add 1 to the unread badge, show a notification
  7. Server moves Deshana's pointer and sends 'receipt:update' to conv:5
  8. Rashi's browser recalculates the ticks: ✓✓ grey (delivered) or ✓✓ blue (read)
```

If Deshana is offline, nothing reaches her at step 4. When she reconnects, the server moves her "delivered" pointer to the newest message in each of her chats. It then sends `receipt:update`, so Rashi sees two grey ticks as soon as Deshana is back online.

## Presence (online and last seen)

`presence.js` counts open sockets per user, because one person can have several tabs open:
- the first connection means they've come **online**;
- when the last connection closes, they've gone **offline**, so the server saves `last_seen_at`.

Either change is sent to everyone who shares a chat with them.

This count is kept in memory, which is fine for one server. To run several servers (Phase 4), the count and the Socket.IO rooms need to be shared through Redis, using the Socket.IO Redis adapter.

## Security

- Passwords are hashed with bcrypt and never sent back to the browser.
- The JWT is checked on every REST request and when the socket connects.
- Every action checks that you're a member of the conversation. Non-members get "not found", so they can't even tell whether a chat exists.
- SQL always uses `$1` placeholders, never string building, which prevents SQL injection.
- Messages are rendered as text, never as HTML, so they can't run scripts (XSS).
- Uploads:
  - only allowed file types are accepted, and HTML and SVG are blocked;
  - files get random names and a 10 MB limit;
  - they're served with `nosniff`, and anything that isn't an image is forced to download;
  - the server only accepts attachment URLs that it created itself.
- Login errors say "wrong username or password" in both cases, so attackers can't discover which usernames exist.
