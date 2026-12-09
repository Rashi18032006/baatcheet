// All settings come from environment variables (see .env.example).
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const isTest = process.env.NODE_ENV === 'test';
const isProduction = process.env.NODE_ENV === 'production';

// The secret that signs login tokens. Anyone who knows it can make a fake token
// and log in as any user, so a deployed server must never use a guessable one.
const PLACEHOLDER_SECRETS = [
  'dev-only-secret-change-me',
  'change-me-to-a-long-random-string',
  'please-change-this-secret-before-deploying',
];

function chooseJwtSecret() {
  const secret = process.env.JWT_SECRET || '';
  if (!isProduction) return secret || 'dev-only-secret-change-me';
  if (!secret) {
    // No secret given: use a random one, so the server is still safe.
    // Downside: everyone is logged out whenever the server restarts.
    console.warn('JWT_SECRET is not set, so a random one is used for now. '
      + 'Everyone will be logged out when the server restarts. Set JWT_SECRET to avoid this.');
    return crypto.randomBytes(32).toString('hex');
  }
  if (secret.length < 32 || PLACEHOLDER_SECRETS.includes(secret)) {
    console.error('Failed to start: JWT_SECRET is too weak. Use a random string of at least 32 characters, e.g. from:\n'
      + '  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
    process.exit(1);
  }
  return secret;
}

const config = {
  port: Number(process.env.PORT) || 4000,
  databaseUrl: isTest
    ? process.env.TEST_DATABASE_URL || 'postgres://baatcheet:baatcheet@localhost:5432/baatcheet_test'
    : process.env.DATABASE_URL || 'postgres://baatcheet:baatcheet@localhost:5432/baatcheet',
  jwtSecret: chooseJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  uploadDir: process.env.UPLOAD_DIR || (isTest
    ? path.join(require('os').tmpdir(), 'baatcheet-test-uploads')
    : path.join(__dirname, '..', 'uploads')),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 10) * 1024 * 1024,
  // Where the built React app lives in production (served by this server).
  clientDist: path.join(__dirname, '..', '..', 'client', 'dist'),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
};

module.exports = config;
