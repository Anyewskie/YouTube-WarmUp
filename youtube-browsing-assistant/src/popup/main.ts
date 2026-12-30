import { pick } from '../core/random.ts';
import { clock, timeLeft } from '../core/session.ts';
import type { Settings } from '../core/settings.ts';
import {
  type Live, type LogEntry, PORT, type PageCommand, type PageReply, type Status, type VideoItem,
  readLive, readSettings, tell,
} from '../core/shared.ts';
import { YOUTUBE, isYouTube } from '../core/youtube.ts';
import { type IconName, fillIcons, setIcon } from './icons.ts';
import { buildSettings } from './settings-form.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);

let live: Live;
let settings: Settings;
let activeTab: chrome.tabs.Tab | undefined;
let port: chrome.runtime.Port | null = null;
let portTab: number | null = null;
let status: Status | null = null;
let videos: VideoItem[] = [];
/** The video whose Like button was pressed here, waiting for confirmation. */
let asking: string | null = null;
let ticker: ReturnType<typeof setInterval> | undefined;

/** The session's tab while there is a session, otherwise the tab the user is on. */
const targetTab = () => live.session?.tabId ?? (isYouTube(activeTab?.url) ? activeTab?.id : undefined) ?? null;

// Connection to the page

function connect(): void {
  const tab = targetTab();
  if (port && portTab === tab) return;
  port?.disconnect();
  port = null;
  status = null;
  portTab = tab;
  if (tab === null) return;
  const mine = (port = chrome.tabs.connect(tab, { name: PORT, frameId: 0 }));
  mine.onMessage.addListener((reply: PageReply) => {
    if (reply.type === 'videos') {
      videos = reply.videos;
      return paintVideos();
    }
    const moved = reply.status.page !== status?.page || reply.status.video?.videoId !== status?.video?.videoId;
    status = reply.status;
    if (moved && !$('panel-videos').hidden) askForVideos();
    paint();
  });
  mine.onDisconnect.addListener(() => {
    void chrome.runtime.lastError; // Expected while the page reloads or is not YouTube.
    if (port !== mine) return;
    port = null;
    status = null;
    paint();
    setTimeout(connect, 700);
  });
}

function command(message: PageCommand): void {
  port?.postMessage(message);
}

function askForVideos(): void {
  if (status) command({ type: 'videos' });
  else { videos = []; paintVideos(); }
}

// Painting

function paint(): void {
  const { session } = live;
  const phase = session?.phase ?? 'idle';
  document.body.dataset.phase = phase;
  $('phase').textContent = { idle: 'Ready', running: 'Running', paused: 'Paused' }[phase];
  $('start').hidden = phase !== 'idle';
  $('pause').hidden = phase !== 'running';
  $('resume').hidden = phase !== 'paused';
  $('stop').hidden = phase === 'idle';

  const video = status?.video ?? null;
  $('activity').textContent = activityLine();
  // Home also works as the way back when the session's tab has left YouTube.
  for (const id of ['home', 'shorts']) button(id).disabled = !status && !session;
  button('back').disabled = !status;
  for (const id of ['toggle', 'skip', 'like', 'comments']) button(id).disabled = !video;
  setIcon($('toggle-icon'), video?.playing ? 'pause' : 'play');
  $('toggle-label').textContent = video?.playing ? 'Pause' : 'Play';
  button('like').disabled = !video || video.liked;
  button('like').dataset.on = String(!!video?.liked);
  $('like-label').textContent = video?.liked ? 'Liked' : 'Like';

  button('comments').setAttribute('aria-pressed', String(!!status?.reading));

  if (asking !== video?.videoId) asking = null;
  const question = asking ?? status?.prompt ?? null;
  $('confirm').hidden = !question || !video;
  $('confirm-video').textContent = video?.title ?? '';
  paintClock();
  clearInterval(ticker);
  if (phase === 'running') ticker = setInterval(paintClock, 250);
}

function activityLine(): string {
  const { session } = live;
  if (status?.reading) return 'Reading comments. Scroll the page yourself to stop';
  if (!session) return isYouTube(activeTab?.url) ? 'Start to scroll this tab' : 'Start to open YouTube in a new tab';
  if (session.phase === 'paused') return live.workerLog.at(-1)?.text ?? 'Paused';
  return status?.activity ?? (status ? 'Starting' : 'Waiting for YouTube. Press Home if the tab left it');
}

function paintClock(): void {
  const { session } = live;
  const total = session?.durationMs ?? settings.durationMin * 60_000;
  const left = session ? timeLeft(session, Date.now()) : total;
  const text = clock(left);
  if ($('clock').textContent !== text) $('clock').textContent = text;
  $('progress').style.transform = `scaleX(${left / total})`;
}

function empty(text: string): HTMLLIElement {
  const item = document.createElement('li');
  item.className = 'empty';
  item.textContent = text;
  return item;
}

