/** Shapes from app/models/schedule.py and app/services/schedule_service.py. */

export type ItemStatus = 'planned' | 'completed' | 'skipped' | 'cancelled';
export type ItemTiming = 'past' | 'current' | 'upcoming';
export type DocumentStatus = 'uploaded' | 'extracted' | 'approved' | 'rejected' | 'failed';

export interface ScheduleItem {
  id: number;
  plan_id: number;
  date: string;
  start_time: string;
  end_time: string;
  activity: string;
  notes: string | null;
  status: ItemStatus;
  version: number;
  is_revised: boolean;
  original?: { date: string; start_time: string; end_time: string; activity: string };
  /** Present on day overview endpoints. */
  timing?: ItemTiming;
}

export interface ScheduleChange {
  id: number;
  item_id: number;
  change_type: 'create' | 'update' | 'delete' | 'restore';
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  reason: string | null;
  source: 'api' | 'chat' | 'system';
  version_after: number;
  created_at: string;
}

export interface ScheduleItemWithChanges extends ScheduleItem {
  changes: ScheduleChange[];
}

export interface DayOverview {
  date: string;
  weekday: string;
  has_schedule: boolean;
  items: ScheduleItem[];
}

export interface ExtractedEntry {
  date: string;
  start_time: string;
  end_time: string;
  activity: string;
  notes: string | null;
}

export interface RejectedRow {
  row: number;
  entry: unknown;
  reason: string;
}

export interface ExtractionPreview {
  entries: ExtractedEntry[];
  rejected: RejectedRow[];
  warnings: string[];
  method: string;
  date_range: { start: string; end: string } | null;
  counts: { valid: number; rejected: number };
}

export interface UploadedDocument {
  id: number;
  original_filename: string;
  file_type: string;
  file_size: number;
  status: DocumentStatus;
  extraction_method: string | null;
  error_message: string | null;
  created_at: string;
  preview?: ExtractionPreview | null;
  is_new_upload?: boolean;
}

export interface SchedulePlan {
  id: number;
  title: string;
  document_id: number | null;
  start_date: string;
  end_date: string;
  source: string;
  is_active: boolean;
  created_at: string;
  item_count?: number;
}

export interface ApproveResult {
  plan: SchedulePlan;
  saved: number;
  skipped_duplicates: unknown[];
  rejected: RejectedRow[];
  warnings: string[];
}

export interface ItemMutationResult {
  item: ScheduleItem;
  warnings: string[];
}

export interface ScheduleItemInput {
  date?: string;
  start_time?: string;
  end_time?: string;
  activity?: string;
  notes?: string | null;
  status?: ItemStatus;
  reason?: string;
}
