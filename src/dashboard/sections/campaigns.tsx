import { ClipboardList, ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { CampaignDraft } from '../../core/messages.ts';
import { cleanUrl } from '../../core/sanitize.ts';
import { dueText } from '../../core/time.ts';
import type { Campaign, CampaignRequirement, CampaignStatus } from '../../core/types.ts';
import { Button, Field, IconButton, Segmented, TagInput, TextArea, TextInput } from '../../ui/components/controls.tsx';
import { ConfirmDialog, Dialog, EmptyState, PageHeader } from '../../ui/components/layout.tsx';
import { useAppState, useCommand, useToast } from '../../ui/hooks/state.tsx';

const STATUSES: { value: CampaignStatus; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'closed', label: 'Closed' },
];
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const soonest = (a: Campaign, b: Campaign) => (a.deadline ?? Infinity) - (b.deadline ?? Infinity) || b.createdAt - a.createdAt;

export function CampaignsSection() {
  const { campaigns } = useAppState();
  const [filter, setFilter] = useState<CampaignStatus>('active');
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null);
  const shown = campaigns.filter((c) => c.status === filter).sort(soonest);
  return (
    <>
      <PageHeader title="Campaigns">
        {campaigns.length > 0 && <Button tone="primary" icon={Plus} onClick={() => setEditing('new')}>Add campaign</Button>}
      </PageHeader>
      {campaigns.length === 0 ? (
        <EmptyState icon={ClipboardList} title="No campaigns yet" text="Copy a clipping campaign's details from Whop to track its requirements, source creators and deadline here.">
          <Button tone="primary" icon={Plus} onClick={() => setEditing('new')}>Add campaign</Button>
        </EmptyState>
      ) : (
        <>
          <div className="mb-4"><Segmented label="Campaign status" value={filter} options={STATUSES} onChange={setFilter} /></div>
          {shown.length === 0 && <p className="border-y py-4 text-muted">No {filter} campaigns.</p>}
          <ul className="flex flex-col gap-3">
            {shown.map((campaign) => <CampaignRow key={campaign.id} campaign={campaign} onEdit={() => setEditing(campaign)} />)}
          </ul>
        </>
      )}
      {editing && <CampaignDialog campaign={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function CampaignRow({ campaign, onEdit }: { campaign: Campaign; onEdit: () => void }) {
  const command = useCommand();
  const [deleting, setDeleting] = useState(false);
  const due = campaign.deadline !== null ? dueText(campaign.deadline, Date.now()) : null;
  const tone = campaign.status !== 'active' || !due || due.tone === 'later' ? 'text-muted' : due.tone === 'late' ? 'text-bad' : 'text-warn';
  const toggle = (id: string) =>
    command('campaign/save', { ...campaign, requirements: campaign.requirements.map((r) => (r.id === id ? { ...r, done: !r.done } : r)) });
  return (
    <li data-testid="campaign" className="rounded-lg border bg-surface">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3 px-6 py-4">
        <div className="min-w-60 flex-1">
          <h2 className="text-md font-semibold">{campaign.name}</h2>
          <p className="text-muted">{[campaign.payout, campaign.creators.length > 0 && `sources: ${campaign.creators.join(', ')}`].filter(Boolean).join(', ') || 'No payout or sources added'}</p>
        </div>
        <div className="sm:text-right">
          <p className={`font-medium ${tone}`}>{due?.text ?? 'No deadline'}</p>
          {campaign.deadline !== null && <p className="text-xs text-muted">{dateTime.format(campaign.deadline)}</p>}
        </div>
        <div className="flex">
          <IconButton icon={Pencil} label={`Edit ${campaign.name}`} onClick={onEdit} />
          <IconButton icon={Trash2} label={`Delete ${campaign.name}`} onClick={() => setDeleting(true)} />
        </div>
      </div>
      {campaign.requirements.length > 0 && (
        <fieldset className="border-t px-6 py-3">
          <legend className="sr-only">Requirements</legend>
          {campaign.requirements.map((item) => (
            <label key={item.id} className="flex min-h-8 items-center gap-3">
              <input type="checkbox" checked={item.done} onChange={() => void toggle(item.id)} className="size-4 shrink-0 accent-accent" />
              <span className={item.done ? 'text-muted line-through' : ''}>{item.text}</span>
            </label>
          ))}
        </fieldset>
      )}
      {campaign.notes && <p className="border-t px-6 py-3 whitespace-pre-wrap text-muted">{campaign.notes}</p>}
      {(campaign.campaignUrl || campaign.submissionUrl) && (
        <div className="flex flex-wrap gap-6 border-t px-6 py-3">
          {campaign.campaignUrl && <OutLink href={campaign.campaignUrl}>View campaign</OutLink>}
          {campaign.submissionUrl && <OutLink href={campaign.submissionUrl}>Submit clips</OutLink>}
        </div>
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${campaign.name}?`}
          text="This removes the campaign and its checklist from ClipPilot. Nothing changes on Whop. It cannot be undone."
          action="Delete campaign"
          onClose={() => setDeleting(false)}
          onConfirm={() => command('campaign/delete', { id: campaign.id })}
        />
      )}
    </li>
  );
}

function OutLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-accent-text hover:underline">
      {children}<ExternalLink size={14} aria-hidden />
    </a>
  );
}

const toLocalInput = (at: number | null) => (at === null ? '' : new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
const badUrl = (value: string) => (value.trim() && !cleanUrl(value) ? 'Enter a full link that starts with https://' : undefined);

function CampaignDialog({ campaign, onClose }: { campaign?: Campaign; onClose: () => void }) {
  const command = useCommand();
  const toast = useToast();
  const [draft, setDraft] = useState<CampaignDraft>(() => campaign ?? { name: '', payout: '', requirements: [], creators: [], campaignUrl: '', submissionUrl: '', deadline: null, status: 'active', notes: '' });
  const [requirement, setRequirement] = useState('');
  const [tried, setTried] = useState(false);
  const patch = (change: Partial<CampaignDraft>) => setDraft((before) => ({ ...before, ...change }));
  const setRequirements = (requirements: CampaignRequirement[]) => patch({ requirements });
  const pending = (): CampaignRequirement[] => (requirement.trim() ? [{ id: crypto.randomUUID(), text: requirement.trim(), done: false }] : []);
  const addRequirement = () => {
    setRequirements([...draft.requirements, ...pending()]);
    setRequirement('');
  };
  const save = async () => {
    setTried(true);
    if (!draft.name.trim() || badUrl(draft.campaignUrl) || badUrl(draft.submissionUrl)) return;
    if (await command('campaign/save', { ...draft, requirements: [...draft.requirements, ...pending()] })) {
      toast(campaign ? 'Campaign saved' : 'Campaign added');
      onClose();
    }
  };
  return (
    <Dialog wide title={campaign ? 'Edit campaign' : 'Add campaign'} onClose={onClose} onSubmit={() => void save()} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" type="submit">{campaign ? 'Save changes' : 'Add campaign'}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Campaign name" error={tried && !draft.name.trim() ? 'Give the campaign a name.' : undefined}>
          {(field) => <TextInput {...field} autoFocus value={draft.name} placeholder="Example: Founder podcast clips" onChange={(e) => patch({ name: e.target.value })} />}
        </Field>
        <Field label="Payout (optional)">
          {(field) => <TextInput {...field} value={draft.payout} placeholder="Example: $2 per 1,000 views" onChange={(e) => patch({ payout: e.target.value })} />}
        </Field>
        <Field label="Deadline (optional)">
          {(field) => <TextInput {...field} type="datetime-local" value={toLocalInput(draft.deadline)} onChange={(e) => patch({ deadline: e.target.value ? new Date(e.target.value).getTime() : null })} />}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="font-medium" aria-hidden>Status</span>
          <Segmented label="Status" value={draft.status} options={STATUSES} onChange={(status) => patch({ status })} />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Field label="Requirements" hint="Press Enter after each one.">
          {(field) => (
            <div className="flex gap-2">
              <TextInput {...field} value={requirement} maxLength={300} placeholder="Example: 20 to 60 seconds long" onChange={(e) => setRequirement(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && requirement.trim()) { e.preventDefault(); addRequirement(); } }} />
              <Button size="lg" onClick={addRequirement} disabled={!requirement.trim()}>Add</Button>
            </div>
          )}
        </Field>
        {draft.requirements.length > 0 && (
          <ul className="divide-y border-y">
            {draft.requirements.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-2 py-1">
                <span className="min-w-0 wrap-break-word">{item.text}</span>
                <IconButton icon={X} label={`Remove requirement: ${item.text}`} onClick={() => setRequirements(draft.requirements.filter((r) => r.id !== item.id))} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <Field label="Source creators" hint="Press Enter or type a comma after each one.">
        {(field) => <TagInput {...field} values={draft.creators} placeholder="Example: Diary of a CEO" onChange={(creators) => patch({ creators })} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Campaign link (optional)" error={tried ? badUrl(draft.campaignUrl) : undefined}>
          {(field) => <TextInput {...field} type="url" maxLength={2000} value={draft.campaignUrl} placeholder="https://whop.com/..." onChange={(e) => patch({ campaignUrl: e.target.value })} />}
        </Field>
        <Field label="Submission link (optional)" error={tried ? badUrl(draft.submissionUrl) : undefined}>
          {(field) => <TextInput {...field} type="url" maxLength={2000} value={draft.submissionUrl} placeholder="https://whop.com/..." onChange={(e) => patch({ submissionUrl: e.target.value })} />}
        </Field>
      </div>
      <Field label="Notes (optional)">
        {(field) => <TextArea {...field} value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} />}
      </Field>
    </Dialog>
  );
}
