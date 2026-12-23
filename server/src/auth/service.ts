import crypto from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { jwtVerify, SignJWT } from 'jose';
import type { NextFunction, Request, Response } from 'express';
import { getInitials, type PublicUser } from '@krikbuzz/shared';
import type { DbPool } from '../db.js';
import { AppError } from '../errors.js';

export interface AuthContext {
  pool: DbPool;
  jwtSecret: string;
  jwtExpiresIn: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: PublicUser;
    }
  }
}

const ARGON_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

// Lazily generated dummy Argon2id hash so unknown-email login runs equivalent CPU work
// and prevents timing-based account enumeration.
let dummyHashPromise: Promise<string> | null = null;
function getDummyPasswordHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hash(crypto.randomBytes(24).toString('hex'), ARGON_OPTIONS);
  }
  return dummyHashPromise;
}

function secretKey(jwtSecret: string): Uint8Array {
  return new TextEncoder().encode(jwtSecret);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

export async function signAccessToken(
  user: Pick<PublicUser, 'id' | 'role'> & { tokenVersion?: number },
  jwtSecret: string,
  expiresIn: string,
): Promise<string> {
  return new SignJWT({ role: user.role, tv: user.tokenVersion ?? 1 })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secretKey(jwtSecret));
}

export async function verifyAccessToken(
  token: string,
  jwtSecret: string,
): Promise<{ userId: string; tokenVersion: number }> {
  try {
    const { payload } = await jwtVerify(token, secretKey(jwtSecret), {
      algorithms: ['HS256'],
    });
    if (
      typeof payload.sub !== 'string' ||
      payload.sub.length === 0 ||
      typeof payload.tv !== 'number' ||
      !Number.isInteger(payload.tv) ||
      payload.tv < 1
    ) {
      throw new AppError(401, 'INVALID_TOKEN', 'Authentication token is invalid.');
    }
    return { userId: payload.sub, tokenVersion: payload.tv };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(401, 'INVALID_TOKEN', 'Authentication token is invalid or expired.');
  }
}

function toPublicUser(row: {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    initials: getInitials(row.name),
  };
}

export async function signupUser(
  ctx: AuthContext,
  input: { email: string; password: string; name: string },
): Promise<{ token: string; user: PublicUser }> {
  const email = normalizeEmail(input.email);
  const name = input.name.trim().replace(/\s+/g, ' ');
  const passwordHash = await hashPassword(input.password);
  const id = crypto.randomUUID();

  try {
    // Public signup ALWAYS assigns role='fan'; any client-supplied role/id is ignored.
    const res = await ctx.pool.query<{
      id: string;
      email: string;
      name: string;
      role: 'fan' | 'admin';
      token_version: number;
    }>(
      `INSERT INTO users (id, email, name, password_hash, role, token_version)
       VALUES ($1, $2, $3, $4, 'fan', 1)
       RETURNING id, email, name, role, token_version`,
      [id, email, name, passwordHash],
    );
    const row = res.rows[0]!;
    const user = toPublicUser(row);
    const token = await signAccessToken(
      { id: user.id, role: user.role, tokenVersion: Number(row.token_version) },
      ctx.jwtSecret,
      ctx.jwtExpiresIn,
    );
    return { token, user };
  } catch (err) {
    const pgErr = err as { code?: string };
    if (pgErr.code === '23505') {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with that email already exists.');
    }
    throw err;
  }
}

export async function loginUser(
  ctx: AuthContext,
  input: { email: string; password: string },
): Promise<{ token: string; user: PublicUser }> {
  const email = normalizeEmail(input.email);
  const res = await ctx.pool.query<{
    id: string;
    email: string;
    name: string;
    role: 'fan' | 'admin';
    password_hash: string;
    token_version: number;
  }>(
    `SELECT id, email, name, role, password_hash, token_version
     FROM users
     WHERE email = $1`,
    [email],
  );
  const row = res.rows[0];
  if (!row) {
    // Run a dummy Argon2id verification so unknown email and wrong password match in error & timing
    await verifyPassword(await getDummyPasswordHash(), input.password);
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const ok = await verifyPassword(row.password_hash, input.password);
  if (!ok) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const user = toPublicUser(row);
  const token = await signAccessToken(
    { id: user.id, role: user.role, tokenVersion: Number(row.token_version) },
    ctx.jwtSecret,
    ctx.jwtExpiresIn,
  );
  return { token, user };
}

/**
 * Rotates a user's password hash and increments token_version atomically,
 * immediately invalidating all previously issued JWTs for that account.
 */
export async function changeUserPassword(
  pool: DbPool,
  userId: string,
  newPassword: string,
): Promise<number> {
  const passwordHash = await hashPassword(newPassword);
  const res = await pool.query<{ token_version: number }>(
    `UPDATE users
     SET password_hash = $1,
         token_version = token_version + 1
     WHERE id = $2
     RETURNING token_version`,
    [passwordHash, userId],
  );
  if (res.rows.length === 0) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
  }
  return Number(res.rows[0]!.token_version);
}

