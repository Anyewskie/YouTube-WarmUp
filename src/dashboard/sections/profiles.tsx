import { Copy, History, Pencil, Plus, Trash2, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_PREFERENCES } from '../../core/defaults.ts';
import type { ProfileDraft } from '../../core/messages.ts';
import { span } from '../../core/time.ts';
import type { Profile } from '../../core/types.ts';
import * as db from '../../data/db.ts';
import { Button, FORMATS, Field, IconButton, TextInput } from '../../ui/components/controls.tsx';
import { ConfirmDialog, Dialog, EmptyState, LoadError, PageHeader } from '../../ui/components/layout.tsx';
import { useAppState, useCommand, useHistory, useToast } from '../../ui/hooks/state.tsx';
import { PreferencesFields } from '../preferencesFields.tsx';
import { go } from '../router.ts';

/** Editing lives in the URL ("#/profiles/new", "#/profiles/<id>"), so other pages can link to it. */
export function ProfilesSection({ param }: { param: string | null }) {
  const { profiles, session } = useAppState();
  const command = useCommand();
  const [deleting, setDeleting] = useState<Profile | null>(null);
  const history = useHistory(() => db.list('sessions'), []);
  const editing = param && param !== 'new' ? profiles.find((p) => p.id === param) : undefined;

  return (
    <>
      <PageHeader title="Profiles">
        {profiles.length > 0 && <Button tone="primary" icon={Plus} onClick={() => go('profiles', 'new')}>New profile</Button>}
      </PageHeader>
      {history.failed && <div className="mb-4"><LoadError retry={history.retry} /></div>}
      {profiles.length === 0 ? (
        <EmptyState icon={UsersRound} title="No profiles yet" text="Make one profile for each channel or niche you clip for. Each keeps its own preferences, queue and history.">
          <Button tone="primary" icon={Plus} onClick={() => go('profiles', 'new')}>Create profile</Button>
        </EmptyState>
      ) : (
        <ul className="divide-y rounded-lg border bg-surface">
          {profiles.map((profile) => {
            const sessions = history.data?.filter((s) => s.profileId === profile.id) ?? [];
            const time = sessions.reduce((sum, s) => sum + s.activeMs, 0);
            const format = FORMATS.find((f) => f.value === profile.format)?.label;
            return (
              <li key={profile.id} data-testid="profile" className="flex flex-wrap items-center gap-x-6 gap-y-3 px-6 py-4">
                <div className="min-w-60 flex-1">
                  <h2 className="truncate text-md font-semibold">{profile.name}</h2>
                  <p className="truncate text-muted">{[profile.niche, profile.channel && `for ${profile.channel}`].filter(Boolean).join(', ') || 'No niche set'}</p>
                  <p className="mt-1 truncate text-xs text-muted">{[format, `${profile.durationMin} min`, `${profile.videoTarget} videos`, ...profile.keywords].join(', ')}</p>
                </div>
                <p className="text-xs text-muted tabular-nums">{sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}, {span(time)}</p>
                <div className="flex">
                  <IconButton icon={History} label={`History of ${profile.name}`} onClick={() => go('history', profile.id)} />
                  <IconButton icon={Pencil} label={`Edit ${profile.name}`} onClick={() => go('profiles', profile.id)} />
                  <IconButton icon={Copy} label={`Duplicate ${profile.name}`} onClick={() => command('profile/duplicate', { id: profile.id })} />
                  <IconButton icon={Trash2} label={session?.profileId === profile.id ? 'Stop the session to delete this profile' : `Delete ${profile.name}`} disabled={session?.profileId === profile.id} onClick={() => setDeleting(profile)} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {(param === 'new' || editing) && <ProfileDialog key={param} profile={editing} onClose={() => go('profiles')} />}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          text="This also deletes the profile's queue, saved videos and research history. It cannot be undone."
          action="Delete profile"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            if (await command('profile/delete', { id: deleting.id })) setDeleting(null);
          }}
        />
      )}
    </>
  );
}

function ProfileDialog({ profile, onClose }: { profile?: Profile; onClose: () => void }) {
  const command = useCommand();
  const toast = useToast();
  const [draft, setDraft] = useState<ProfileDraft>(() => profile ?? { ...DEFAULT_PREFERENCES, name: '', channel: '' });
  const [tried, setTried] = useState(false);
  const patch = (change: Partial<ProfileDraft>) => setDraft((before) => ({ ...before, ...change }));
  const save = async () => {
    setTried(true);
    if (!draft.name.trim()) return;
    if (await command('profile/save', draft)) {
      toast(profile ? 'Profile saved' : 'Profile created');
      onClose();
    }
  };
  return (
    <Dialog wide title={profile ? 'Edit profile' : 'New profile'} onClose={onClose} onSubmit={() => void save()} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" type="submit">{profile ? 'Save changes' : 'Create profile'}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Profile name" error={tried && !draft.name.trim() ? 'Give the profile a name.' : undefined}>
          {(field) => <TextInput {...field} autoFocus value={draft.name} placeholder="Example: Business clips" onChange={(e) => patch({ name: e.target.value })} />}
        </Field>
        <Field label="Your channel (optional)">
          {(field) => <TextInput {...field} value={draft.channel} placeholder="Example: @yourchannel" onChange={(e) => patch({ channel: e.target.value })} />}
        </Field>
      </div>
      <PreferencesFields value={draft} onChange={patch} />
    </Dialog>
  );
}
