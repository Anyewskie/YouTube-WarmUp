import { Ban, Bookmark, BookmarkX, Check, CircleCheckBig, CirclePause, CirclePlay, CircleStop, Eye, type LucideIcon, Target, ThumbsUp, UserPlus } from 'lucide-react';
import type { ActivityEvent, ActivityType } from '../core/types.ts';

const LABEL: Record<ActivityType, { text: string; icon: LucideIcon }> = {
  session_started: { text: 'Session started', icon: CirclePlay },
  session_paused: { text: 'Session paused', icon: CirclePause },
  session_resumed: { text: 'Session resumed', icon: CirclePlay },
  session_completed: { text: 'Session completed', icon: CircleCheckBig },
  session_ended: { text: 'Session ended early', icon: CircleStop },
  target_reached: { text: 'Target reached', icon: Target },
  video_opened: { text: 'Opened', icon: Eye },
  video_reviewed: { text: 'Reviewed', icon: Check },
  video_saved: { text: 'Saved', icon: Bookmark },
  video_unsaved: { text: 'Removed from saved', icon: BookmarkX },
  video_unavailable: { text: 'Could not be played', icon: Ban },
  user_liked: { text: 'You liked', icon: ThumbsUp },
  user_subscribed: { text: 'You subscribed', icon: UserPlus },
};

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
export const formatTime = (at: number) => time.format(at);
export const formatDay = (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? 'Today' : day.format(at));

/** Activity rows under day headings, newest first. */
export function ActivityList({ events, profileName }: { events: ActivityEvent[]; profileName?: (id: string) => string }) {
  const days: { label: string; events: ActivityEvent[] }[] = [];
  for (const event of events) {
    const label = formatDay(event.at);
    if (days.at(-1)?.label !== label) days.push({ label, events: [] });
    days.at(-1)!.events.push(event);
  }
  return days.map((group) => (
    <section key={group.label} className="mb-4">
      <h3 className="py-2 text-xs font-medium text-muted">{group.label}</h3>
      <ul className="divide-y border-y">
        {group.events.map((event) => {
          const { text, icon: Icon } = LABEL[event.type];
          const subject = event.title || (event.videoId ? 'Untitled video' : event.detail);
          const detail = [event.videoId ? event.detail : '', profileName?.(event.profileId)].filter(Boolean).join(', ');
          return (
            <li key={event.id} data-type={event.type} className="flex min-h-11 items-center gap-3 py-2">
              <Icon size={16} className="shrink-0 text-faint" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate" title={subject}><span className="font-medium">{text}</span>{subject && <span className="text-muted"> {subject}</span>}</p>
                {detail && <p className="truncate text-xs text-muted">{detail}</p>}
              </div>
              <time dateTime={new Date(event.at).toISOString()} className="shrink-0 text-xs text-muted tabular-nums">{formatTime(event.at)}</time>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}
