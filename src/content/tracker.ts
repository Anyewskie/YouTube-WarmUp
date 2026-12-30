import { type ViewSnapshot, send } from '../core/messages.ts';
import type { VideoKind } from '../core/types.ts';
import { parsePage } from '../core/youtube.ts';
import { findPlayer, isAdShowing, readCurrentVideo, readUnavailable } from './page.ts';

const TICK_MS = 1000;
const REPORT_EVERY_TICKS = 5;
/** How long to wait for YouTube to render details before opening the view without them. */
const DETAILS_WAIT_MS = 2500;
const UNAVAILABLE_WAIT_MS = 2000;

interface OpenVideo {
  videoId: string;
  kind: VideoKind;
  since: number;
  /** Set once the service worker has accepted the view. */
  viewId: string | null;
  watchedSec: number;
  settled: boolean;
}

/**
 * Measures real playback in this tab. Time counts only while the video is playing,
 * moving forward, on a visible page, and not an ad. It never controls the player.
 */
export class ViewTracker {
  private timer: number | null = null;
  private open: OpenVideo | null = null;
  private lastSample: { player: HTMLVideoElement; position: number; at: number } | null = null;
  private ticks = 0;
  private unsent = false;

  start(): void {
    if (this.timer !== null) return;
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  /** Stops measuring at once. The open view is kept so Resume continues it. */
  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.lastSample = null;
    if (this.open) this.open.settled = false;
  }

  /** Forgets the open view, for when the session ends. */
  reset(): void {
    this.stop();
    this.open = null;
  }

  /** Call when YouTube navigates, so the switch is recorded without waiting for a tick. */
  navigated(): void {
    if (this.timer !== null) this.tick();
  }

  /** The latest measurement, or null when no view is open. */
  snapshot(): ViewSnapshot | null {
    if (this.timer !== null) this.measure();
    const { open } = this;
    if (!open?.viewId) return null;
    const { ready, title, channel, durationSec } = readCurrentVideo(open.videoId, open.kind);
    this.unsent = false;
    return {
      viewId: open.viewId,
      videoId: open.videoId,
      kind: open.kind,
      title: ready ? title : '',
      channel: ready ? channel : '',
      durationSec: ready ? durationSec : null,
      watchedSec: open.watchedSec,
    };
  }

  /** Sends anything not yet reported, for when the page is being hidden or closed. */
  flush(): void {
    this.measure();
    if (!this.unsent) return;
    const snapshot = this.snapshot();
    if (snapshot) void send('view/progress', snapshot).catch(() => undefined);
  }

  private tick(): void {
    const page = parsePage(location.href);
    const current = page.type === 'watch' || page.type === 'short' ? page : null;

    if (this.open && this.open.videoId !== current?.videoId) {
      this.closeOpen();
    }
    if (!current) return;
    this.open ??= {
      videoId: current.videoId,
      kind: current.type === 'short' ? 'short' : 'video',
      since: Date.now(),
      viewId: null,
      watchedSec: 0,
      settled: false,
    };
    this.measure();
    if (!this.open.settled) {
      this.settle(this.open);
      return;
    }
    if (++this.ticks % REPORT_EVERY_TICKS === 0) this.flush();
  }

  /** The page already shows another video, so only the time is reported, without new text. */
  private closeOpen(): void {
    const { open } = this;
    this.open = null;
    this.lastSample = null;
    if (!open?.viewId || !this.unsent) return;
    this.unsent = false;
    const { viewId, videoId, kind, watchedSec } = open;
    void send('view/progress', { viewId, videoId, kind, watchedSec, title: '', channel: '', durationSec: null }).catch(() => undefined);
  }

  private settle(open: OpenVideo): void {
    const waited = Date.now() - open.since;
    const { ready, ...video } = readCurrentVideo(open.videoId, open.kind);
    const reason = waited >= UNAVAILABLE_WAIT_MS ? readUnavailable() : null;
    if (reason) {
      open.settled = true;
      void send('view/unavailable', { videoId: open.videoId, kind: open.kind, reason }).catch(() => undefined);
      return;
    }
    if (!ready && waited < DETAILS_WAIT_MS) return;
    open.settled = true;
    const viewId = open.viewId ?? crypto.randomUUID();
    void send('view/enter', { ...video, viewId, watchedSec: open.watchedSec })
      .then((view) => {
        // After a page refresh the service worker returns the view that was already open.
        if (view.viewId !== open.viewId) open.watchedSec += view.watchedSec;
        open.viewId = view.viewId;
      })
      .catch(() => {
        open.settled = false;
      });
  }

  private measure(): void {
    const { open } = this;
    if (!open || this.timer === null) return;
    const player = findPlayer(open.kind);
    const playing =
      player && !player.paused && !player.ended && player.readyState >= 3 && document.visibilityState === 'visible' && !isAdShowing();
    if (!playing) {
      this.lastSample = null;
      return;
    }
    const now = performance.now();
    const last = this.lastSample;
    this.lastSample = { player, position: player.currentTime, at: now };
    if (last?.player !== player) return;
    const moved = (player.currentTime - last.position) / (player.playbackRate || 1);
    const seconds = Math.min(moved, (now - last.at) / 1000);
    if (seconds <= 0) return;
    open.watchedSec += seconds;
    this.unsent = true;
  }
}
