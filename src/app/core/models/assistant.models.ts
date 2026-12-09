import { DayOverview, ScheduleItem } from './schedule.models';

/** Shapes from app/services/assistant_service.py and PendingAction.to_dict. */

export interface PendingAction {
  id: number;
  action_type: string;
  payload: {
    item_id?: number;
    operation?: 'update' | 'cancel' | string;
    changes?: Partial<{ date: string; start_time: string; end_time: string; activity: string }>;
    expected_version?: number;
    reason?: string | null;
    [k: string]: unknown;
  };
  summary: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired';
  expires_at: string;
  resolved_at: string | null;
  created_at: string;
}

export interface CurrentActivity {
  now: string;
  current: ScheduleItem[];
  next: ScheduleItem | null;
  has_schedule_today: boolean;
}

export interface NextActivities {
  now: string;
  next: ScheduleItem[];
}

export interface DayPlan extends DayOverview {
  completed_or_past: ScheduleItem[];
  pending: ScheduleItem[];
}

export type ProposalResult =
  | { status: 'pending_confirmation'; action: PendingAction; warnings: string[] }
  | { status: 'ambiguous'; date: string; candidates: ScheduleItem[] }
  | { status: 'not_found'; date: string; available: ScheduleItem[] }
  | { status: 'no_changes'; item: ScheduleItem };

export interface ScheduleUpdateRequest {
  activity: string;
  date?: string;
  time?: string;
  new_start_time?: string;
  new_end_time?: string;
  new_date?: string;
  new_activity?: string;
  reason?: string;
  operation?: 'cancel';
}

export interface ConfirmResult {
  action: PendingAction;
  item: ScheduleItem;
  warnings: string[];
}
