import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Move, REACTION_SEC, createPace, flicks, pickShortWatch, pickWatch } from '../src/core/pace.ts';
import { chance, gaussian, pick, uniform, vary, varyPause, whole } from '../src/core/random.ts';
import { clock, createSession, isExpired, pauseSession, resumeSession, timeLeft } from '../src/core/session.ts';
import { DEFAULTS, sanitize } from '../src/core/settings.ts';
import { isYouTube, parsePage } from '../src/core/youtube.ts';

const draws = <T>(count: number, make: () => T) => Array.from({ length: count }, make);
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

test('gaussian has mean 0 and deviation 1', () => {
  const values = draws(50_000, () => gaussian());
  assert.ok(Math.abs(mean(values)) < 0.03);
  assert.ok(Math.abs(mean(values.map((v) => v * v)) - 1) < 0.05);
  assert.ok(Number.isFinite(gaussian(() => 0)));
});

test('vary keeps the average, stays in bounds, and is exact at 0', () => {
  assert.equal(vary(100, 0), 100);
  const values = draws(50_000, () => vary(100, 100));
  assert.ok(Math.abs(mean(values) - 100) < 1.5);
  assert.ok(values.every((v) => v >= 10 - 1e-9 && v <= 190 + 1e-9));
  assert.ok(new Set(values).size > 49_000, 'no pile-up at the limits');
});

test('pauses keep the average but lean short, with a few long ones', () => {
  assert.equal(varyPause(3, 0), 3);
  const values = draws(50_000, () => varyPause(3, 100)).sort((a, b) => a - b);
  assert.ok(Math.abs(mean(values) - 3) < 0.3);
  assert.ok(values[25_000]! < mean(values) * 0.9);
  assert.ok(values.at(-1)! > 9 && values.at(-1)! < 12);
});

test('at 0% randomness every scroll is the same', () => {
  const next = createPace();
  const moves = draws(200, () => JSON.stringify(next(0, true)));
  assert.equal(new Set(moves).size, 1);
  assert.equal(flicks(600, 0)(0.3), flicks(600, 0)(0.3));
});

test('decisions change over time', () => {
  const next = createPace();
  const moves: Move[] = draws(20_000, () => next(50, true));
  const share = (test: (move: Move) => boolean) => moves.filter(test).length / moves.length;
  for (const mood of ['skim', 'browse', 'look']) assert.ok(share((m) => m.mood === mood) > 0.1, mood);
  assert.ok(share((m) => m.back) > 0.04 && share((m) => m.back) < 0.15);
  assert.ok(share((m) => m.linger) > 0.05 && share((m) => m.linger) < 0.2);
  assert.ok(share((m) => m.correction > 0) > 0.04);
  assert.ok(!moves[0]!.back && moves.every((m, i) => !m.back || !moves[i - 1]!.back), 'never back twice in a row');
  let run = 0;
  const longest = Math.max(...moves.map((m, i) => (run = m.mood === moves[i - 1]?.mood ? run + 1 : 1)));
  assert.ok(longest <= 8, `a mood lasted ${longest} moves`);
  assert.ok(draws(5000, () => next(100, false)).every((m) => !m.back), 'respects the top of the page');
});

test('flicks run from 0 to 1 without moving backwards', () => {
  for (const variation of [0, 50, 100]) for (const distance of [40, 600, -900, 5000]) for (let n = 0; n < 200; n++) {
    const progress = flicks(distance, variation);
    const points = draws(101, () => 0).map((_, i) => progress(i / 100));
    assert.ok(points[0] === 0 && points[100] === 1);
    assert.ok(points.every((p, i) => !i || p >= points[i - 1]! - 1e-9));
  }
});

