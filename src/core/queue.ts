import { LIMITS } from './defaults.ts';
import type { QueueItem, QueueSource, QueueStatus, VideoRef } from './types.ts';

export function addToQueue(
  queue: QueueItem[],
  videos: (VideoRef & { reasons?: string[] })[],
  source: QueueSource,
  now: number,
): QueueItem[] {
  const known = new Set(queue.map((item) => item.videoId));
  const added: QueueItem[] = [];
  for (const video of videos) {
    if (known.has(video.videoId)) continue;
    known.add(video.videoId);
    added.push({
      videoId: video.videoId,
      kind: video.kind,
      title: video.title,
      channel: video.channel,
      durationSec: video.durationSec,
      reasons: video.reasons ?? [],
      status: 'queued',
      source,
      addedAt: now,
    });
  }
  return [...queue, ...added].slice(0, LIMITS.queue);
}

export function setStatus(queue: QueueItem[], videoId: string, status: QueueStatus): QueueItem[] {
  return queue.map((item) => (item.videoId === videoId && item.status !== status ? { ...item, status } : item));
}

export function moveItem(queue: QueueItem[], videoId: string, offset: -1 | 1): QueueItem[] {
  const from = queue.findIndex((item) => item.videoId === videoId);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= queue.length) return queue;
  const next = [...queue];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

/**
 * Next goes forward from the current video. If the user wandered off the queue,
 * it resumes at the first video they have not opened yet.
 */
export function nextInQueue(queue: QueueItem[], currentId: string | null): QueueItem | null {
  const at = queue.findIndex((item) => item.videoId === currentId);
  if (at < 0) return queue.find((item) => item.status === 'queued') ?? null;
  return queue.slice(at + 1).find((item) => item.status !== 'unavailable') ?? null;
}

/** Previous steps back. Off the queue, it returns to the last queued video the user opened. */
export function previousInQueue(queue: QueueItem[], currentId: string | null): QueueItem | null {
  const at = queue.findIndex((item) => item.videoId === currentId);
  if (at < 0) return queue.findLast((item) => item.status === 'opened' || item.status === 'reviewed') ?? null;
  return queue.slice(0, at).findLast((item) => item.status !== 'unavailable') ?? null;
}
