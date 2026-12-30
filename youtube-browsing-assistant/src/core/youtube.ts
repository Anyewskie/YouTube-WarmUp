export const YOUTUBE = 'https://www.youtube.com';

export type Page =
  | { type: 'home' | 'search' | 'other' }
  | { type: 'video' | 'short'; videoId: string };

export function isYouTube(url: string | undefined): boolean {
  return !!url && (url === YOUTUBE || url.startsWith(`${YOUTUBE}/`));
}

export function parsePage(raw: string): Page {
  if (!isYouTube(raw)) return { type: 'other' };
  const url = new URL(raw);
  if (url.pathname === '/') return { type: 'home' };
  if (url.pathname === '/results') return { type: 'search' };
  const id = url.pathname === '/watch' ? url.searchParams.get('v') : /^\/shorts\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  if (!id || !/^[\w-]{11}$/.test(id)) return { type: 'other' };
  return { type: url.pathname === '/watch' ? 'video' : 'short', videoId: id };
}
