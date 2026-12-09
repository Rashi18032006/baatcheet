// One shared connection pool for the whole app.
const { Pool, types } = require('pg');
const config = require('./config');

// PostgreSQL returns BIGINT (ids, COUNT) as strings by default, because very large
// numbers don't fit in a JavaScript number. Our ids stay far below that limit,
// so we convert them to normal numbers.
types.setTypeParser(20, (value) => parseInt(value, 10));

const pool = new Pool({ connectionString: config.databaseUrl });

// query('SELECT ... WHERE id = $1', [id])  -> always use $1, $2 placeholders,
// never string concatenation, so user input can't inject SQL.
const query = (text, params) => pool.query(text, params);

// Run several queries as one all-or-nothing unit.
async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, transaction };
