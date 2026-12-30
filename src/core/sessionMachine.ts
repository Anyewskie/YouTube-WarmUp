import type {
  ActiveSession,
  CurrentVideo,
  PauseReason,
  ResearchPreferences,
  SessionOutcome,
  SessionRecord,
} from './types.ts';

/**
 * Session state machine. Pure: (state, event) -> state, with no clocks and no Chrome APIs.
 *
 *   idle --START--> running --PAUSE--> paused --RESUME--> running
 *   running | paused --STOP--> idle   (the caller archives toRecord() first)
 *
 * Events that make no sense in the current state return the same object,
 * so a repeated click or a late message can never corrupt a session.
 */
export type SessionEvent =
  | {
      type: 'START';
      at: number;
      id: string;
      profileId: string;
      name: string;
      config: ResearchPreferences;
      tabId: number | null;
    }
  | { type: 'PAUSE'; at: number; reason: PauseReason }
  | { type: 'RESUME'; at: number }
  | { type: 'STOP' }
  | { type: 'BEAT'; at: number }
  | { type: 'TAB_CONNECTED'; at: number; tabId: number; url: string }
  | { type: 'TAB_LOST'; at: number; reason: 'tab_closed' | 'left_youtube' }
  | { type: 'BROWSER_RESTARTED' }
  | { type: 'VIDEO'; video: CurrentVideo | null }
  | { type: 'REVIEWED'; videoId: string }
  | { type: 'SAVED'; videoId: string; saved: boolean }
  | { type: 'REMINDED' };

/**
 * Beats arrive every minute. A longer silence means the computer slept or Chrome was
 * closed, so that stretch is not research time.
 */
export const MAX_BEAT_GAP_MS = 3 * 60_000;

const AUTO_PAUSES: ReadonlySet<PauseReason | null> = new Set(['tab_closed', 'left_youtube']);

/** Active milliseconds up to `at`, leaving out sleep and shutdown gaps. */
export function elapsedMs(session: ActiveSession, at: number): number {
  if (session.runningSince === null) return session.activeMs;
  const end = at - session.lastBeatAt > MAX_BEAT_GAP_MS ? session.lastBeatAt : at;
  return session.activeMs + Math.max(0, end - session.runningSince);
}

function pause(session: ActiveSession, at: number, reason: PauseReason): ActiveSession {
  return { ...session, phase: 'paused', pauseReason: reason, activeMs: elapsedMs(session, at), runningSince: null };
}

function run(session: ActiveSession, at: number): ActiveSession {
  return { ...session, phase: 'running', pauseReason: null, runningSince: at, lastBeatAt: at };
}

export function transition(session: ActiveSession | null, event: SessionEvent): ActiveSession | null {
  if (event.type === 'START') {
    if (session) return session;
    return {
      id: event.id,
      profileId: event.profileId,
      name: event.name,
      config: event.config,
      phase: 'running',
      pauseReason: null,
      startedAt: event.at,
      activeMs: 0,
      runningSince: event.at,
      lastBeatAt: event.at,
      tabId: event.tabId,
      tabStatus: event.tabId === null ? 'disconnected' : 'connected',
      lastUrl: null,
      current: null,
      reviewedIds: [],
      savedIds: [],
      targetReached: false,
      remindersSent: 0,
    };
  }
  if (!session) return null;

  switch (event.type) {
    case 'STOP':
      return null;
    case 'PAUSE':
      return session.phase === 'running' ? pause(session, event.at, event.reason) : session;
    case 'RESUME':
      return session.phase === 'paused' && session.tabStatus === 'connected' ? run(session, event.at) : session;
    case 'BEAT': {
      if (session.phase !== 'running') return session;
      if (event.at - session.lastBeatAt <= MAX_BEAT_GAP_MS) return { ...session, lastBeatAt: event.at };
      return { ...session, activeMs: elapsedMs(session, event.at), runningSince: event.at, lastBeatAt: event.at };
    }
    case 'TAB_CONNECTED': {
      const connected: ActiveSession = {
        ...session,
        tabId: event.tabId,
        tabStatus: 'connected',
        lastUrl: event.url,
      };
      // A pause we caused ends when its cause ends. A pause the user chose never does.
      return AUTO_PAUSES.has(session.pauseReason) ? run(connected, event.at) : connected;
    }
    case 'TAB_LOST': {
      const base = session.phase === 'running' ? pause(session, event.at, event.reason) : session;
      return {
        ...base,
        tabStatus: 'disconnected',
        tabId: event.reason === 'tab_closed' ? null : base.tabId,
        current: null,
      };
    }
    case 'BROWSER_RESTARTED': {
      // Tab IDs do not survive a restart, and time while Chrome was closed does not count.
      const base = session.phase === 'running' ? pause(session, session.lastBeatAt, 'browser_restart') : session;
      return { ...base, tabId: null, tabStatus: 'disconnected', current: null };
    }
    case 'VIDEO':
      return { ...session, current: event.video };
    case 'REVIEWED': {
      if (session.reviewedIds.includes(event.videoId)) return session;
      const reviewedIds = [...session.reviewedIds, event.videoId];
      return {
        ...session,
        reviewedIds,
        targetReached: reviewedIds.length >= session.config.videoTarget,
        current:
          session.current?.videoId === event.videoId ? { ...session.current, reviewed: true } : session.current,
      };
    }
    case 'SAVED': {
      const others = session.savedIds.filter((id) => id !== event.videoId);
      return { ...session, savedIds: event.saved ? [...others, event.videoId] : others };
    }
    case 'REMINDED':
      return { ...session, remindersSent: session.remindersSent + 1 };
  }
}

export function timeLimitMs(session: ActiveSession): number {
  return session.config.durationMin * 60_000;
}

export function isTimeUp(session: ActiveSession, at: number): boolean {
  return elapsedMs(session, at) >= timeLimitMs(session);
}

export function isReminderDue(session: ActiveSession, at: number): boolean {
  const every = session.config.reminderMin * 60_000;
  return every > 0 && session.phase === 'running' && elapsedMs(session, at) >= every * (session.remindersSent + 1);
}

export function outcomeOf(session: ActiveSession, at: number): SessionOutcome {
  return session.targetReached || isTimeUp(session, at) ? 'completed' : 'ended_early';
}

export function toRecord(session: ActiveSession, at: number): SessionRecord {
  return {
    id: session.id,
    profileId: session.profileId,
    name: session.name,
    config: session.config,
    startedAt: session.startedAt,
    endedAt: at,
    activeMs: Math.min(elapsedMs(session, at), timeLimitMs(session)),
    outcome: outcomeOf(session, at),
    reviewedCount: session.reviewedIds.length,
    savedCount: session.savedIds.length,
  };
}
