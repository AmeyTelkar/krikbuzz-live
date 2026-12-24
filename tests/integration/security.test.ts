import http from 'node:http';
import 'dotenv/config';
import request from 'supertest';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import webpush from 'web-push';
import { loadConfig } from '../../server/src/config.js';
import { createPool, pingDb, type DbPool } from '../../server/src/db.js';
import { runMigrations } from '../../server/src/migrate.js';
import { runSeed } from '../../server/src/seed.js';
import { createApp } from '../../server/src/app.js';
import { changeUserPassword } from '../../server/src/auth/service.js';
import { LlmProvider } from '../../server/src/ai/provider.js';
import { RealtimeHub } from '../../server/src/realtime/hub.js';
import { PushNotifier } from '../../server/src/realtime/push.js';
import {
  commitNextDelivery,
  type CommittedDeliveryResult,
} from '../../server/src/simulator/engine.js';

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgres://krikbuzz:krikbuzz_local_dev@localhost:5432/krikbuzz_test';

let pool: DbPool;
let dbAvailable = false;
let server: http.Server;
let hub: RealtimeHub;
let basePort = 0;

beforeAll(async () => {
  pool = createPool(testDbUrl, 5);
  dbAvailable = await pingDb(pool);
  if (!dbAvailable) {
    console.warn('Skipping Postgres security integration tests: TEST_DATABASE_URL unreachable.');
    return;
  }

  await runMigrations(pool);
  const cfg = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: testDbUrl,
    SIMULATOR_ENABLED: 'false',
    TRUST_PROXY: '0',
    PUBLIC_ORIGIN: 'http://127.0.0.1:3000',
    CORS_ORIGINS: 'http://localhost:5173,http://127.0.0.1:3000',
    JWT_SECRET: 'security-test-only-random-secret-key-at-least-32-bytes!',
    LLM_API_KEY: '',
  });
  await runSeed(pool, cfg);

  hub = new RealtimeHub({
    pool,
    cache: null,
    redisBus: null,
    corsOrigins: cfg.corsOrigins,
    isProduction: false,
    trustProxy: 0,
    maxConnectionsPerIp: 100,
    heartbeatMs: 30_000,
    maxBufferedBytes: 1024 * 1024,
  });
  const llm = new LlmProvider(pool, {
    baseUrl: cfg.LLM_BASE_URL,
    apiKey: '',
    model: cfg.LLM_MODEL,
    dailyBudget: 0,
    commentaryDailyBudget: 0,
    reservedDailyBudget: 0,
    timeoutMs: 3000,
  });
  const testVapid = webpush.generateVAPIDKeys();
  const push = new PushNotifier(pool, {
    publicKey: testVapid.publicKey,
    privateKey: testVapid.privateKey,
    subject: cfg.VAPID_SUBJECT,
  });
  const appCfg = { ...cfg, VAPID_PUBLIC_KEY: testVapid.publicKey, VAPID_PRIVATE_KEY: testVapid.privateKey };
  const onCommitted = async (c: CommittedDeliveryResult) => {
    hub.publish(c.matchId, c.ball);
  };
  const app = createApp({ cfg: appCfg, pool, cache: null, hub, redisBus: null, llm, push, onCommitted });
  server = http.createServer(app);
  hub.attach(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  basePort = typeof addr === 'object' && addr ? addr.port : 0;
});

afterAll(async () => {
  if (hub) await hub.close();
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await pool?.end();
});

