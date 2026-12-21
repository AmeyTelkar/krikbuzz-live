import assert from 'node:assert/strict';

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const baseUrl = getArg('--url', process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const runId = Date.now();
const fanEmail = `contract-fan-${runId}@krikbuzz.test`;
const fanPassword = `ContractPass!${runId}`;

async function req(method, path, body, token) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, headers: res.headers };
}

async function main() {
  console.info(`Running evaluator contract checks against ${baseUrl}`);

  // 1. Health
  const health = await req('GET', '/api/health');
  assert.equal(health.status, 200, 'health should return 200');
  assert.equal(health.json?.status, 'ok', 'health status should be ok');

  // 2. Matches includes demo
  const matches = await req('GET', '/api/matches');
  assert.equal(matches.status, 200);
  assert.ok(Array.isArray(matches.json?.matches));
  assert.ok(matches.json.matches.some((m) => m.id === 'demo'), 'demo match must exist');

  // 3. Snapshot + balls contract
  const snap = await req('GET', '/api/matches/demo');
  assert.equal(snap.status, 200);
  assert.equal(typeof snap.json?.lastSeq, 'number');

  const balls = await req('GET', `/api/matches/demo/balls?since=${Math.max(0, snap.json.lastSeq - 3)}`);
  assert.equal(balls.status, 200);
  assert.ok(Array.isArray(balls.json?.balls));
  assert.equal(typeof balls.json?.hasMore, 'boolean', 'balls response must include hasMore');
  assert.ok(balls.json.nextSince === null || typeof balls.json.nextSince === 'number');
  for (let i = 0; i < balls.json.balls.length; i++) {
    const b = balls.json.balls[i];
    assert.equal(b.type, 'ball');
    assert.equal(typeof b.ball, 'number');
    assert.equal(b.ballInOver, b.ball);
    assert.equal(typeof b.deliveryInOver, 'number');
    assert.ok(typeof b.commentary === 'string' && b.commentary.length > 0);
    if (i > 0) assert.ok(b.seq > balls.json.balls[i - 1].seq, 'balls must be strictly ascending');
  }

  // 4. Auth signup + login + duplicate 409
  const signup = await req('POST', '/api/auth/signup', {
    email: fanEmail,
    password: fanPassword,
    name: 'Contract Fan',
    role: 'admin', // privilege escalation attempt must be ignored!
  });
  assert.equal(signup.status, 201);
  assert.equal(typeof signup.json?.token, 'string');
  assert.equal(signup.json?.user?.role, 'fan', 'public signup must always create fan');

  const dup = await req('POST', '/api/auth/signup', {
    email: fanEmail,
    password: fanPassword,
    name: 'Dup Fan',
  });
  assert.equal(dup.status, 409, 'duplicate email must return 409');

  const login = await req('POST', '/api/auth/login', {
    email: fanEmail,
    password: fanPassword,
  });
  assert.equal(login.status, 200);
  const token = login.json.token;

  // 5. Protected endpoints reject missing auth (401)
  const unauthPred = await req('POST', '/api/matches/demo/predictions', {
    innings: 1,
    over: 2,
    bucket: '6-10',
  });
  assert.equal(unauthPred.status, 401);

  const unauthChat = await req('POST', '/api/matches/demo/chat', { text: 'Hello' });
  assert.equal(unauthChat.status, 401);

  // 6. Fan calling simulate must return 403
  const fanSim = await req('POST', '/api/matches/demo/simulate', { action: 'step' }, token);
  assert.equal(fanSim.status, 403);

  // 7. Prediction submit & duplicate check if window open
  if (snap.json.nextPredictableOver) {
    const win = snap.json.nextPredictableOver;
    const pred1 = await req(
      'POST',
      '/api/matches/demo/predictions',
      { innings: win.innings, over: win.over, bucket: '6-10' },
      token,
    );
    assert.ok(pred1.status === 201 || pred1.status === 409, `unexpected prediction status ${pred1.status}`);
    if (pred1.status === 201) {
      const predDup = await req(
        'POST',
        '/api/matches/demo/predictions',
        { innings: win.innings, over: win.over, bucket: '0-5' },
        token,
      );
      assert.equal(predDup.status, 409, 'duplicate prediction must return 409');
    }
  }

  // 8. Leaderboard
  const lb = await req('GET', '/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.json?.leaderboard));

  // 9. Chat approved + 422 abusive
  const okChat = await req('POST', '/api/matches/demo/chat', { text: 'What a match!' }, token);
  assert.equal(okChat.status, 201);
  const badChat = await req('POST', '/api/matches/demo/chat', { text: 'I will kill you' }, token);
  assert.equal(badChat.status, 422);

  // 10. Grounded Ask
  const ask = await req('POST', '/api/matches/demo/ask', { question: 'Who is the top scorer?' });
  assert.equal(ask.status, 200);
  assert.equal(typeof ask.json?.answer, 'string');
  assert.ok(ask.json.answer.length > 0);

  console.info('All contract checks PASSED.');
}

main().catch((err) => {
  console.error('CONTRACT CHECK FAILED:', err);
  process.exit(1);
});
