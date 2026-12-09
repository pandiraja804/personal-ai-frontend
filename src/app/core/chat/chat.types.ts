import { ScheduleItem } from '../models/schedule.models';

/** 'data' / 'rules' = answered by the backend without AI (from your records / built-in assistant text). */
export type MessageSource = 'ai' | 'backend' | 'local' | 'builtin' | 'data' | 'rules';
export type CardState = 'pending' | 'working' | 'done' | 'cancelled' | 'failed' | 'closed';

export interface ScheduleCard {
  title: string;
  date?: string;
  items: ScheduleItem[];
  highlightIds?: number[];
  emptyText?: string;
}

export interface ConfirmCard {
  summary: string;
  details: string[];
  warnings: string[];
  state: CardState;
  /** Backend pending action id when the change was proposed via /assistant/schedule-update. */
  actionId?: number;
  confirmLabel: string;
  result?: string;
}

export interface OptionChip {
  label: string;
}

/** One bubble in the conversation (server message, local turn, or notice). */
export interface UiMessage {
  key: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  kind?: 'text' | 'notice';
  tone?: 'info' | 'warning' | 'error' | 'success';
  intent?: string | null;
  language?: string | null;
  source?: MessageSource;
  /** Bubble is waiting for the server (user messages). */
  status?: 'sending' | 'error';
  error?: string;
  retryable?: boolean;
  schedule?: ScheduleCard;
  confirm?: ConfirmCard;
  options?: OptionChip[];
  note?: string;
  /** Facts the backend saved to Personal Memory from this turn (shown as a small badge). */
  memorySaved?: string[];
  /** Stored only in the browser (handled without the backend chat endpoint). */
  local?: boolean;
}

export interface ChatActivity {
  intent: string | null;
  scheduleChanged: boolean;
}
