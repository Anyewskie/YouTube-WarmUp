import { Download, Trash2 } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { LIMITS } from '../../core/defaults.ts';
import type { Settings, ThemePreference } from '../../core/types.ts';
import * as db from '../../data/db.ts';
import { readState } from '../../data/state.ts';
import { Button, Field, NumberInput, Segmented, Switch } from '../../ui/components/controls.tsx';
import { ConfirmDialog, PageHeader } from '../../ui/components/layout.tsx';
import { useAppState, useCommand, useToast } from '../../ui/hooks/state.tsx';

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' },
];
const NOTIFICATIONS: chrome.permissions.Permissions = { permissions: ['notifications'] };
const YOUTUBE: chrome.permissions.Permissions = { origins: ['https://www.youtube.com/*'] };

/** Watches a permission, because the user can also change it in Chrome's own settings. */
function usePermission(permission: chrome.permissions.Permissions): boolean | null {
  const [granted, setGranted] = useState<boolean | null>(null);
  useEffect(() => {
    const check = () => void chrome.permissions.contains(permission).then(setGranted);
    check();
    chrome.permissions.onAdded.addListener(check);
    chrome.permissions.onRemoved.addListener(check);
    return () => {
      chrome.permissions.onAdded.removeListener(check);
      chrome.permissions.onRemoved.removeListener(check);
    };
  }, [permission]);
  return granted;
}

async function exportData(): Promise<void> {
  const state = await readState();
  const [sessions, views, activity, saved] = await Promise.all([db.list('sessions'), db.list('views'), db.list('activity'), db.list('saved')]);
  const file = { app: 'ClipPilot', version: chrome.runtime.getManifest().version, exportedAt: new Date().toISOString(), ...state, sessions, views, activity, saved };
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `clippilot-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function SettingsSection() {
  const { settings } = useAppState();
  const command = useCommand();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const notifications = usePermission(NOTIFICATIONS);
  const youtube = usePermission(YOUTUBE);
  const update = (patch: Partial<Settings>) => command('settings/update', patch);

  const toggleNotification = async (patch: Partial<Settings>, on: boolean) => {
    // Chrome only shows its permission prompt directly after a click, so ask before anything else.
    if (on && !(await chrome.permissions.request(NOTIFICATIONS))) {
      toast('Chrome needs your permission before it can show notifications.', 'error');
      return;
    }
    await update(patch);
  };

  return (
    <>
      <PageHeader title="Settings" />
      <div className="max-w-3xl divide-y border-y">
        <Group title="Appearance">
          <Segmented label="Theme" value={settings.theme} options={THEMES} onChange={(theme) => void update({ theme })} />
        </Group>

        <Group title="On YouTube">
          <Switch label="Show the ClipPilot panel" hint="Session controls and matches at the bottom right of YouTube pages." checked={settings.showPanel} onChange={(showPanel) => void update({ showPanel })} />
          <Switch label="Outline matching videos" hint="Marks videos that fit your keywords or creators." checked={settings.highlightMatches} disabled={!settings.showPanel} onChange={(highlightMatches) => void update({ highlightMatches })} />
          <div className="max-w-80 pt-2">
            <Field label="Count a video as reviewed after (seconds)" hint="Real playback only. Shorter videos count at 80% of their length.">
              {(field) => <NumberInput {...field} value={settings.reviewAfterSec} {...LIMITS.reviewAfterSec} onChange={(reviewAfterSec) => void update({ reviewAfterSec })} />}
            </Field>
          </div>
        </Group>

        <Group title="Notifications" text={notifications === false ? 'Chrome will ask for permission when you turn one on.' : undefined}>
          <Switch label="Session reminders" hint="Check-ins at the interval you set for a session." checked={settings.notifyReminders && !!notifications} onChange={(on) => void toggleNotification({ notifyReminders: on }, on)} />
          <Switch label="Session time is up" checked={settings.notifySessionEnd && !!notifications} onChange={(on) => void toggleNotification({ notifySessionEnd: on }, on)} />
          <Switch label="Campaign deadlines" hint="One notification in the last 24 hours." checked={settings.notifyDeadlines && !!notifications} onChange={(on) => void toggleNotification({ notifyDeadlines: on }, on)} />
        </Group>

        <Group title="Permissions" text="ClipPilot never reads passwords, cookies or your Google account.">
          <Permission name="YouTube pages" why="Shows the panel and measures playback in your research tab." granted={youtube}>
            {youtube === false && <Button onClick={() => chrome.permissions.request(YOUTUBE)}>Allow</Button>}
          </Permission>
          <Permission name="Storage and timers" why="Keeps your data on this computer and ends sessions on time." granted />
          <Permission name="Notifications (optional)" why="Shows the alerts you turn on above." granted={notifications}>
            {notifications && <Button onClick={() => chrome.permissions.remove(NOTIFICATIONS)}>Revoke</Button>}
          </Permission>
        </Group>

        <Group title="Your data" text="Everything is stored in this Chrome profile. Nothing is uploaded.">
          <div className="flex flex-wrap gap-2">
            <Button icon={Download} onClick={() => exportData().catch(() => toast('The export failed. Try again.', 'error'))}>Export data</Button>
            <Button tone="danger" icon={Trash2} onClick={() => setDeleting(true)}>Delete all data</Button>
          </div>
        </Group>
      </div>
      {deleting && (
        <ConfirmDialog
          title="Delete all ClipPilot data?"
          text="This deletes every profile, queue, session, saved video, campaign and setting. A running session stops. It cannot be undone, so export first if you want a copy."
          action="Delete everything"
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            if (await command('data/deleteAll')) {
              setDeleting(false);
              toast('All data deleted');
            }
          }}
        />
      )}
    </>
  );
}

function Group({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-8 gap-y-3 py-6 md:grid-cols-[200px_minmax(0,1fr)]">
      <div>
        <h2 className="text-md font-semibold">{title}</h2>
        {text && <p className="mt-1 text-muted">{text}</p>}
      </div>
      <div>{children}</div>
    </section>
  );
}

function Permission({ name, why, granted, children }: { name: string; why: string; granted: boolean | null; children?: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-6 py-2">
      <div>
        <p className="font-medium">{name}</p>
        <p className="text-muted">{why}</p>
      </div>
      <div className="flex items-center gap-3">
        <span className="text-xs font-medium text-muted">{granted === null ? '' : granted ? 'Allowed' : 'Not allowed'}</span>
        {children}
      </div>
    </div>
  );
}
