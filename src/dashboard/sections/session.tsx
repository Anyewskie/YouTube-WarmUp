import { ArrowDown, ArrowUp, Bookmark, Check, CirclePlay, House, ListVideo, Pause, Play, Plus, Search, SkipBack, SkipForward, Square, Trash2, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { nextInQueue, previousInQueue } from '../../core/queue.ts';
import { suggestSearches } from '../../core/scoring.ts';
import { clock } from '../../core/time.ts';
import type { ActiveSession, Profile, QueueItem, QueueStatus } from '../../core/types.ts';
import { videoUrl } from '../../core/youtube.ts';
import { Button, Field, IconButton, Select, TextInput } from '../../ui/components/controls.tsx';
import { EmptyState, PageHeader, Progress, SectionTitle, SessionStatus, Thumbnail, VideoText } from '../../ui/components/layout.tsx';
import { useAppState, useCommand, useElapsed, useToast } from '../../ui/hooks/state.tsx';
import { PreferencesFields, pickPreferences } from '../preferencesFields.tsx';
import { go } from '../router.ts';

export function SessionSection() {
  const { session, profiles, selectedProfileId } = useAppState();
  const profile = profiles.find((p) => p.id === (session?.profileId ?? selectedProfileId)) ?? profiles[0];
  if (!profile) {
    return (
      <>
        <PageHeader title="Session" />
        <EmptyState icon={UsersRound} title="Create a profile first" text="A session uses a research profile's niche, keywords and creators to find matching videos on YouTube.">
          <Button tone="primary" onClick={() => go('profiles', 'new')}>Create profile</Button>
        </EmptyState>
      </>
    );
  }
  return (
    <>
      <PageHeader title="Session" />
      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_376px]">
        {session ? <Controller session={session} /> : <Setup key={`${profile.id}:${profile.updatedAt}`} profile={profile} />}
        <Queue profile={profile} />
      </div>
    </>
  );
}

