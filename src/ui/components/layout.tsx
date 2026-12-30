import { type LucideIcon, X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import type { ActiveSession, VideoKind, VideoRef } from '../../core/types.ts';
import { thumbnailUrl } from '../../core/youtube.ts';
import { clock } from '../../core/time.ts';
import { Button, IconButton } from './controls.tsx';

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-6 flex min-h-9 flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
      <h2 className="text-md font-semibold">{children}</h2>
      {action}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed px-6 py-8">
      <Icon size={24} className="text-faint" aria-hidden />
      <div>
        <p className="text-md font-semibold">{title}</p>
        <p className="mt-1 max-w-prose text-muted">{text}</p>
      </div>
      {children}
    </div>
  );
}

export function LoadError({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-4 rounded-lg border px-6 py-4">
      <p>Your history could not be read. Nothing was deleted.</p>
      <Button onClick={retry}>Try again</Button>
    </div>
  );
}

export function Dialog({ title, onClose, children, footer, onSubmit, wide }: { title: string; onClose: () => void; children: ReactNode; footer: ReactNode; onSubmit?: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }} className={`max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] rounded-lg border bg-surface ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
      <form noValidate onSubmit={(event) => { event.preventDefault(); onSubmit?.(); }} className="flex max-h-[calc(100dvh-34px)] flex-col">
        <header className="flex items-center justify-between gap-4 py-3 pr-3 pl-6">
          <h2 id={titleId} className="text-md font-semibold">{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>
        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 py-2">{children}</div>
        <footer className="flex justify-end gap-2 px-6 py-4">{footer}</footer>
      </form>
    </dialog>
  );
}

export function ConfirmDialog({ title, text, action, onConfirm, onClose }: { title: string; text: string; action: string; onConfirm: () => Promise<unknown>; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose} footer={<><Button onClick={onClose}>Keep</Button><Button tone="danger" onClick={onConfirm}>{action}</Button></>}>
      <p className="text-muted">{text}</p>
    </Dialog>
  );
}

const PAUSE_TEXT = {
  user: 'Paused',
  tab_closed: 'Paused, research tab closed',
  left_youtube: 'Paused, tab left YouTube',
  browser_restart: 'Paused, Chrome was closed',
} as const;

export function SessionStatus({ session }: { session: ActiveSession }) {
  const running = session.phase === 'running';
  return (
    <span className="flex items-center gap-2 font-medium">
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${running ? 'bg-good' : 'bg-warn'}`} />
      {running ? 'Running' : PAUSE_TEXT[session.pauseReason ?? 'user']}
    </span>
  );
}

export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const percent = Math.min(100, max > 0 ? (value / max) * 100 : 0);
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} className="h-1 overflow-hidden rounded-full bg-line">
      <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
    </div>
  );
}

export function Thumbnail({ videoId, className = 'w-20' }: { videoId: string; className?: string }) {
  return (
    <img
      src={thumbnailUrl(videoId)}
      alt=""
      loading="lazy"
      decoding="async"
      onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }}
      className={`aspect-video shrink-0 rounded-sm bg-hover object-cover ${className}`}
    />
  );
}

export const kindLabel = (kind: VideoKind) => (kind === 'short' ? 'Short' : 'Video');

export function VideoText({ video, detail }: { video: VideoRef; detail?: string }) {
  const facts = [video.channel, video.kind === 'short' ? 'Short' : video.durationSec ? clock(video.durationSec) : '', detail].filter(Boolean);
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate font-medium" title={video.title}>{video.title || 'Untitled video'}</p>
      <p className="truncate text-xs text-muted">{facts.join(', ')}</p>
    </div>
  );
}

export function Brand() {
  return (
    <span className="flex items-center gap-2 text-md font-semibold">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-accent-text" aria-hidden>
        <path d="M10.029 4.285A2 2 0 0 0 7 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432zM3 4v16" />
      </svg>
      <span>ClipPilot</span>
    </span>
  );
}
