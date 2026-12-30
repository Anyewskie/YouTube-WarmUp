import { type Move, REACTION_SEC, createPace, pickShortWatch, pickWatch } from '../core/pace.ts';
import { chance, uniform, vary, varyPause } from '../core/random.ts';
import type { Settings } from '../core/settings.ts';
import type { LogEntry } from '../core/shared.ts';
import { type Page, parsePage } from '../core/youtube.ts';
import { glide, sleep, untilVisible } from './timing.ts';
import { adShowing, goHome, isLiked, nextVideo, player, shortIsAd } from './youtube-dom.ts';

export interface RunnerHost {
  settings(): Settings;
  activity(text: string): void;
  log(kind: LogEntry['kind'], text: string): void;
  /** Show or clear the question. Only the user's answer in the popup presses Like. */
  prompt(videoId: string | null): void;
  pause(reason: string): void;
  /** True while the user has the comments open to read. The video then stays put. */
  reading(): boolean;
  /** True when the page before this video was the homepage or search results. */
  cameFromFeed(): boolean;
}

const STALLS_BEFORE_PAUSE = 5;
/**
 * After an ad, YouTube leaves it on the page for up to a second while the next Short is already open.
 * So an ad counts when it appears after arriving, or when it has been there for longer than any leftover.
 */
const LEFTOVER_AD_SEC = 2.5;
const DOING = { skim: 'Skimming', browse: 'Scrolling', look: 'Looking through' };
const INTEREST = { none: 'not for me', low: 'not that interested', normal: 'interested', high: 'hooked' };

/** Runs until the signal aborts. There is one loop and at most one timer at any moment. */
export async function run(host: RunnerHost, signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    const page = parsePage(location.href);
    if (page.type === 'home' || page.type === 'search') await browse(page, host, signal);
    else if ('videoId' in page) await watch(page, host, signal);
    else {
      host.activity('Open the homepage, a search or a video');
      await sleep(1000, signal);
    }
  }
}

/** True once the address has changed, false if it has not within the given time. */
async function leaves(page: Page, ms: number, signal: AbortSignal): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end;) {
    await sleep(200, signal);
    if (!samePage(page)) return true;
  }
  return false;
}

/**
 * Goes to the next video and reports whether the page really changed.
 * YouTube ignores the Shorts button until the next Short has loaded, so that click is repeated.
 */
export async function skip(page: Page, signal: AbortSignal): Promise<boolean> {
  if (page.type !== 'short') return nextVideo(page) && leaves(page, 8000, signal);
  for (let tries = 0; tries < 6; tries++) {
    nextVideo(page);
    if (await leaves(page, 1500, signal)) return true;
  }
  return false;
}

export const samePage = (page: Page) => {
  const now = parsePage(location.href);
  return now.type === page.type && ('videoId' in now ? now.videoId : '') === ('videoId' in page ? page.videoId : '');
};

/** Carries out one scroll, with the small correction people make after going too far. Resolves with the pixels moved. */
export async function perform(move: Move, height: number, limit: number, settings: Settings, signal: AbortSignal, box?: Element): Promise<number> {
  const { distancePct, variationPct } = settings;
  const size = Math.min(limit, vary((height * distancePct * move.distance) / 100, variationPct));
  const speed = vary(settings.speed * move.speed, variationPct);
  const moved = await glide(move.back ? -size : size, { speed, variationPct }, signal, box);
  // Nothing to correct when the user or the end of the page cut the scroll short.
  if (!move.correction || moved < size - 2 || size < move.correction * 2) return moved;
  await sleep(uniform(200, 600), signal);
  return moved + await glide(-move.correction, { speed: speed / 2, variationPct }, signal, box);
}

