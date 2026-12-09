/** Shapes from app/models/memory.py, app/models/user.py and memory_service. */

export type MemoryCategory =
  | 'personal_profile'
  | 'project'
  | 'decision'
  | 'preference'
  | 'career'
  | 'skill'
  | 'interest'
  | 'goal'
  | 'learning'
  | 'important_info'
  | 'other';

export const MEMORY_CATEGORIES: { key: MemoryCategory; label: string }[] = [
  { key: 'personal_profile', label: 'Personal profile' },
  { key: 'career', label: 'Career' },
  { key: 'skill', label: 'Technical skill' },
  { key: 'project', label: 'Project' },
  { key: 'decision', label: 'Important decision' },
  { key: 'preference', label: 'Preference' },
  { key: 'interest', label: 'Interest' },
  { key: 'goal', label: 'Goal' },
  { key: 'learning', label: 'Learning' },
  { key: 'important_info', label: 'Important info' },
  { key: 'other', label: 'Other' },
];

export interface Memory {
  id: number;
  category: MemoryCategory;
  title: string;
  content: string;
  importance: number;
  tags: string[];
  /** user = added on this page, chat_confirmed = "remember that…", chat_auto = saved automatically from chat */
  source: 'user' | 'chat_confirmed' | 'chat_auto';
  /** Stable fact id ("career:company"); one current value per key, older values are archived as history. */
  memory_key?: string | null;
  confidence?: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface MemoryInput {
  category: MemoryCategory;
  content: string;
  title?: string;
  importance?: number;
  tags?: string[];
  is_active?: boolean;
}

export type PreferredLanguage = 'en' | 'ta' | 'auto';

export interface UserInfo {
  id: number;
  name: string;
  email: string | null;
  preferred_language: PreferredLanguage;
  timezone: string;
  is_active: boolean;
  created_at: string;
}

export interface UserProfile {
  user_id: number;
  full_name: string | null;
  occupation: string | null;
  career_summary: string | null;
  bio: string | null;
  skills: string[];
  interests: string[];
  personal_goals: string[];
  learning_interests: string[];
  preferences: Record<string, string | number | boolean>;
  updated_at: string;
}

export interface ProfileResponse {
  user: UserInfo;
  profile: UserProfile;
}

export type ProfileUpdate = Partial<
  Pick<UserInfo, 'name' | 'preferred_language'> &
    Omit<UserProfile, 'user_id' | 'updated_at'>
>;
