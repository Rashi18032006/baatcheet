// Tracks who is online. One user can have several tabs or devices open, so we
// count open connections per user: online = at least one connection.
//
// This lives in memory, which works for one server. To run several servers
// (Phase 4), move this into Redis so all servers share it.
const connections = new Map(); // userId -> number of open sockets

function connect(userId) {
  const count = (connections.get(userId) || 0) + 1;
  connections.set(userId, count);
  return count === 1; // true = user just came online
}

function disconnect(userId) {
  const count = (connections.get(userId) || 1) - 1;
  if (count <= 0) {
    connections.delete(userId);
    return true; // true = user just went offline
  }
  connections.set(userId, count);
  return false;
}

const isOnline = (userId) => connections.has(userId);
const reset = () => connections.clear();

module.exports = { connect, disconnect, isOnline, reset };
