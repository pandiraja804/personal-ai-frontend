import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/guards/auth.guard';
import { MainLayoutComponent } from './layout/main-layout/main-layout.component';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Sign in · Personal AI',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'signup',
    title: 'Create account · Personal AI',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/signup.component').then((m) => m.SignupComponent),
  },
  {
    path: '',
    component: MainLayoutComponent,
    // Every page of the app needs a signed-in user (the backend runs with AUTH_REQUIRED=true).
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        title: 'Dashboard · Personal AI',
        loadComponent: () => import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'chat',
        title: 'AI Chatbot · Personal AI',
        loadComponent: () => import('./features/chatbot/chatbot.component').then((m) => m.ChatbotComponent),
      },
      {
        path: 'schedule',
        title: 'My Schedule · Personal AI',
        loadComponent: () =>
          import('./features/schedule-management/schedule-management.component').then(
            (m) => m.ScheduleManagementComponent,
          ),
      },
      {
        path: 'activity',
        title: 'Activity Tracker · Personal AI',
        loadComponent: () =>
          import('./features/activity-tracker/activity-tracker.component').then((m) => m.ActivityTrackerComponent),
      },
      {
        path: 'assistant',
        title: 'Schedule Assistant · Personal AI',
        loadComponent: () =>
          import('./features/schedule-assistant/schedule-assistant.component').then(
            (m) => m.ScheduleAssistantComponent,
          ),
      },
      {
        path: 'productivity',
        title: 'Productivity · Personal AI',
        loadComponent: () =>
          import('./features/productivity/productivity.component').then((m) => m.ProductivityComponent),
      },
      {
        path: 'memory',
        title: 'Personal Memory · Personal AI',
        loadComponent: () =>
          import('./features/personal-memory/personal-memory.component').then((m) => m.PersonalMemoryComponent),
      },
      {
        path: 'settings',
        title: 'Settings · Personal AI',
        loadComponent: () => import('./features/settings/settings.component').then((m) => m.SettingsComponent),
      },
      { path: '**', redirectTo: 'dashboard' },
    ],
  },
];
