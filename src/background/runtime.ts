import type { TabMessage, ViewSnapshot } from '../core/messages.ts';
import type { ActivityEvent, ActiveSession } from '../core/types.ts';
import { isYouTubeUrl } from '../core/youtube.ts';
import * as db from '../data/db.ts';
import { readState } from '../data/state.ts';

/** Shared service-worker helpers: ordering, tabs, notifications and history writes. */

let tail: Promise<unknown> = Promise.resolve();

/** Runs jobs one at a time, so two quick clicks or events can never overwrite each other's state. */
export function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const run = tail.then(job, job);
  tail = run.catch(() => undefined);
  return run;
}

/** Tells open pages that IndexedDB changed, since it has no change events of its own. */
export async function touchHistory(): Promise<void> {
  await chrome.storage.session.set({ historyRev: Date.now() + Math.random() });
}

export async function logActivity(event: Omit<ActivityEvent, 'id' | 'at'>, at = Date.now()): Promise<void> {
  await db.put('activity', { ...event, id: crypto.randomUUID(), at });
  await touchHistory();
}

/** Asks the research tab for its latest playback measurement. Null if the tab cannot answer. */
export async function flushTab(session: ActiveSession): Promise<ViewSnapshot | null> {
  if (session.tabId === null || session.phase !== 'running') return null;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 500));
  return Promise.race([tellTab(session.tabId, { type: 'tab/flush' }) as Promise<ViewSnapshot | null>, timeout]);
}

export async function tellTab(tabId: number, message: TabMessage): Promise<unknown> {
  try {
    return (await chrome.tabs.sendMessage(tabId, message)) ?? null;
  } catch {
    return null; // No content script there: closed, still loading, or not YouTube.
  }
}

export async function getTab(tabId: number | null): Promise<chrome.tabs.Tab | null> {
  if (tabId === null) return null;
  try {
    return await chrome.tabs.get(tabId);
  } catch {
    return null;
  }
}

/** The YouTube tab the user most likely means: the visible one first, then the most recent. */
export async function findYouTubeTab(): Promise<chrome.tabs.Tab | null> {
  const tabs = (await chrome.tabs.query({ url: 'https://www.youtube.com/*' })).filter((t) => isYouTubeUrl(t.url));
  const byRecency = tabs.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
  return byRecency.find((tab) => tab.active) ?? byRecency[0] ?? null;
}

export async function focusTab(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

export async function notify(id: string, title: string, message: string): Promise<void> {
  if (!(await chrome.permissions.contains({ permissions: ['notifications'] }))) return;
  // The namespace only exists once the optional permission is granted.
  chrome.notifications?.create(id, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
    title,
    message,
  });
}

export async function refreshBadge(session?: ActiveSession | null): Promise<void> {
  const current = session === undefined ? (await readState()).session : session;
  await chrome.action.setBadgeText({ text: current ? (current.phase === 'running' ? 'ON' : 'II') : '' });
  if (!current) return;
  await chrome.action.setBadgeBackgroundColor({ color: current.phase === 'running' ? '#6D55D9' : '#4A4A55' });
  await chrome.action.setBadgeTextColor({ color: '#FFFFFF' });
}
