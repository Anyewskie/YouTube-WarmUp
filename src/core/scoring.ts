import type { Candidate, ResearchPreferences, ScoredCandidate } from './types.ts';

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'you', 'your', 'are', 'video', 'videos']);

export function normalise(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Whole-word phrase match, so "art" does not match "start". */
function hasPhrase(haystack: string, phrase: string): boolean {
  const needle = normalise(phrase);
  return needle.length > 0 && ` ${haystack} `.includes(` ${needle} `);
}

const compact = (text: string) => normalise(text).replaceAll(' ', '');

export function matchesFormat(candidate: Pick<Candidate, 'kind'>, format: ResearchPreferences['format']): boolean {
  return format === 'mixed' || (format === 'shorts') === (candidate.kind === 'short');
}

/**
 * Transparent, local relevance score. Every point maps to a reason the user can read.
 * Creator match 5, keyword phrase 3 each (max 9), niche word 1 each (max 3).
 */
export function scoreCandidate(candidate: Candidate, prefs: ResearchPreferences): ScoredCandidate {
  const title = normalise(candidate.title);
  const channel = compact(candidate.channel);
  const reasons: string[] = [];
  let score = 0;

  const creator = prefs.creators.find((c) => compact(c).length > 1 && channel === compact(c));
  if (creator) {
    score += 5;
    reasons.push(candidate.channel);
  }

  const keywords = prefs.keywords.filter((k) => hasPhrase(title, k));
  score += Math.min(keywords.length * 3, 9);
  reasons.push(...keywords);

  const nicheWords = [...new Set(normalise(prefs.niche).split(' '))].filter(
    (w) => w.length > 2 && !STOP.has(w) && hasPhrase(title, w),
  );
  score += Math.min(nicheWords.length, 3);
  for (const word of nicheWords) {
    if (!keywords.some((k) => hasPhrase(normalise(k), word))) reasons.push(word);
  }

  return { ...candidate, score, reasons: reasons.slice(0, 4) };
}

/** Best matches first. Page order breaks ties, so results stay stable between scans. */
export function rankCandidates(candidates: Candidate[], prefs: ResearchPreferences): ScoredCandidate[] {
  const seen = new Set<string>();
  return candidates
    .filter((c) => matchesFormat(c, prefs.format) && !seen.has(c.videoId) && !!seen.add(c.videoId))
    .map((c) => scoreCandidate(c, prefs))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);
}

/** Search phrases built from what the user configured, most specific first. */
export function suggestSearches(prefs: ResearchPreferences, limit = 6): string[] {
  const phrases = [...prefs.keywords, ...prefs.creators, prefs.niche].map((p) => p.trim()).filter(Boolean);
  return [...new Set(phrases)].slice(0, limit);
}