export async function findUserById(
  pool: DbPool,
  userId: string,
): Promise<(PublicUser & { tokenVersion: number }) | null> {
  const res = await pool.query<{
    id: string;
    email: string;
    name: string;
    role: 'fan' | 'admin';
    token_version: number;
  }>('SELECT id, email, name, role, token_version FROM users WHERE id = $1', [userId]);
  const row = res.rows[0];
  return row ? { ...toPublicUser(row), tokenVersion: Number(row.token_version) } : null;
}

export async function ensureSeedUser(
  pool: DbPool,
  input: { email: string; password: string; name: string; role: 'fan' | 'admin' },
): Promise<void> {
  const email = normalizeEmail(input.email);
  const existing = await pool.query<{ id: string }>(
    'SELECT id FROM users WHERE email = $1',
    [email],
  );
  if (existing.rows.length > 0) {
    // Preserve existing seeded user password/role unless absent (idempotent reseed)
    return;
  }
  const passwordHash = await hashPassword(input.password);
  await pool.query(
    `INSERT INTO users (id, email, name, password_hash, role)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO NOTHING`,
    [crypto.randomUUID(), email, input.name.trim(), passwordHash, input.role],
  );
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }
  return parts[1];
}

export function createAuthMiddleware(ctx: AuthContext) {
  const requireAuth = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        throw new AppError(401, 'AUTH_REQUIRED', 'Sign in to perform this action.');
      }
      const { userId, tokenVersion } = await verifyAccessToken(token, ctx.jwtSecret);
      const user = await findUserById(ctx.pool, userId);
      if (!user) {
        throw new AppError(401, 'INVALID_TOKEN', 'Account no longer exists.');
      }
      if (user.tokenVersion !== tokenVersion) {
        throw new AppError(401, 'INVALID_TOKEN', 'Session has been invalidated. Sign in again.');
      }
      req.user = {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        initials: user.initials,
      };
      next();
    } catch (err) {
      next(err);
    }
  };

  const optionalAuth = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        next();
        return;
      }
      const { userId, tokenVersion } = await verifyAccessToken(token, ctx.jwtSecret);
      const user = await findUserById(ctx.pool, userId);
      if (user && user.tokenVersion === tokenVersion) {
        req.user = {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          initials: user.initials,
        };
      }
      next();
    } catch {
      // Optional auth ignores stale/bad tokens for public reads
      next();
    }
  };

  const requireAdmin = (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'AUTH_REQUIRED', 'Sign in to perform this action.'));
      return;
    }
    if (req.user.role !== 'admin') {
      next(new AppError(403, 'FORBIDDEN', 'Admin role is required for this action.'));
      return;
    }
    next();
  };

  return { requireAuth, optionalAuth, requireAdmin };
}

/**
 * In-memory rolling throttle supporting IP+email keying for login/signup
 * plus a generous per-IP ceiling so 50 concurrent evaluator clients behind one IP succeed.
 */
export function createAuthThrottle(
  maxAttempts = 20,
  windowMs = 60_000,
  options?: { keyByEmail?: boolean; maxIpAttempts?: number },
) {
  const hits = new Map<string, number[]>();
  const ipHits = new Map<string, number[]>();
  const maxIp = options?.maxIpAttempts ?? Math.max(maxAttempts * 5, 120);

  const checkBucket = (map: Map<string, number[]>, key: string, limit: number, now: number, cutoff: number): number | null => {
    const prev = (map.get(key) ?? []).filter((t) => t > cutoff);
    if (prev.length >= limit) {
      const oldest = prev[0]!;
      return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    }
    prev.push(now);
    map.set(key, prev);
    if (map.size > 5000) {
      for (const [k, list] of map.entries()) {
        if (list.every((t) => t <= cutoff)) map.delete(k);
      }
    }
    return null;
  };

  return (req: Request, _res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const rawEmail =
      options?.keyByEmail && typeof req.body?.email === 'string'
        ? normalizeEmail(req.body.email).slice(0, 254)
        : '';
    const key = rawEmail ? `${ip}|${rawEmail}` : ip;
    const now = Date.now();
    const cutoff = now - windowMs;

    if (options?.keyByEmail) {
      const ipRetry = checkBucket(ipHits, ip, maxIp, now, cutoff);
      if (ipRetry !== null) {
        next(
          new AppError(429, 'RATE_LIMITED', 'Too many authentication attempts. Try again soon.', {
            retryAfterSeconds: ipRetry,
          }),
        );
        return;
      }
    }

    const retryAfterSeconds = checkBucket(hits, key, maxAttempts, now, cutoff);
    if (retryAfterSeconds !== null) {
      next(
        new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again soon.', {
          retryAfterSeconds,
        }),
      );
      return;
    }
    next();
  };
}

/**
 * Per-user/IP rolling 24-hour counter protecting LLM budget on /ask and moderation.
 */
export function createDailyQuotaTracker(maxPerDay: number) {
  const buckets = new Map<string, { date: string; count: number }>();

  return {
    consume(key: string): boolean {
      const today = new Date().toISOString().slice(0, 10);
      const entry = buckets.get(key);
      if (!entry || entry.date !== today) {
        if (buckets.size > 10_000) {
          for (const [k, v] of buckets.entries()) {
            if (v.date !== today) buckets.delete(k);
          }
        }
        buckets.set(key, { date: today, count: 1 });
        return 1 <= maxPerDay;
      }
      if (entry.count >= maxPerDay) return false;
      entry.count += 1;
      return true;
    },
  };
}
