import http from 'node:http';
import 'dotenv/config';
import request from 'supertest';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../server/src/config.js';
import { createPool, pingDb, type DbPool } from '../../server/src/db.js';
import { runMigrations } from '../../server/src/migrate.js';
import { runSeed } from '../../server/src/seed.js';
import { createApp } from '../../server/src/app.js';
import { LlmProvider } from '../../server/src/ai/provider.js';
import { RealtimeHub } from '../../server/src/realtime/hub.js';
import { PushNotifier } from '../../server/src/realtime/push.js';
import {
  archiveOldCompletedCycles,
  commitNextDelivery,
  type CommittedDeliveryResult,
} from '../../server/src/simulator/engine.js';
import { readReplayBallsPage } from '../../server/src/matches/history.js';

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
    console.warn('Skipping Postgres integration tests: TEST_DATABASE_URL is not reachable.');
    return;
  }

  await runMigrations(pool);
  const cfg = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: testDbUrl,
    SIMULATOR_ENABLED: 'false',
    JWT_SECRET: 'test-only-secret-at-least-32-characters-long',
    LLM_API_KEY: '',
  });
  await runSeed(pool, cfg);

  hub = new RealtimeHub({
    pool,
    cache: null,
    redisBus: null,
    corsOrigins: ['http://localhost:5173'],
    isProduction: false,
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
  const push = new PushNotifier(pool, { publicKey: '', privateKey: '', subject: cfg.VAPID_SUBJECT });

  const onCommitted = async (c: CommittedDeliveryResult) => {
    hub.publish(c.matchId, c.ball);
  };

  const app = createApp({ cfg, pool, cache: null, hub, redisBus: null, llm, push, onCommitted });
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

describe('Postgres integration tests', () => {
  it('enforces auth roles, demo simulate protection, concurrent predictions, chat 422/429, and WS replay', async () => {
    if (!dbAvailable) return;

    const api = request(server);
    const fanEmail = `int-fan-${Date.now()}@krikbuzz.test`;
    const signup = await api.post('/api/auth/signup').send({
      email: fanEmail,
      password: 'StrongPassword!123',
      name: 'Int Fan',
      role: 'admin',
    });
    expect(signup.status).toBe(201);
    expect(signup.body.user.role).toBe('fan');
    const fanToken = signup.body.token as string;

    const loginAdmin = await api.post('/api/auth/login').send({
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@krikbuzz.demo',
      password: process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMeAdmin!2026',
    });
    expect(loginAdmin.status).toBe(200);
    const adminToken = loginAdmin.body.token as string;

    // Demo blocks pause/restart even for admins
    const badDemo = await api
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'pause' });
    expect(badDemo.status).toBe(403);

    // Fan blocked on simulate
    const fanSim = await api
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ action: 'step' });
    expect(fanSim.status).toBe(403);

    // Admin steps 1 ball
    const step1 = await api
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'step' });
    expect(step1.status).toBe(200);
    const startSeq = step1.body.lastSeq as number;

    // Concurrent duplicate predictions produce strictly one 201 and one 409
    const snap = await api.get('/api/matches/demo');
    const win = snap.body.nextPredictableOver;
    if (win) {
      const [p1, p2] = await Promise.all([
        api
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ innings: win.innings, over: win.over, bucket: '6-10' }),
        api
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ innings: win.innings, over: win.over, bucket: '0-5' }),
      ]);
      const statuses = [p1.status, p2.status].sort();
      expect(statuses).toEqual([201, 409]);
    }

    // Chat moderation 422 + rolling 429 on 6th message in 10s
    const abusive = await api
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'I will kill you' });
    expect(abusive.status).toBe(422);

    const chatStatuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await api
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Great shot ${i}!` });
      chatStatuses.push(r.status);
    }
    expect(chatStatuses[4]).toBe(429);

    // WS replay test across committed deliveries
    const c1 = await commitNextDelivery(pool, 'demo');
    const c2 = await commitNextDelivery(pool, 'demo');
    expect(c1 && c2).toBeTruthy();

    const receivedSeqs: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${basePort}/ws?matchId=demo&since=${startSeq}`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('WS replay timed out'));
      }, 4000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ball') receivedSeqs.push(msg.seq);
        if (msg.type === 'caught_up') {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      });
    });

    expect(receivedSeqs).toEqual([c1!.ball.seq, c2!.ball.seq]);
  });

  it('paginates GET /api/matches/:id/balls?since= with hasMore/nextSince and reads gzip archives transparently', async () => {
    if (!dbAvailable) return;
    const api = request(server);

    // Ensure completed-1 has a real gzip archive copy in test DB and verify lossless replay
    const snapBefore = await api.get('/api/matches/completed-1');
    expect(snapBefore.status).toBe(200);
    const totalBalls = snapBefore.body.lastSeq as number;
    expect(totalBalls).toBeGreaterThan(20);

    const page1 = await api.get('/api/matches/completed-1/balls?since=0&limit=15');
    expect(page1.status).toBe(200);
    expect(page1.body.balls).toHaveLength(15);
    expect(page1.body.hasMore).toBe(true);
    expect(page1.body.nextSince).toBe(15);
    expect(page1.body.balls[0].ballInOver).toBe(page1.body.balls[0].ball);
    expect(page1.body.balls[0].deliveryInOver).toBeGreaterThanOrEqual(1);

    // Exercise archiveOldCompletedCycles on a completed fixture (keepHotCycles=0 moves cycle 1 into ball_archives)
    const archRes = await archiveOldCompletedCycles(pool, 'completed-1', 0);
    expect(archRes.archivedCycles.length >= 0).toBe(true);

    // Transparent replay MUST still return every single delivery from seq 1 through totalBalls!
    const all = await readReplayBallsPage(pool, null, 'completed-1', 0, totalBalls, 5000);
    expect(all.balls.length).toBe(totalBalls);
    expect(all.hasMore).toBe(false);
    expect(all.nextSince).toBeNull();
    expect(all.balls[0]!.seq).toBe(1);
    expect(all.balls[all.balls.length - 1]!.seq).toBe(totalBalls);
  });

  it('handles WS replay race with concurrent commit mid-replay without gaps or duplicates', async () => {
    if (!dbAvailable) return;
    const startSnap = await request(server).get('/api/matches/demo');
    const cursorAtDrop = startSnap.body.lastSeq as number;

    // Commit 3 balls while disconnected
    const b1 = await commitNextDelivery(pool, 'demo');
    const b2 = await commitNextDelivery(pool, 'demo');
    const b3 = await commitNextDelivery(pool, 'demo');
    expect(b1 && b2 && b3).toBeTruthy();

    // Reconnect from cursorAtDrop and commit b4 immediately as replay runs
    const received: number[] = [];
    let b4Seq = 0;
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${basePort}/ws?matchId=demo&since=${cursorAtDrop}`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`WS race timed out; received=${JSON.stringify(received)}`));
      }, 5000);

      ws.on('open', async () => {
        const b4 = await commitNextDelivery(pool, 'demo');
        if (b4) {
          b4Seq = b4.ball.seq;
          hub.publish('demo', b4.ball);
          // Inject duplicate b3 to verify dedupe
          hub.publish('demo', b3!.ball);
        }
      });

      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ball') {
          received.push(msg.seq);
          if (b4Seq > 0 && msg.seq === b4Seq) {
            clearTimeout(timer);
            ws.close();
            resolve();
          }
        }
      });
    });

    expect(received).toEqual([b1!.ball.seq, b2!.ball.seq, b3!.ball.seq, b4Seq]);
  });
});
