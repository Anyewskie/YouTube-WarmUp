import type { ViewSnapshot } from '../core/messages.ts';
import { nextInQueue, previousInQueue, setStatus } from '../core/queue.ts';
import { cleanPreferences, cleanText } from '../core/sanitize.ts';
import {
  type SessionEvent,
  elapsedMs,
  isReminderDue,
  isTimeUp,
  timeLimitMs,
  toRecord,
  transition,
} from '../core/sessionMachine.ts';
import type { ActiveSession, ActivityType, PauseReason, ResearchPreferences, VideoKind } from '../core/types.ts';
import { YOUTUBE_HOME, isYouTubeUrl, videoUrl } from '../core/youtube.ts';
import * as db from '../data/db.ts';
import { type LocalState, readState, writeState } from '../data/state.ts';
import {
  findYouTubeTab,
  flushTab,
  focusTab,
  getTab,
  logActivity,
  notify,
  refreshBadge,
  tellTab,
  touchHistory,
} from './runtime.ts';

/** Everything that changes the live session. Callers must hold the `exclusive` lock. */

export const ALARM_BEAT = 'session-beat';
export const ALARM_END = 'session-end';

const PAUSE_TEXT: Record<PauseReason, string> = {
  user: 'Paused by you',
  tab_closed: 'Research tab was closed',
  left_youtube: 'Research tab left YouTube',
  browser_restart: 'Chrome was closed',
};

async function commit(event: SessionEvent): Promise<ActiveSession | null> {
  const { session } = await readState();
  const next = transition(session, event);
  if (next === session) return session;
  await writeState({ session: next });
  if (next?.phase !== session?.phase || next?.runningSince !== session?.runningSince) {
    await syncAlarms(next);
    await refreshBadge(next);
  }
  return next;
}

export async function syncAlarms(session: ActiveSession | null): Promise<void> {
  if (session?.phase !== 'running') {
    await Promise.all([chrome.alarms.clear(ALARM_BEAT), chrome.alarms.clear(ALARM_END)]);
    return;
  }
  const now = Date.now();
  const remaining = timeLimitMs(session) - elapsedMs(session, now);
  await chrome.alarms.create(ALARM_BEAT, { periodInMinutes: 1 });
  await chrome.alarms.create(ALARM_END, { when: now + Math.max(remaining, 1000) });
}

async function requireSession(): Promise<ActiveSession> {
  const { session } = await readState();
  if (!session) throw new Error('No session is running. Start one first.');
  return session;
}

function log(session: ActiveSession, type: ActivityType, extra: { detail?: string; videoId?: string; title?: string; kind?: VideoKind } = {}, at?: number) {
  return logActivity({ type, profileId: session.profileId, sessionId: session.id, ...extra }, at);
}

/* ---------- Lifecycle ---------- */

export async function start(
  input: { profileId: string; name: string; config: ResearchPreferences },
): Promise<void> {
  const state = await readState();
  if (state.session) throw new Error('A session is already in progress. Stop it before starting another.');
  const profile = state.profiles.find((p) => p.id === input.profileId);
  if (!profile) throw new Error('Choose a research profile first.');

  const tab = (await findYouTubeTab()) ?? (await chrome.tabs.create({ url: YOUTUBE_HOME, active: true }));
  const session = await commit({
    type: 'START',
    at: Date.now(),
    id: crypto.randomUUID(),
    profileId: profile.id,
    name: cleanText(input.name) || `${profile.name} research`,
    config: cleanPreferences(input.config),
    tabId: tab.id ?? null,
  });
  await writeState({ selectedProfileId: profile.id });
  await log(session!, 'session_started', { detail: session!.name });
  await focusTab(tab);
}

export async function pause(): Promise<void> {
  const session = await requireSession();
  if (session.phase === 'paused') return;
  await flushView(session);
  await commit({ type: 'PAUSE', at: Date.now(), reason: 'user' });
  await log(session, 'session_paused', { detail: PAUSE_TEXT.user });
}

/** Resume always works: if the research tab is gone, it reconnects to one first. */
export async function resume(senderTab?: chrome.tabs.Tab): Promise<void> {
  let session = await requireSession();
  if (session.phase === 'running') return;
  if (session.tabStatus === 'disconnected') {
    await connect(senderTab ?? (await openResearchTab(session)));
    session = await requireSession();
  }
  if (session.phase === 'paused') {
    await commit({ type: 'RESUME', at: Date.now() });
    await log(session, 'session_resumed');
  }
}

