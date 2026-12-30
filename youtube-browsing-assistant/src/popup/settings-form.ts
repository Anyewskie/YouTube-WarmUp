import { DEFAULTS, LIMITS, type NumericSetting, type Settings, sanitize } from '../core/settings.ts';
import { clock } from '../core/session.ts';

const seconds = (value: number) => (value < 60 ? `${value} s` : `${clock(value * 1000)} min`);

const GROUPS: { title: string; rows: { key: NumericSetting; label: string; show: (value: number) => string }[] }[] = [
  { title: 'Session', rows: [{ key: 'durationMin', label: 'Duration', show: (v) => `${v} min` }] },
  {
    title: 'Scrolling',
    rows: [
      { key: 'distancePct', label: 'Distance', show: (v) => `${v}% of the window` },
      { key: 'speed', label: 'Speed', show: (v) => `${v} px/s` },
      { key: 'pauseSec', label: 'Rest between scrolls', show: seconds },
      { key: 'variationPct', label: 'Randomness', show: (v) => (v ? `${v}%` : 'Off') },
    ],
  },
  {
    title: 'Shorts',
    rows: [
      { key: 'shortMaxSec', label: 'Longest watch', show: seconds },
      { key: 'quickSkipPct', label: 'Leave after about 2 s', show: (v) => (v ? `${v}%` : 'Never') },
    ],
  },
  {
    title: 'Videos',
    rows: [
      { key: 'watchMinSec', label: 'Shortest watch', show: seconds },
      { key: 'watchMaxSec', label: 'Longest watch', show: seconds },
    ],
  },
  {
    title: 'Likes',
    rows: [
      { key: 'likePromptPct', label: 'Chance to ask for a like', show: (v) => (v ? `${v}%` : 'Never') },
    ],
  },
];

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/** Builds the settings panel. `save` runs when the user lets go of a control. */
export function buildSettings(form: HTMLFormElement, initial: Settings, save: (settings: Settings) => void): void {
  let settings = initial;
  const paints: (() => void)[] = [];
  const paint = () => paints.forEach((run) => run());

  for (const { title, rows } of GROUPS) {
    form.append(make('h2', 'mt-4 mb-1 text-xs font-semibold text-muted first:mt-0', title));
    for (const { key, label, show } of rows) {
      const row = make('label', 'block py-1');
      const line = make('span', 'flex justify-between');
      const value = make('span', 'text-muted tabular-nums');
      const input = make('input', 'slider');
      Object.assign(input, { type: 'range', name: key, ...mapLimits(key) });
      line.append(make('span', '', label), value);
      row.append(line, input);
      form.append(row);

      input.addEventListener('input', () => {
        settings = { ...settings, [key]: input.valueAsNumber };
        // The shortest and longest watch push each other along instead of crossing.
        if (key === 'watchMinSec') settings.watchMaxSec = Math.max(settings.watchMaxSec, settings.watchMinSec);
        if (key === 'watchMaxSec') settings.watchMinSec = Math.min(settings.watchMinSec, settings.watchMaxSec);
        paint();
      });
      input.addEventListener('change', () => save(settings));
      paints.push(() => {
        const { min, max } = LIMITS[key];
        input.value = String(settings[key]);
        input.style.setProperty('--fill', `${((settings[key] - min) / (max - min)) * 100}%`);
        input.setAttribute('aria-valuetext', show(settings[key]));
        value.textContent = show(settings[key]);
      });
    }
  }

  const row = make('label', 'flex items-center justify-between py-2', 'Move on after watching');
  const toggle = make('input', 'switch');
  Object.assign(toggle, { type: 'checkbox', name: 'autoAdvance' });
  toggle.setAttribute('role', 'switch');
  toggle.addEventListener('change', () => {
    settings = { ...settings, autoAdvance: toggle.checked };
    save(settings);
  });
  paints.push(() => { toggle.checked = settings.autoAdvance; });
  row.append(toggle);

  const reset = make('button', 'btn btn-small mt-2 w-full', 'Reset settings');
  reset.type = 'button';
  reset.addEventListener('click', () => {
    settings = sanitize(DEFAULTS);
    paint();
    save(settings);
  });
  form.append(row, reset);
  form.addEventListener('submit', (event) => event.preventDefault());
  paint();
}

function mapLimits(key: NumericSetting) {
  const { min, max, step } = LIMITS[key];
  return { min: String(min), max: String(max), step: String(step) };
}
