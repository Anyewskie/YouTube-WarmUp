import { CirclePlay, ClipboardList, Gauge, History, type LucideIcon, Settings2, UsersRound } from 'lucide-react';
import { type ComponentType, StrictMode, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { clock } from '../core/time.ts';
import type { ActiveSession } from '../core/types.ts';
import { Brand, SessionStatus } from '../ui/components/layout.tsx';
import { AppProvider, useAppState, useElapsed } from '../ui/hooks/state.tsx';
import '../ui/styles/app.css';
import { type Section, useRoute } from './router.ts';
import { CampaignsSection } from './sections/campaigns.tsx';
import { HistorySection } from './sections/history.tsx';
import { OverviewSection } from './sections/overview.tsx';
import { ProfilesSection } from './sections/profiles.tsx';
import { SessionSection } from './sections/session.tsx';
import { SettingsSection } from './sections/settings.tsx';

const NAV: { section: Section; label: string; icon: LucideIcon; view: ComponentType<{ param: string | null }> }[] = [
  { section: 'overview', label: 'Overview', icon: Gauge, view: OverviewSection },
  { section: 'session', label: 'Session', icon: CirclePlay, view: SessionSection },
  { section: 'profiles', label: 'Profiles', icon: UsersRound, view: ProfilesSection },
  { section: 'history', label: 'History', icon: History, view: HistorySection },
  { section: 'campaigns', label: 'Campaigns', icon: ClipboardList, view: CampaignsSection },
  { section: 'settings', label: 'Settings', icon: Settings2, view: SettingsSection },
];

function Dashboard() {
  const { section, param } = useRoute();
  const { session } = useAppState();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const active = NAV.find((item) => item.section === section)!;
  const View = active.view;

  useEffect(() => {
    document.title = `${active.label} | ClipPilot`;
    // After a section change, screen readers and the keyboard continue from the new content.
    if (!first.current) main.current?.focus({ preventScroll: true });
    first.current = false;
    window.scrollTo(0, 0);
  }, [active]);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[216px_minmax(0,1fr)]">
      <aside className="top-0 z-10 flex flex-col border-b bg-surface max-lg:sticky lg:sticky lg:h-dvh lg:border-r lg:border-b-0">
        <div className="flex h-14 items-center justify-between px-5"><Brand /></div>
        <nav aria-label="Sections" className="flex gap-1 overflow-x-auto p-1 px-3 max-lg:pb-2 lg:flex-col">
          {NAV.map(({ section: name, label, icon: Icon }) => (
            <a
              key={name}
              href={`#/${name}`}
              aria-current={name === section ? 'page' : undefined}
              className="flex h-9 shrink-0 items-center gap-3 rounded-md px-3 font-medium text-muted transition-colors duration-100 hover:bg-hover hover:text-ink aria-[current=page]:bg-accent-soft aria-[current=page]:text-ink [&[aria-current=page]>svg]:text-accent-text"
            >
              <Icon size={16} aria-hidden />
              {label}
            </a>
          ))}
        </nav>
        {session && <SidebarSession session={session} />}
      </aside>
      <main ref={main} tabIndex={-1} className="mx-auto w-full max-w-320 p-4 outline-none sm:p-8">
        <View key={section} param={param} />
      </main>
    </div>
  );
}

function SidebarSession({ session }: { session: ActiveSession }) {
  const elapsed = useElapsed(session);
  return (
    <a href="#/session" className="mt-auto flex flex-col gap-1 border-t px-5 py-4 transition-colors duration-100 hover:bg-hover max-lg:hidden">
      <span className="truncate text-xs text-muted">{session.name}</span>
      <span className="font-medium tabular-nums">{clock(elapsed / 1000)}</span>
      <span className="text-xs"><SessionStatus session={session} /></span>
    </a>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><AppProvider><Dashboard /></AppProvider></StrictMode>);
