import { type Session, createSession, isExpired, pauseSession, resumeSession } from '../core/session.ts';
import { type LogEntry, type WorkerMessage, appendLog, readLive, readSettings } from '../core/shared.ts';
import { YOUTUBE } from '../core/youtube.ts';

/** Owns the session. Chrome may unload this worker at any time, so all state is in storage. */

const ALARM = 'session-end';

// The page needs the session and its own log. Neither holds anything private.
const ready = chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });

async function save(session: Session | null, text: string, kind: LogEntry['kind'] = 'session'): Promise<void> {
  const { workerLog } = await readLive();
  // The page stops or starts the moment this write lands.
  await chrome.storage.session.set({ session, workerLog: appendLog(workerLog, kind, text) });
  // The page keeps exact time. The alarm covers a page that was closed, frozen or left.
  if (session?.endsAt) await chrome.alarms.create(ALARM, { when: session.endsAt });
  else await chrome.alarms.clear(ALARM);
  await chrome.action.setBadgeText({ text: '' });
}

async function start(tabId: number | null, reload: boolean): Promise<void> {
  if ((await readLive()).session) return;
  const { durationMin } = await readSettings();
  const id = tabId ?? (await chrome.tabs.create({ url: `${YOUTUBE}/` })).id;
  if (id === undefined) return;
  await chrome.storage.session.set({ workerLog: [], pageLog: [] });
  await save(createSession(crypto.randomUUID(), id, durationMin, Date.now()), `Session started for ${durationMin} min`);
  // Tabs opened before the extension was installed have no content script until they reload.
  if (reload) await chrome.tabs.reload(id);
}

async function handle(message: WorkerMessage, sender: chrome.runtime.MessageSender): Promise<unknown> {
  await ready;
  const { session } = await readLive();
  const now = Date.now();
  switch (message.type) {
    case 'hello':
      return sender.tab?.id;
    case 'start':
      return start(message.tabId, message.reload);
    case 'pause':
      if (session?.phase === 'running') await save(pauseSession(session, now), message.reason ?? 'Paused');
      return;
    case 'resume':
      if (session?.phase === 'paused') await save(resumeSession(session, now), 'Resumed');
      return;
    case 'stop':
      if (session) await save(null, 'Session stopped');
      return;
    case 'expired':
      if (session?.id === message.id && isExpired(session, now)) await save(null, 'Time is up. Session ended');
      return;
    case 'badge':
      if (sender.tab?.id !== session?.tabId) return;
      await chrome.action.setBadgeBackgroundColor({ color: '#7657db' });
      await chrome.action.setBadgeText({ text: message.on ? '?' : '' });
  }
}

/** Runs one change at a time, so two quick clicks cannot both act on the same old state. */
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const result = queue.then(job);
  queue = result.catch(() => undefined);
  return result;
}

chrome.runtime.onMessage.addListener((message: WorkerMessage, sender, respond) => {
  enqueue(() => handle(message, sender)).then(respond, () => respond(undefined));
  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== ALARM) return;
  void enqueue(async () => {
    const { session } = await readLive();
    if (session && isExpired(session, Date.now())) await save(null, 'Time is up. Session ended');
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void enqueue(async () => {
    const { session } = await readLive();
    if (session?.tabId === tabId) await save(null, 'Tab closed. Session ended');
  });
});
