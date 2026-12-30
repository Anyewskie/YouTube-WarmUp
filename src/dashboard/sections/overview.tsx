import { CirclePlay, History } from 'lucide-react';
import { elapsedMs } from '../../core/sessionMachine.ts';
import { dayStart, dueText, lastDays, span } from '../../core/time.ts';
import * as db from '../../data/db.ts';
import { Button } from '../../ui/components/controls.tsx';
import { EmptyState, LoadError, PageHeader, SectionTitle } from '../../ui/components/layout.tsx';
import { useAppState, useHistory } from '../../ui/hooks/state.tsx';
import { ActivityList } from '../activity.tsx';
import { go } from '../router.ts';
import { TimeChart } from '../timeChart.tsx';

const DAYS = 14;

export function OverviewSection() {
  const { session, profiles, campaigns } = useAppState();
  const { data, failed, retry } = useHistory(
    async () => ({ sessions: await db.list('sessions'), activity: await db.list('activity', { limit: 8 }) }),
    [],
  );
  const now = Date.now();

  if (failed) return <><PageHeader title="Overview" /><LoadError retry={retry} /></>;
  if (!data) return <PageHeader title="Overview" />;

  // The live session is not in the archive yet, so it is added here to keep totals current.
  const live = session && !data.sessions.some((s) => s.id === session.id) ? [{ startedAt: session.startedAt, activeMs: elapsedMs(session, now) }] : [];
  const timed = [...data.sessions, ...live];
  const byDay = new Map<number, number>();
  for (const { startedAt, activeMs } of timed) byDay.set(dayStart(startedAt), (byDay.get(dayStart(startedAt)) ?? 0) + activeMs);
  const days = lastDays(DAYS, now).map((day) => ({ day, ms: byDay.get(day) ?? 0 }));
  const total = timed.reduce((sum, s) => sum + s.activeMs, 0);
  const reviewed = data.sessions.reduce((sum, s) => sum + s.reviewedCount, 0) + (live.length ? session!.reviewedIds.length : 0);
  const completed = data.sessions.filter((s) => s.outcome === 'completed').length;
  const due = campaigns.filter((c) => c.status === 'active' && c.deadline !== null).sort((a, b) => a.deadline! - b.deadline!).slice(0, 5);

  return (
    <>
      <PageHeader title="Overview">
        <Button tone="primary" icon={CirclePlay} onClick={() => go('session')}>{session ? 'Open session' : 'Start session'}</Button>
      </PageHeader>

      <section aria-label="Totals" className="grid gap-x-10 gap-y-6 rounded-lg border bg-surface p-6 md:grid-cols-[minmax(200px,auto)_minmax(0,1fr)]">
        <div>
          <h2 className="text-muted">Total research time</h2>
          <p data-testid="total-time" className="mt-1 text-hero font-semibold">{span(total)}</p>
        </div>
        <TimeChart days={days} />
        <dl className="flex flex-wrap gap-x-8 gap-y-2 md:col-span-2">
          <Total label="Research profiles" value={profiles.length} />
          <Total label="Completed sessions" value={completed} />
          <Total label="Videos reviewed" value={reviewed} />
        </dl>
      </section>

      <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section>
          <SectionTitle action={data.activity.length > 0 && <a href="#/history" className="font-medium text-accent-text hover:underline">See all history</a>}>Recent activity</SectionTitle>
          {data.activity.length ? (
            <ActivityList events={data.activity} />
          ) : (
            <EmptyState icon={History} title="No activity yet" text="Start a session and the videos you open, review and save will be listed here.">
              {profiles.length === 0 && <Button onClick={() => go('profiles', 'new')}>Create profile</Button>}
            </EmptyState>
          )}
        </section>
        <section>
          <SectionTitle action={due.length > 0 && <a href="#/campaigns" className="font-medium text-accent-text hover:underline">See campaigns</a>}>Next deadlines</SectionTitle>
          {due.length ? (
            <ul className="divide-y border-y">
              {due.map((campaign) => {
                const { text, tone } = dueText(campaign.deadline!, now);
                const open = campaign.requirements.filter((r) => !r.done).length;
                return (
                  <li key={campaign.id} className="flex min-h-14 items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{campaign.name}</p>
                      <p className="text-xs text-muted">{open ? `${open} ${open === 1 ? 'requirement' : 'requirements'} open` : 'Requirements done'}</p>
                    </div>
                    <span className={`shrink-0 text-xs font-medium ${tone === 'late' ? 'text-bad' : tone === 'soon' ? 'text-warn' : 'text-muted'}`}>{text}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="border-y py-4 text-muted">No upcoming deadlines. <a href="#/campaigns" className="font-medium text-accent-text hover:underline">Add a campaign</a></p>
          )}
        </section>
      </div>
    </>
  );
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-row-reverse items-baseline gap-1.5">
      <dt className="text-muted">{label}</dt>
      <dd className="text-md font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
