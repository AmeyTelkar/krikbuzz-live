import { loadConfig } from '../config.js';
import { createPool } from '../db.js';
import { runMigrations } from '../migrate.js';
import { runSeed } from '../seed.js';

async function main() {
  const cfg = loadConfig();
  const pool = createPool(cfg.DATABASE_URL, 4);
  try {
    await runMigrations(pool);
    await runSeed(pool, cfg);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
