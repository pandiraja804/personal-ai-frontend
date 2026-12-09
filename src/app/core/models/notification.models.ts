/** Shapes from app/models/notification.py and health/scheduler routes. */

export interface AppNotification {
  id: number;
  type: 'daily_goal_prompt' | 'hourly_checkin_prompt' | 'daily_closure' | 'daily_report' | 'missed_checkin_recovery' | string;
  title: string;
  message: string;
  payload: Record<string, unknown>;
  slot_id: number | null;
  status: 'unread' | 'read' | 'dismissed';
  read_at: string | null;
  created_at: string;
}

export interface NotificationMeta {
  total: number;
  unread: number;
  limit: number;
  offset: number;
}

export interface HealthStatus {
  status: 'ok' | 'degraded';
  database: string;
  openai_configured: boolean;
  timezone: string;
  server_time_local: string;
}

export interface SchedulerStatus {
  running: boolean;
  last_reconcile: string | null;
  last_result: Record<string, unknown> | null;
  reason: string | null;
  jobs: { id: string; next_run: string | null }[];
  timezone: string;
  tracking_window: string;
}
