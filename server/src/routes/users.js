const router = require('express').Router();
const { asyncHandler } = require('../errors');
const users = require('../services/users');

// GET /api/users?q=ras  -> people to start a chat with
router.get('/', asyncHandler(async (req, res) => {
  res.json({ users: await users.search(req.query.q, req.user.id) });
}));

module.exports = router;