function rowContent(row: HTMLElement, icon: IconName, text: string, extra?: string): void {
  const mark = document.createElement('span');
  mark.className = 'text-muted';
  setIcon(mark, icon);
  const label = document.createElement('span');
  label.className = 'min-w-0 flex-1 truncate';
  label.textContent = text;
  label.title = text;
  row.append(mark, label);
  if (!extra) return;
  const time = document.createElement('time');
  time.className = 'text-xs text-muted tabular-nums';
  time.textContent = extra;
  row.append(time);
}

function paintVideos(): void {
  button('random').disabled = !videos.length;
  button('refresh').disabled = !status;
  if (!videos.length) {
    return $('videos').replaceChildren(empty(status ? 'No videos on screen. Scroll a little and refresh.' : 'Open YouTube to see its videos here.'));
  }
  $('videos').replaceChildren(...videos.map((video) => {
    const item = document.createElement('li');
    const open = document.createElement('button');
    open.className = 'row';
    rowContent(open, video.kind === 'short' ? 'smartphone' : 'play', video.title);
    open.addEventListener('click', () => command({ type: 'open', video }));
    item.append(open);
    return item;
  }));
}

const LOG_ICONS: Record<LogEntry['kind'], IconName> = {
  session: 'clock', scroll: 'arrow-down', open: 'external-link', watch: 'eye', like: 'thumbs-up', note: 'info',
};

function paintLog(): void {
  if ($('panel-log').hidden) return;
  const entries = [...live.workerLog, ...live.pageLog].sort((a, b) => b.at - a.at);
  if (!entries.length) return $('log').replaceChildren(empty('Nothing yet. Start a session to see what it does.'));
  $('log').replaceChildren(...entries.map((entry) => {
    const item = document.createElement('li');
    item.className = 'row py-1.5';
    rowContent(item, LOG_ICONS[entry.kind], entry.text, new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    return item;
  }));
}

const TABS = ['videos', 'settings', 'log'] as const;

function showTab(name: (typeof TABS)[number]): void {
  for (const tab of TABS) {
    const selected = tab === name;
    $(`tab-${tab}`).setAttribute('aria-selected', String(selected));
    $(`tab-${tab}`).tabIndex = selected ? 0 : -1;
    $(`panel-${tab}`).hidden = !selected;
  }
  if (name === 'videos') askForVideos();
  if (name === 'log') paintLog();
}

// Actions

function bind(): void {
  const on = (id: string, action: () => void) => $(id).addEventListener('click', action);
  on('start', () => {
    const tabId = isYouTube(activeTab?.url) ? activeTab?.id ?? null : null;
    void tell({ type: 'start', tabId, reload: tabId !== null && !status });
  });
  on('pause', () => void tell({ type: 'pause' }));
  on('resume', () => void tell({ type: 'resume' }));
  on('stop', () => void tell({ type: 'stop' }));
  on('back', () => command({ type: 'back' }));
  for (const [type, path] of [['home', '/'], ['shorts', '/shorts/']] as const) {
    on(type, () => {
      if (status) command({ type });
      else if (live.session) void chrome.tabs.update(live.session.tabId, { url: YOUTUBE + path, active: true });
    });
  }
  on('toggle', () => command({ type: 'toggle' }));
  on('skip', () => command({ type: 'skip' }));
  on('comments', () => command({ type: 'comments' }));
  on('like', () => {
    asking = status?.video?.videoId ?? null;
    paint();
    $('like-yes').focus();
  });
  on('like-yes', () => {
    const videoId = asking ?? status?.prompt;
    asking = null;
    if (videoId) command({ type: 'like', videoId });
    paint();
  });
  on('like-no', () => {
    asking = null;
    if (status?.prompt) command({ type: 'dismissLike' });
    paint();
  });
  on('refresh', askForVideos);
  on('random', () => {
    const video = pick(videos);
    if (video) command({ type: 'open', video });
  });
  TABS.forEach((name, index) => {
    on(`tab-${name}`, () => showTab(name));
    $(`tab-${name}`).addEventListener('keydown', (event) => {
      const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!move) return;
      const next = TABS[(index + move + TABS.length) % TABS.length]!;
      showTab(next);
      $(`tab-${next}`).focus();
    });
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session') return;
    if (changes.session) live.session = (changes.session.newValue as Live['session'] | undefined) ?? null;
    if (changes.workerLog) live.workerLog = (changes.workerLog.newValue as LogEntry[] | undefined) ?? [];
    if (changes.pageLog) live.pageLog = (changes.pageLog.newValue as LogEntry[] | undefined) ?? [];
    if (changes.session) connect();
    if (changes.session || changes.workerLog) paint();
    paintLog();
  });
}

async function main(): Promise<void> {
  fillIcons();
  [live, settings, [activeTab]] = await Promise.all([
    readLive(), readSettings(), chrome.tabs.query({ active: true, currentWindow: true }),
  ]);
  buildSettings($<HTMLFormElement>('panel-settings'), settings, (next) => {
    settings = next;
    void chrome.storage.local.set({ settings });
    paintClock();
  });
  bind();
  connect();
  paint();
  showTab(live.session ? 'log' : 'settings');
}

void main();
