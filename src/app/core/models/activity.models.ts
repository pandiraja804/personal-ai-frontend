/** Shapes from app/models/activity.py and activity_service. */

export type ActivityCategory =
  | 'productive_work'
  | 'learning'
  | 'distraction'
  | 'break'
  | 'personal_activity'
  | 'unclassified'
  | 'missed_checkin';

/** Categories a user may assign (missed_checkin is system-only). */
export const USER_CATEGORIES: ActivityCategory[] = [
  'productive_work',
  'learning',
  'distraction',
  'break',
  'personal_activity',
  'unclassified',
];

export const CATEGORY_LABELS: Record<ActivityCategory, string> = {
  productive_work: 'Productive Work',
  learning: 'Learning',
  distraction: 'Distraction',
  break: 'Break',
  personal_activity: 'Personal Activity',
  unclassified: 'Unclassified',
  missed_checkin: 'Missed Check-in',
};

export type GoalStatus = 'pending' | 'achieved' | 'partial' | 'not_achieved';
export type SlotStatus = 'pending' | 'prompted' | 'completed' | 'missed';

export interface DailyGoal {
  id: number;
  date: string;
  goal: string;
  priority: number;
  status: GoalStatus;
  source: string;
  created_at: string;
}

export interface ActivityRevision {
  at: string;
  category: ActivityCategory;
  classification_source: string;
  ai_description: string | null;
  user_response: string | null;
  reason: string | null;
}

export interface ActivityLog {
  id: number;
  date: string;
  start_time: string;
  end_time: string;
  user_response: string | null;
  category: ActivityCategory;
  category_label: string;
  ai_description: string | null;
  ai_confidence: number | null;
  classification_source: 'ai' | 'user' | 'system' | 'fallback';
  schedule_item_id: number | null;
  matches_plan: boolean | null;
  is_corrected: boolean;
  revision_history: ActivityRevision[];
  submitted_at: string | null;
  updated_at: string;
}

export interface CheckinSlot {
  id: number;
  date: string;
  slot_type: 'daily_goal' | 'hourly' | 'closure';
  start_time: string;
  end_time: string;
  status: SlotStatus;
  prompted_at: string | null;
  completed_at: string | null;
  recovered: boolean;
  activity_log_id: number | null;
}

export interface DailyActivityView {
  date: string;
  goals: DailyGoal[];
  activities: ActivityLog[];
  slots: CheckinSlot[];
  categories: Record<string, string>;
}

export interface CheckinInput {
  response: string;
  date?: string;
  start_time?: string;
}

export interface ActivityCorrection {
  category?: ActivityCategory;
  user_response?: string;
  description?: string;
  reason?: string;
}

export interface GoalInput {
  goal: string;
  priority?: number;
}
