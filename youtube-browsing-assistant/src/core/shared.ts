import type { Session } from './session.ts';
import { type Settings, sanitize } from './settings.ts';
import type { Page } from './youtube.ts';

export interface LogEntry {
  at: number;
  kind: 'session' | 'scroll' | 'open' | 'watch' | 'like' | 'note';
  text: string;
}

export interface VideoItem {
  videoId: string;
  kind: 'video' | 'short';
  title: string;
}

/** What the page tells an open popup. */
export interface Status {
  page: Page['type'];
  /** Present tense line for the live indicator, or null when nothing is running. */
  activity: string | null;
  video: { videoId: string; title: string; playing: boolean; liked: boolean } | null;
  /** The page is scrolling through comments because the user asked. */
  reading: boolean;
  /** The like prompt waiting for an answer. */
  prompt: string | null;
}

/** Popup or page → service worker. */
export type WorkerMessage =
  | { type: 'start'; tabId: number | null; reload: boolean }
  | { type: 'pause'; reason?: string }
  | { type: 'resume' }
  | { type: 'stop' }
  | { type: 'expired'; id: string }
  | { type: 'hello' }
  | { type: 'badge'; on: boolean };

/** Popup → page, over a port that exists only while the popup is open. */
export type PageCommand =
  | { type: 'back' | 'home' | 'shorts' | 'toggle' | 'skip' | 'comments' | 'videos' | 'dismissLike' }
  | { type: 'open'; video: VideoItem }
  | { type: 'like'; videoId: string };

export type PageReply = { type: 'status'; status: Status } | { type: 'videos'; videos: VideoItem[] };

export const PORT = 'popup';
const LOG_LIMIT = 80;

/**
 * Session storage lives in memory and is cleared when Chrome closes.
 * Each key has one writer, so no two scripts can overwrite each other's changes:
 * the service worker writes `session` and `workerLog`, the session's page writes `pageLog`.
 */
export interface Live {
  session: Session | null;
  workerLog: LogEntry[];
  pageLog: LogEntry[];
}

export async function readLive(): Promise<Live> {
  const data = await chrome.storage.session.get(['session', 'workerLog', 'pageLog']) as Partial<Live>;
  return { session: data.session ?? null, workerLog: data.workerLog ?? [], pageLog: data.pageLog ?? [] };
}

export async function readSettings(): Promise<Settings> {
  return sanitize((await chrome.storage.local.get('settings')).settings);
}

export function appendLog(log: LogEntry[], kind: LogEntry['kind'], text: string): LogEntry[] {
  return [...log, { at: Date.now(), kind, text }].slice(-LOG_LIMIT);
}

export const tell = (message: WorkerMessage): Promise<unknown> => chrome.runtime.sendMessage(message);