function Setup({ profile }: { profile: Profile }) {
  const { profiles } = useAppState();
  const command = useCommand();
  const [name, setName] = useState('');
  const [config, setConfig] = useState(() => pickPreferences(profile));
  return (
    <section className="rounded-lg border bg-surface">
      <div className="flex flex-col gap-5 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Research profile">
            {(field) => (
              <Select {...field} value={profile.id} onChange={(e) => void command('profile/select', { id: e.target.value })}>
                {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Session name (optional)">
            {(field) => <TextInput {...field} value={name} placeholder={`${profile.name} research`} onChange={(e) => setName(e.target.value)} />}
          </Field>
        </div>
        <PreferencesFields value={config} onChange={(patch) => setConfig((before) => ({ ...before, ...patch }))} />
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t px-6 py-4">
        <p className="text-muted">Changes here apply to this session only.</p>
        <Button tone="primary" size="lg" icon={CirclePlay} onClick={() => command('session/start', { profileId: profile.id, name, config })}>Start session</Button>
      </footer>
    </section>
  );
}

function Controller({ session }: { session: ActiveSession }) {
  const { queues } = useAppState();
  const command = useCommand();
  const elapsed = useElapsed(session);
  const queue = queues[session.profileId] ?? [];
  const video = session.current;
  const running = session.phase === 'running';
  const saved = !!video && session.savedIds.includes(video.videoId);
  const searches = suggestSearches(session.config);
  return (
    <section className="divide-y rounded-lg border bg-surface">
      <div className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="truncate text-md font-semibold">{session.name}</h2>
          <SessionStatus session={session} />
        </div>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <p data-testid="elapsed" className="text-display font-semibold tabular-nums">{clock(elapsed / 1000)}</p>
          <p className="pb-2 text-muted">of {session.config.durationMin} min</p>
        </div>
        <div className="mt-3"><Progress label="Session time" value={elapsed} max={session.config.durationMin * 60_000} /></div>
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-muted">
          <span data-testid="reviewed">{session.reviewedIds.length} of {session.config.videoTarget} reviewed</span>
          <span>{session.savedIds.length} saved</span>
          <span>{queue.filter((item) => item.status === 'queued').length} in queue</span>
        </p>
      </div>

      <div className="flex min-h-24 flex-wrap items-center gap-4 p-6" data-testid="current">
        {video ? (
          <>
            <Thumbnail videoId={video.videoId} className="w-28" />
            <VideoText video={video} detail={video.unavailable ?? (video.reviewed ? `reviewed, watched ${clock(video.watchedSec)}` : `watched ${clock(video.watchedSec)}`)} />
            {!video.unavailable && (
              <div className="flex gap-2">
                {!video.reviewed && <Button icon={Check} disabled={!running} onClick={() => command('video/markReviewed')}>Mark reviewed</Button>}
                <IconButton
                  icon={Bookmark}
                  className="size-9"
                  aria-pressed={saved}
                  label={saved ? 'Remove from saved' : 'Save video'}
                  onClick={() => (saved ? command('video/unsave', { profileId: session.profileId, videoId: video.videoId }) : command('video/save', { profileId: session.profileId, video }))}
                />
              </div>
            )}
          </>
        ) : (
          <p className="text-muted">{session.tabStatus === 'connected' ? 'Open a video in the YouTube tab, or choose Next video to start the queue.' : 'The research tab is closed. Resume to reconnect.'}</p>
        )}
      </div>

      <div className="flex flex-wrap gap-2 p-6">
        <IconButton outlined icon={House} label="YouTube home" onClick={() => command('session/home')} />
        <IconButton outlined icon={SkipBack} label="Previous video" disabled={!previousInQueue(queue, video?.videoId ?? null)} onClick={() => command('session/previous')} />
        <Button tone="primary" size="lg" iconAfter={SkipForward} disabled={!nextInQueue(queue, video?.videoId ?? null)} onClick={() => command('session/next')}>Next video</Button>
        <span className="flex-1" />
        <Button size="lg" icon={running ? Pause : Play} onClick={() => command(running ? 'session/pause' : 'session/resume')}>{running ? 'Pause' : 'Resume'}</Button>
        <Button size="lg" icon={Square} onClick={() => command('session/stop')}>Stop</Button>
      </div>

      {searches.length > 0 && (
        <div className="p-6">
          <h3 className="mb-2 font-medium">Search YouTube</h3>
          <div className="flex flex-wrap gap-2">
            {searches.map((query) => <Button key={query} icon={Search} className="max-w-full" onClick={() => command('session/search', { query })}><span className="truncate">{query}</span></Button>)}
          </div>
        </div>
      )}
    </section>
  );
}

const STATUS: Record<QueueStatus, string> = { queued: '', opened: 'opened', reviewed: 'reviewed', unavailable: 'unavailable' };

function Queue({ profile }: { profile: Profile }) {
  const { queues, session } = useAppState();
  const command = useCommand();
  const toast = useToast();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const queue = queues[profile.id] ?? [];
  const hasDone = queue.some((item) => item.status === 'reviewed' || item.status === 'unavailable');

  const addLink = async () => {
    if (busy || !link.trim()) return;
    setBusy(true);
    const added = await command('queue/addLink', { profileId: profile.id, link });
    setBusy(false);
    if (!added) return;
    setLink('');
    toast(`Added to queue: ${added.data}`);
  };

  return (
    <section>
      <SectionTitle action={hasDone && <Button onClick={() => command('queue/clearDone', { profileId: profile.id })}>Clear reviewed</Button>}>
        Queue <span className="font-normal text-muted">{queue.length}</span>
      </SectionTitle>
      <form className="mb-3 flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); void addLink(); }}>
        <div className="flex-1">
          <Field label="Add a video link">
            {(field) => <TextInput {...field} value={link} maxLength={500} placeholder="youtube.com/watch?v=..." onChange={(e) => setLink(e.target.value)} />}
          </Field>
        </div>
        <Button type="submit" size="lg" icon={Plus} disabled={busy}>Add</Button>
      </form>
      {queue.length === 0 ? (
        <EmptyState icon={ListVideo} title="The queue is empty" text="Paste a link above, or open YouTube and add matches from the ClipPilot panel." />
      ) : (
        <ol className="divide-y border-y" data-testid="queue">
          {queue.map((item, index) => (
            <QueueRow key={item.videoId} item={item} profileId={profile.id} live={!!session} current={session?.current?.videoId === item.videoId} first={index === 0} last={index === queue.length - 1} />
          ))}
        </ol>
      )}
    </section>
  );
}

function QueueRow({ item, profileId, live, current, first, last }: { item: QueueItem; profileId: string; live: boolean; current: boolean; first: boolean; last: boolean }) {
  const command = useCommand();
  const { videoId } = item;
  const open = () => (live ? command('session/open', { videoId, kind: item.kind }) : void chrome.tabs.create({ url: videoUrl(videoId, item.kind) }));
  const move = (offset: -1 | 1) => command('queue/move', { profileId, videoId, offset });
  return (
    <li aria-current={current || undefined} className={`flex items-center gap-1 py-2 ${current ? 'bg-accent-soft' : ''}`}>
      <button type="button" onClick={() => void open()} className={`flex min-w-0 flex-1 items-center gap-3 rounded-sm px-1 text-left hover:underline ${item.status === 'reviewed' || item.status === 'unavailable' ? 'text-muted' : ''}`}>
        <Thumbnail videoId={videoId} className="w-16" />
        <VideoText video={item} detail={current ? 'now viewing' : STATUS[item.status]} />
      </button>
      <IconButton icon={ArrowUp} label={`Move up: ${item.title}`} disabled={first} onClick={() => move(-1)} />
      <IconButton icon={ArrowDown} label={`Move down: ${item.title}`} disabled={last} onClick={() => move(1)} />
      <IconButton icon={Trash2} label={`Remove from queue: ${item.title}`} onClick={() => command('queue/remove', { profileId, videoId })} />
    </li>
  );
}
