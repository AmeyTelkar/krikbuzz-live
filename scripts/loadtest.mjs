import WebSocket from 'ws';

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const baseUrl = getArg('--url', process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const clientCount = Number(getArg('--clients', '50'));
const durationSeconds = Number(getArg('--seconds', '90'));
const reconnectCount = Number(getArg('--reconnect', '0'));

const wsBase = baseUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

async function probeClockOffset() {
  const samples = [];
  for (let i = 0; i < 7; i++) {
    const t0 = Date.now();
    const res = await fetch(`${baseUrl}/api/time`);
    const t1 = Date.now();
    if (!res.ok) continue;
    const { serverTime } = await res.json();
    const rtt = t1 - t0;
    const offset = serverTime - (t0 + rtt / 2);
    samples.push({ rtt, offset });
  }
  samples.sort((a, b) => a.rtt - b.rtt);
  const best = samples[0] ?? { rtt: 0, offset: 0 };
  return {
    offsetMs: Math.round(best.offset),
    uncertaintyMs: Math.round(best.rtt / 2),
    samples: samples.length,
  };
}

async function main() {
  console.info(
    `Opening ${clientCount} WebSocket clients on ${wsBase}/ws for ${durationSeconds}s (reconnect cohort: ${reconnectCount})...`,
  );

  const clock = await probeClockOffset();
  const snapRes = await fetch(`${baseUrl}/api/matches/demo`);
  if (!snapRes.ok) throw new Error(`Snapshot fetch failed: ${snapRes.status}`);
  const snap = await snapRes.json();
  const startCursor = snap.lastSeq;

  const states = [];
  const connectOne = (idx, since, isReconnect = false) =>
    new Promise((resolve) => {
      const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${since}`);
      const st = states[idx] ?? {
        id: idx,
        seqs: [],
        seen: new Set(),
        duplicates: 0,
        outOfOrder: 0,
        liveDelaysMs: [],
        catchUpDelaysMs: [],
        disconnected: false,
      };
      states[idx] = st;
      let caughtUp = false;

      ws.on('open', () => resolve(ws));
      ws.on('error', () => resolve(ws));
      ws.on('message', (raw) => {
        const recvMs = Date.now();
        let msg;
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return;
        }
        if (msg.type === 'caught_up') {
          caughtUp = true;
          return;
        }
        if (msg.type !== 'ball') return;
        const seq = Number(msg.seq);
        if (st.seen.has(seq)) {
          st.duplicates += 1;
          return;
        }
        if (st.seqs.length > 0 && seq <= st.seqs[st.seqs.length - 1]) {
          st.outOfOrder += 1;
        }
        st.seen.add(seq);
        st.seqs.push(seq);

        const delay = recvMs + clock.offsetMs - Number(msg.ts);
        if (caughtUp && !isReconnect) {
          st.liveDelaysMs.push(delay);
        } else {
          st.catchUpDelaysMs.push(delay);
        }
      });
    });

  const sockets = await Promise.all(
    Array.from({ length: clientCount }, (_, i) => connectOne(i, startCursor)),
  );

  // Optional reconnect cohort exercise
  if (reconnectCount > 0) {
    setTimeout(async () => {
      const cohort = Array.from({ length: Math.min(reconnectCount, clientCount) }, (_, i) => i);
      const dropCursors = cohort.map((i) => {
        const s = states[i].seqs;
        const cursor = s.length > 0 ? s[s.length - 1] : startCursor;
        states[i].disconnected = true;
        sockets[i].close();
        return cursor;
      });
      await new Promise((r) => setTimeout(r, 7000));
      const reconnected = await Promise.all(
        cohort.map((i, idx) => connectOne(i, dropCursors[idx], true)),
      );
      cohort.forEach((clientIdx, pos) => {
        sockets[clientIdx] = reconnected[pos];
      });
    }, Math.min(15_000, (durationSeconds * 1000) / 3));
  }

  await new Promise((r) => setTimeout(r, durationSeconds * 1000));

  for (const ws of sockets) {
    try {
      ws.close();
    } catch {
      // ignore
    }
  }

  const endRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=${startCursor}`);
  const endData = await endRes.json();
  const persistedBalls = endData.balls ?? [];
  const expectedSeqs = persistedBalls.map((b) => Number(b.seq));

  if (expectedSeqs.length === 0) {
    console.error('LOAD TEST FAILED: zero persisted deliveries observed in window.');
    process.exit(1);
  }

  let maxGapMs = 0;
  for (let i = 1; i < persistedBalls.length; i++) {
    const gap = Number(persistedBalls[i].ts) - Number(persistedBalls[i - 1].ts);
    if (gap > maxGapMs) maxGapMs = gap;
  }

  const allLiveDelays = [];
  let totalMissing = 0;
  let totalDuplicates = 0;
  let totalOutOfOrder = 0;

  for (const st of states) {
    totalDuplicates += st.duplicates;
    totalOutOfOrder += st.outOfOrder;
    for (const seq of expectedSeqs) {
      if (!st.seen.has(seq)) totalMissing += 1;
    }
    allLiveDelays.push(...st.liveDelaysMs);
  }
  allLiveDelays.sort((a, b) => a - b);

  const report = {
    baseUrl,
    measuredAt: new Date().toISOString(),
    clients: clientCount,
    reconnectCohort: reconnectCount,
    durationSeconds,
    clockOffset: clock,
    expectedDeliveries: expectedSeqs.length,
    expectedPairs: expectedSeqs.length * clientCount,
    missingPairs: totalMissing,
    duplicatePairs: totalDuplicates,
    outOfOrderPairs: totalOutOfOrder,
    maxInterDeliveryGapMs: maxGapMs,
    liveLatencyMs: {
      samples: allLiveDelays.length,
      min: allLiveDelays[0] ?? null,
      p50: percentile(allLiveDelays, 50),
      p95: percentile(allLiveDelays, 95),
      p99: percentile(allLiveDelays, 99),
      max: allLiveDelays[allLiveDelays.length - 1] ?? null,
    },
  };

  console.info(JSON.stringify(report, null, 2));

  const failed =
    totalMissing > 0 ||
    totalDuplicates > 0 ||
    totalOutOfOrder > 0 ||
    maxGapMs > 3000 ||
    (report.liveLatencyMs.max !== null && report.liveLatencyMs.max >= 1000);

  if (failed) {
    console.error('LOAD TEST FAILED gate thresholds.');
    process.exit(1);
  }
  console.info('LOAD TEST PASSED all thresholds.');
  process.exit(0);
}

main().catch((err) => {
  console.error('LOAD TEST ERROR:', err);
  process.exit(1);
});
