const router = require('express').Router();
const { asyncHandler } = require('../errors');
const messages = require('../services/messages');

// GET /api/search?q=exam&conversationId=3  -> matching messages
router.get('/', asyncHandler(async (req, res) => {
  const conversationId = req.query.conversationId ? Number(req.query.conversationId) : null;
  res.json({ results: await messages.search(req.user.id, req.query.q, conversationId) });
}));

module.exports = router;
