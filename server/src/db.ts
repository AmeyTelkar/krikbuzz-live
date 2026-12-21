import pg from 'pg';
import { logger } from './logger.js';

const { Pool } = pg;

export type DbPool = pg.Pool;
export type DbClient = pg.PoolClient;

export interface PoolSslOptions {
  mode?: 'auto' | 'true' | 'false';
  rejectUnauthorized?: boolean;
}

export function resolvePgSsl(
  databaseUrl: string,
  opts: PoolSslOptions = {},
): false | { rejectUnauthorized: boolean } {
  const mode = opts.mode ?? 'auto';
  if (mode === 'false') return false;
  if (mode === 'true') {
    return { rejectUnauthorized: opts.rejectUnauthorized ?? true };
  }

  // auto mode: inspect URL sslmode and hostname
  try {
    const parsed = new URL(databaseUrl);
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (sslMode === 'disable') return false;
    if (sslMode === 'require' || sslMode === 'verify-full' || sslMode === 'verify-ca') {
      return { rejectUnauthorized: opts.rejectUnauthorized ?? sslMode !== 'require' };
    }
    const host = parsed.hostname.toLowerCase();
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === 'postgres';
    if (isLocal) return false;
    return { rejectUnauthorized: opts.rejectUnauthorized ?? true };
  } catch {
    return false;
  }
}

export function createPool(
  databaseUrl: string,
  max = 20,
  sslOpts: PoolSslOptions = {},
): DbPool {
  const ssl = resolvePgSsl(databaseUrl, sslOpts);
  const pool = new Pool({
    connectionString: databaseUrl,
    max,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    ...(ssl ? { ssl } : {}),
  });

  pool.on('error', (err) => {
    logger.error({ err }, 'Unexpected Postgres idle client error');
  });

  return pool;
}

export async function withTransaction<T>(
  pool: DbPool,
  fn: (client: DbClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      logger.error({ err: rollbackErr }, 'Failed to rollback transaction');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function pingDb(pool: DbPool): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
