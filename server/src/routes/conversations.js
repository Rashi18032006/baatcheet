const router = require('express').Router();
const { asyncHandler } = require('../errors');
const conversations = require('../services/conversations');
const messages = require('../services/messages');
const realtime = require('../realtime');

// GET /api/conversations  -> chat list
router.get('/', asyncHandler(async (req, res) => {
  res.json({ conversations: await conversations.listForUser(req.user.id) });
}));

// GET /api/conversations/:id
router.get('/:id', asyncHandler(async (req, res) => {
  res.json({ conversation: await conversations.getForUser(Number(req.params.id), req.user.id) });
}));

// POST /api/conversations/direct  { userId }  -> open (or create) a one-to-one chat
router.post('/direct', asyncHandler(async (req, res) => {
  const { id, created } = await conversations.getOrCreateDirect(req.user.id, req.body?.userId);
  if (created) await realtime.conversationCreated(req.app.get('io'), id);
  res.status(created ? 201 : 200).json({ conversation: await conversations.getForUser(id, req.user.id) });
}));

// POST /api/conversations/group  { name, memberIds: [..] }
router.post('/group', asyncHandler(async (req, res) => {
  const { id } = await conversations.createGroup(req.user.id, req.body || {});
  await realtime.conversationCreated(req.app.get('io'), id);
  res.status(201).json({ conversation: await conversations.getForUser(id, req.user.id) });
}));

// POST /api/conversations/:id/members  { userIds: [..] }  (group admins only)
router.post('/:id/members', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const added = await conversations.addMembers(id, req.user.id, req.body?.userIds);
  await realtime.membersAdded(req.app.get('io'), id, added);
  res.json({ conversation: await conversations.getForUser(id, req.user.id) });
}));

// POST /api/conversations/:id/leave
router.post('/:id/leave', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  await conversations.leaveGroup(id, req.user.id);
  await realtime.memberLeft(req.app.get('io'), id, req.user.id);
  res.json({ ok: true });
}));

// GET /api/conversations/:id/messages?before=123&limit=30  -> chat history
router.get('/:id/messages', asyncHandler(async (req, res) => {
  res.json(await messages.list(Number(req.params.id), req.user.id, req.query));
}));

module.exports = router;
