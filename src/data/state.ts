import { DEFAULT_SETTINGS } from '../core/defaults.ts';
import type { ActiveSession, Campaign, Profile, QueueItem, Settings } from '../core/types.ts';

/**
 * Small, hot state in chrome.storage.local. The service worker is the only writer.
 * Pages and the content script read it and subscribe to changes.
 */
export interface LocalState {
  settings: Settings;
  profiles: Profile[];
  selectedProfileId: string | null;
  queues: Record<string, QueueItem[]>;
  session: ActiveSession | null;
  campaigns: Campaign[];
  /** Campaign IDs already notified for their current deadline: `${id}:${deadline}`. */
  notifiedDeadlines: string[];
}

export const EMPTY_STATE: LocalState = {
  settings: DEFAULT_SETTINGS,
  profiles: [],
  selectedProfileId: null,
  queues: {},
  session: null,
  campaigns: [],
  notifiedDeadlines: [],
};

const KEYS = Object.keys(EMPTY_STATE) as (keyof LocalState)[];

function withDefaults(raw: Partial<LocalState>): LocalState {
  return { ...EMPTY_STATE, ...raw, settings: { ...DEFAULT_SETTINGS, ...raw.settings } };
}

export async function readState(): Promise<LocalState> {
  return withDefaults((await chrome.storage.local.get(KEYS)) as Partial<LocalState>);
}

export async function writeState(patch: Partial<LocalState>): Promise<void> {
  await chrome.storage.local.set(patch);
}

/** Calls back with the full state now and after every change. Returns an unsubscribe function. */
export function subscribeState(onState: (state: LocalState) => void): () => void {
  let state: LocalState | null = null;
  let live = true;
  const early: Partial<LocalState>[] = [];

  const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== 'local') return;
    const patch: Partial<LocalState> = {};
    for (const key of KEYS) {
      if (key in changes) Object.assign(patch, { [key]: changes[key]!.newValue ?? EMPTY_STATE[key] });
    }
    if (Object.keys(patch).length === 0) return;
    if (!state) {
      early.push(patch);
      return;
    }
    state = withDefaults({ ...state, ...patch });
    onState(state);
  };

  chrome.storage.onChanged.addListener(onChanged);
  void readState().then((initial) => {
    if (!live) return;
    state = withDefaults(Object.assign({}, initial, ...early));
    onState(state);
  });
  return () => {
    live = false;
    chrome.storage.onChanged.removeListener(onChanged);
  };
}
