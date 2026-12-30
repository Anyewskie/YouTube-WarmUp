import { createPace } from '../core/pace.ts';
import { varyPause } from '../core/random.ts';
import type { Settings } from '../core/settings.ts';
import type { Page } from '../core/youtube.ts';
import { perform, samePage } from './runner.ts';
import { glide, sleep, untilVisible } from './timing.ts';
import { commentPanelOpen, commentSection, comments, moreComments, openShortComments, scrollerOf } from './youtube-dom.ts';

const HEADER = 80;
/** YouTube shows comments a few at a time, so the end is only the end once no more have appeared for this long. */
const SETTLED_MS = 8000;
/** YouTube was seen taking up to half a minute to load comments on a busy computer. The user can stop the wait. */
const LOAD_MS = 60_000;
const REOPEN_MS = 3000;

/**
 * Scrolls through the open video's comments while the user reads. Starts only from the popup's button.
 * It never likes, replies or posts. Resolves with a line for the activity log.
 */
export async function readComments(page: Page, settings: () => Settings, signal: AbortSignal): Promise<string> {
  if (!await reach(page, settings, signal)) return 'No comments to read here';
  const next = createPace();
  let rest = 1;
  let count = 0;
  let waitingSince = 0;
  while (samePage(page)) {
    const { pauseSec, variationPct } = settings();
    await sleep(varyPause(pauseSec * rest, variationPct) * 1000, signal);
    await untilVisible(signal);
    const loaded = comments();
    const more = moreComments();
    const last = more ?? loaded.at(-1);
    if (!last) break;
    const box = scrollerOf(last);
    // On a video the page goes on below the comments, so the last comment marks the end, not the page.
    const bottom = box === document.scrollingElement ? innerHeight : box.getBoundingClientRect().bottom;
    const remaining = last.getBoundingClientRect().bottom - bottom;
    if (remaining <= 1) {
      if (!waitingSince || loaded.length !== count) waitingSince = Date.now();
      count = loaded.length;
      if (Date.now() - waitingSince > (more ? LOAD_MS : SETTLED_MS)) return 'Reached the end of the comments';
      continue;
    }
    waitingSince = 0;
    const height = Math.min(box.clientHeight, innerHeight);
    // Going back stays within the comments.
    const move = next(variationPct, loaded.length > 0 && loaded[0]!.getBoundingClientRect().top < -height);
    rest = move.rest;
    await perform(move, height, move.back ? height : remaining, settings(), signal, box);
  }
  return 'Stopped reading comments';
}

/** Brings the comments into view and waits for YouTube to load them. */
async function reach(page: Page, settings: () => Settings, signal: AbortSignal): Promise<boolean> {
  let opened = 0;
  for (const end = Date.now() + LOAD_MS; Date.now() < end && samePage(page);) {
    // The button does nothing while the Short is loading. Once the panel is open, pressing it again would close it.
    if (page.type === 'short' && !commentPanelOpen() && Date.now() - opened > REOPEN_MS) {
      openShortComments();
      opened = Date.now();
    }
    if (page.type === 'video') {
      const target = comments()[0] ?? commentSection();
      const distance = target ? target.getBoundingClientRect().top - HEADER : 0;
      // Already past the start: carry on from where the user is.
      if (distance > 1) await glide(distance, settings(), signal);
    }
    if (comments().length) return true;
    await sleep(400, signal);
  }
  return false;
}
