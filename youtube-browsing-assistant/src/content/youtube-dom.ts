import type { VideoItem } from '../core/shared.ts';
import { type Page, YOUTUBE, parsePage } from '../core/youtube.ts';

/** The only module that knows YouTube's markup. When YouTube changes its page, fix it here. */

const CARDS = [
  'ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-reel-item-renderer', 'ytd-compact-video-renderer',
  'yt-lockup-view-model', 'ytm-shorts-lockup-view-model-v2', 'ytm-shorts-lockup-view-model',
].join(',');
const ADS = 'ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-video-renderer';
const LINK = 'a[href^="/watch?v="], a[href^="/shorts/"]';
const COMMENTS = 'ytd-comments, ytd-comment-thread-renderer';
const LIKE = 'like-button-view-model button, #segmented-like-button button, #like-button button';

const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const shown = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll<HTMLElement>(selector)].find((element) => element.checkVisibility());
/** The video's own like button. Every comment has one too, and those must never be pressed. */
const likeButton = (page: Page) =>
  [...scope(page).querySelectorAll<HTMLElement>(LIKE)].find((element) => !element.closest(COMMENTS) && element.checkVisibility());

const activeShort = () => document.querySelector<HTMLElement>('ytd-reel-video-renderer[is-active]');
const scope = (page: Page): ParentNode => (page.type === 'short' ? activeShort() ?? document : document);

function readCard(card: HTMLElement): { video: VideoItem; link: HTMLAnchorElement } | null {
  const link = card.querySelector<HTMLAnchorElement>(LINK);
  const page = link && parsePage(link.href);
  if (!link || !page || !('videoId' in page)) return null;
  const heading = card.querySelector<HTMLElement>('#video-title, h3');
  const title = tidy(heading?.textContent) || tidy(heading?.title) || tidy(link.title) || tidy(link.getAttribute('aria-label'));
  return title ? { video: { videoId: page.videoId, kind: page.type, title }, link } : null;
}

/** Videos inside the window right now, top to bottom. Ads are left out. */
export function visibleVideos(limit = 12): VideoItem[] {
  const videos = new Map<string, VideoItem>();
  for (const card of document.querySelectorAll<HTMLElement>(CARDS)) {
    if (videos.size >= limit) break;
    const box = card.getBoundingClientRect();
    if (!box.height || box.bottom < 80 || box.top > innerHeight - 40) continue;
    if (card.closest(ADS) || card.querySelector(ADS)) continue;
    const found = readCard(card);
    if (found) videos.set(found.video.videoId, found.video);
  }
  return [...videos.values()];
}

/** Uses YouTube's own link when it is on the page, which avoids a full reload. */
export function openVideo({ videoId, kind }: VideoItem): void {
  const path = kind === 'short' ? `/shorts/${videoId}` : `/watch?v=${videoId}`;
  const link = shown(document, `a[href^="${path}"]`);
  if (link) link.click();
  else location.assign(YOUTUBE + path);
}

export function goHome(): void {
  const logo = shown(document, 'ytd-topbar-logo-renderer a#logo');
  if (logo) logo.click();
  else location.assign(`${YOUTUBE}/`);
}

/** YouTube picks the first Short itself. */
export const goShorts = () => location.assign(`${YOUTUBE}/shorts/`);

export function player(page: Page): HTMLVideoElement | null {
  return page.type === 'short'
    ? scope(page).querySelector('video') ?? document.querySelector('#shorts-player video')
    : document.querySelector('#movie_player video');
}

export const adShowing = () => document.querySelector('#movie_player.ad-showing, #shorts-player.ad-showing') !== null;

/** True when the Short on screen is an ad. It has an address of its own, like any other Short. Not every layout has both marks. */
export function shortIsAd(): boolean {
  const middle = innerHeight / 2;
  return [...document.querySelectorAll<HTMLElement>('ytd-shorts :is(ytd-ad-slot-renderer, ad-badge-view-model)')].some((mark) => {
    if (!mark.checkVisibility()) return false;
    const { top, bottom } = mark.getBoundingClientRect();
    return mark.localName === 'ad-badge-view-model' ? top > 0 && bottom < innerHeight : top < middle && bottom > middle;
  });
}

export function videoTitle(page: Page): string {
  const selector = page.type === 'short' ? 'yt-shorts-video-title-view-model, h2' : 'ytd-watch-metadata h1';
  return tidy(scope(page).querySelector(selector)?.textContent) || tidy(document.title.replace(/ - YouTube$/, ''));
}

/** Next Short, or YouTube's next video on a watch page. False when YouTube offers none. */
export function nextVideo(page: Page): boolean {
  const button = page.type === 'short'
    ? shown(document, '#navigation-button-down button')
    : shown(document, '#movie_player .ytp-next-button');
  button?.click();
  return !!button;
}

export const isLiked = (page: Page) => likeButton(page)?.getAttribute('aria-pressed') === 'true';

/** Presses YouTube's like button. Call only after the user has confirmed. */
export function pressLike(page: Page): boolean {
  const button = likeButton(page);
  button?.click();
  return !!button;
}

/** Comments on screen or further down, without those YouTube keeps hidden from earlier videos. */
export const comments = () =>
  [...document.querySelectorAll<HTMLElement>('ytd-comment-thread-renderer')].filter((element) => element.checkVisibility());

/** YouTube's marker that more comments follow. The ones inside a comment are for its replies. */
export const moreComments = () =>
  [...document.querySelectorAll<HTMLElement>('ytd-comments ytd-continuation-item-renderer')]
    .find((element) => !element.closest('ytd-comment-thread-renderer') && element.checkVisibility());

/** Where YouTube will load a video's comments once it is scrolled into view. */
export const commentSection = () => shown(document, 'ytd-comments#comments');

export const commentPanelOpen = () => shown(document, 'ytd-comments') !== undefined;

/** Opens the comments panel of a Short. The label is only a fallback, because it depends on the language. */
export function openShortComments(): void {
  shown(document, '#comments-button button, reel-action-bar-view-model button[aria-label*="omment"]')?.click();
}

/** The element that scrolls the given one: a panel on Shorts, the page itself on videos. */
export function scrollerOf(element: HTMLElement): Element {
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (box === document.body) break;
    if (box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
  }
  return document.scrollingElement!;
}
