import { useSyncExternalStore } from 'react';

export type Section = 'overview' | 'session' | 'profiles' | 'history' | 'campaigns' | 'settings';
const SECTIONS: readonly string[] = ['overview', 'session', 'profiles', 'history', 'campaigns', 'settings'];

/** Hash routes look like "#/history/<profile id>". The extension page itself never reloads. */
export function useRoute(): { section: Section; param: string | null } {
  const hash = useSyncExternalStore(
    (onChange) => {
      window.addEventListener('hashchange', onChange);
      return () => window.removeEventListener('hashchange', onChange);
    },
    () => location.hash,
  );
  const [name = '', param] = hash.replace(/^#\/?/, '').split('/');
  return { section: (SECTIONS.includes(name) ? name : 'overview') as Section, param: param || null };
}

export const go = (section: Section, param?: string) => {
  location.hash = `#/${section}${param ? `/${param}` : ''}`;
};
