// Atarama Account — crea la base de datos si aún no existe.
// Uso: node scripts/ensure-database.mjs <port> <user> <password> <dbname>
import pg from 'pg';

const [port, user, password, dbname] = process.argv.slice(2);
const client = new pg.Client({
  host: '127.0.0.1',
  port: Number(port),
  user,
  password,
  database: 'postgres',
});

await client.connect();
const { rows } = await client.query(
  'SELECT 1 FROM pg_database WHERE datname = $1',
  [dbname],
);
if (rows.length === 0) {
  await client.query(`CREATE DATABASE "${dbname}"`);
  console.log(`[pg] Base "${dbname}" creada.`);
} else {
  console.log(`[pg] Base "${dbname}" ya existe.`);
}
await client.end();