describe('Security hardening integration tests', () => {
  it('sets strict Helmet CSP without unsafe-inline scripts, nosniff, referrer-policy, and hides x-powered-by', async () => {
    if (!dbAvailable) return;
    const res = await request(server).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    const csp = String(res.headers['content-security-policy'] ?? '');
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  });

  it('blocks disallowed cross-origin CORS and WebSocket Origin headers', async () => {
    if (!dbAvailable) return;
    const badCors = await request(server)
      .get('/api/health')
      .set('Origin', 'https://evil.example');
    expect(badCors.status).toBe(403);

    const wsCode = await new Promise<number | null>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${basePort}/ws?matchId=demo&since=0`, {
        headers: { Origin: 'https://evil.example' },
      });
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode ?? null);
      });
      ws.on('open', () => {
        ws.close();
        resolve(200);
      });
      ws.on('error', () => {
        // handled by unexpected-response
      });
    });
    expect(wsCode).toBe(403);
  });

  it('returns identical error for unknown email vs wrong password, ignores role=admin on signup, and enforces token_version', async () => {
    if (!dbAvailable) return;
    const api = request(server);
    const email = `sec-fan-${Date.now()}@krikbuzz.test`;

    const signup = await api.post('/api/auth/signup').send({
      email,
      password: 'StrongPassword!123',
      name: 'Sec Fan',
      role: 'admin',
    });
    expect(signup.status).toBe(201);
    expect(signup.body.user.role).toBe('fan');
    const token = signup.body.token as string;
    const userId = signup.body.user.id as string;

    const unknownLogin = await api.post('/api/auth/login').send({
      email: `nobody-${Date.now()}@krikbuzz.test`,
      password: 'StrongPassword!123',
    });
    const wrongPassLogin = await api.post('/api/auth/login').send({
      email,
      password: 'WrongPassword!123',
    });
    expect(unknownLogin.status).toBe(401);
    expect(wrongPassLogin.status).toBe(401);
    expect(unknownLogin.body).toEqual(wrongPassLogin.body);

    // No token -> 401
    expect((await api.get('/api/auth/me')).status).toBe(401);
    // Fan simulate -> 403
    expect(
      (await api.post('/api/matches/demo/simulate').set('Authorization', `Bearer ${token}`).send({ action: 'step' }))
        .status,
    ).toBe(403);

    // Tampered & alg=none JWT -> 401
    const parts = token.split('.');
    const badPayload = Buffer.from(JSON.stringify({ sub: userId, role: 'admin', tv: 1 })).toString('base64url');
    expect(
      (await api.get('/api/auth/me').set('Authorization', `Bearer ${parts[0]}.${badPayload}.${parts[2]}`)).status,
    ).toBe(401);
    const noneHdr = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    expect(
      (await api.get('/api/auth/me').set('Authorization', `Bearer ${noneHdr}.${badPayload}.`)).status,
    ).toBe(401);

    // Password change increments token_version -> old JWT immediately invalidated (401)
    await changeUserPassword(pool, userId, 'NewStrongPassword!456');
    expect((await api.get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  it('rejects oversize JSON body (413), malformed JSON (400), unknown fields (400), and locked prediction (409)', async () => {
    if (!dbAvailable) return;
    const api = request(server);

    const bigBody = { text: 'a'.repeat(12 * 1024) };
    const over = await api.post('/api/matches/demo/chat').send(bigBody);
    expect(over.status).toBe(413);

    const badJson = await api
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(badJson.status).toBe(400);
    expect(badJson.body.error).toBe('INVALID_JSON');

    const unknownField = await api
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the top scorer?', extraField: true });
    expect(unknownField.status).toBe(400);

    // Commit at least 1 delivery so that ball's over is guaranteed started/locked even on a fresh empty DB
    const signup = await api.post('/api/auth/signup').send({
      email: `lock-${Date.now()}@krikbuzz.test`,
      password: 'StrongPassword!123',
      name: 'Lock Tester',
    });
    const fanToken = signup.body.token as string;
    const committed = await commitNextDelivery(pool, 'demo');
    expect(committed).not.toBeNull();
    const predLocked = await api
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({
        innings: committed!.ball.innings,
        over: committed!.ball.over,
        bucket: '6-10',
      });
    expect(predLocked.status).toBe(409);
  });

  it('closes WebSocket when client sends oversize (>2kb) frame or invalid JSON', async () => {
    if (!dbAvailable) return;

    const closeCodeBig = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${basePort}/ws?matchId=demo&since=999999`);
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error('Timed out waiting for 1009 close'));
      }, 4000);
      ws.on('open', () => {
        ws.send('x'.repeat(3 * 1024));
      });
      ws.on('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
    expect(closeCodeBig).toBe(1009);

    const closeCodeBad = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${basePort}/ws?matchId=demo&since=999999`);
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error('Timed out waiting for 1008 close'));
      }, 4000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'evil_cmd', cmd: 'drop' }));
      });
      ws.on('close', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
    expect(closeCodeBad).toBe(1008);
  });

  it('handles SQL-injection strings safely in chat/ask and strips zero-width obfuscation in moderation', async () => {
    if (!dbAvailable) return;
    const api = request(server);
    const ballsBefore = await pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM balls');

    const signup = await api.post('/api/auth/signup').send({
      email: `sqli-${Date.now()}@krikbuzz.test`,
      password: 'StrongPassword!123',
      name: 'SQLi Tester',
    });
    const fanToken = signup.body.token as string;

    const sqli = "'; DROP TABLE balls; -- ' OR '1'='1";
    const chatRes = await api
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: sqli });
    expect(chatRes.status).toBe(201);
    expect(chatRes.body.message.text).toContain('DROP TABLE balls');

    const askRes = await api.post('/api/matches/demo/ask').send({ question: sqli });
    expect(askRes.status).toBe(200);
    expect(typeof askRes.body.answer).toBe('string');

    const obfuscated = await api
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'I will k\u200Bi\u200Cl\u200Dl you' });
    expect(obfuscated.status).toBe(422);

    // Assert balls table still exists and lost zero rows (api.test.ts may run concurrently and append balls)
    const tableCheck = await pool.query<{ name: string | null }>(
      "SELECT to_regclass('public.balls')::text AS name",
    );
    expect(tableCheck.rows[0]?.name).toBe('balls');
    const ballsAfter = await pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM balls');
    expect(Number(ballsAfter.rows[0]?.cnt)).toBeGreaterThanOrEqual(Number(ballsBefore.rows[0]?.cnt));
  });

  it('protects POST /api/push/test as admin-only, strict-validated, and audited', async () => {
    if (!dbAvailable) return;
    const api = request(server);

    const cfgRes = await api.get('/api/push/config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.enabled).toBe(true);
    expect(typeof cfgRes.body.publicKey).toBe('string');

    const unauth = await api.post('/api/push/test').send({ matchId: 'demo' });
    expect(unauth.status).toBe(401);

    const fanLogin = await api.post('/api/auth/login').send({
      email: process.env.SEED_FAN_EMAIL ?? 'fan@krikbuzz.demo',
      password: process.env.SEED_FAN_PASSWORD ?? 'ChangeMeFan!2026',
    });
    const fanPushTest = await api
      .post('/api/push/test')
      .set('Authorization', `Bearer ${fanLogin.body.token}`)
      .send({ matchId: 'demo' });
    expect(fanPushTest.status).toBe(403);

    const adminLogin = await api.post('/api/auth/login').send({
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@krikbuzz.demo',
      password: process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMeAdmin!2026',
    });
    const badBody = await api
      .post('/api/push/test')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({ matchId: 'demo', extraField: 1 });
    expect(badBody.status).toBe(400);

    const adminPushTest = await api
      .post('/api/push/test')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({ matchId: 'demo' });
    expect(adminPushTest.status).toBe(200);
    expect(adminPushTest.body).toEqual({ subscriptions: 0, sent: 0, pruned: 0 });

    const audit = await pool.query<{ action: string }>(
      "SELECT action FROM admin_audit_logs WHERE action = 'push_test' ORDER BY id DESC LIMIT 1",
    );
    expect(audit.rows[0]?.action).toBe('push_test');
  });

  it('protects DELETE /api/matches/:id/chat as admin-only and audited without deleting balls', async () => {
    if (!dbAvailable) return;
    const api = request(server);
    const ballsBefore = await pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM balls');

    const fanLogin = await api.post('/api/auth/login').send({
      email: process.env.SEED_FAN_EMAIL ?? 'fan@krikbuzz.demo',
      password: process.env.SEED_FAN_PASSWORD ?? 'ChangeMeFan!2026',
    });
    const fanToken = fanLogin.body.token as string;
    await api
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'Nice boundary!' });

    const unauth = await api.delete('/api/matches/demo/chat');
    expect(unauth.status).toBe(401);

    const fanClear = await api
      .delete('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanClear.status).toBe(403);

    const adminLogin = await api.post('/api/auth/login').send({
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@krikbuzz.demo',
      password: process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMeAdmin!2026',
    });
    const adminClear = await api
      .delete('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${adminLogin.body.token}`);
    expect(adminClear.status).toBe(200);
    expect(adminClear.body.cleared).toBe(true);
    expect(adminClear.body.deleted).toBeGreaterThanOrEqual(1);

    const listAfter = await api.get('/api/matches/demo/chat');
    expect(listAfter.body.messages).toEqual([]);

    const audit = await pool.query<{ action: string }>(
      "SELECT action FROM admin_audit_logs WHERE action = 'chat_clear' ORDER BY id DESC LIMIT 1",
    );
    expect(audit.rows[0]?.action).toBe('chat_clear');

    const ballsAfter = await pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM balls');
    expect(Number(ballsAfter.rows[0]?.cnt)).toBeGreaterThanOrEqual(Number(ballsBefore.rows[0]?.cnt));
  });
});
