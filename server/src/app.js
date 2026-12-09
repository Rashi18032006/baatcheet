// Builds the Express app and the HTTP + Socket.IO server.
const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const config = require('./config');
const { requireAuth } = require('./auth');
const realtime = require('./realtime');

function createServer() {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.NODE_ENV !== 'production') app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: '100kb' }));

  // ----- API -----
  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/users', requireAuth, require('./routes/users'));
  app.use('/api/conversations', requireAuth, require('./routes/conversations'));
  app.use('/api/uploads', requireAuth, require('./routes/uploads').router);
  app.use('/api/search', requireAuth, require('./routes/search'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // ----- uploaded files -----
  // nosniff stops browsers from guessing a different (dangerous) file type.
  // Non-image files are always downloaded instead of opened in the page.
  app.use('/uploads', express.static(config.uploadDir, {
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (!/\.(jpe?g|png|gif|webp)$/i.test(filePath)) res.setHeader('Content-Disposition', 'attachment');
    },
  }));

  // ----- the React app (after "npm run build" in /client) -----
  if (fs.existsSync(config.clientDist)) {
    app.use(express.static(config.clientDist));
    app.get('*', (req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }

  // ----- errors -----
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong.' });
  });

  const server = http.createServer(app);
  const io = realtime.attach(server, {
    corsOrigin: process.env.NODE_ENV !== 'production' ? config.corsOrigin : undefined,
  });
  app.set('io', io);
  return { app, server, io };
}

module.exports = { createServer };
