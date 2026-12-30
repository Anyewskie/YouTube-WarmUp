import { DEFAULT_PREFERENCES, LIMITS } from './defaults.ts';
import type { ResearchPreferences } from './types.ts';

export function clamp(value: unknown, { min, max }: { min: number; max: number }, fallback: number): number {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

export function cleanText(value: unknown, max: number = LIMITS.text): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Trims, drops blanks and case-insensitive duplicates, and caps the length. */
export function cleanList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  return values
    .map((value) => cleanText(value))
    .filter((value) => value && !seen.has(value.toLowerCase()) && !!seen.add(value.toLowerCase()))
    .slice(0, LIMITS.list);
}

/** Only http(s) links are stored, so a saved link can never run script when opened. */
export function cleanUrl(value: unknown): string {
  const text = cleanText(value, 2000);
  if (!text) return '';
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

export function cleanPreferences(input: ResearchPreferences): ResearchPreferences {
  return {
    niche: cleanText(input.niche),
    keywords: cleanList(input.keywords),
    creators: cleanList(input.creators),
    format: input.format === 'shorts' || input.format === 'long' ? input.format : 'mixed',
    durationMin: clamp(input.durationMin, LIMITS.durationMin, DEFAULT_PREFERENCES.durationMin),
    videoTarget: clamp(input.videoTarget, LIMITS.videoTarget, DEFAULT_PREFERENCES.videoTarget),
    reminderMin: clamp(input.reminderMin, LIMITS.reminderMin, 0),
  };
}