async function browse(page: Page, host: RunnerHost, signal: AbortSignal): Promise<void> {
  const place = page.type === 'home' ? 'homepage' : 'search results';
  const next = createPace();
  let stalls = 0;
  while (samePage(page)) {
    if (document.hidden) {
      host.activity('Waiting for you to return to the tab');
      await untilVisible(signal);
    }
    const settings = host.settings();
    // At the end of the page, going back up would hide that there is nothing left to load.
    const move = next(settings.variationPct, stalls === 0 && scrollY > innerHeight);
    host.activity(move.back ? `Going back up ${place}` : `${DOING[move.mood]} ${place}`);
    const moved = Math.round(await perform(move, innerHeight, Infinity, settings, signal));

    if (moved < 0) host.log('scroll', `Went back up ${-moved} px`);
    else if (moved > 0) {
      stalls = 0;
      host.log('scroll', `Scrolled ${moved} px`);
    } else if (++stalls === STALLS_BEFORE_PAUSE) {
      // YouTube has had several rests in which to load more.
      host.pause('Paused at the end of the page');
      return;
    }
    host.activity(move.linger ? `Taking a longer look at ${place}` : `Resting on ${place}`);
    await sleep(varyPause(settings.pauseSec * move.rest, settings.variationPct) * 1000, signal);
  }
}

async function watch(page: Page & { videoId: string }, host: RunnerHost, signal: AbortSignal): Promise<void> {
  const { watchMinSec, watchMaxSec, shortMaxSec, quickSkipPct, likePromptPct } = host.settings();
  const { interest, seconds: target } = page.type === 'short'
    ? pickShortWatch(shortMaxSec, quickSkipPct) : pickWatch(watchMinSec, watchMaxSec);
  const quick = interest === 'none';
  // Shorts loop, so a really good one may be seen twice.
  const plays = page.type === 'short' && interest === 'high' ? 2 : 1;
  const askAt = !quick && chance(likePromptPct) ? target * uniform(0.3, 0.8) : null;
  const noun = page.type === 'short' ? 'Short' : 'video';
  let asked = false;
  let watched = 0;
  let adFor = 0;
  let sawNoAd = false;
  let last = performance.now();

  host.activity(`Watching ${noun}`);
  host.log('watch', `Watching ${noun}, ${INTEREST[interest]}, up to ${Math.round(target)}s`);
  try {
    while (samePage(page)) {
      await sleep(250, signal);
      const now = performance.now();
      const elapsed = (now - last) / 1000;
      last = now;
      if (!samePage(page)) return;

      const video = player(page);
      const ad = adShowing() || (page.type === 'short' && shortIsAd());
      // An ad between Shorts is scrolled past like any other Short. Ads before a video are left to play.
      if (ad) adFor += elapsed;
      else sawNoAd = true;
      if (ad && (sawNoAd || adFor >= LEFTOVER_AD_SEC) && page.type === 'short' && host.settings().autoAdvance && !host.reading()) {
        host.log('watch', 'Ad, scrolling past');
        await sleep(uniform(0, 300), signal);
        if (samePage(page)) await advance(page, host, signal);
        return;
      }
      // Only real playback counts. Pausing the video holds the countdown.
      if (!video || ad || video.paused) {
        if (!video?.ended) {
          host.activity(ad ? 'Waiting for the ad' : video ? 'Video paused' : 'Loading video');
          continue;
        }
      } else watched += elapsed;

      // A video shorter than the picked length is finished when it has played.
      const goal = video.duration > 0 ? Math.min(target, video.duration * plays) : target;
      const autoAdvance = host.settings().autoAdvance && !host.reading();
      host.activity(autoAdvance ? `Watching ${noun}, ${Math.min(Math.floor(watched), Math.floor(goal))} of ${Math.round(goal)}s` : `Watching ${noun}`);

      if (askAt !== null && !asked && watched >= Math.min(askAt, goal * 0.8)) {
        asked = true;
        if (!isLiked(page)) host.prompt(page.videoId);
      }
      if (autoAdvance && (watched >= goal || video.ended)) {
        await sleep(quick ? uniform(50, 300) : uniform(100, REACTION_SEC * 1000), signal);
        // The user may have moved on, opened the comments or changed the setting meanwhile.
        if (!samePage(page)) return;
        if (host.reading() || !host.settings().autoAdvance) continue;
        await advance(page, host, signal);
        return;
      }
    }
  } finally {
    host.prompt(null);
  }
}

async function advance(page: Page, host: RunnerHost, signal: AbortSignal): Promise<void> {
  if (page.type === 'short') {
    host.activity('Going to the next Short');
    if (await skip(page, signal)) host.log('watch', 'Next Short');
    else host.pause('Paused. YouTube has no next Short');
    return;
  }
  host.log('open', 'Back to browsing');
  if (host.cameFromFeed()) history.back();
  else goHome();
  if (!await leaves(page, 8000, signal)) host.pause('Paused. YouTube did not move on');
}
