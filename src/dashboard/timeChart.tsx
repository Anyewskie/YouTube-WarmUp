import { type KeyboardEvent, useState } from 'react';
import { span } from '../core/time.ts';

export interface DayTotal {
  day: number;
  ms: number;
}

const short = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const long = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
const STEPS_MIN = [5, 10, 15, 30, 60, 120, 180, 240, 360, 480, 720, 1440];

/** Research time per day. One series, so no legend. Hover, or focus and use the arrow keys, for values. */
export function TimeChart({ days }: { days: DayTotal[] }) {
  const [active, setActive] = useState<number | null>(null);
  const peak = Math.max(...days.map((d) => d.ms));
  const top = (STEPS_MIN.find((minutes) => minutes * 60_000 >= peak) ?? 1440) * 60_000;
  const last = days.length - 1;

  const onKeyDown = (event: KeyboardEvent) => {
    const from = active ?? last;
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setActive(Math.min(last, Math.max(0, to)));
  };
  const shown = active === null ? null : days[active]!;

  return (
    <figure className="min-w-0">
      <div
        role="group"
        aria-label="Research time per day, last 14 days. Use the arrow keys to read each day."
        tabIndex={0}
        onKeyDown={onKeyDown}
        onFocus={(event) => event.currentTarget.matches(':focus-visible') && setActive(last)}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        className="relative rounded-sm"
      >
        <div className="flex justify-between border-b pb-1 text-xs text-faint"><span>{span(top)}</span></div>
        <div className="flex h-32 items-end border-b border-control">
          {days.map(({ day, ms }, index) => (
            <div key={day} onPointerEnter={() => setActive(index)} className="flex h-full flex-1 items-end justify-center px-px">
              <div
                data-bar
                className={`w-full max-w-6 rounded-t-sm transition-colors duration-100 ${index === active ? 'bg-accent-text' : 'bg-accent'}`}
                style={{ height: ms > 0 ? `max(2px, ${(ms / top) * 100}%)` : 0 }}
              />
            </div>
          ))}
        </div>
        {shown && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-md border border-control bg-raised px-3 py-2 whitespace-nowrap shadow-lg"
            style={active! > last / 2 ? { right: `${((last - active! + 1) / days.length) * 100}%` } : { left: `${((active! + 1) / days.length) * 100}%` }}
          >
            <p className="font-semibold">{shown.ms ? span(shown.ms) : 'No research'}</p>
            <p className="text-xs text-muted">{long.format(shown.day)}</p>
          </div>
        )}
        <p role="status" className="sr-only">{shown && `${long.format(shown.day)}: ${shown.ms ? span(shown.ms) : 'no research'}`}</p>
      </div>
      <div aria-hidden className="mt-1.5 flex justify-between text-xs text-muted">
        <span>{short.format(days[0]!.day)}</span>
        <span>Today</span>
      </div>
      <table className="sr-only">
        <caption>Research time per day</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Time</th></tr></thead>
        <tbody>{days.map(({ day, ms }) => <tr key={day}><th scope="row">{long.format(day)}</th><td>{span(ms)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
