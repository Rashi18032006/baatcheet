# Baatcheet (बातचीत)

A real-time chat app for a college campus: one-to-one chats, groups, read receipts, typing indicators, file sharing and message search.

Built with **React**, **Node.js (Express + Socket.IO)** and **PostgreSQL**.

B.Tech CSE major project by **Rashi Khandelwal** and **Deshana Jain**, JECRC University, Jaipur (session 2026–27).

**Try it live:** https://baatcheet-s30w.onrender.com (free hosting, so the first visit after a quiet spell takes about a minute to wake up)

![Chat screen](docs/screenshots/direct-chat.png)

## Features

**Phase 1: the basics**
- Sign up and log in (passwords hashed with bcrypt, sessions with JWT)
- One-to-one chats with instant messages over WebSockets
- Messages saved in PostgreSQL, with chat history that loads older messages as you scroll up

**Phase 2: a proper chat app**
- Group chats: create a group, add people (admins only), leave a group
- Online status and "last seen"
- "typing…" indicator
- Ticks: one tick (sent), two grey ticks (delivered), two blue ticks (read)
- Unread counts, and a chat list sorted by the latest message
- Messages sent while someone is offline are marked delivered when they come back

**Phase 3: features**
- Send images and files (PDF, Word, Excel, PowerPoint, text, zip; up to 10 MB)
- Search across all your chats, with matching words highlighted; click a result to jump to the message
- Browser notifications for new messages, and the unread count in the tab title
- Edit your messages (within 15 minutes) and delete them for everyone
- Reply to a specific message, with a quote you can click to jump to the original

It also handles the details:
- Your own messages show straight away while they send, with "Try again" if sending fails.
- The app reconnects and catches up automatically after a network drop.
- It works on phones, and in light and dark mode.

## Run it on your computer (step by step)

### What to install first

| Install | Where | Note |
| --- | --- | --- |
| **Node.js 22** (LTS) | nodejs.org | Version 22 or newer is needed (the tests don't run on Node 20). Check with `node -v`. |
| **PostgreSQL 16** | postgresql.org/download | On Windows, the installer asks for a password for the `postgres` user. Write it down. |

### Step 1: Get the code

Download the project zip and unzip it, or `git clone` it from GitHub. Open a terminal **inside the `baatcheet` folder**.

### Step 2: Create the database (only once)

Open **SQL Shell (psql)** (Windows: Start menu) or `psql -U postgres` (Mac/Linux), log in as `postgres`, and run:

```sql
CREATE USER baatcheet WITH PASSWORD 'baatcheet' CREATEDB;
CREATE DATABASE baatcheet OWNER baatcheet;
CREATE DATABASE baatcheet_test OWNER baatcheet;
```

The second database is only used by the automated tests.

### Step 3: Install the packages (needs internet, about 1 to 2 minutes)

```bash
npm run setup
```

### Step 4: Create the settings file

Copy `server/.env.example` to `server/.env`:

```bash
copy server\.env.example server\.env      # Windows
cp server/.env.example server/.env        # Mac / Linux
```

On your own laptop the default values work. Never share or upload this file.

### Step 5: Start it

**Development mode** (while working on the code; two terminals):

```bash
npm run dev:server    # terminal 1: server on http://localhost:4000 (creates the tables by itself)
npm run dev:client    # terminal 2: app on http://localhost:5173
```

Open **http://localhost:5173**. To chat with yourself, open a second browser (or a private window), register a second user and search for the first one.

### Demo mode (best for presentations)

One terminal, one address, and it starts faster:

```bash
npm run build     # once (and again after any change to the frontend)
npm start
```

Open **http://localhost:4000**.

### If something goes wrong

| What you see | What it means | How to fix it |
| --- | --- | --- |
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL isn't running | Windows: open **Services**, find `postgresql-x64-16`, click **Start**. Mac: start it from the Postgres app or `brew services start postgresql@16`. |
| `password authentication failed for user "baatcheet"` | Step 2 wasn't done, or a different password was used | Run step 2 again, or change `DATABASE_URL` in `server/.env` to match. |
| `database "baatcheet" does not exist` | Step 2 wasn't finished | Run the `CREATE DATABASE` lines from step 2. |
| `EADDRINUSE` with `:4000` or `:5173` | That port is already in use (often an old terminal still running the app) | Close the other terminal, or restart the computer. |
| `'npm' is not recognized` | Node.js isn't installed, or the terminal was opened before installing it | Install Node.js 22, then open a **new** terminal. |
| `Cannot GET /` on port 4000 in demo mode | The app wasn't built | Run `npm run build`, then `npm start` again. |
| Tests say they can't find any test files | Node.js is older than 22 | Install Node.js 22. |
| `Failed to start: JWT_SECRET is too weak` | Only happens in production | Set `JWT_SECRET` to a random string of 32+ characters (see "Deploy it online"). |

## Run it with Docker (one command)

1. Install **Docker Desktop** and start it. On Windows it needs WSL 2, which the installer offers to set up.
2. In the `baatcheet` folder, run:

```bash
docker compose up --build
```

3. Open **http://localhost:4000**. This starts PostgreSQL and the app together; data is kept in Docker volumes.

- Stop it with **Ctrl + C**. Delete all its data with `docker compose down -v`.
- If you don't set `JWT_SECRET`, the server picks a random one each time it starts, so everyone has to log in again after a restart. To avoid that, create a file named `.env` next to `docker-compose.yml` containing `JWT_SECRET=` followed by 32+ random characters.

## Tests

```bash
npm test
```

There are 24 integration tests. They start the real server against the test database and connect real socket clients to check:
- logging in, and that non-members are blocked;
- real-time delivery, receipts, typing and presence;
- groups;
- replies, editing, deleting, uploads and search.

**Browser test:** `e2e/` drives three real browsers through the whole app (15 checks). Start the app in demo mode first, then:

```bash
cd e2e && npm install && npx playwright install chromium
npm test
```

**Speed test:** `server/bench/benchmark.js` measures delivery time, receipts, normal requests, a 200-user load test and search speed. It adds about 100,000 test messages, so **only run it on a development database**. Start the server (`npm run dev:server`), then in another terminal:

```bash
cd server && npm run bench
```

## Put it on GitHub

The `.gitignore` file already keeps out what must not be uploaded: `node_modules`, `.env` (settings and secrets), uploaded files, the built app and test screenshots.

**Never commit a real `.env` file or any real password or secret.** If one is pushed by mistake, change that secret; deleting the file afterwards is not enough.

**Steps** (create an empty repository on github.com first, without a README):

```bash
git init
git add .
git status                 # check that no .env file is listed
git commit -m "Baatcheet: real-time chat app"
git branch -M main
git remote add origin https://github.com/<your-username>/baatcheet.git
git push -u origin main
```

To add a teammate: on the repository page, **Settings → Collaborators → Add people**.

## Deploy it online (example: Render)

The app needs a host that **keeps a Node.js server running all the time** (for the live connections) plus a **PostgreSQL** database. Hosts built for short-lived functions, such as Vercel or Netlify, don't suit this backend. This example uses [Render](https://render.com/docs/free), which has a free plan.

**Know the free plan's limits first** (from Render's documentation, checked December 2026; they may change):

