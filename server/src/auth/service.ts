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
  user: Pick<PublicUser, 'id' | 'role'>,
  jwtSecret: string,
  expiresIn: string,
): Promise<string> {
  return new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secretKey(jwtSecret));
}

export async function verifyAccessToken(
  token: string,
  jwtSecret: string,
): Promise<{ userId: string }> {
  try {
    const { payload } = await jwtVerify(token, secretKey(jwtSecret), {
      algorithms: ['HS256'],
    });
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      throw new AppError(401, 'INVALID_TOKEN', 'Authentication token is invalid.');
    }
    return { userId: payload.sub };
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
    }>(
      `INSERT INTO users (id, email, name, password_hash, role)
       VALUES ($1, $2, $3, $4, 'fan')
       RETURNING id, email, name, role`,
      [id, email, name, passwordHash],
    );
    const user = toPublicUser(res.rows[0]!);
    const token = await signAccessToken(user, ctx.jwtSecret, ctx.jwtExpiresIn);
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
  }>(
    `SELECT id, email, name, role, password_hash
     FROM users
     WHERE email = $1`,
    [email],
  );
  const row = res.rows[0];
  if (!row) {
    // Keep failure message generic to prevent email enumeration
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const ok = await verifyPassword(row.password_hash, input.password);
  if (!ok) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const user = toPublicUser(row);
  const token = await signAccessToken(user, ctx.jwtSecret, ctx.jwtExpiresIn);
  return { token, user };
}

export async function findUserById(pool: DbPool, userId: string): Promise<PublicUser | null> {
  const res = await pool.query<{
    id: string;
    email: string;
    name: string;
    role: 'fan' | 'admin';
  }>('SELECT id, email, name, role FROM users WHERE id = $1', [userId]);
  const row = res.rows[0];
  return row ? toPublicUser(row) : null;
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
      const { userId } = await verifyAccessToken(token, ctx.jwtSecret);
      const user = await findUserById(ctx.pool, userId);
      if (!user) {
        throw new AppError(401, 'INVALID_TOKEN', 'Account no longer exists.');
      }
      req.user = user;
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
      const { userId } = await verifyAccessToken(token, ctx.jwtSecret);
      const user = await findUserById(ctx.pool, userId);
      if (user) {
        req.user = user;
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
 * Simple in-memory rolling throttle for auth endpoints (signup/login) to blunt credential stuffing.
 */
export function createAuthThrottle(maxAttempts = 20, windowMs = 60_000) {
  const hits = new Map<string, number[]>();

  return (req: Request, _res: Response, next: NextFunction): void => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = (hits.get(key) ?? []).filter((t) => t > cutoff);
    if (prev.length >= maxAttempts) {
      const oldest = prev[0]!;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      next(
        new AppError(429, 'RATE_LIMITED', 'Too many authentication attempts. Try again soon.', {
          retryAfterSeconds,
        }),
      );
      return;
    }
    prev.push(now);
    hits.set(key, prev);
    if (hits.size > 5000) {
      for (const [k, list] of hits.entries()) {
        if (list.every((t) => t <= cutoff)) hits.delete(k);
      }
    }
    next();
  };
}
