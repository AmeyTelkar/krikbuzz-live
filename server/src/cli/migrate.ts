import { loadConfig } from '../config.js';
import { createPool } from '../db.js';
import { runMigrations } from '../migrate.js';
import { logger } from '../logger.js';

async function main() {
  const cfg = loadConfig();
  const pool = createPool(cfg.DATABASE_URL, 4);
  try {
    const applied = await runMigrations(pool);
    logger.info({ applied }, applied.length > 0 ? 'Migrations applied' : 'Database already up to date');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
