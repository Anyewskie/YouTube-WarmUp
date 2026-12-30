/** 125 → "2:05", 3725 → "1:02:05". */
export function clock(totalSeconds: number): string {
  const total = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** Milliseconds → "6h 24m", "18m" or "40s". */
export function span(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return `${Math.floor(ms / 1000)}s`;
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/** Local midnight at the start of the day containing `at`. */
export function dayStart(at: number): number {
  return new Date(at).setHours(0, 0, 0, 0);
}

/** The start of each of the last `days` days, oldest first. Correct across clock changes. */
export function lastDays(days: number, now: number): number[] {
  const today = new Date(now);
  return Array.from({ length: days }, (_, i) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - i)).getTime(),
  );
}

/** Plain-language distance to a deadline, in calendar days. */
export function dueText(deadline: number, now: number): { text: string; tone: 'late' | 'soon' | 'later' } {
  const days = Math.round((dayStart(deadline) - dayStart(now)) / 86_400_000);
  if (deadline < now) return { text: days === 0 ? 'Ended today' : `Ended ${-days} ${days === -1 ? 'day' : 'days'} ago`, tone: 'late' };
  if (days === 0) return { text: 'Due today', tone: 'soon' };
  if (days === 1) return { text: 'Due tomorrow', tone: 'soon' };
  return { text: `Due in ${days} days`, tone: days <= 3 ? 'soon' : 'later' };
}
