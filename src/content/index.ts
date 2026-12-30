import { type TabMessage, send } from '../core/messages.ts';
import { rankCandidates } from '../core/scoring.ts';
import type { ResearchPreferences, ScoredCandidate } from '../core/types.ts';
import { parsePage } from '../core/youtube.ts';
import { type LocalState, subscribeState } from '../data/state.ts';
import { type EngagementTarget, type PageCard, findControl, readCards, watchEngagement } from './page.ts';
import { Panel } from './panel.ts';
import { ViewTracker } from './tracker.ts';

/**
 * Content script entry. One instance per page: a newer copy (after an extension update)
 * tells the older one to remove every listener, timer and node it created.
 */

const REPLACED = 'clippilot:replaced';
const HIGHLIGHT = 'data-clippilot';

async function main(): Promise<void> {
  document.dispatchEvent(new Event(REPLACED));
  const life = new AbortController();
  const { signal } = life;
  document.addEventListener(REPLACED, () => life.abort(), { signal, once: true });

  const { tabId } = await send('page/hello');
  if (signal.aborted) return;

  let state: LocalState | null = null;
  let page = parsePage(location.href);
  let cards: PageCard[] = [];
  let matches: ScoredCandidate[] = [];
  let scanTimer: number | null = null;
  let trackedSession: string | null = null;

  const tracker = new ViewTracker();
  const panel = new Panel({ spotlight, goToControl }, signal);

  const highlightSheet = new CSSStyleSheet();
  highlightSheet.replaceSync(`
    [${HIGHLIGHT}~='match'] { outline: 2px solid #6d55d9; outline-offset: 4px; border-radius: 8px; }
    [${HIGHLIGHT}~='spot'] { outline: 3px solid #b3a6ff; outline-offset: 4px; border-radius: 8px; }
  `);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, highlightSheet];

  function mark(kind: 'match' | 'spot', elements: Iterable<HTMLElement>): void {
    for (const element of document.querySelectorAll<HTMLElement>(`[${HIGHLIGHT}~='${kind}']`)) element.removeAttribute(HIGHLIGHT);
    for (const element of elements) element.setAttribute(HIGHLIGHT, kind);
  }

  function markMatches(): void {
    const ids = new Set(state?.settings.showPanel && state.settings.highlightMatches ? matches.map((m) => m.videoId) : []);
    mark('match', cards.filter((card) => ids.has(card.candidate.videoId)).map((card) => card.element));
  }

  function spotlight(videoId: string | null): void {
    mark('spot', []);
    markMatches();
    const card = videoId ? cards.find((c) => c.candidate.videoId === videoId) : undefined;
    card?.element.setAttribute(HIGHLIGHT, 'spot');
  }

  function goToControl(target: EngagementTarget): boolean {
    const control = findControl(target, page);
    if (!control) return false;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    control.scrollIntoView({ block: target === 'comments' ? 'start' : 'center', behavior: calm ? 'auto' : 'smooth' });
    control.focus({ preventScroll: true });
    mark('spot', [control]);
    window.setTimeout(() => mark('spot', []), 2500);
    return true;
  }

  function preferences(): ResearchPreferences | null {
    if (!state) return null;
    return state.session?.config ?? state.profiles.find((p) => p.id === state!.selectedProfileId) ?? null;
  }

  function scan(): void {
    scanTimer = null;
    const prefs = preferences();
    // Reading the page costs time, so it only happens when there is something to show for it.
    if (!prefs || !state?.settings.showPanel || document.visibilityState !== 'visible') cards = [];
    else cards = readCards();
    matches = prefs ? rankCandidates(cards.map((card) => card.candidate), prefs) : [];
    markMatches();
    paint();
  }

  /** YouTube loads cards in bursts. Many requests within the delay become one scan. */
  function scanSoon(delay: number): void {
    if (scanTimer !== null) window.clearTimeout(scanTimer);
    scanTimer = window.setTimeout(scan, delay);
  }

  function paint(): void {
    if (state) panel.update({ state, page, tabId, matches });
  }

  function syncTracker(): void {
    const session = state?.session ?? null;
    if ((session?.id ?? null) !== trackedSession) {
      tracker.reset();
      trackedSession = session?.id ?? null;
    }
    if (session?.phase === 'running' && session.tabId === tabId) tracker.start();
    else tracker.stop();
  }

  function navigated(): void {
    page = parsePage(location.href);
    cards = [];
    matches = [];
    mark('match', []);
    mark('spot', []);
    tracker.navigated();
    paint();
    scanSoon(800);
    // Slow connections: look again once the first cards have had time to arrive.
    window.setTimeout(() => !signal.aborted && matches.length === 0 && scanSoon(0), 3000);
  }

  // YouTube fires these on document when its single-page navigation finishes.
  document.addEventListener('yt-navigate-finish', navigated, { signal });
  window.addEventListener('popstate', () => window.setTimeout(navigated, 0), { signal });
  window.addEventListener('scroll', () => scanTimer ?? scanSoon(700), { signal, passive: true });

  document.addEventListener('visibilitychange', () => {
    tracker.flush();
    if (document.visibilityState === 'visible') scanSoon(300);
  }, { signal });
  window.addEventListener('pagehide', () => tracker.flush(), { signal });

  document.addEventListener('click', (event) => {
    if (state?.session?.phase !== 'running' || state.session.tabId !== tabId) return;
    const videoId = state.session.current?.videoId;
    const check = videoId ? watchEngagement(event) : null;
    if (!check || !videoId) return;
    window.setTimeout(() => {
      const action = check();
      if (action) void send('view/engaged', { action, videoId }).catch(() => undefined);
    }, 900);
  }, { signal, capture: true, passive: true });

  const onMessage = (message: TabMessage, _sender: chrome.runtime.MessageSender, respond: (reply: unknown) => void) => {
    if (message.type === 'tab/flush') respond(tracker.snapshot());
    if (message.type === 'tab/notice') panel.notice(message.text);
  };
  chrome.runtime.onMessage.addListener(onMessage);

  const unsubscribe = subscribeState((next) => {
    const before = state;
    state = next;
    syncTracker();
    const relevant = before?.session?.config !== next.session?.config || before?.selectedProfileId !== next.selectedProfileId ||
      before?.profiles !== next.profiles || before?.settings !== next.settings;
    if (relevant) scanSoon(200);
    paint();
  });

  signal.addEventListener('abort', () => {
    tracker.reset();
    if (scanTimer !== null) window.clearTimeout(scanTimer);
    mark('match', []);
    mark('spot', []);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== highlightSheet);
    try {
      unsubscribe();
      chrome.runtime.onMessage.removeListener(onMessage);
    } catch {
      // The extension was reloaded, so Chrome has already dropped these listeners.
    }
  });

  // After an extension reload this copy is cut off. Clean up instead of failing on every action.
  const watchdog = window.setInterval(() => {
    if (!chrome.runtime?.id) life.abort();
  }, 10_000);
  signal.addEventListener('abort', () => window.clearInterval(watchdog));
}

void main().catch(() => undefined);
