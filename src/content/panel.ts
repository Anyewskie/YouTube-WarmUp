import { type CommandMap, type CommandType, send } from '../core/messages.ts';
import { nextInQueue, previousInQueue } from '../core/queue.ts';
import { suggestSearches } from '../core/scoring.ts';
import { elapsedMs } from '../core/sessionMachine.ts';
import { clock } from '../core/time.ts';
import type { Profile, ScoredCandidate } from '../core/types.ts';
import type { YouTubePage } from '../core/youtube.ts';
import type { LocalState } from '../data/state.ts';
import { h, icon } from './dom.ts';
import type { EngagementTarget } from './page.ts';
import styles from './panel.css?inline';

export interface PanelView {
  state: LocalState;
  page: YouTubePage;
  tabId: number;
  matches: ScoredCandidate[];
}

export interface PanelActions {
  /** Points the user at a card on the page. Null clears it. */
  spotlight(videoId: string | null): void;
  /** Scrolls to YouTube's own control and focuses it. The user does the pressing. */
  goToControl(target: EngagementTarget): boolean;
}

const VISIBLE_MATCHES = 6;

/** The on-page panel. It lives in a shadow root, so its styles and YouTube's never touch. */
export class Panel {
  private readonly host = document.createElement('clippilot-panel');
  private readonly root = this.host.attachShadow({ mode: 'open' });
  private readonly body = h('div', {});
  private readonly live = h('div', { class: 'notice' });
  private readonly prefersLight = matchMedia('(prefers-color-scheme: light)');
  private expanded = true;
  private view: PanelView | null = null;
  private timeNode: HTMLElement | null = null;
  private clockTimer: number | null = null;
  private noticeTimer: number | null = null;

