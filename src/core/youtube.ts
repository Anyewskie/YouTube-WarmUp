import type { FormatPreference, VideoKind } from './types.ts';

export const YOUTUBE_ORIGIN = 'https://www.youtube.com';
export const YOUTUBE_HOME = `${YOUTUBE_ORIGIN}/`;

const ID = /^[\w-]{11}$/;
const HOSTS = new Set(['www.youtube.com', 'youtube.com', 'm.youtube.com']);

export type YouTubePage =
  | { type: 'home' }
  | { type: 'watch'; videoId: string }
  | { type: 'short'; videoId: string }
  | { type: 'search'; query: string }
  | { type: 'other' };

function toUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/** True for the host the extension's content script runs on. */
export function isYouTubeUrl(raw: string | undefined | null): boolean {
  return !!raw && toUrl(raw)?.origin === YOUTUBE_ORIGIN;
}

export function parsePage(raw: string): YouTubePage {
  const url = toUrl(raw);
  if (!url || !HOSTS.has(url.hostname)) return { type: 'other' };
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { type: 'home' };
  if (path === '/watch') {
    const id = url.searchParams.get('v') ?? '';
    return ID.test(id) ? { type: 'watch', videoId: id } : { type: 'other' };
  }
  if (path === '/results') return { type: 'search', query: url.searchParams.get('search_query') ?? '' };
  const short = /^\/shorts\/([\w-]{11})$/.exec(path);
  return short ? { type: 'short', videoId: short[1]! } : { type: 'other' };
}

/** Accepts anything a person might paste: watch, shorts, youtu.be, live and embed links, or a bare ID. */
export function parseVideoLink(raw: string): { videoId: string; kind: VideoKind } | null {
  const text = raw.trim();
  if (ID.test(text)) return { videoId: text, kind: 'video' };
  const url = toUrl(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  if (!url) return null;
  if (url.hostname === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0] ?? '';
    return ID.test(id) ? { videoId: id, kind: 'video' } : null;
  }
  const page = parsePage(url.href);
  if (page.type === 'watch') return { videoId: page.videoId, kind: 'video' };
  if (page.type === 'short') return { videoId: page.videoId, kind: 'short' };
  const alt = HOSTS.has(url.hostname) ? /^\/(?:live|embed)\/([\w-]{11})/.exec(url.pathname) : null;
  return alt ? { videoId: alt[1]!, kind: 'video' } : null;
}

export function videoUrl(videoId: string, kind: VideoKind): string {
  return kind === 'short' ? `${YOUTUBE_ORIGIN}/shorts/${videoId}` : `${YOUTUBE_ORIGIN}/watch?v=${videoId}`;
}

export function searchUrl(query: string, format: FormatPreference): string {
  const terms = format === 'shorts' && !/\bshorts?\b/i.test(query) ? `${query} shorts` : query;
  return `${YOUTUBE_ORIGIN}/results?search_query=${encodeURIComponent(terms.trim())}`;
}

export function thumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

/** "1:02:03" → 3723. Returns null for LIVE, SHORTS and anything else that is not a length. */
export function parseDuration(text: string | null | undefined): number | null {
  const match = /(?:^|\s)((?:\d{1,3}:)?\d{1,2}:\d{2})(?:\s|$)/.exec(text ?? '');
  if (!match) return null;
  return match[1]!.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}
