const router = require('express').Router();
const { asyncHandler } = require('../errors');
const { requireAuth } = require('../auth');
const users = require('../services/users');

// POST /api/auth/register  { username, displayName, password }
router.post('/register', asyncHandler(async (req, res) => {
  res.status(201).json(await users.register(req.body || {}));
}));

// POST /api/auth/login  { username, password }
router.post('/login', asyncHandler(async (req, res) => {
  res.json(await users.login(req.body || {}));
}));

// GET /api/auth/me  -> who am I?
router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  res.json({ user: await users.getById(req.user.id) });
}));

module.exports = router;
