import type { Candidate, VideoKind, VideoRef } from '../core/types.ts';
import { type YouTubePage, parseDuration, parseVideoLink } from '../core/youtube.ts';

/**
 * The only module that knows YouTube's markup. When YouTube changes its page, fix it here.
 * Everything in this file reads the page. Nothing clicks, submits or edits it.
 */

const CARDS = [
  'ytd-rich-item-renderer',
  'ytd-video-renderer',
  'ytd-compact-video-renderer',
  'ytd-grid-video-renderer',
  'ytd-reel-item-renderer',
  'ytd-playlist-video-renderer',
  'yt-lockup-view-model',
  'ytm-shorts-lockup-view-model-v2',
  'ytm-shorts-lockup-view-model',
].join(',');
const ADS = 'ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-video-renderer, ytd-display-ad-renderer';
const VIDEO_LINK = 'a[href*="/watch?v="], a[href*="/shorts/"]';
const MAX_CARDS = 150;

export interface PageCard {
  candidate: Candidate;
  element: HTMLElement;
}

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

function firstText(root: ParentNode, selectors: string[]): string {
  for (const selector of selectors) {
    for (const element of root.querySelectorAll<HTMLElement>(selector)) {
      const text = clean(element.textContent) || clean(element.title);
      if (text) return text;
    }
  }
  return '';
}

/** Videos on the page right now. YouTube keeps earlier pages hidden in the DOM, so hidden cards are skipped. */
export function readCards(): PageCard[] {
  const cards: PageCard[] = [];
  for (const element of document.querySelectorAll<HTMLElement>(CARDS)) {
    if (cards.length >= MAX_CARDS) break;
    if (element.parentElement?.closest(CARDS) || element.closest(ADS) || element.querySelector(ADS)) continue;
    const link = element.querySelector<HTMLAnchorElement>(VIDEO_LINK);
    const video = link && parseVideoLink(link.href);
    if (!video || !element.checkVisibility()) continue;

    const title =
      firstText(element, ['#video-title', '[class*="LockupMetadataViewModelTitle"]', '[class*="lockup-metadata-view-model__title"]', 'h3']) ||
      clean(link.title) ||
      clean(link.getAttribute('aria-label'));
    if (!title) continue;
    cards.push({
      element,
      candidate: {
        ...video,
        title,
        channel: firstText(element, ['ytd-channel-name a', 'ytd-channel-name #text', 'a[href^="/@"]', '[class*="etadata-row"], [class*="etadataRow"]']),
        durationSec: parseDuration(firstText(element, ['ytd-thumbnail-overlay-time-status-renderer', 'badge-shape', '[class*="badge-shape"]'])),
        meta: firstText(element, ['#metadata-line', '[class*="etadata-row"]:nth-child(2), [class*="etadataRow"]:nth-child(2)', '[class*="outside-metadata-subhead"], [class*="utsideMetadataSubhead"]']),
      },
    });
  }
  return cards;
}

const activeShort = () => document.querySelector<HTMLElement>('ytd-reel-video-renderer[is-active]');

/** The player element for the current page, or null while it loads. */
export function findPlayer(kind: VideoKind): HTMLVideoElement | null {
  if (kind === 'short') {
    return (activeShort() ?? document).querySelector('video') ?? document.querySelector('#shorts-player video, #shorts-container video');
  }
  return document.querySelector('#movie_player video, ytd-player video');
}

/** True while an ad occupies the player. Ad time is not viewing time. */
export function isAdShowing(): boolean {
  return document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting, #shorts-player.ad-showing') !== null;
}

/** Details of the open video. `ready` is false while the page still shows the previous video's text. */
export function readCurrentVideo(videoId: string, kind: VideoKind): VideoRef & { ready: boolean } {
  const player = findPlayer(kind);
  const length = player && Number.isFinite(player.duration) && player.duration > 0 && !isAdShowing() ? Math.round(player.duration) : null;
  let title = '';
  let channel = '';
  let ready = false;
  if (kind === 'video') {
    ready = document.querySelector('ytd-watch-flexy')?.getAttribute('video-id') === videoId;
    if (ready) {
      title = firstText(document, ['ytd-watch-metadata h1', '#title h1']);
      channel = firstText(document, ['ytd-watch-metadata ytd-channel-name a', '#owner ytd-channel-name a', '#owner a[href^="/@"]']);
    }
  } else {
    const short = activeShort() ?? document;
    title = firstText(short, ['h2[class*="itle"]', 'yt-shorts-video-title-view-model', '#shorts-title']);
    channel = firstText(short, ['a[href^="/@"]', 'ytd-channel-name a']);
    ready = title !== '';
  }
  return { videoId, kind, title, channel, durationSec: length, ready: ready && title !== '' };
}

/** YouTube's own explanation when a video cannot play, or null when nothing is wrong. */
export function readUnavailable(): string | null {
  const error = [...document.querySelectorAll<HTMLElement>(
    'yt-playability-error-supported-renderers, yt-player-error-message-renderer, .ytp-error, ytd-background-promo-renderer',
  )].find((element) => element.checkVisibility());
  if (!error) return null;
  return firstText(error, ['#reason', '.ytp-error-content-wrap-reason', '.promo-title']) || clean(error.innerText).slice(0, 100) || 'This video is unavailable';
}

export type EngagementTarget = 'like' | 'comments' | 'subscribe';

const TARGETS: Record<EngagementTarget, string[]> = {
  like: ['like-button-view-model button', '#segmented-like-button button', '#like-button button'],
  comments: ['ytd-comments#comments', '#comments-button button', 'button[aria-label*="omment"]'],
  subscribe: ['#subscribe-button button', 'ytd-subscribe-button-renderer button', 'yt-subscribe-button-view-model button'],
};

/** Finds YouTube's own control, so the panel can point the user to it. */
export function findControl(target: EngagementTarget, page: YouTubePage): HTMLElement | null {
  const root: ParentNode = page.type === 'short' ? (activeShort() ?? document) : document;
  for (const selector of TARGETS[target]) {
    const element = [...root.querySelectorAll<HTMLElement>(selector)].find((el) => el.checkVisibility());
    if (element) return element;
  }
  return null;
}

/** What a real click by the user on YouTube's page turned on, checked after YouTube has updated the button. */
export function watchEngagement(event: MouseEvent): (() => 'user_liked' | 'user_subscribed' | null) | null {
  const target = event.target;
  if (!event.isTrusted || !(target instanceof Element)) return null;
  const like = target.closest('like-button-view-model, #segmented-like-button, #like-button');
  if (like) return () => (like.querySelector('button[aria-pressed="true"]') ? 'user_liked' : null);
  const subscribe = target.closest('ytd-subscribe-button-renderer, yt-subscribe-button-view-model');
  if (!subscribe) return null;
  const isOn = () => subscribe.hasAttribute('subscribed') || subscribe.closest('[subscribed]') !== null;
  const before = isOn();
  return () => (!before && isOn() ? 'user_subscribed' : null);
}
