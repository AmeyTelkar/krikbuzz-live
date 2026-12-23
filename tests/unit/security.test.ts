import { describe, expect, it } from 'vitest';
import {
  AskInputSchema,
  AuthLoginSchema,
  AuthSignupSchema,
  ChatInputSchema,
  MatchIdParamSchema,
  PredictionInputSchema,
  sanitizeUserText,
  SimulateInputSchema,
  WsClientMessageSchema,
} from '../../shared/src/schemas.js';
import { loadConfig } from '../../server/src/config.js';
import { runLocalPrecheck } from '../../server/src/chat/moderation.js';
import { createDailyQuotaTracker, verifyAccessToken, signAccessToken } from '../../server/src/auth/service.js';

describe('Security unit tests', () => {
  it('sanitizeUserText normalizes NFKC and strips zero-width, bidi, and control chars', () => {
    const raw = 'I will \u200Bk\u200Ci\u200Dl\u2060l\uFEFF \u0007you\u202E!';
    expect(sanitizeUserText(raw)).toBe('I will kill you!');
    expect(runLocalPrecheck(raw).decision).toBe('block');
  });

  it('rejects unknown fields on strict REST and WS schemas while stripping role on signup', () => {
    const signup = AuthSignupSchema.parse({
      email: 'fan@example.com',
      password: 'StrongPassword!123',
      name: 'Fan',
      role: 'admin',
    });
    expect('role' in signup).toBe(false);

    expect(AuthLoginSchema.safeParse({ email: 'a@b.com', password: 'x', extra: true }).success).toBe(false);
    expect(
      PredictionInputSchema.safeParse({ innings: 1, over: 2, bucket: '0-5', userId: 'other' }).success,
    ).toBe(false);
    expect(ChatInputSchema.safeParse({ text: 'Hi', moderationSource: 'llm' }).success).toBe(false);
    expect(AskInputSchema.safeParse({ question: 'Top scorer?', tool: 'drop_db' }).success).toBe(false);
    expect(SimulateInputSchema.safeParse({ action: 'step', force: true }).success).toBe(false);
    expect(MatchIdParamSchema.safeParse({ id: 'demo; DROP TABLE balls' }).success).toBe(false);
    expect(WsClientMessageSchema.safeParse({ type: 'ping', extra: 1 }).success).toBe(false);
    expect(WsClientMessageSchema.safeParse({ type: 'subscribe', matchId: 'demo' }).success).toBe(false);
    expect(WsClientMessageSchema.safeParse({ type: 'ping' }).success).toBe(true);
  });

  it('pins JWT verification to HS256 and rejects alg=none and tampered tokens', async () => {
    const secret = 'unit-test-secret-with-at-least-32-random-bytes!!';
    const token = await signAccessToken({ id: 'u1', role: 'fan', tokenVersion: 2 }, secret, '1h');
    const verified = await verifyAccessToken(token, secret);
    expect(verified).toEqual({ userId: 'u1', tokenVersion: 2 });

    // Tamper payload
    const parts = token.split('.');
    const badPayload = Buffer.from(JSON.stringify({ sub: 'u1', role: 'admin', tv: 2 })).toString('base64url');
    await expect(verifyAccessToken(`${parts[0]}.${badPayload}.${parts[2]}`, secret)).rejects.toThrow();

    // alg: none forged token
    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const nonePayload = Buffer.from(JSON.stringify({ sub: 'u1', role: 'admin', tv: 1 })).toString('base64url');
    await expect(verifyAccessToken(`${noneHeader}.${nonePayload}.`, secret)).rejects.toThrow();
  });

  it('blocks weak or placeholder JWT_SECRET in production mode', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://u:p@db.example:5432/app',
        JWT_SECRET: 'too-short',
      }),
    ).toThrow(/32 bytes/i);

    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://u:p@db.example:5432/app',
        JWT_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      }),
    ).toThrow(/32 bytes/i);
  });

  it('enforces per-user daily LLM quota caps cleanly', () => {
    const tracker = createDailyQuotaTracker(2);
    expect(tracker.consume('user:1')).toBe(true);
    expect(tracker.consume('user:1')).toBe(true);
    expect(tracker.consume('user:1')).toBe(false);
    expect(tracker.consume('user:2')).toBe(true);
  });
});