/** Ends the session. The running state is cleared even if archiving part of it fails. */
export async function stop(reason: 'user' | 'time_up' = 'user'): Promise<void> {
  const session = await requireSession();
  try {
    await flushView(session);
  } finally {
    const at = Date.now();
    const latest = (await readState()).session ?? session;
    const record = toRecord(latest, at);
    await commit({ type: 'STOP' });
    await db.put('sessions', record);
    await log(session, record.outcome === 'completed' ? 'session_completed' : 'session_ended', {
      detail: `${session.name}: ${record.reviewedCount} of ${session.config.videoTarget} videos reviewed`,
    }, at);
    if (reason === 'time_up') {
      if (session.tabId !== null) await tellTab(session.tabId, { type: 'tab/notice', text: 'Time is up. Session saved.' });
      if ((await readState()).settings.notifySessionEnd) {
        await notify('session-end', 'Session complete', `${session.name} reached its time limit. ${record.reviewedCount} videos reviewed.`);
      }
    }
  }
}

/** Runs every minute while a session is running. */
export async function beat(): Promise<void> {
  const session = await commit({ type: 'BEAT', at: Date.now() });
  if (!session || session.phase !== 'running') return;
  const now = Date.now();
  if (isTimeUp(session, now)) return stop('time_up');
  await syncAlarms(session);
  if (isReminderDue(session, now)) {
    await commit({ type: 'REMINDED' });
    const minutes = Math.round(elapsedMs(session, now) / 60_000);
    const text = `${minutes} min in, ${session.reviewedIds.length} of ${session.config.videoTarget} videos reviewed.`;
    if (session.tabId !== null) await tellTab(session.tabId, { type: 'tab/notice', text });
    if ((await readState()).settings.notifyReminders) await notify('session-reminder', session.name, text);
  }
}

export async function onEndAlarm(): Promise<void> {
  const { session } = await readState();
  if (session?.phase !== 'running') return;
  if (isTimeUp(session, Date.now())) await stop('time_up');
  else await syncAlarms(session);
}

/** First job after the worker starts. Tells a worker restart apart from a Chrome restart. */
export async function recover(): Promise<void> {
  const { alive } = await chrome.storage.session.get('alive');
  if (!alive) {
    await chrome.storage.session.set({ alive: true });
    const { session } = await readState();
    if (session) {
      await commit({ type: 'BROWSER_RESTARTED' });
      if (session.phase === 'running') {
        await log(session, 'session_paused', { detail: PAUSE_TEXT.browser_restart }, session.lastBeatAt);
      }
    }
  }
  const { session } = await readState();
  await refreshBadge(session);
  if (session?.phase === 'running' && !(await chrome.alarms.get(ALARM_BEAT))) await syncAlarms(session);
}

/* ---------- Research tab ---------- */

async function openResearchTab(session: ActiveSession, url?: string): Promise<chrome.tabs.Tab> {
  const existing = await findYouTubeTab();
  if (!existing) return chrome.tabs.create({ url: url ?? session.lastUrl ?? YOUTUBE_HOME, active: true });
  if (url && existing.id !== undefined) await chrome.tabs.update(existing.id, { url });
  await focusTab(existing);
  return existing;
}

async function connect(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  const before = await requireSession();
  if (before.tabId !== tab.id) await flushView(before);
  const url = tab.url || tab.pendingUrl || YOUTUBE_HOME;
  const after = await commit({ type: 'TAB_CONNECTED', at: Date.now(), tabId: tab.id, url });
  if (before.phase === 'paused' && after?.phase === 'running') await log(after, 'session_resumed', { detail: 'Research tab is back on YouTube' });
}

export async function attach(tab: chrome.tabs.Tab): Promise<void> {
  await connect(tab);
}

export async function onTabUpdated(tabId: number, info: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab): Promise<void> {
  const { session } = await readState();
  if (session?.tabId !== tabId) return;
  const url = info.url ?? tab.url;
  if (isYouTubeUrl(url)) {
    if (session.tabStatus === 'disconnected' || session.lastUrl !== url) await connect({ ...tab, url });
  } else if (info.status === 'complete' && session.tabStatus === 'connected') {
    await loseTab(session, 'left_youtube');
  }
}

