import { Bookmark, Eye, ExternalLink, History, ListPlus, Timer, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { clock, span } from '../../core/time.ts';
import type { ActivityEvent, SavedVideo, SessionRecord, ViewRecord } from '../../core/types.ts';
import { videoUrl } from '../../core/youtube.ts';
import * as db from '../../data/db.ts';
import { Button, Field, IconButton, Segmented, Select, TextInput } from '../../ui/components/controls.tsx';
import { EmptyState, LoadError, PageHeader, Thumbnail, VideoText } from '../../ui/components/layout.tsx';
import { useAppState, useCommand, useHistory, useToast } from '../../ui/hooks/state.tsx';
import { ActivityList, formatDay, formatTime } from '../activity.tsx';
import { go } from '../router.ts';

type View = 'activity' | 'sessions' | 'views' | 'saved';
const VIEWS: { value: View; label: string }[] = [
  { value: 'activity', label: 'Activity' },
  { value: 'sessions', label: 'Sessions' },
  { value: 'views', label: 'Viewed' },
  { value: 'saved', label: 'Saved' },
];
const PAGE = 50;

export function HistorySection({ param }: { param: string | null }) {
  const { profiles } = useAppState();
  const [view, setView] = useState<View>('activity');
  const profileId = profiles.some((p) => p.id === param) ? param : null;
  return (
    <>
      <PageHeader title="History">
        <Select aria-label="Show history for" className="w-52" value={profileId ?? ''} onChange={(e) => go('history', e.target.value || undefined)}>
          <option value="">All profiles</option>
          {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </PageHeader>
      <div className="mb-4"><Segmented label="History type" value={view} options={VIEWS} onChange={setView} /></div>
      <Records key={`${view}:${profileId}`} view={view} profileId={profileId} />
    </>
  );
}

/** Loads one page at a time, so a long history never sits in memory all at once. */
function Records({ view, profileId }: { view: View; profileId: string | null }) {
  const { profiles } = useAppState();
  const [limit, setLimit] = useState(PAGE);
  const { data, failed, retry } = useHistory(
    async () => ({ rows: await db.list(view, { profileId, limit }), total: await db.count(view, { profileId }) }),
    [view, profileId, limit],
  );
  if (failed) return <LoadError retry={retry} />;
  if (!data) return null;
  if (data.total === 0) return <Empty view={view} />;

  const names = new Map(profiles.map((p) => [p.id, p.name]));
  const profileName = profileId ? undefined : (id: string) => names.get(id) ?? '';
  let content: ReactNode;
  if (view === 'activity') content = <ActivityList events={data.rows as ActivityEvent[]} profileName={profileName} />;
  else {
    content = (
      <ul className="divide-y border-y" data-testid={view}>
        {data.rows.map((row) => {
          if (view === 'sessions') return <SessionRow key={row.id} record={row as SessionRecord} profile={profileName?.(row.profileId)} />;
          if (view === 'views') return <ViewRow key={row.id} record={row as ViewRecord} profile={profileName?.(row.profileId)} />;
          return <SavedRow key={row.id} saved={row as SavedVideo} profile={profileName?.(row.profileId)} />;
        })}
      </ul>
    );
  }
  return (
    <>
      {content}
      {data.total > data.rows.length && (
        <div className="mt-4 flex items-center gap-4">
          <Button onClick={() => setLimit((n) => n + PAGE)}>Load more</Button>
          <span className="text-muted">{data.rows.length} of {data.total}</span>
        </div>
      )}
    </>
  );
}

function Empty({ view }: { view: View }) {
  const text: Record<View, [typeof History, string, string]> = {
    activity: [History, 'No activity yet', 'Everything you do in a session is listed here with its time.'],
    sessions: [Timer, 'No finished sessions yet', 'A session appears here after you stop it or its time runs out.'],
    views: [Eye, 'No videos viewed yet', 'Videos you open during a session are listed here with the time you really watched.'],
    saved: [Bookmark, 'No saved videos yet', 'Save a video during a session to keep it here for clipping.'],
  };
  const [icon, title, body] = text[view];
  return <EmptyState icon={icon} title={title} text={body}><Button onClick={() => go('session')}>Go to session</Button></EmptyState>;
}

function When({ at }: { at: number }) {
  return <time dateTime={new Date(at).toISOString()} className="shrink-0 text-xs text-muted tabular-nums">{formatDay(at)}, {formatTime(at)}</time>;
}

function SessionRow({ record, profile }: { record: SessionRecord; profile?: string }) {
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-1 py-3">
      <div className="min-w-60 flex-1">
        <p className="truncate font-medium">{record.name}</p>
        <p className="truncate text-xs text-muted">{[record.outcome === 'completed' ? 'Completed' : 'Ended early', profile].filter(Boolean).join(', ')}</p>
      </div>
      <p className="text-muted tabular-nums">{span(record.activeMs)}, {record.reviewedCount} of {record.config.videoTarget} reviewed, {record.savedCount} saved</p>
      <When at={record.startedAt} />
    </li>
  );
}

function ViewRow({ record, profile }: { record: ViewRecord; profile?: string }) {
  const outcome = record.reviewed === 'watched' ? 'reviewed' : record.reviewed === 'manual' ? 'marked reviewed by you' : 'not reviewed';
  return (
    <li className="flex items-center gap-3 py-2">
      <Thumbnail videoId={record.videoId} />
      <VideoText video={record} detail={[`watched ${clock(record.watchedSec)}`, outcome, profile].filter(Boolean).join(', ')} />
      <When at={record.startedAt} />
      <IconButton icon={ExternalLink} label={`Open on YouTube: ${record.title}`} onClick={() => void chrome.tabs.create({ url: videoUrl(record.videoId, record.kind) })} />
    </li>
  );
}

function SavedRow({ saved, profile }: { saved: SavedVideo; profile?: string }) {
  const command = useCommand();
  const toast = useToast();
  const [note, setNote] = useState(saved.note);
  const { profileId, videoId } = saved;
  const queue = async () => {
    const added = await command('queue/add', { profileId, videos: [saved], source: 'saved' });
    if (added) toast(added.data ? 'Added to queue' : 'Already in the queue');
  };
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <Thumbnail videoId={videoId} />
      <VideoText video={saved} detail={profile} />
      <When at={saved.savedAt} />
      <div className="flex">
        <IconButton icon={ListPlus} label={`Add to queue: ${saved.title}`} onClick={queue} />
        <IconButton icon={ExternalLink} label={`Open on YouTube: ${saved.title}`} onClick={() => void chrome.tabs.create({ url: videoUrl(videoId, saved.kind) })} />
        <IconButton icon={Trash2} label={`Remove from saved: ${saved.title}`} onClick={() => command('video/unsave', { profileId, videoId })} />
      </div>
      <div className="w-full sm:pl-23">
        <Field label="Clip note">
          {(field) => <TextInput {...field} value={note} maxLength={1000} placeholder="Example: strong hook at 12:40" onChange={(e) => setNote(e.target.value)} onBlur={() => note !== saved.note && void command('video/note', { profileId, videoId, note })} />}
        </Field>
      </div>
    </li>
  );
}
