/** Domain model shared by the service worker, content script and UI. No Chrome APIs here. */

export type VideoKind = 'video' | 'short';
export type FormatPreference = 'shorts' | 'long' | 'mixed';

/** What a user can configure for a session. Profiles store the same shape as defaults. */
export interface ResearchPreferences {
  niche: string;
  keywords: string[];
  creators: string[];
  format: FormatPreference;
  /** Time box in minutes. */
  durationMin: number;
  /** How many videos the user wants to review. */
  videoTarget: number;
  /** Minutes between check-in reminders. 0 turns them off. */
  reminderMin: number;
}

export interface Profile extends ResearchPreferences {
  id: string;
  name: string;
  /** The user's own channel this research feeds. Free text, never used to sign in. */
  channel: string;
  createdAt: number;
  updatedAt: number;
}

export interface VideoRef {
  videoId: string;
  kind: VideoKind;
  title: string;
  channel: string;
  durationSec: number | null;
}

/** A video read from the page the user is looking at. */
export interface Candidate extends VideoRef {
  meta: string;
}

export interface ScoredCandidate extends Candidate {
  score: number;
  reasons: string[];
}

export type QueueStatus = 'queued' | 'opened' | 'reviewed' | 'unavailable';
export type QueueSource = 'page' | 'link' | 'saved';

export interface QueueItem extends VideoRef {
  status: QueueStatus;
  source: QueueSource;
  addedAt: number;
  reasons: string[];
}

export type SessionPhase = 'running' | 'paused';
export type PauseReason = 'user' | 'tab_closed' | 'left_youtube' | 'browser_restart';
export type TabStatus = 'connected' | 'disconnected';

export interface CurrentVideo extends VideoRef {
  viewId: string;
  watchedSec: number;
  reviewed: boolean;
  unavailable: string | null;
}

/** The one live session. Absence (null) is the idle state. */
export interface ActiveSession {
  id: string;
  profileId: string;
  name: string;
  config: ResearchPreferences;
  phase: SessionPhase;
  pauseReason: PauseReason | null;
  startedAt: number;
  /** Active time banked before the current running stretch. */
  activeMs: number;
  /** When the current running stretch began. Null while paused. */
  runningSince: number | null;
  /** Last moment the extension was known to be alive and running. */
  lastBeatAt: number;
  tabId: number | null;
  tabStatus: TabStatus;
  lastUrl: string | null;
  current: CurrentVideo | null;
  reviewedIds: string[];
  savedIds: string[];
  targetReached: boolean;
  remindersSent: number;
}

export type SessionOutcome = 'completed' | 'ended_early';

export interface SessionRecord {
  id: string;
  profileId: string;
  name: string;
  config: ResearchPreferences;
  startedAt: number;
  endedAt: number;
  activeMs: number;
  outcome: SessionOutcome;
  reviewedCount: number;
  savedCount: number;
}

/** One genuine viewing of one video, measured from real playback. */
export interface ViewRecord extends VideoRef {
  id: string;
  sessionId: string;
  profileId: string;
  startedAt: number;
  lastAt: number;
  watchedSec: number;
  reviewed: 'watched' | 'manual' | null;
}

export interface SavedVideo extends VideoRef {
  /** `${profileId}:${videoId}` keeps saves independent per profile. */
  id: string;
  profileId: string;
  savedAt: number;
  note: string;
}

export type ActivityType =
  | 'session_started'
  | 'session_paused'
  | 'session_resumed'
  | 'session_completed'
  | 'session_ended'
  | 'target_reached'
  | 'video_opened'
  | 'video_reviewed'
  | 'video_saved'
  | 'video_unsaved'
  | 'video_unavailable'
  | 'user_liked'
  | 'user_subscribed';

export interface ActivityEvent {
  id: string;
  at: number;
  type: ActivityType;
  profileId: string;
  sessionId: string | null;
  videoId?: string;
  kind?: VideoKind;
  title?: string;
  detail?: string;
}

export type CampaignStatus = 'active' | 'submitted' | 'closed';

export interface CampaignRequirement {
  id: string;
  text: string;
  done: boolean;
}

export interface Campaign {
  id: string;
  name: string;
  payout: string;
  requirements: CampaignRequirement[];
  creators: string[];
  campaignUrl: string;
  submissionUrl: string;
  /** Epoch ms, or null when the campaign has no deadline. */
  deadline: number | null;
  status: CampaignStatus;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export type ThemePreference = 'dark' | 'light' | 'system';

export interface Settings {
  theme: ThemePreference;
  showPanel: boolean;
  highlightMatches: boolean;
  /** Seconds of real playback before a video counts as reviewed. */
  reviewAfterSec: number;
  notifyReminders: boolean;
  notifySessionEnd: boolean;
  notifyDeadlines: boolean;
}
