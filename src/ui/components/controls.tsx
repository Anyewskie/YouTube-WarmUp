import { type LucideIcon, X } from 'lucide-react';
import { type ComponentProps, type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import type { FormatPreference } from '../../core/types.ts';

const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ');

/* ---------- Buttons ---------- */

const BUTTON = {
  primary: 'bg-accent text-white font-semibold hover:bg-accent-hover',
  secondary: 'bg-hover font-medium hover:ring-1 hover:ring-inset hover:ring-control',
  outline: 'border border-control font-medium hover:bg-hover',
  danger: 'border border-bad text-bad font-medium hover:bg-hover',
} as const;

interface ButtonProps extends Omit<ComponentProps<'button'>, 'onClick'> {
  tone?: keyof typeof BUTTON;
  size?: 'md' | 'lg';
  icon?: LucideIcon;
  iconAfter?: LucideIcon;
  /** Return a promise and the button blocks repeat clicks until it settles. */
  onClick?: () => unknown;
}

function useBusy(onClick?: () => unknown) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = async () => {
    if (!onClick || lock.current) return;
    const outcome = onClick();
    if (!(outcome instanceof Promise)) return;
    lock.current = true;
    setBusy(true);
    try {
      await outcome;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return { busy, run };
}

export function Button({ tone = 'secondary', size = 'md', icon: Icon, iconAfter: After, onClick, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  const { busy, run } = useBusy(onClick);
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={type === 'submit' && !onClick ? undefined : () => void run()}
      className={cx('inline-flex shrink-0 items-center justify-center gap-2 rounded-md px-4 whitespace-nowrap transition-colors duration-100 disabled:opacity-45', size === 'lg' ? 'h-10' : 'h-9', BUTTON[tone], className)}
    >
      {Icon && <Icon size={16} aria-hidden />}
      {children}
      {After && <After size={16} aria-hidden />}
    </button>
  );
}

interface IconButtonProps extends Omit<ComponentProps<'button'>, 'onClick' | 'children'> {
  icon: LucideIcon;
  label: string;
  outlined?: boolean;
  onClick?: () => unknown;
}

export function IconButton({ icon: Icon, label, outlined, onClick, className, disabled, ...rest }: IconButtonProps) {
  const { busy, run } = useBusy(onClick);
  const pressed = rest['aria-pressed'] === true;
  return (
    <button
      type="button"
      title={label}
      {...rest}
      aria-label={label}
      disabled={disabled || busy}
      onClick={() => void run()}
      className={cx('grid shrink-0 place-items-center rounded-md transition-colors duration-100 hover:bg-hover hover:text-ink disabled:pointer-events-none disabled:opacity-45', outlined ? 'size-10 border border-control text-ink' : 'size-8 text-muted', pressed && 'text-accent-text', className)}
    >
      <Icon size={16} aria-hidden fill={pressed ? 'currentColor' : 'none'} />
    </button>
  );
}

/* ---------- Form fields ---------- */

const INPUT = 'h-10 w-full rounded-md border border-control bg-bg px-3 placeholder:text-faint';

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode }) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">{label}</label>
      {children({ id, 'aria-describedby': note ? `${id}-note` : undefined, 'aria-invalid': error ? true : undefined })}
      {note && <p id={`${id}-note`} className={cx('text-xs', error ? 'text-bad' : 'text-muted')}>{note}</p>}
    </div>
  );
}

export function TextInput({ className, ...props }: ComponentProps<'input'>) {
  return <input maxLength={120} {...props} className={cx(INPUT, props['aria-invalid'] && 'border-bad', className)} />;
}

export function TextArea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea rows={3} maxLength={1000} {...props} className={cx(INPUT, 'h-auto min-h-20 resize-y py-2', className)} />;
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select {...props} className={cx(INPUT, 'pr-2', className)} />;
}

/** Keeps the raw text while typing, so clearing the field does not snap to a number. */
export function NumberInput({ value, onChange, min, max, ...props }: { value: number; onChange: (value: number) => void; min: number; max: number } & Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'min' | 'max'>) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <TextInput
      {...props}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        const next = event.target.valueAsNumber;
        if (Number.isInteger(next) && next >= min && next <= max) onChange(next);
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

export function TagInput({ id, values, onChange, placeholder, ...aria }: { id: string; values: string[]; onChange: (values: string[]) => void; placeholder?: string; 'aria-describedby'?: string }) {
  const [text, setText] = useState('');
  const add = () => {
    const known = new Set(values.map((v) => v.toLowerCase()));
    const fresh = text.split(',').map((t) => t.trim()).filter((t) => t && !known.has(t.toLowerCase()) && !!known.add(t.toLowerCase()));
    if (fresh.length) onChange([...values, ...fresh].slice(0, 30));
    setText('');
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      add();
    } else if (event.key === 'Backspace' && !text && values.length) onChange(values.slice(0, -1));
  };
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-control bg-bg p-1.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-text">
      {values.map((value) => (
        <span key={value} className="flex h-6.5 max-w-full items-center gap-1 rounded-sm bg-hover pl-2">
          <span className="truncate">{value}</span>
          <button type="button" aria-label={`Remove ${value}`} onClick={() => onChange(values.filter((v) => v !== value))} className="grid size-6 place-items-center text-muted hover:text-ink">
            <X size={12} aria-hidden />
          </button>
        </span>
      ))}
      <input id={id} {...aria} value={text} maxLength={120} placeholder={values.length ? '' : placeholder} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} onBlur={add} className="h-6.5 min-w-24 flex-1 bg-transparent px-1.5 outline-none placeholder:text-faint" />
    </div>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const name = useId();
  return (
    <fieldset className="flex h-10 w-fit max-w-full rounded-md border border-control p-1">
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label key={option.value} className="flex items-center rounded-sm px-3 font-medium text-muted transition-colors duration-100 hover:text-ink has-checked:bg-hover has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent-text">
          <input type="radio" name={name} className="sr-only" checked={value === option.value} onChange={() => onChange(option.value)} />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

export const FORMATS: { value: FormatPreference; label: string }[] = [
  { value: 'mixed', label: 'Mixed' },
  { value: 'shorts', label: 'Shorts' },
  { value: 'long', label: 'Long-form' },
];

export function Switch({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex min-h-14 items-center justify-between gap-6 py-2">
      <span className="flex flex-col gap-0.5">
        <span className="font-medium">{label}</span>
        {hint && <span className="text-muted">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className="relative h-5 w-9 shrink-0 rounded-full border border-control transition-colors duration-100 after:absolute after:top-0.5 after:left-0.5 after:size-3.5 after:rounded-full after:bg-control after:transition-transform peer-checked:border-accent peer-checked:bg-accent peer-checked:after:translate-x-4 peer-checked:after:bg-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-text peer-disabled:opacity-45" />
    </label>
  );
}
