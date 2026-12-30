export interface Settings {
  /** Session length in minutes. */
  durationMin: number;
  /** Average scroll step, as a percentage of the window height. */
  distancePct: number;
  /** Average scroll speed in pixels per second. */
  speed: number;
  /** Average rest between scroll steps, in seconds. */
  pauseSec: number;
  /** How far steps, speed and rests may stray from their averages, 0 to 100. */
  variationPct: number;
  /** No Short is watched for longer than this, in seconds. */
  shortMaxSec: number;
  /** Each regular video gets a random watch length between these two, in seconds. */
  watchMinSec: number;
  watchMaxSec: number;
  /** Chance per Short of losing interest after about 2 seconds. */
  quickSkipPct: number;
  /** Move on by itself when the watch length is reached. */
  autoAdvance: boolean;
  /** Chance per video that the extension asks whether to like it. It never likes by itself. */
  likePromptPct: number;
}

export type NumericSetting = Exclude<keyof Settings, 'autoAdvance'>;

export const DEFAULTS: Settings = {
  durationMin: 20,
  distancePct: 70,
  speed: 800,
  pauseSec: 3,
  variationPct: 50,
  watchMinSec: 20,
  watchMaxSec: 60,
  shortMaxSec: 20,
  quickSkipPct: 35,
  autoAdvance: true,
  likePromptPct: 20,
};

export const LIMITS: Record<NumericSetting, { min: number; max: number; step: number }> = {
  durationMin: { min: 1, max: 120, step: 1 },
  distancePct: { min: 10, max: 150, step: 5 },
  speed: { min: 200, max: 3000, step: 100 },
  pauseSec: { min: 1, max: 20, step: 1 },
  variationPct: { min: 0, max: 100, step: 5 },
  watchMinSec: { min: 5, max: 600, step: 5 },
  watchMaxSec: { min: 5, max: 600, step: 5 },
  shortMaxSec: { min: 5, max: 20, step: 1 },
  quickSkipPct: { min: 0, max: 100, step: 5 },
  likePromptPct: { min: 0, max: 100, step: 5 },
};

/** Turns anything found in storage into valid settings. */
export function sanitize(raw: unknown): Settings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const result: Settings = { ...DEFAULTS };
  for (const key of Object.keys(LIMITS) as NumericSetting[]) {
    const value = input[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      result[key] = Math.min(LIMITS[key].max, Math.max(LIMITS[key].min, value));
    }
  }
  if (typeof input.autoAdvance === 'boolean') result.autoAdvance = input.autoAdvance;
  if (result.watchMaxSec < result.watchMinSec) result.watchMaxSec = result.watchMinSec;
  return result;
}