export async function onTabRemoved(tabId: number): Promise<void> {
  const { session } = await readState();
  if (session?.tabId === tabId) await loseTab(session, 'tab_closed');
}

async function loseTab(session: ActiveSession, reason: 'tab_closed' | 'left_youtube'): Promise<void> {
  await commit({ type: 'TAB_LOST', at: Date.now(), reason });
  if (session.phase === 'running') await log(session, 'session_paused', { detail: PAUSE_TEXT[reason] });
}

/* ---------- Navigation: only ever in response to a user's click ---------- */

export async function goTo(url: string): Promise<void> {
  const session = await requireSession();
  await flushView(session);
  const tab = await getTab(session.tabId);
  if (tab?.id !== undefined) {
    await chrome.tabs.update(tab.id, { url });
    await focusTab(tab);
  } else {
    await connect(await openResearchTab(session, url));
  }
}

export async function step(direction: 'next' | 'previous'): Promise<void> {
  const state = await readState();
  const session = await requireSession();
  const queue = state.queues[session.profileId] ?? [];
  const pick = direction === 'next' ? nextInQueue : previousInQueue;
  const item = pick(queue, session.current?.videoId ?? null);
  if (!item) {
    throw new Error(direction === 'next' ? 'You are at the end of the queue. Add more videos to continue.' : 'There is no earlier video in the queue.');
  }
  await goTo(videoUrl(item.videoId, item.kind));
}

/* ---------- Viewing ---------- */

async function flushView(session: ActiveSession): Promise<void> {
  const snapshot = await flushTab(session);
  if (snapshot) await progress(snapshot);
}

async function updateQueue(state: LocalState, profileId: string, videoId: string, status: 'opened' | 'reviewed' | 'unavailable') {
  const queue = state.queues[profileId];
  const item = queue?.find((entry) => entry.videoId === videoId);
  if (!queue || !item || item.status === status || (status === 'opened' && item.status === 'reviewed')) return;
  await writeState({ queues: { ...state.queues, [profileId]: setStatus(queue, videoId, status) } });
}

/** A video page opened. Returns the view to continue, so a page refresh does not count twice. */
export async function enterView(snapshot: ViewSnapshot, tabId: number): Promise<{ viewId: string; watchedSec: number }> {
  const state = await readState();
  const { session } = state;
  const fresh = { viewId: snapshot.viewId, watchedSec: 0 };
  if (session?.phase !== 'running' || session.tabId !== tabId) return fresh;

  if (session.current?.videoId === snapshot.videoId && !session.current.unavailable) {
    return { viewId: session.current.viewId, watchedSec: session.current.watchedSec };
  }

  // The page may still hold a view from before a pause we caused. Continue it rather than restart it.
  const earlier = await db.get('views', snapshot.viewId);
  if (earlier?.sessionId === session.id && earlier.videoId === snapshot.videoId) {
    const { videoId, kind, title, channel, durationSec, watchedSec } = earlier;
    const reviewed = session.reviewedIds.includes(videoId);
    await commit({ type: 'VIDEO', video: { videoId, kind, title, channel, durationSec, watchedSec, viewId: earlier.id, reviewed, unavailable: null } });
    return { viewId: earlier.id, watchedSec };
  }

  const now = Date.now();
  const queued = state.queues[session.profileId]?.find((item) => item.videoId === snapshot.videoId);
  const video = {
    videoId: snapshot.videoId,
    kind: snapshot.kind,
    title: cleanText(snapshot.title, 200) || queued?.title || '',
    channel: cleanText(snapshot.channel) || queued?.channel || '',
    durationSec: snapshot.durationSec ?? queued?.durationSec ?? null,
  };
  await commit({
    type: 'VIDEO',
    video: { ...video, viewId: snapshot.viewId, watchedSec: 0, reviewed: session.reviewedIds.includes(video.videoId), unavailable: null },
  });
  await db.put('views', {
    ...video, id: snapshot.viewId, sessionId: session.id, profileId: session.profileId,
    startedAt: now, lastAt: now, watchedSec: 0, reviewed: null,
  });
  await updateQueue(state, session.profileId, video.videoId, 'opened');
  await log(session, 'video_opened', video, now);
  return fresh;
}

