import type { ResearchPreferences, Settings } from './types.ts';

export const DEFAULT_PREFERENCES: ResearchPreferences = {
  niche: '',
  keywords: [],
  creators: [],
  format: 'mixed',
  durationMin: 30,
  videoTarget: 10,
  reminderMin: 0,
};

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  showPanel: true,
  highlightMatches: true,
  reviewAfterSec: 30,
  notifyReminders: false,
  notifySessionEnd: false,
  notifyDeadlines: false,
};

export const LIMITS = {
  queue: 200,
  list: 30,
  text: 120,
  note: 1000,
  durationMin: { min: 5, max: 480 },
  videoTarget: { min: 1, max: 200 },
  reminderMin: { min: 0, max: 240 },
  reviewAfterSec: { min: 5, max: 600 },
} as const;
