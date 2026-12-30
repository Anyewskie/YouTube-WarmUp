import type {
  Campaign,
  Profile,
  QueueSource,
  ResearchPreferences,
  Settings,
  VideoKind,
  VideoRef,
} from './types.ts';

/** What the content script measured for one viewing. Always cumulative, so resending is harmless. */
export interface ViewSnapshot extends VideoRef {
  viewId: string;
  watchedSec: number;
}

export type ProfileDraft = Omit<Profile, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
export type CampaignDraft = Omit<Campaign, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };

/** Every command the service worker accepts, with its payload and its result. */
export interface CommandMap {
  'session/start': { in: { profileId: string; name: string; config: ResearchPreferences }; out: void };
  'session/pause': { in: null; out: void };
  'session/resume': { in: null; out: void };
  'session/stop': { in: null; out: void };
  'session/next': { in: null; out: void };
  'session/previous': { in: null; out: void };
  'session/home': { in: null; out: void };
  'session/open': { in: { videoId: string; kind: VideoKind }; out: void };
  'session/search': { in: { query: string }; out: void };
  /** Makes the sending tab the research tab. */
  'session/attach': { in: null; out: void };

  'queue/add': { in: { profileId: string; videos: (VideoRef & { reasons?: string[] })[]; source: QueueSource }; out: number };
  'queue/addLink': { in: { profileId: string; link: string }; out: string };
  'queue/remove': { in: { profileId: string; videoId: string }; out: void };
  'queue/move': { in: { profileId: string; videoId: string; offset: -1 | 1 }; out: void };
  'queue/clearDone': { in: { profileId: string }; out: void };

  'video/save': { in: { profileId: string; video: VideoRef }; out: void };
  'video/unsave': { in: { profileId: string; videoId: string }; out: void };
  'video/note': { in: { profileId: string; videoId: string; note: string }; out: void };
  'video/markReviewed': { in: null; out: void };

  'profile/select': { in: { id: string }; out: void };
  'profile/save': { in: ProfileDraft; out: string };
  'profile/duplicate': { in: { id: string }; out: string };
  'profile/delete': { in: { id: string }; out: void };

  'campaign/save': { in: CampaignDraft; out: string };
  'campaign/delete': { in: { id: string }; out: void };

  'settings/update': { in: Partial<Settings>; out: void };
  'data/deleteAll': { in: null; out: void };

  'page/hello': { in: null; out: { tabId: number } };
  'view/enter': { in: ViewSnapshot; out: { viewId: string; watchedSec: number } };
  'view/progress': { in: ViewSnapshot; out: void };
  'view/unavailable': { in: { videoId: string; kind: VideoKind; reason: string }; out: void };
  'view/engaged': { in: { action: 'user_liked' | 'user_subscribed'; videoId: string }; out: void };
}

export type CommandType = keyof CommandMap;
export type Command = { [T in CommandType]: { type: T; payload: CommandMap[T]['in'] } }[CommandType];
export type Reply<T> = { ok: true; data: T } | { ok: false; error: string };

/** Commands a YouTube page's content script may send. Everything else is for extension pages only. */
export const CONTENT_COMMANDS: ReadonlySet<CommandType> = new Set<CommandType>([
  'session/start', 'session/pause', 'session/resume', 'session/stop', 'session/next', 'session/previous', 'session/home',
  'session/open', 'session/search', 'session/attach', 'queue/add', 'video/save', 'video/unsave',
  'video/markReviewed', 'page/hello', 'view/enter', 'view/progress', 'view/unavailable', 'view/engaged',
]);

/** Messages the service worker sends to the research tab. */
export type TabMessage = { type: 'tab/flush' } | { type: 'tab/notice'; text: string };

/** Sends a command and unwraps the reply. Throws an Error whose message is safe to show. */
export async function send<T extends CommandType>(
  type: T,
  ...[payload]: CommandMap[T]['in'] extends null ? [] : [CommandMap[T]['in']]
): Promise<CommandMap[T]['out']> {
  const reply = (await chrome.runtime.sendMessage({ type, payload: payload ?? null })) as
    | Reply<CommandMap[T]['out']>
    | undefined;
  if (!reply) throw new Error('ClipPilot did not respond. Reload the page and try again.');
  if (!reply.ok) throw new Error(reply.error);
  return reply.data;
}
