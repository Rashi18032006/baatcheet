// Passwords and login tokens.
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('./config');
const { HttpError } = require('./errors');

// bcrypt adds a random "salt" and is deliberately slow, so stolen hashes are hard to crack.
const hashPassword = (password) => bcrypt.hash(password, 10);
const checkPassword = (password, hash) => bcrypt.compare(password, hash);

// A JWT is a signed token that says "this is user 7". The server can verify it
// without a database lookup, because only the server knows the secret.
const createToken = (user) =>
  jwt.sign({ sub: user.id, username: user.username }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });

function verifyToken(token) {
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    return { id: Number(payload.sub), username: payload.username };
  } catch {
    throw new HttpError(401, 'Invalid or expired login. Please log in again.');
  }
}

// Express middleware: reads "Authorization: Bearer <token>" and sets req.user.
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return next(new HttpError(401, 'Please log in.'));
  try {
    req.user = verifyToken(token);
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { hashPassword, checkPassword, createToken, verifyToken, requireAuth };
