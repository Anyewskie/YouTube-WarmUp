import { LIMITS } from '../core/defaults.ts';
import type { CampaignDraft, ProfileDraft } from '../core/messages.ts';
import { addToQueue, moveItem } from '../core/queue.ts';
import { clamp, cleanList, cleanPreferences, cleanText, cleanUrl } from '../core/sanitize.ts';
import type { Campaign, Profile, QueueItem, QueueSource, Settings, VideoRef } from '../core/types.ts';
import { YOUTUBE_ORIGIN, parseVideoLink, videoUrl } from '../core/youtube.ts';
import * as db from '../data/db.ts';
import { EMPTY_STATE, readState, writeState } from '../data/state.ts';
import { logActivity, notify, refreshBadge, touchHistory } from './runtime.ts';
import { setSaved, syncAlarms } from './session.ts';

/** Profiles, queues, saved videos, campaigns and settings. Callers must hold the `exclusive` lock. */

export const ALARM_DEADLINES = 'campaign-deadlines';

/* ---------- Profiles ---------- */

export async function saveProfile(draft: ProfileDraft): Promise<string> {
  const name = cleanText(draft.name);
  if (!name) throw new Error('Give the profile a name.');
  const { profiles, selectedProfileId } = await readState();
  const now = Date.now();
  const existing = draft.id ? profiles.find((p) => p.id === draft.id) : undefined;
  if (draft.id && !existing) throw new Error('This profile no longer exists.');
  const profile: Profile = {
    ...cleanPreferences(draft),
    id: existing?.id ?? crypto.randomUUID(),
    name,
    channel: cleanText(draft.channel),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await writeState({
    profiles: existing ? profiles.map((p) => (p.id === profile.id ? profile : p)) : [...profiles, profile],
    selectedProfileId: selectedProfileId ?? profile.id,
  });
  return profile.id;
}

/** Copies preferences only. The copy starts with an empty queue and no history. */
export async function duplicateProfile(id: string): Promise<string> {
  const source = (await readState()).profiles.find((p) => p.id === id);
  if (!source) throw new Error('This profile no longer exists.');
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = source;
  return saveProfile({ ...rest, name: `${source.name.slice(0, LIMITS.text - 7)} (copy)` });
}

export async function deleteProfile(id: string): Promise<void> {
  const state = await readState();
  if (state.session?.profileId === id) throw new Error('Stop the running session before deleting its profile.');
  const profiles = state.profiles.filter((p) => p.id !== id);
  const { [id]: _removed, ...queues } = state.queues;
  await db.deleteProfileHistory(id);
  await writeState({
    profiles,
    queues,
    selectedProfileId: state.selectedProfileId === id ? (profiles[0]?.id ?? null) : state.selectedProfileId,
  });
  await touchHistory();
}

export async function selectProfile(id: string): Promise<void> {
  if ((await readState()).profiles.some((p) => p.id === id)) await writeState({ selectedProfileId: id });
}

/* ---------- Queue ---------- */

async function editQueue(profileId: string, edit: (queue: QueueItem[]) => QueueItem[]): Promise<number> {
  const { queues, profiles } = await readState();
  if (!profiles.some((p) => p.id === profileId)) throw new Error('Choose a research profile first.');
  const before = queues[profileId] ?? [];
  const after = edit(before);
  await writeState({ queues: { ...queues, [profileId]: after } });
  return after.length - before.length;
}

function cleanVideo(video: VideoRef): VideoRef {
  const parsed = parseVideoLink(video.videoId);
  if (!parsed) throw new Error('That is not a YouTube video.');
  return {
    videoId: parsed.videoId,
    kind: video.kind === 'short' ? 'short' : 'video',
    title: cleanText(video.title, 200),
    channel: cleanText(video.channel),
    durationSec: typeof video.durationSec === 'number' && video.durationSec > 0 ? video.durationSec : null,
  };
}

export function queueAdd(profileId: string, videos: (VideoRef & { reasons?: string[] })[], source: QueueSource): Promise<number> {
  const clean = videos.map((video) => ({ ...cleanVideo(video), reasons: cleanList(video.reasons) }));
  return editQueue(profileId, (queue) => addToQueue(queue, clean, source, Date.now()));
}

/** Looks up a pasted link with YouTube's public oEmbed endpoint. No cookies are sent. */
export async function lookUpLink(link: string): Promise<VideoRef> {
  const parsed = parseVideoLink(link);
  if (!parsed) throw new Error('Paste a YouTube video or Shorts link.');
  const target = encodeURIComponent(videoUrl(parsed.videoId, parsed.kind));
  let response: Response;
  try {
    response = await fetch(`${YOUTUBE_ORIGIN}/oembed?format=json&url=${target}`, {
      credentials: 'omit',
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return { ...parsed, title: `Video ${parsed.videoId}`, channel: '', durationSec: null };
  }
  if ([400, 401, 403, 404].includes(response.status)) throw new Error('This video is private, removed or unavailable.');
  const data = (await response.json().catch(() => ({}))) as { title?: string; author_name?: string };
  return { ...parsed, title: data.title ?? `Video ${parsed.videoId}`, channel: data.author_name ?? '', durationSec: null };
}

export async function queueAddLooked(profileId: string, video: VideoRef): Promise<string> {
  const added = await queueAdd(profileId, [video], 'link');
  if (added === 0) throw new Error('This video is already in the queue, or the queue is full.');
  return video.title;
}

export const queueRemove = (profileId: string, videoId: string) =>
  editQueue(profileId, (queue) => queue.filter((item) => item.videoId !== videoId));
export const queueMove = (profileId: string, videoId: string, offset: -1 | 1) =>
  editQueue(profileId, (queue) => moveItem(queue, videoId, offset));
export const queueClearDone = (profileId: string) =>
  editQueue(profileId, (queue) => queue.filter((item) => item.status === 'queued' || item.status === 'opened'));

/* ---------- Saved videos ---------- */

export async function saveVideo(profileId: string, input: VideoRef): Promise<void> {
  const { profiles, session } = await readState();
  if (!profiles.some((p) => p.id === profileId)) throw new Error('Choose a research profile first.');
  const video = cleanVideo(input);
  const id = `${profileId}:${video.videoId}`;
  if (await db.get('saved', id)) return;
  await db.put('saved', { ...video, id, profileId, savedAt: Date.now(), note: '' });
  await setSaved(video.videoId, true, profileId);
  const sessionId = session?.profileId === profileId ? session.id : null;
  await logActivity({ type: 'video_saved', profileId, sessionId, videoId: video.videoId, kind: video.kind, title: video.title });
}

export async function unsaveVideo(profileId: string, videoId: string): Promise<void> {
  const saved = await db.get('saved', `${profileId}:${videoId}`);
  if (!saved) return;
  await db.remove('saved', saved.id);
  await setSaved(videoId, false, profileId);
  const { session } = await readState();
  const sessionId = session?.profileId === profileId ? session.id : null;
  await logActivity({ type: 'video_unsaved', profileId, sessionId, videoId, kind: saved.kind, title: saved.title });
}

export async function noteVideo(profileId: string, videoId: string, note: string): Promise<void> {
  const saved = await db.get('saved', `${profileId}:${videoId}`);
  if (!saved) throw new Error('Save this video before adding a note.');
  await db.put('saved', { ...saved, note: cleanText(note, LIMITS.note) });
  await touchHistory();
}

/* ---------- Campaigns ---------- */

export async function saveCampaign(draft: CampaignDraft): Promise<string> {
  const name = cleanText(draft.name);
  if (!name) throw new Error('Give the campaign a name.');
  const { campaigns } = await readState();
  const now = Date.now();
  const existing = draft.id ? campaigns.find((c) => c.id === draft.id) : undefined;
  if (draft.id && !existing) throw new Error('This campaign no longer exists.');
  const campaign: Campaign = {
    id: existing?.id ?? crypto.randomUUID(),
    name,
    payout: cleanText(draft.payout),
    requirements: (draft.requirements ?? [])
      .map((r) => ({ id: r.id || crypto.randomUUID(), text: cleanText(r.text, 300), done: !!r.done }))
      .filter((r) => r.text)
      .slice(0, LIMITS.list),
    creators: cleanList(draft.creators),
    campaignUrl: cleanUrl(draft.campaignUrl),
    submissionUrl: cleanUrl(draft.submissionUrl),
    deadline: typeof draft.deadline === 'number' && Number.isFinite(draft.deadline) ? draft.deadline : null,
    status: draft.status === 'submitted' || draft.status === 'closed' ? draft.status : 'active',
    notes: cleanText(draft.notes, LIMITS.note),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await writeState({ campaigns: existing ? campaigns.map((c) => (c.id === campaign.id ? campaign : c)) : [...campaigns, campaign] });
  await checkDeadlines();
  return campaign.id;
}

export async function deleteCampaign(id: string): Promise<void> {
  const { campaigns } = await readState();
  await writeState({ campaigns: campaigns.filter((c) => c.id !== id) });
}

/** Notifies once per campaign when its deadline is less than a day away. */
export async function checkDeadlines(): Promise<void> {
  const { campaigns, settings, notifiedDeadlines } = await readState();
  if (!settings.notifyDeadlines) return;
  const now = Date.now();
  const due = campaigns.filter(
    (c) => c.status === 'active' && c.deadline !== null && c.deadline > now && c.deadline - now < 86_400_000 &&
      !notifiedDeadlines.includes(`${c.id}:${c.deadline}`),
  );
  for (const campaign of due) await notify(`deadline-${campaign.id}`, 'Deadline within 24 hours', campaign.name);
  if (due.length) await writeState({ notifiedDeadlines: [...notifiedDeadlines, ...due.map((c) => `${c.id}:${c.deadline}`)].slice(-100) });
}

/* ---------- Settings and data ---------- */

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const { settings } = await readState();
  const next = { ...settings, ...patch };
  next.reviewAfterSec = clamp(next.reviewAfterSec, LIMITS.reviewAfterSec, settings.reviewAfterSec);
  await writeState({ settings: next });
  await syncDeadlineAlarm();
  if (patch.notifyDeadlines) await checkDeadlines();
}

export async function syncDeadlineAlarm(): Promise<void> {
  if (!(await readState()).settings.notifyDeadlines) await chrome.alarms.clear(ALARM_DEADLINES);
  else if (!(await chrome.alarms.get(ALARM_DEADLINES))) await chrome.alarms.create(ALARM_DEADLINES, { periodInMinutes: 60 });
}

export async function deleteAllData(): Promise<void> {
  await db.clearAll();
  await chrome.storage.local.clear();
  await writeState(EMPTY_STATE);
  await Promise.all([syncAlarms(null), syncDeadlineAlarm(), refreshBadge(null), touchHistory()]);
}
