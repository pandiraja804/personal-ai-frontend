export interface NavItem {
  path: string;
  label: string;
  icon: string;
  description: string;
}

export const NAV_ITEMS: NavItem[] = [
  { path: '/dashboard', label: 'Dashboard', icon: 'dashboard', description: 'Your day at a glance' },
  { path: '/chat', label: 'AI Chatbot', icon: 'chat', description: 'Talk to your assistant' },
  { path: '/schedule', label: 'My Schedule', icon: 'calendar', description: 'Upload and manage your plans' },
  { path: '/activity', label: 'Activity Tracker', icon: 'activity', description: 'Hourly check-ins and goals' },
  { path: '/assistant', label: 'Schedule Assistant', icon: 'assistant', description: 'Ask about and change your schedule' },
  { path: '/productivity', label: 'Productivity', icon: 'chart', description: 'Reports, trends and insights' },
  { path: '/memory', label: 'Personal Memory', icon: 'brain', description: 'What your assistant knows about you' },
  { path: '/settings', label: 'Settings', icon: 'settings', description: 'Preferences and connection' },
];
