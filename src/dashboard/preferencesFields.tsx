import { LIMITS } from '../core/defaults.ts';
import type { ResearchPreferences } from '../core/types.ts';
import { FORMATS, Field, NumberInput, Segmented, TagInput, TextInput } from '../ui/components/controls.tsx';

/** The research settings shared by profiles (as defaults) and sessions (as a one-off choice). */
export function PreferencesFields({ value, onChange }: { value: ResearchPreferences; onChange: (patch: Partial<ResearchPreferences>) => void }) {
  return (
    <>
      <Field label="Target niche">
        {(field) => <TextInput {...field} value={value.niche} placeholder="Example: founder interviews" onChange={(e) => onChange({ niche: e.target.value })} />}
      </Field>
      <Field label="Keywords" hint="Press Enter or type a comma after each one.">
        {(field) => <TagInput {...field} values={value.keywords} placeholder="Example: startup, pricing" onChange={(keywords) => onChange({ keywords })} />}
      </Field>
      <Field label="Target creators" hint="Channel names as they appear on YouTube.">
        {(field) => <TagInput {...field} values={value.creators} placeholder="Example: My First Million" onChange={(creators) => onChange({ creators })} />}
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="font-medium" aria-hidden>Preferred format</span>
        <Segmented label="Preferred format" value={value.format} options={FORMATS} onChange={(format) => onChange({ format })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Duration (min)" hint={`${LIMITS.durationMin.min} to ${LIMITS.durationMin.max}`}>
          {(field) => <NumberInput {...field} value={value.durationMin} {...LIMITS.durationMin} onChange={(durationMin) => onChange({ durationMin })} />}
        </Field>
        <Field label="Videos to review" hint={`${LIMITS.videoTarget.min} to ${LIMITS.videoTarget.max}`}>
          {(field) => <NumberInput {...field} value={value.videoTarget} {...LIMITS.videoTarget} onChange={(videoTarget) => onChange({ videoTarget })} />}
        </Field>
        <Field label="Remind me every (min)" hint="0 turns reminders off">
          {(field) => <NumberInput {...field} value={value.reminderMin} {...LIMITS.reminderMin} onChange={(reminderMin) => onChange({ reminderMin })} />}
        </Field>
      </div>
    </>
  );
}

export function pickPreferences({ niche, keywords, creators, format, durationMin, videoTarget, reminderMin }: ResearchPreferences): ResearchPreferences {
  return { niche, keywords, creators, format, durationMin, videoTarget, reminderMin };
}
