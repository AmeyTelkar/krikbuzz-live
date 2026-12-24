import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PushTestSchema, type BallEvent, type MatchSnapshotResponse } from '../../shared/src/index.js';
import { createInitialLiveState, liveMatchReducer } from '../../client/src/lib/liveReducer.js';

describe('Bonus features verification (PWA, Push, Innings-transition reducer)', () => {
  it('manifest.webmanifest defines valid 192/512 PNG icons (including maskable) and Predict/Chat shortcuts', () => {
    const manifestPath = path.resolve('client/public/manifest.webmanifest');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
      shortcuts: Array<{ name: string; url: string }>;
    };

    const has192 = manifest.icons.some(
      (i) => i.sizes === '192x192' && i.type === 'image/png',
    );
    const has512 = manifest.icons.some(
      (i) => i.sizes === '512x512' && i.type === 'image/png' && i.purpose === 'any',
    );
    const hasMaskable = manifest.icons.some(
      (i) => i.sizes === '512x512' && i.type === 'image/png' && i.purpose === 'maskable',
    );
    expect(has192).toBe(true);
    expect(has512).toBe(true);
    expect(hasMaskable).toBe(true);

    const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    for (const icon of manifest.icons.filter((i) => i.type === 'image/png')) {
      const fullPath = path.resolve('client/public', icon.src.replace(/^\//, ''));
      expect(fs.existsSync(fullPath)).toBe(true);
      const bytes = fs.readFileSync(fullPath);
      expect(bytes.subarray(0, 8).equals(pngSig)).toBe(true);
      expect(bytes.length).toBeGreaterThan(1024);
    }

    expect(manifest.shortcuts.some((s) => s.url === '/?open=play')).toBe(true);
    expect(manifest.shortcuts.some((s) => s.url === '/?open=talk')).toBe(true);
  });

  it('sw.js precaches icons, supports manual SKIP_WAITING updates, and never caches /api/ or /ws', () => {
    const sw = fs.readFileSync(path.resolve('client/public/sw.js'), 'utf8');
    expect(sw).toContain('/icons/icon-192.png');
    expect(sw).toContain('/icons/icon-512-maskable.png');
    expect(sw).toContain("SKIP_WAITING");
    const installBlock = sw.match(/addEventListener\('install'[\s\S]*?\n\}\);/)?.[0] ?? '';
    expect(installBlock.length).toBeGreaterThan(0);
    expect(installBlock).not.toContain('skipWaiting');
    expect(sw).toContain("startsWith('/api/')");
    expect(sw).toContain("startsWith('/ws')");
  });

  it('PushTestSchema validates matchId strictly and rejects unknown fields', () => {
    expect(PushTestSchema.parse({})).toEqual({ matchId: 'demo' });
    expect(PushTestSchema.parse({ matchId: 'demo' })).toEqual({ matchId: 'demo' });
    expect(() => PushTestSchema.parse({ matchId: 'demo', extra: true })).toThrow();
    expect(() => PushTestSchema.parse({ matchId: '../evil' })).toThrow();
  });

  it('liveMatchReducer clears stale crease players immediately when innings flips 1 -> 2 in same cycle', () => {
    const baseSnap = {
      id: 'demo',
      title: 'SOL vs PUN',
      shortTitle: 'SOL vs PUN',
      venue: 'Pune',
      format: 'T20',
      status: 'live',
      isDemo: true,
      isSandbox: false,
      cycleId: 7,
      lastSeq: 120,
      innings: 1,
      over: 20,
      phase: 'innings1',
      freeHit: false,
      target: null,
      runsNeeded: null,
      ballsRemaining: 0,
      requiredRunRate: null,
      chaseLine: 'First innings',
      homeTeam: { name: 'Solapur Strikers', shortName: 'SOL', color: '#111' },
      awayTeam: { name: 'Pune Falcons', shortName: 'PUN', color: '#222' },
      battingTeam: { name: 'Solapur Strikers', shortName: 'SOL', color: '#111' },
      bowlingTeam: { name: 'Pune Falcons', shortName: 'PUN', color: '#222' },
      score: { runs: 170, wickets: 6, overs: '20.0', legalBalls: 120, runRate: 8.5 },
      striker: { name: 'Inn1 Batter A', runs: 50, balls: 30, fours: 5, sixes: 2, strikeRate: 166.7, out: false, dismissal: null },
      nonStriker: { name: 'Inn1 Batter B', runs: 20, balls: 15, fours: 2, sixes: 0, strikeRate: 133.3, out: false, dismissal: null },
      currentBowler: { name: 'Inn1 Bowler', legalBalls: 24, overs: '4.0', maidens: 0, runs: 32, wickets: 2, economy: 8 },
      currentOverBalls: [],
      lastBall: null,
      recentBalls: [],
      innings1Summary: null,
      resultSummary: null,
      winnerTeam: null,
      scorecard: { innings1: null, innings2: null },
      nextPredictableOver: { cycleId: 7, innings: 2, over: 1 },
      connections: 1,
    } as unknown as MatchSnapshotResponse;

    let state = liveMatchReducer(createInitialLiveState('demo'), {
      type: 'INIT_SNAPSHOT',
      snapshot: baseSnap,
    });

    const inn2FirstBall: BallEvent = {
      type: 'ball',
      seq: 121,
      matchId: 'demo',
      cycleId: 7,
      innings: 2,
      over: 1,
      ball: 1,
      ballInOver: 1,
      deliveryInOver: 1,
      legal: true,
      batter: 'Inn2 Opener',
      nonStriker: 'Inn2 Partner',
      bowler: 'Inn2 Bowler',
      batRuns: 1,
      extras: { type: 'none', runs: 0 },
      runs: 1,
      wicket: null,
      commentary: 'Single taken.',
      commentarySource: 'template',
      ts: new Date().toISOString(),
      score: { runs: 1, wickets: 0, overs: '0.1', legalBalls: 1, runRate: 6 },
    };

    state = liveMatchReducer(state, { type: 'APPLY_BALL', ball: inn2FirstBall, isCatchUp: false });
    expect(state.snapshot?.innings).toBe(2);
    expect(state.snapshot?.striker).toBeNull();
    expect(state.snapshot?.nonStriker).toBeNull();
    expect(state.snapshot?.currentBowler).toBeNull();
    expect(state.snapshot?.phase).toBe('innings2');
  });
});
