// Demonio de Postgres embebido para QA local (Atarama Account).
// Se usa desde scripts/qa-local.sh. Constantes fijas para QA en el sandbox.
import EmbeddedPostgres from 'embedded-postgres';
import fs from 'fs';

const PG_PORT = 5433;
const PG_DIR = '/home/z/my-project/.pgdata-qa';
const MARKER = `${PG_DIR}/.initialised`;

const pg = new EmbeddedPostgres({
  databaseDir: PG_DIR,
  user: 'postgres',
  password: 'postgres',
  port: PG_PORT,
  persistent: true,
});

if (!fs.existsSync(MARKER)) {
  await pg.initialise();
  fs.writeFileSync(MARKER, 'ok');
  console.log('[qa-db] cluster inicializado');
}
await pg.start();
try {
  await pg.createDatabase('atarama_qa');
} catch {}
console.log(`[qa-db] postgres listo en 127.0.0.1:${PG_PORT}`);
setInterval(() => {}, 1 << 30);
