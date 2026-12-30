import { Bookmark, House, PanelsTopLeft, Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { nextInQueue, previousInQueue } from '../core/queue.ts';
import { clock } from '../core/time.ts';
import type { ActiveSession, Profile, ResearchPreferences } from '../core/types.ts';
import { YOUTUBE_HOME } from '../core/youtube.ts';
import { Button, FORMATS, Field, IconButton, Select } from '../ui/components/controls.tsx';
import { Brand, Progress, SessionStatus, Thumbnail, VideoText } from '../ui/components/layout.tsx';
import { AppProvider, useAppState, useCommand, useElapsed } from '../ui/hooks/state.tsx';
import '../ui/styles/app.css';

const openDashboard = (hash = '') => {
  void chrome.tabs.create({ url: chrome.runtime.getURL(`dashboard.html${hash}`) });
  window.close();
};

function Popup() {
  const { session, profiles, selectedProfileId } = useAppState();
  const profile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0];
  return (
    <main className="w-90 bg-surface">
      <header className="flex h-13 items-center justify-between pr-3 pl-4">
        <Brand />
        <IconButton icon={PanelsTopLeft} label="Open dashboard" onClick={() => openDashboard()} />
      </header>
      {session ? <Running session={session} /> : profile ? <Ready profile={profile} /> : <Welcome />}
    </main>
  );
}

function Welcome() {
  return (
    <section className="flex flex-col gap-4 p-4">
      <div>
        <h1 className="text-md font-semibold">Set up your first profile</h1>
        <p className="mt-1 text-muted">A profile holds the niche, keywords and creators you research for one channel.</p>
      </div>
      <Button tone="primary" size="lg" onClick={() => openDashboard('#/profiles/new')}>Create profile</Button>
    </section>
  );
}

function Ready({ profile }: { profile: Profile }) {
  const { profiles, queues } = useAppState();
  const command = useCommand();
  const queued = queues[profile.id]?.filter((item) => item.status === 'queued').length ?? 0;
  const { niche, keywords, creators, format, durationMin, videoTarget, reminderMin } = profile;
  const config: ResearchPreferences = { niche, keywords, creators, format, durationMin, videoTarget, reminderMin };
  return (
    <section className="flex flex-col gap-4 p-4 pt-1">
      <Field label="Research profile">
        {(field) => (
          <Select {...field} value={profile.id} onChange={(event) => void command('profile/select', { id: event.target.value })}>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        )}
      </Field>
      <p className="text-muted">
        {durationMin} min, {videoTarget} videos, {FORMATS.find((f) => f.value === format)?.label.toLowerCase()}. {queued} in queue.
      </p>
      <div className="flex gap-2">
        <Button tone="primary" size="lg" icon={Play} className="flex-1" onClick={() => command('session/start', { profileId: profile.id, name: '', config })}>Start session</Button>
        <Button tone="outline" size="lg" onClick={() => openDashboard('#/session')}>Adjust</Button>
      </div>
      <Button onClick={() => void chrome.tabs.create({ url: YOUTUBE_HOME })}>Open YouTube</Button>
    </section>
  );
}

function Running({ session }: { session: ActiveSession }) {
  const { queues } = useAppState();
  const command = useCommand();
  const elapsed = useElapsed(session);
  const queue = queues[session.profileId] ?? [];
  const video = session.current;
  const saved = !!video && session.savedIds.includes(video.videoId);
  const running = session.phase === 'running';
  return (
    <>
      <section className="flex flex-col gap-3 px-4 pt-2 pb-4">
        <div className="flex items-center justify-between gap-3 text-xs">
          <h1 className="truncate text-sm font-medium text-muted">{session.name}</h1>
          <SessionStatus session={session} />
        </div>
        <div className="flex items-end justify-between">
          <p className="text-clock font-semibold tabular-nums">{clock(elapsed / 1000)}</p>
          <p className="pb-1 text-xs text-muted">of {session.config.durationMin} min</p>
        </div>
        <Progress label="Session time" value={elapsed} max={session.config.durationMin * 60_000} />
        <p className="flex gap-4 text-xs text-muted">
          <span>{session.reviewedIds.length} of {session.config.videoTarget} reviewed</span>
          <span>{session.savedIds.length} saved</span>
          <span>{queue.filter((item) => item.status === 'queued').length} in queue</span>
        </p>
      </section>
      <section className="flex min-h-17 items-center gap-3 bg-raised px-4 py-3">
        {video ? (
          <>
            <Thumbnail videoId={video.videoId} />
            <VideoText video={video} detail={video.unavailable ?? (video.reviewed ? 'reviewed' : `watched ${clock(video.watchedSec)}`)} />
          </>
        ) : (
          <p className="text-muted">{session.tabStatus === 'connected' ? 'Open a video on YouTube to begin.' : 'Resume to reconnect to a YouTube tab.'}</p>
        )}
      </section>
      <section className="flex flex-col gap-3 p-4">
        <div className="flex gap-2">
          <IconButton outlined icon={House} label="YouTube home" onClick={() => command('session/home')} />
          <IconButton outlined icon={SkipBack} label="Previous video" disabled={!previousInQueue(queue, video?.videoId ?? null)} onClick={() => command('session/previous')} />
          <Button tone="primary" size="lg" className="flex-1" iconAfter={SkipForward} disabled={!nextInQueue(queue, video?.videoId ?? null)} onClick={() => command('session/next')}>Next video</Button>
          <IconButton
            outlined
            icon={Bookmark}
            label={saved ? 'Remove from saved' : 'Save video'}
            aria-pressed={saved}
            disabled={!video || !!video.unavailable}
            onClick={() => video && (saved ? command('video/unsave', { profileId: session.profileId, videoId: video.videoId }) : command('video/save', { profileId: session.profileId, video }))}
          />
        </div>
        <div className="flex gap-2">
          <Button className="flex-1" icon={running ? Pause : Play} onClick={() => command(running ? 'session/pause' : 'session/resume')}>{running ? 'Pause' : 'Resume'}</Button>
          <Button className="flex-1" icon={Square} onClick={() => command('session/stop')}>Stop</Button>
        </div>
      </section>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><AppProvider><Popup /></AppProvider></StrictMode>);