/** Applies a cumulative measurement. Watched time can never exceed the time that really passed. */
export async function progress(snapshot: ViewSnapshot): Promise<void> {
  const state = await readState();
  const { session } = state;
  const view = await db.get('views', snapshot.viewId);
  if (!session || session.phase !== 'running' || !view || view.sessionId !== session.id || view.videoId !== snapshot.videoId) return;

  const now = Date.now();
  const ceiling = (now - view.startedAt) / 1000;
  const watchedSec = Math.round(Math.max(view.watchedSec, Math.min(Number(snapshot.watchedSec) || 0, ceiling)) * 10) / 10;
  const durationSec = snapshot.durationSec ?? view.durationSec;
  const updated = {
    ...view,
    title: cleanText(snapshot.title, 200) || view.title,
    channel: cleanText(snapshot.channel) || view.channel,
    durationSec, watchedSec, lastAt: now,
  };
  const needed = durationSec ? Math.min(state.settings.reviewAfterSec, durationSec * 0.8) : state.settings.reviewAfterSec;
  const reviewedNow = !view.reviewed && watchedSec >= needed;
  if (reviewedNow) updated.reviewed = 'watched';
  await db.put('views', updated);

  if (session.current?.viewId === view.id) {
    const { title, channel } = updated;
    await commit({ type: 'VIDEO', video: { ...session.current, title, channel, durationSec, watchedSec } });
  }
  if (reviewedNow) await markReviewed(updated.videoId, updated.kind, updated.title);
  await touchHistory();
}

async function markReviewed(videoId: string, kind: VideoKind, title: string, detail?: string): Promise<void> {
  const before = await requireSession();
  const after = await commit({ type: 'REVIEWED', videoId });
  if (!after || after === before) return;
  await updateQueue(await readState(), after.profileId, videoId, 'reviewed');
  await log(after, 'video_reviewed', { videoId, kind, title, detail });
  if (after.targetReached && !before.targetReached) {
    await log(after, 'target_reached', { detail: `${after.config.videoTarget} videos reviewed` });
    if (after.tabId !== null) await tellTab(after.tabId, { type: 'tab/notice', text: 'Target reached. Keep going or stop when you are ready.' });
  }
}

/** The user says they have seen enough. Recorded as their call, not as measured watching. */
export async function markCurrentReviewed(): Promise<void> {
  const session = await requireSession();
  if (session.phase !== 'running') throw new Error('Resume the session first.');
  if (!session.current || session.current.unavailable) throw new Error('Open a video first.');
  await flushView(session);
  const view = await db.get('views', session.current.viewId);
  if (view && !view.reviewed) await db.put('views', { ...view, reviewed: 'manual' });
  await markReviewed(session.current.videoId, session.current.kind, view?.title ?? session.current.title, 'Marked by you');
}

export async function videoUnavailable(input: { videoId: string; kind: VideoKind; reason: string }, tabId: number): Promise<void> {
  const state = await readState();
  const { session } = state;
  if (session?.phase !== 'running' || session.tabId !== tabId) return;
  if (session.current?.videoId === input.videoId && session.current.unavailable) return;
  const queued = state.queues[session.profileId]?.find((item) => item.videoId === input.videoId);
  const reason = cleanText(input.reason) || 'This video is unavailable';
  const title = queued?.title ?? '';
  await commit({
    type: 'VIDEO',
    video: {
      videoId: input.videoId, kind: input.kind, title, channel: queued?.channel ?? '', durationSec: null,
      viewId: crypto.randomUUID(), watchedSec: 0, reviewed: false, unavailable: reason,
    },
  });
  await updateQueue(state, session.profileId, input.videoId, 'unavailable');
  await log(session, 'video_unavailable', { videoId: input.videoId, kind: input.kind, title, detail: reason });
}

/** The user pressed YouTube's own Like or Subscribe button. ClipPilot only takes note. */
export async function engaged(action: 'user_liked' | 'user_subscribed', videoId: string, tabId: number): Promise<void> {
  const { session } = await readState();
  if (session?.phase !== 'running' || session.tabId !== tabId || session.current?.videoId !== videoId) return;
  const { kind, title, channel } = session.current;
  await log(session, action, { videoId, kind, title, detail: channel });
}

export async function setSaved(videoId: string, saved: boolean, profileId: string): Promise<void> {
  const { session } = await readState();
  if (session?.profileId === profileId) await commit({ type: 'SAVED', videoId, saved });
}