- The app **sleeps after 15 minutes** with no visitors, and takes **about a minute** to wake up on the next visit.
- The server's files are temporary, so **uploaded images and documents are lost** when it restarts, redeploys or sleeps. Messages are safe, because they're in the database.
- The free database **expires 30 days after it's created** (1 GB storage). After that there's a 14-day grace period to upgrade before it's deleted.

**Steps:**

1. Put the project on GitHub (previous section).
2. On render.com: **New → Postgres**, choose the **Free** plan, and create it. When it's ready, copy its **Internal Database URL**.
3. **New → Web Service**, connect the GitHub repository, choose **Docker** as the language/runtime (it uses the project's `Dockerfile`), and choose the **Free** instance type.
4. Under **Environment Variables**, add:
   - `DATABASE_URL` = the Internal Database URL from step 2;
   - `JWT_SECRET` = a random string of 32+ characters. Make one with: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
5. Click **Create Web Service**. When the deploy finishes, open the `.onrender.com` link. The tables are created automatically on the first start.

**Good to know:**

- **Before a demo,** open the link a few minutes early so it's awake.
- **For files that last,** a paid plan can attach a disk. Set `UPLOAD_DIR` to a folder on that disk.
- **Run only one copy** of the server. Online status is kept in the server's memory.
- **Any Linux server with Docker** also works: copy the project, create a `.env` with `JWT_SECRET`, and run `docker compose up -d --build`.

## Project structure

```
baatcheet/
├── server/                 Node.js backend
│   ├── src/
│   │   ├── index.js        starts the server
│   │   ├── app.js          Express app: routes, uploads, serving the React build
│   │   ├── realtime.js     Socket.IO: rooms, live events, presence, receipts
│   │   ├── schema.sql      database tables
│   │   ├── auth.js         passwords and JWT login tokens
│   │   ├── presence.js     who is online
│   │   ├── routes/         REST endpoints (thin: they call services)
│   │   └── services/       business logic (users, conversations, messages)
│   ├── test/               integration tests
│   └── bench/              speed test (npm run bench)
├── client/                 React frontend (Vite)
│   └── src/
│       ├── lib/ChatContext.jsx   all chat state + socket events, in one place
│       ├── components/           sidebar, chat window, messages, composer, dialogs
│       └── pages/                login page, chat page
├── e2e/                    three-browser end-to-end test
└── docs/
    └── ARCHITECTURE.md     how it works: diagrams, database, API and socket events
```

## Documentation

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**: system design, database tables, every API endpoint and socket event, and how a message travels.
