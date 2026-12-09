/** Shapes from app/services/productivity_service.py and DailySummary.to_dict. */

export interface CategoryMinutes {
  productive_work: number;
  learning: number;
  distraction: number;
  break: number;
  personal_activity: number;
  unclassified: number;
  tracked_total?: number;
}

export type PlanStatus = 'completed' | 'incomplete' | 'no_data' | 'upcoming';

export interface PlanVsActualRow {
  item_id: number;
  date: string;
  planned: { start_time: string; end_time: string; activity: string; minutes: number };
  status: PlanStatus;
  matched_minutes: number;
  actual: { start_time: string; end_time: string; category: string; response: string | null }[];
}

export interface GoalSnapshot {
  goal: string;
  status: string;
  priority: number;
}

/** GET /productivity/reports/daily/live */
export interface LiveDailyMetrics {
  date: string;
  minutes: CategoryMinutes;
  tracked_minutes: number;
  missed_checkins: number;
  missed_minutes: number;
  focus_ratio_percent: number | null;
  planned: { total: number; completed: number; incomplete: number; no_data: number; upcoming: number };
  adherence_percent: number | null;
  plan_vs_actual: PlanVsActualRow[];
  goals: GoalSnapshot[];
  distractions?: unknown[];
}

export interface Recommendation {
  source: 'ai' | 'rules' | string;
  text: string;
}

/** GET/POST /productivity/reports/daily */
export interface DailyReport {
  date: string;
  measured: {
    minutes: CategoryMinutes;
    missed_checkins: number;
    missed_minutes_not_counted: number;
    planned_tasks: { total: number; completed: number; incomplete: number; no_data: number };
    schedule_adherence_percent: number | null;
    plan_vs_actual: PlanVsActualRow[];
    goals: GoalSnapshot[];
  };
  ai_generated: { feedback: string | null; recommendations: Recommendation[] };
  generated_at: string | null;
}

export interface PeriodDay {
  date: string;
  minutes: CategoryMinutes;
  tracked_minutes: number;
  missed_checkins: number;
  focus_ratio_percent: number | null;
  adherence_percent: number | null;
}

/** GET /productivity/weekly and /monthly */
export interface PeriodAnalysis {
  measured: {
    period_type: 'weekly' | 'monthly';
    start_date: string;
    end_date: string;
    minutes: CategoryMinutes;
    tracked_minutes: number;
    focus_ratio_percent: number | null;
    adherence_percent: number | null;
    days_with_tracked_data: number;
    average_per_tracked_day: CategoryMinutes;
    missed_checkins: number;
    missed_minutes_not_counted: number;
    planned_tasks: { total: number; completed: number; incomplete: number; no_data: number };
    most_often_incomplete: { activity: string; times: number }[];
    distraction_by_hour: Record<string, number>;
    daily: PeriodDay[];
  };
  ai_generated: { summary: string | null; recommendations: Recommendation[] };
}

export interface TrendPoint {
  date: string;
  focus_ratio_percent: number | null;
  adherence_percent: number | null;
  productive_minutes: number;
  learning_minutes: number;
  distraction_minutes: number;
  tracked_minutes: number;
  missed_checkins: number;
}

export interface TrendDirection {
  direction: 'up' | 'down' | 'flat' | 'insufficient_data' | string;
  first_half_avg: number | null;
  second_half_avg: number | null;
}

export interface Trends {
  start_date: string;
  end_date: string;
  days_with_data: number;
  series: TrendPoint[];
  trend: Record<string, TrendDirection>;
}

export interface TimeWastage {
  start_date: string;
  end_date: string;
  distraction_minutes: number;
  occurrences: number;
  by_hour: Record<string, number>;
  by_weekday: Record<string, number>;
  entries: { date?: string; start_time?: string; end_time?: string; response?: string | null; [k: string]: unknown }[];
  note: string;
}
