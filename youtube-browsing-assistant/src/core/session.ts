/** The one browsing session. No session is stored as null. Pure functions, no Chrome APIs. */
export interface Session {
  id: string;
  tabId: number;
  phase: 'running' | 'paused';
  durationMs: number;
  /** When the session expires. Null while paused. */
  endsAt: number | null;
  /** Time left at the moment of pausing. Only meaningful while paused. */
  leftMs: number;
}

export function createSession(id: string, tabId: number, durationMin: number, now: number): Session {
  const durationMs = durationMin * 60_000;
  return { id, tabId, phase: 'running', durationMs, endsAt: now + durationMs, leftMs: durationMs };
}

export function timeLeft(session: Session, now: number): number {
  return Math.max(0, session.endsAt === null ? session.leftMs : session.endsAt - now);
}

export function pauseSession(session: Session, now: number): Session {
  if (session.phase === 'paused') return session;
  return { ...session, phase: 'paused', leftMs: timeLeft(session, now), endsAt: null };
}

export function resumeSession(session: Session, now: number): Session {
  if (session.phase === 'running') return session;
  return { ...session, phase: 'running', endsAt: now + session.leftMs };
}

export function isExpired(session: Session, now: number): boolean {
  return session.phase === 'running' && timeLeft(session, now) <= 0;
}

/** 65000 → "1:05", 3725000 → "1:02:05". Rounds up so the clock reaches 0:00 exactly at the end. */
export function clock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