  constructor(private readonly actions: PanelActions, signal: AbortSignal) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(styles);
    this.root.adoptedStyleSheets = [sheet];
    this.live.setAttribute('role', 'status');
    this.live.hidden = true;
    this.live.style.display = 'none';
    this.root.append(this.body);
    this.host.hidden = true;
    // Keeps Space or K on a panel button from also triggering YouTube's player shortcuts.
    for (const type of ['keydown', 'keyup', 'keypress']) this.root.addEventListener(type, (event) => event.stopPropagation(), { signal });
    document.addEventListener('fullscreenchange', () => this.render(), { signal });
    this.prefersLight.addEventListener('change', () => this.render(), { signal });
    signal.addEventListener('abort', () => {
      this.stopClock();
      this.host.remove();
    });
    document.documentElement.append(this.host);
  }

  update(view: PanelView): void {
    this.view = view;
    this.render();
  }

  notice(text: string, isError = false): void {
    if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
    this.live.textContent = text;
    this.live.className = isError ? 'notice error' : 'notice';
    this.live.style.display = '';
    this.live.hidden = false;
    this.expanded = true;
    this.render();
    this.noticeTimer = window.setTimeout(() => {
      this.live.style.display = 'none';
      this.live.hidden = true;
    }, 6000);
  }

  private run<T extends CommandType>(type: T, ...payload: CommandMap[T]['in'] extends null ? [] : [CommandMap[T]['in']]): void {
    send(type, ...payload).catch((error: unknown) => this.notice(error instanceof Error ? error.message : 'Something went wrong. Try again.', true));
  }

  private setExpanded(expanded: boolean): void {
    this.expanded = expanded;
    this.actions.spotlight(null);
    this.render();
    this.root.querySelector<HTMLElement>('[data-key="toggle"]')?.focus();
  }

  private render(): void {
    const { view } = this;
    if (!view) return;
    const { settings } = view.state;
    this.host.hidden = !settings.showPanel || document.fullscreenElement !== null;
    this.host.dataset.theme = settings.theme === 'system' ? (this.prefersLight.matches ? 'light' : 'dark') : settings.theme;
    if (this.host.hidden) {
      this.stopClock();
      return;
    }
    const focused = (this.root.activeElement as HTMLElement | null)?.dataset.key;
    const scroll = this.body.firstElementChild?.scrollTop ?? 0;
    this.body.replaceChildren(this.expanded ? this.renderPanel(view) : this.renderPill(view));
    if (this.body.firstElementChild) this.body.firstElementChild.scrollTop = scroll;
    if (focused) this.root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus();
    this.syncClock();
  }

  private renderPill({ state }: PanelView): HTMLElement {
    const { session } = state;
    this.timeNode = session ? h('span', {}) : null;
    return h('button', { class: 'pill', key: 'toggle', label: 'Open ClipPilot', onClick: () => this.setExpanded(true) },
      session ? h('span', { class: `dot ${session.phase}` }) : icon('mark'), this.timeNode ?? 'ClipPilot');
  }

  private renderPanel(view: PanelView): HTMLElement {
    const { state, tabId } = view;
    const { session } = state;
    const profile = state.profiles.find((p) => p.id === (session?.profileId ?? state.selectedProfileId)) ?? null;
    const here = session !== null && session.tabId === tabId && session.tabStatus === 'connected';
    this.timeNode = null;
    return h('div', { class: 'panel' },
      h('header', {},
        h('div', { class: 'brand' }, icon('mark', 18), h('span', { class: 'truncate' }, session?.name ?? 'ClipPilot')),
        h('button', { class: 'icon', key: 'toggle', label: 'Collapse ClipPilot', onClick: () => this.setExpanded(false) }, icon('minus'))),
      this.live,
      session ? (here ? this.renderSession(view) : this.renderElsewhere()) : this.renderIdle(profile),
      here ? this.renderCurrent(view) : null,
      profile ? this.renderMatches(view, profile) : null);
  }

  private renderIdle(profile: Profile | null): HTMLElement {
    if (!profile) return h('section', {}, h('p', { class: 'muted' }, 'Create a research profile in the ClipPilot dashboard to see matches here.'));
    const { niche, keywords, creators, format, durationMin, videoTarget, reminderMin } = profile;
    const config = { niche, keywords, creators, format, durationMin, videoTarget, reminderMin };
    return h('section', { class: 'row between' },
      h('div', { class: 'truncate' }, h('div', { class: 'strong truncate' }, profile.name), h('div', { class: 'muted' }, `${durationMin} min, ${videoTarget} videos`)),
      h('button', { class: 'primary', key: 'start', onClick: () => this.run('session/start', { profileId: profile.id, name: '', config }) }, icon('play'), 'Start'));
  }

  private renderElsewhere(): HTMLElement {
    return h('section', {},
      h('p', {}, 'This session is using a different tab.'),
      h('div', { class: 'gap-top' }, h('button', { class: 'secondary', key: 'attach', onClick: () => this.run('session/attach') }, 'Use this tab')));
  }

  private renderSession({ state }: PanelView): HTMLElement {
    const session = state.session!;
    const queue = state.queues[session.profileId] ?? [];
    const currentId = session.current?.videoId ?? null;
    const next = nextInQueue(queue, currentId);
    const previous = previousInQueue(queue, currentId);
    const running = session.phase === 'running';
    this.timeNode = h('span', { class: 'time' });
    return h('section', {},
      h('div', { class: 'row between' },
        this.timeNode,
        h('span', { class: 'row muted' }, h('span', { class: `dot ${session.phase}` }), running ? 'Running' : 'Paused')),
      h('div', { class: 'muted small-top' }, `${session.reviewedIds.length} of ${session.config.videoTarget} reviewed`),
      h('div', { class: 'row gap-top' },
        h('button', { class: 'icon', key: 'home', label: 'YouTube home', title: 'YouTube home', onClick: () => this.run('session/home') }, icon('house')),
        h('button', { class: 'icon', key: 'previous', label: 'Previous video', title: previous?.title ?? 'No earlier video', disabled: !previous, onClick: () => this.run('session/previous') }, icon('previous')),
        h('button', { class: 'primary grow', key: 'next', title: next?.title ?? 'The queue has no more videos', disabled: !next, onClick: () => this.run('session/next') }, 'Next video', icon('next')),
        h('button', { class: 'icon', key: 'pause', label: running ? 'Pause session' : 'Resume session', title: running ? 'Pause session' : 'Resume session', onClick: () => this.run(running ? 'session/pause' : 'session/resume') }, icon(running ? 'pause' : 'play')),
        h('button', { class: 'icon', key: 'stop', label: 'Stop session', title: 'Stop session', onClick: () => this.run('session/stop') }, icon('stop'))));
  }

  private renderCurrent({ state }: PanelView): HTMLElement | null {
    const session = state.session!;
    const video = session.current;
    if (!video) return null;
    if (video.unavailable) {
      return h('section', {}, h('div', { class: 'strong' }, 'This video cannot be played'), h('div', { class: 'muted small-top' }, `${video.unavailable}. Choose Next video to continue.`));
    }
    const saved = session.savedIds.includes(video.videoId);
    const jump = (target: EngagementTarget) => () => {
      if (!this.actions.goToControl(target)) this.notice('YouTube has not loaded that control yet. Scroll down and try again.');
    };
    const { videoId, kind, title, channel, durationSec } = video;
    return h('section', {},
      h('div', { class: 'row between' },
        h('div', { class: 'truncate' },
          h('div', { class: 'strong truncate', title }, title || 'Untitled video'),
          h('div', { class: 'muted' }, video.reviewed ? 'Reviewed' : `Watched ${clock(video.watchedSec)}`)),
        h('button', {
          class: 'icon', key: 'save', pressed: saved, label: saved ? 'Remove from saved' : 'Save video', title: saved ? 'Remove from saved' : 'Save video',
          onClick: () => saved
            ? this.run('video/unsave', { profileId: session.profileId, videoId })
            : this.run('video/save', { profileId: session.profileId, video: { videoId, kind, title, channel, durationSec } }),
        }, icon('bookmark'))),
      h('div', { class: 'row wrap gap-top' },
        !video.reviewed && h('button', { class: 'secondary', key: 'reviewed', disabled: session.phase !== 'running', onClick: () => this.run('video/markReviewed') }, icon('check'), 'Mark reviewed'),
        h('button', { class: 'secondary', key: 'like', title: "Goes to YouTube's Like button", onClick: jump('like') }, 'Go to like'),
        h('button', { class: 'secondary', key: 'comments', title: "Goes to YouTube's comments", onClick: jump('comments') }, 'Comments'),
        h('button', { class: 'secondary', key: 'subscribe', title: "Goes to YouTube's Subscribe button", onClick: jump('subscribe') }, 'Subscribe')));
  }

  private renderMatches({ state, page, matches }: PanelView, profile: Profile): HTMLElement | null {
    const prefs = state.session?.config ?? profile;
    const queued = new Set((state.queues[profile.id] ?? []).map((item) => item.videoId));
    const fresh = matches.filter((match) => !queued.has(match.videoId));
    const add = (videos: ScoredCandidate[]) => this.run('queue/add', { profileId: profile.id, videos, source: 'page' });

    if (fresh.length > 0) {
      return h('section', {},
        h('div', { class: 'row between' },
          h('span', { class: 'strong' }, `${fresh.length} ${fresh.length === 1 ? 'match' : 'matches'} on this page`),
          h('button', { class: 'secondary', key: 'add-all', onClick: () => add(fresh) }, 'Queue all')),
        h('ul', {}, ...fresh.slice(0, VISIBLE_MATCHES).map((match) =>
          h('li', { onEnter: () => this.actions.spotlight(match.videoId), onLeave: () => this.actions.spotlight(null) },
            h('div', {},
              h('div', { class: 'truncate', title: match.title }, match.title),
              h('div', { class: 'muted truncate' }, `${match.kind === 'short' ? 'Short. ' : ''}Matches ${match.reasons.join(', ')}`)),
            h('button', { class: 'icon', key: `add-${match.videoId}`, label: `Add to queue: ${match.title}`, title: 'Add to queue', onClick: () => add([match]) }, icon('plus'))))));
    }
    if (page.type !== 'home' && page.type !== 'search') return null;
    const searches = state.session ? suggestSearches(prefs) : [];
    return h('section', {},
      h('div', { class: 'strong' }, matches.length ? 'All matches are in your queue' : 'No matches on this page yet'),
      h('div', { class: 'muted small-top' }, searches.length ? 'Scroll for more, or search for:' : 'Scroll to load more videos.'),
      searches.length > 0 && h('div', { class: 'row wrap gap-top' }, ...searches.map((query) =>
        h('button', { class: 'secondary', key: `search-${query}`, onClick: () => this.run('session/search', { query }) }, icon('search', 14), query))));
  }

  /* The clock ticks only while a session runs, the panel shows, and the tab is visible. */

  private syncClock(): void {
    this.paintClock();
    const wanted = this.timeNode !== null && this.view?.state.session?.phase === 'running';
    if (!wanted) this.stopClock();
    else this.clockTimer ??= window.setInterval(() => this.paintClock(), 1000);
  }

  private stopClock(): void {
    if (this.clockTimer !== null) window.clearInterval(this.clockTimer);
    this.clockTimer = null;
  }

  private paintClock(): void {
    const session = this.view?.state.session;
    if (session && this.timeNode && document.visibilityState === 'visible') this.timeNode.textContent = clock(elapsedMs(session, Date.now()) / 1000);
  }
}
