// Starts the server: node src/index.js
const config = require('./config');
const { migrate } = require('./migrate');
const { createServer } = require('./app');

async function main() {
  await migrate(); // make sure the tables exist
  const { server } = createServer();
  server.listen(config.port, () => {
    console.log(`Baatcheet server running on http://localhost:${config.port}`);
  });
}

main().catch((err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
});
