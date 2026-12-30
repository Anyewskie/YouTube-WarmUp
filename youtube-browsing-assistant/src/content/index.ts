import type { Session } from '../core/session.ts';
import { isExpired, timeLeft } from '../core/session.ts';
import { DEFAULTS, type Settings, sanitize } from '../core/settings.ts';
import {
  type LogEntry, PORT, type PageCommand, type PageReply, type Status, appendLog, readLive, readSettings, tell,
} from '../core/shared.ts';
import { type Page, parsePage } from '../core/youtube.ts';
import { readComments } from './comments.ts';
import { type RunnerHost, run, skip } from './runner.ts';
import { sleep } from './timing.ts';
import { goHome, goShorts, isLiked, openVideo, player, pressLike, videoTitle, visibleVideos } from './youtube-dom.ts';

/** One instance per page. A newer copy tells an older one to remove everything it added. */
const REPLACED = 'yba:replaced';

async function main(): Promise<void> {
  document.dispatchEvent(new Event(REPLACED));
  const life = new AbortController();
  document.addEventListener(REPLACED, () => life.abort(), { once: true, signal: life.signal });

  const tabId = await tell({ type: 'hello' });
  let settings: Settings = DEFAULTS;
  let session: Session | null = null;
  let pageLog: LogEntry[] = [];
  let work: AbortController | null = null;
  let skipping: AbortController | null = null;
  let reading: AbortController | null = null;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let activity: string | null = null;
  let prompt: string | null = null;
  let page: Page = parsePage(location.href);
  let fromFeed = false;
  const ports = new Set<chrome.runtime.Port>();

  /** After an extension reload this copy is cut off from Chrome and must shut down. */
  const connected = () => {
    if (chrome.runtime?.id) return true;
    life.abort();
    return false;
  };

  function status(): Status {
    const now = parsePage(location.href);
    const video = 'videoId' in now ? player(now) : null;
    return {
      page: now.type,
      activity,
      reading: reading !== null,
      prompt,
      video: 'videoId' in now
        ? { videoId: now.videoId, title: videoTitle(now), playing: !!video && !video.paused, liked: isLiked(now) }
        : null,
    };
  }

  /** Reading the page for a status is skipped when no popup is open to show it. */
  function publish(): void {
    if (!ports.size) return;
    const reply: PageReply = { type: 'status', status: status() };
    for (const port of ports) port.postMessage(reply);
  }

  function log(kind: LogEntry['kind'], text: string): void {
    if (!connected()) return;
    pageLog = appendLog(pageLog, kind, text);
    void chrome.storage.session.set({ pageLog }).catch(() => undefined);
  }

  function setPrompt(videoId: string | null): void {
    if (prompt === videoId) return;
    prompt = videoId;
    if (videoId) log('like', 'Asked if you want to like this video');
    if (connected()) void tell({ type: 'badge', on: videoId !== null }).catch(() => undefined);
    publish();
  }

  const host: RunnerHost = {
    settings: () => settings,
    log,
    prompt: setPrompt,
    reading: () => reading !== null,
    cameFromFeed: () => fromFeed,
    pause: (reason) => { halt(); void tell({ type: 'pause', reason }).catch(() => undefined); },
    activity: (text) => {
      if (!connected() || text === activity) return;
      activity = text;
      publish();
    },
  };

  function halt(): void {
    work?.abort();
    work = null;
    skipping?.abort();
    skipping = null;
    reading?.abort();
    reading = null;
    clearTimeout(expiry);
    activity = null;
    setPrompt(null);
    publish();
  }

  /** Makes the page match the stored session. Safe to call any number of times. */
  function sync(next: Session | null): void {
    session = next;
    const active = session?.tabId === tabId && session?.phase === 'running' && !life.signal.aborted;
    if (!active || !session) return halt();
    clearTimeout(expiry);
    expiry = setTimeout(expire, timeLeft(session, Date.now()));
    if (work) return;
    const current = (work = new AbortController());
    run(host, current.signal).catch((error: unknown) => {
      if (current.signal.aborted) return;
      console.error('[Browsing Assistant]', error);
      host.pause('Paused after an unexpected page error');
    });
  }

  function expire(): void {
    const ended = session;
    halt();
    if (!ended || !connected()) return;
    if (isExpired(ended, Date.now())) void tell({ type: 'expired', id: ended.id }).catch(() => undefined);
    else sync(ended);
  }

  /** Started and stopped by the popup's button. Stop, Pause and the user's own scrolling end it too. */
  async function toggleComments(target: Page): Promise<void> {
    if (reading) return stopReading();
    const mine = (reading = new AbortController());
    const options = { signal: mine.signal, passive: true };
    for (const type of ['wheel', 'pointerdown', 'keydown']) addEventListener(type, stopReading, options);
    log('watch', 'Reading comments');
    publish();
    let result = 'Could not read the comments';
    try {
      result = await readComments(target, () => { connected(); return settings; }, mine.signal);
    } catch (error) {
      if (mine.signal.aborted) return;
      console.error('[Browsing Assistant]', error);
    }
    mine.abort();
    reading = null;
    log('watch', result);
    publish();
  }

  function stopReading(): void {
    reading?.abort();
    reading = null;
    log('watch', 'Stopped reading comments');
    publish();
  }

  async function like(videoId: string): Promise<void> {
    const now = parsePage(location.href);
    setPrompt(null);
    if (!('videoId' in now) || now.videoId !== videoId) return log('like', 'Not liked. The video had changed');
    if (isLiked(now)) return log('like', 'Already liked');
    if (!pressLike(now)) return log('like', 'Not liked. No like button found');
    await sleep(900, life.signal);
    // Report what YouTube shows, not what was attempted.
    log('like', isLiked(now) ? 'You liked this video' : 'YouTube did not accept the like. Are you signed in?');
    publish();
  }

  function command(message: PageCommand, port: chrome.runtime.Port): void {
    const now = parsePage(location.href);
    switch (message.type) {
      case 'videos':
        port.postMessage({ type: 'videos', videos: visibleVideos() } satisfies PageReply);
        return;
      case 'back':
        log('open', 'Went back');
        history.back();
        return;
      case 'home':
        log('open', 'Went to the homepage');
        goHome();
        return;
      case 'shorts':
        log('open', 'Went to Shorts');
        goShorts();
        return;
      case 'open':
        log('open', `Opened ${message.video.title}`);
        openVideo(message.video);
        return;
      case 'skip':
        skipping?.abort();
        skipping = new AbortController();
        skip(now, skipping.signal).then((moved) => log('watch', moved ? 'Skipped' : 'Nothing to skip to'), () => undefined);
        return;
      case 'toggle': {
        const video = player(now);
        if (!video) return;
        log('watch', video.paused ? 'Played' : 'Paused the video');
        if (video.paused) void video.play().catch(() => undefined).then(publish);
        else video.pause();
        publish();
        return;
      }
      case 'comments':
        if ('videoId' in now) void toggleComments(now);
        return;
      case 'dismissLike':
        log('like', 'You skipped the like');
        setPrompt(null);
        return;
      case 'like':
        void like(message.videoId).catch(() => undefined);
    }
  }

  function navigated(): void {
    const next = parsePage(location.href);
    // YouTube can report the same navigation twice.
    if (JSON.stringify(next) !== JSON.stringify(page)) {
      fromFeed = page.type === 'home' || page.type === 'search';
      page = next;
    }
    publish();
  }

  const onConnect = (port: chrome.runtime.Port) => {
    if (port.name !== PORT) return;
    ports.add(port);
    // Another tab may have written the log since this page loaded.
    if (!work) void readLive().then((live) => { pageLog = live.pageLog; });
    port.onMessage.addListener((message: PageCommand) => command(message, port));
    port.onDisconnect.addListener(() => ports.delete(port));
    publish();
  };
  const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes.settings) settings = sanitize(changes.settings.newValue);
    if (area !== 'session') return;
    if (changes.session) {
      const next = (changes.session.newValue as Session | null | undefined) ?? null;
      if (next && next.id !== session?.id) pageLog = [];
      sync(next);
    }
  };
  async function refresh(): Promise<void> {
    settings = await readSettings();
    const live = await readLive();
    pageLog = live.pageLog;
    sync(live.session);
  }

  chrome.runtime.onConnect.addListener(onConnect);
  chrome.storage.onChanged.addListener(onChanged);
  const options = { signal: life.signal };
  document.addEventListener('yt-navigate-finish', navigated, options);
  // Playback events do not bubble, but they can be captured. They keep the popup's button correct.
  document.addEventListener('play', publish, { ...options, capture: true });
  document.addEventListener('pause', publish, { ...options, capture: true });
  // Chrome may freeze a page you leave and bring it back later with its timers intact.
  addEventListener('pagehide', halt, options);
  addEventListener('pageshow', (event) => { if (event.persisted && connected()) void refresh(); }, options);
  life.signal.addEventListener('abort', () => {
    halt();
    if (!chrome.runtime?.id) return;
    chrome.runtime.onConnect.removeListener(onConnect);
    chrome.storage.onChanged.removeListener(onChanged);
  });

  await refresh();
}

void main().catch(() => undefined);
