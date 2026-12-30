/** Randomness used to vary scrolling, pauses, watch length and like prompts. */

export type Rng = () => number;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Evenly spread value in [min, max). */
export function uniform(min: number, max: number, rng: Rng = Math.random): number {
  return min + (max - min) * rng();
}

/** Whole number from min to max, both included, each equally likely. */
export function whole(min: number, max: number, rng: Rng = Math.random): number {
  return Math.floor(uniform(min, max + 1, rng));
}

/** Standard normal value (mean 0, deviation 1) by the Box-Muller transform. */
export function gaussian(rng: Rng = Math.random): number {
  const u = 1 - rng(); // (0, 1], so the logarithm is always finite
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/**
 * Spreads a setting around its chosen value on a bell curve.
 * variationPct 0 returns the value unchanged. At 100, about two thirds of results
 * are within half of it, and no result leaves 0.1x to 1.9x.
 */
export function vary(base: number, variationPct: number, rng: Rng = Math.random): number {
  const spread = clamp(variationPct, 0, 100) / 100;
  // Outliers are drawn again. Cutting them off would pile results up at the limits.
  let z = gaussian(rng);
  while (Math.abs(z) > 1.8) z = gaussian(rng);
  return base * (1 + z * spread * 0.5);
}

/**
 * Like vary, but lopsided the way people's pauses are: mostly a bit shorter than the setting,
 * now and then much longer. The average stays close to the setting.
 */
export function varyPause(base: number, variationPct: number, rng: Rng = Math.random): number {
  const spread = clamp(variationPct, 0, 100) / 100 * 0.8;
  let z = gaussian(rng);
  while (Math.abs(z) > 2) z = gaussian(rng);
  return base * Math.exp(z * spread - spread ** 2 / 2);
}

/** True with the given probability in percent. */
export function chance(percent: number, rng: Rng = Math.random): boolean {
  return rng() * 100 < percent;
}

export function pick<T>(items: readonly T[], rng: Rng = Math.random): T | undefined {
  return items[Math.floor(rng() * items.length)];
}
