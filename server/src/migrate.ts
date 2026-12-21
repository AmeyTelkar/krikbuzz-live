import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DbPool } from './db.js';
import { withTransaction } from './db.js';
import { logger } from './logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../db/migrations');

/**
 * Minimal, explainable SQL migration runner.
 * Acquires a Postgres advisory lock so two instances booting together never race.
 */
export async function runMigrations(pool: DbPool): Promise<string[]> {
  const applied: string[] = [];
  const entries = (await fs.readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  await withTransaction(pool, async (client) => {
    // Advisory lock key for Krikbuzz migrations
    await client.query('SELECT pg_advisory_xact_lock(84729103)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const existingRes = await client.query<{ version: string }>(
      'SELECT version FROM schema_migrations',
    );
    const existing = new Set(existingRes.rows.map((r) => r.version));

    for (const file of entries) {
      if (existing.has(file)) continue;
      const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      logger.info({ migration: file }, 'Applying database migration');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      applied.push(file);
    }
  });

  return applied;
}
