import { flicks } from '../core/pace.ts';

/** Waits that end at once when the signal aborts, so Stop never has to wait for a timer. */

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });
}

/** Resolves when the tab is on screen. Costs nothing while it is in the background. */
export function untilVisible(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    if (!document.hidden) return resolve();
    const done = new AbortController();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      done.abort();
      resolve();
    }, { signal: done.signal });
    signal.addEventListener('abort', () => { done.abort(); reject(signal.reason); }, { signal: done.signal });
  });
}

/**
 * Scrolls the page, or another element, by a distance at an average speed, in one or more flicks.
 * Ends early if the user scrolls or YouTube moves to another page. Resolves with the pixels actually moved.
 */
export function glide(
  distance: number, { speed, variationPct }: { speed: number; variationPct: number }, signal: AbortSignal, box = document.scrollingElement!,
): Promise<number> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const from = box.scrollTop;
    const address = location.href;
    const duration = Math.max(200, (Math.abs(distance) / speed) * 1000);
    const progress = flicks(distance, variationPct);
    const began = performance.now();
    const listeners = new AbortController();
    let frame = 0;
    const finish = () => { cancelAnimationFrame(frame); listeners.abort(); };
    const settle = () => { finish(); resolve(box.scrollTop - from); };
    const step = (now: number) => {
      if (location.href !== address) return settle();
      const t = Math.min(1, Math.max(0, (now - began) / duration));
      box.scrollTo({ top: from + distance * progress(t), behavior: 'instant' });
      if (t < 1) frame = requestAnimationFrame(step);
      else settle();
    };
    addEventListener('wheel', settle, { signal: listeners.signal, passive: true });
    addEventListener('pointerdown', settle, { signal: listeners.signal, passive: true });
    document.addEventListener('visibilitychange', settle, { signal: listeners.signal });
    signal.addEventListener('abort', () => { finish(); reject(signal.reason); }, { signal: listeners.signal });
    frame = requestAnimationFrame(step);
  });
}
