import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { type CommandMap, type CommandType, send } from '../../core/messages.ts';
import type { ActiveSession, ThemePreference } from '../../core/types.ts';
import { elapsedMs } from '../../core/sessionMachine.ts';
import { type LocalState, subscribeState } from '../../data/state.ts';

const StateContext = createContext<LocalState | null>(null);

export function useAppState(): LocalState {
  const state = useContext(StateContext);
  if (!state) throw new Error('useAppState needs AppProvider');
  return state;
}

function applyTheme(theme: ThemePreference): () => void {
  const light = matchMedia('(prefers-color-scheme: light)');
  const apply = () => {
    document.documentElement.dataset.theme = theme === 'system' ? (light.matches ? 'light' : 'dark') : theme;
  };
  apply();
  if (theme !== 'system') return () => undefined;
  light.addEventListener('change', apply);
  return () => light.removeEventListener('change', apply);
}

/** Loads state, keeps it live, applies the theme and hosts toasts. Children render once data is ready. */
export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LocalState | null>(null);
  useEffect(() => subscribeState(setState), []);
  const theme = state?.settings.theme;
  useEffect(() => (theme ? applyTheme(theme) : undefined), [theme]);
  if (!state) return null;
  return (
    <StateContext value={state}>
      <ToastProvider>{children}</ToastProvider>
    </StateContext>
  );
}

/* ---------- Toasts ---------- */

interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
}
const ToastContext = createContext<(text: string, tone?: Toast['tone']) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);

function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const show = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = nextId.current++;
    setToasts((list) => [...list, { id, text, tone }].slice(-3));
    window.setTimeout(() => setToasts((list) => list.filter((toast) => toast.id !== id)), tone === 'error' ? 7000 : 4000);
  }, []);
  return (
    <ToastContext value={show}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2">
        {toasts.map((toast) => (
          <p key={toast.id} className={`max-w-md rounded-md border bg-raised px-4 py-2 shadow-lg ${toast.tone === 'error' ? 'border-bad text-bad' : 'border-control'}`}>
            {toast.text}
          </p>
        ))}
      </div>
    </ToastContext>
  );
}

/* ---------- Commands and history ---------- */

/** Sends a command. Failures show as a toast and resolve to false, so callers never need try/catch. */
export function useCommand() {
  const toast = useToast();
  return useCallback(
    async <T extends CommandType>(type: T, ...payload: CommandMap[T]['in'] extends null ? [] : [CommandMap[T]['in']]): Promise<{ data: CommandMap[T]['out'] } | false> => {
      try {
        return { data: await send(type, ...payload) };
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Something went wrong. Try again.', 'error');
        return false;
      }
    },
    [toast],
  );
}

export interface History<T> {
  data: T | null;
  failed: boolean;
  retry: () => void;
}

/** Runs an IndexedDB query and repeats it whenever the service worker reports new history. */
export function useHistory<T>(query: () => Promise<T>, deps: unknown[]): History<T> {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const retry = useCallback(() => setRound((n) => n + 1), []);

  useEffect(() => {
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && 'historyRev' in changes) retry();
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, [retry]);

  useEffect(() => {
    let current = true;
    query().then(
      (result) => {
        if (!current) return;
        setData(result);
        setFailed(false);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
    // The query is identified by its deps, like useMemo.
  }, [...deps, round]);

  return { data, failed, retry };
}

/** Elapsed session time, repainted each second only while the session runs. */
export function useElapsed(session: ActiveSession): number {
  const [now, setNow] = useState(Date.now);
  const running = session.phase === 'running';
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const timer = window.setInterval(() => document.visibilityState === 'visible' && setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return elapsedMs(session, Math.max(now, session.runningSince ?? 0));
}