test('watch lengths differ in interest and stay within the settings', () => {
  const picks = draws(20_000, () => pickWatch(20, 60));
  assert.ok(picks.every(({ seconds }) => seconds >= 20 && seconds <= 60));
  const share = (interest: string) => picks.filter((p) => p.interest === interest).length / picks.length;
  assert.ok(Math.abs(share('low') - 0.3) < 0.02 && Math.abs(share('high') - 0.2) < 0.02);
  const quick = draws(20_000, () => pickShortWatch(20, 35)).filter((p) => p.interest === 'none');
  assert.ok(Math.abs(quick.length / 20_000 - 0.35) < 0.02);
  assert.ok(quick.every(({ seconds }) => seconds >= 1.3 && seconds < 2.8));
  for (const max of [5, 20]) {
    const shorts = draws(20_000, () => pickShortWatch(max, 0).seconds);
    assert.ok(shorts.every((s) => s >= max / 4 && s + REACTION_SEC < max), `no Short passes ${max} s`);
  }
  assert.equal(sanitize({ shortMaxSec: 60 }).shortMaxSec, 20);
  assert.deepEqual(new Set(draws(100, () => pickWatch(5, 5).seconds)), new Set([5]));
});

test('uniform, chance and pick follow their odds', () => {
  assert.ok(draws(10_000, () => uniform(20, 60)).every((v) => v >= 20 && v < 60));
  assert.deepEqual([...new Set(draws(5000, () => whole(5, 8)))].sort(), [5, 6, 7, 8]);
  const hits = draws(50_000, () => chance(20)).filter(Boolean).length / 50_000;
  assert.ok(Math.abs(hits - 0.2) < 0.01);
  assert.ok(draws(1000, () => chance(0)).every((v) => !v));
  assert.ok(draws(1000, () => chance(100)).every(Boolean));
  assert.equal(pick([]), undefined);
  assert.equal(new Set(draws(500, () => pick([1, 2, 3]))).size, 3);
});

test('settings from storage are repaired', () => {
  assert.deepEqual(sanitize(undefined), DEFAULTS);
  assert.deepEqual(sanitize({ speed: 'fast', durationMin: NaN, autoAdvance: 1 }), DEFAULTS);
  const fixed = sanitize({ durationMin: 9999, pauseSec: -4, watchMinSec: 90, watchMaxSec: 30, extra: 1 });
  assert.equal(fixed.durationMin, 120);
  assert.equal(fixed.pauseSec, 1);
  assert.equal(fixed.watchMaxSec, 90);
  assert.ok(!('extra' in fixed));
});

test('time spent paused does not count', () => {
  const session = createSession('a', 1, 10, 0);
  const paused = pauseSession(session, 60_000);
  assert.equal(timeLeft(paused, 5_000_000), 540_000);
  assert.ok(!isExpired(paused, 5_000_000));
  const resumed = resumeSession(paused, 5_000_000);
  assert.equal(resumed.endsAt, 5_540_000);
  assert.ok(!isExpired(resumed, 5_539_999));
  assert.ok(isExpired(resumed, 5_540_000));
  assert.equal(pauseSession(paused, 9_000_000), paused);
  assert.equal(resumeSession(session, 9_000_000), session);
});

test('clock text', () => {
  assert.deepEqual([0, 1, 65_000, 3_725_000].map(clock), ['0:00', '0:01', '1:05', '1:02:05']);
});

test('page addresses', () => {
  const at = (path: string) => parsePage(`https://www.youtube.com${path}`);
  assert.equal(at('/').type, 'home');
  assert.equal(at('/?bp=x').type, 'home');
  assert.equal(at('/results?search_query=cats').type, 'search');
  assert.deepEqual(at('/watch?v=dQw4w9WgXcQ&t=4'), { type: 'video', videoId: 'dQw4w9WgXcQ' });
  assert.deepEqual(at('/shorts/dQw4w9WgXcQ'), { type: 'short', videoId: 'dQw4w9WgXcQ' });
  assert.equal(at('/watch').type, 'other');
  assert.equal(at('/feed/history').type, 'other');
  assert.ok(!isYouTube('https://www.youtube.com.evil.example/'));
  assert.ok(!isYouTube(undefined));
});
