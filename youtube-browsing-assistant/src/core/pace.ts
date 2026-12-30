import { type Rng, chance, pick, uniform, vary, whole } from './random.ts';

/** Decides how to scroll next. No browser access, so all of it is unit tested. */

type Mood = 'skim' | 'browse' | 'look';

export interface Move {
  mood: Mood;
  /** Return to something that was scrolled past. */
  back: boolean;
  /** Stay for much longer than usual afterwards. */
  linger: boolean;
  /** Went slightly too far, so correct by this many pixels. 0 for none. */
  correction: number;
  /** Multipliers of the user's settings. */
  distance: number;
  speed: number;
  rest: number;
}

const MOODS: Record<Mood, { steps: [number, number]; distance: number; speed: number; rest: number; backPct: number; lingerPct: number; next: Mood[] }> = {
  skim: { steps: [3, 7], distance: 1.35, speed: 1.5, rest: 0.35, backPct: 6, lingerPct: 4, next: ['browse', 'browse', 'look'] },
  browse: { steps: [3, 8], distance: 1, speed: 1, rest: 1, backPct: 10, lingerPct: 12, next: ['skim', 'look'] },
  look: { steps: [2, 4], distance: 0.5, speed: 0.7, rest: 1.6, backPct: 15, lingerPct: 18, next: ['browse', 'browse', 'skim'] },
};

/**
 * Returns a function that picks the next move. A mood lasts several moves and then changes to another one.
 * At 0% randomness every move is a plain scroll. From 50% up, all behaviour is at its full odds.
 */
export function createPace(rng: Rng = Math.random) {
  let mood: Mood = 'browse';
  let left = whole(...MOODS.browse.steps, rng);
  let wentBack = true; // Never begin by going back.

  return (variationPct: number, canGoBack: boolean): Move => {
    const odds = Math.min(1, variationPct / 50);
    if (odds === 0) return { mood: 'browse', back: false, linger: false, correction: 0, distance: 1, speed: 1, rest: 1 };
    if (left-- <= 0) {
      mood = chance(odds * 100, rng) ? pick(MOODS[mood].next, rng)! : 'browse';
      left = whole(...MOODS[mood].steps, rng) - 1;
    }
    const { distance, speed, rest, backPct, lingerPct } = MOODS[mood];
    const back = canGoBack && !wentBack && chance(backPct * odds, rng);
    wentBack = back;
    // Going back is for a second look, so it is short and followed by a longer rest.
    if (back) return { mood, back, linger: false, correction: 0, distance: uniform(0.3, 0.9, rng), speed: 0.9, rest: uniform(1.2, 2.2, rng) };
    const linger = chance(lingerPct * odds, rng);
    return {
      mood, back, linger, distance, speed,
      correction: chance(8 * odds, rng) ? uniform(30, 120, rng) : 0,
      rest: linger ? uniform(2.5, 4.5, rng) : rest,
    };
  };
}

/**
 * Splits one scroll into flicks of the wheel. Each starts fast and dies away, and they overlap or leave small gaps.
 * Returns progress from 0 to 1 for a time from 0 to 1. It never moves backwards.
 */
export function flicks(distance: number, variationPct: number, rng: Rng = Math.random): (time: number) => number {
  const loose = Math.min(1, variationPct / 100);
  const count = Math.min(8, Math.max(1, Math.round(vary(Math.abs(distance) / 250, variationPct, rng))));
  const parts = Array.from({ length: count }, (_, i) => {
    const from = i ? (i + uniform(-0.25, 0.25, rng) * loose) / count : 0;
    const to = i === count - 1 ? 1 : Math.min(1, from + (1.2 + uniform(-0.45, 0.45, rng) * loose) / count);
    return { from, to, size: vary(1, variationPct, rng) };
  });
  const total = parts.reduce((sum, part) => sum + part.size, 0);
  return (time) => {
    if (time >= 1) return 1;
    return parts.reduce((sum, { from, to, size }) => {
      const t = Math.min(1, Math.max(0, (time - from) / (to - from)));
      return sum + size * (1 - (1 - t ** 1.4) ** 3);
    }, 0) / total;
  };
}

export interface Watch {
  interest: 'none' | 'low' | 'normal' | 'high';
  seconds: number;
}

/** Some videos lose the viewer early, most hold for a while, and a few are watched for as long as allowed. */
export function pickWatch(min: number, max: number, rng: Rng = Math.random): Watch {
  const roll = rng();
  const interest = roll < 0.3 ? 'low' : roll < 0.8 ? 'normal' : 'high';
  const [from, to] = { low: [0, 0.2], normal: [0.2, 0.75], high: [0.75, 1] }[interest] as [number, number];
  return { interest, seconds: min + (max - min) * uniform(from, to, rng) };
}

/** Longest pause before moving on from a video. */
export const REACTION_SEC = 1.5;

/** Like pickWatch for a Short, leaving after about 2 seconds with the given chance. The reaction fits inside the limit. */
export function pickShortWatch(max: number, quickSkipPct: number, rng: Rng = Math.random): Watch {
  if (chance(quickSkipPct, rng)) return { interest: 'none', seconds: uniform(1.3, 2.8, rng) };
  return pickWatch(max / 4, max - REACTION_SEC - 0.5, rng);
}
