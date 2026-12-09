/** Shapes from app/models/chat.py and chat_service.handle_message. */

export type ChatLanguage = 'en' | 'ta' | 'tanglish' | string;

export interface ChatMessage {
  id: number;
  session_id: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  intent: string | null;
  language: ChatLanguage | null;
  metadata: { confidence?: number; intent_source?: string; data?: unknown; [k: string]: unknown };
  created_at: string;
}

export interface ChatSession {
  id: number;
  user_id: number;
  title: string;
  is_active: boolean;
  last_message_at: string | null;
  created_at: string;
  message_count?: number;
}

export interface ChatReply {
  session_id: number;
  intent: string;
  language: ChatLanguage;
  user_message: ChatMessage;
  assistant_message: ChatMessage;
  /** Module payload (schedule items, pending action, report, ...). */
  data: unknown;
  ai_fallback_used: boolean;
  /**
   * Where the reply came from (backend ≥ this change; may be absent on older servers):
   * ai = phrased by OpenAI · database = from your records · rules = built-in assistant text ·
   * offline_limited = the question needed AI, which is unavailable.
   */
  response_source?: ResponseSource;
}

export type ResponseSource = 'ai' | 'database' | 'rules' | 'offline_limited';

export const INTENT_LABELS: Record<string, string> = {
  GENERAL_CHAT: 'Chat',
  TODAY_PLAN: 'Day plan',
  CURRENT_ACTIVITY: 'Current activity',
  SCHEDULE_QUERY_TIME: 'Schedule lookup',
  NEXT_ACTIVITY: 'Next activity',
  TOMORROW_PLAN: "Tomorrow's plan",
  WEEK_PLAN: 'Week plan',
  SCHEDULE_UPDATE: 'Schedule change',
  ACTIVITY_CHECKIN: 'Check-in',
  DAILY_GOALS: 'Daily goals',
  PRODUCTIVITY_REPORT: 'Productivity',
  PERSONAL_MEMORY_QUERY: 'Memory',
  MEMORY_SAVE: 'Save memory',
  MOTIVATION: 'Motivation',
  CONFIRMATION: 'Confirmation',
  GREETING: 'Greeting',
  SMALL_TALK: 'Chat',
  PROFILE_QUERY: 'Profile',
  FREE_TIME: 'Free time',
  FOCUS_HELP: 'Focus',
  LEARNING_PROGRESS: 'Learning',
  SCHEDULE_ADD: 'Add activity',
  ACTIVITY_COMPLETE: 'Completed',
  TRACKER_QUERY: 'Activity tracker',
  MEMORY_FORGET: 'Forget memory',
  APP_HELP: 'Help',
};
