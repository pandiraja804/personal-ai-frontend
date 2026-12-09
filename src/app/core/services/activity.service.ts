import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ActivityCorrection,
  ActivityLog,
  CheckinInput,
  CheckinSlot,
  DailyActivityView,
  DailyGoal,
  GoalInput,
  GoalStatus,
} from '../models/activity.models';
import { WithMeta } from '../models/api.models';
import { ApiService } from './api.service';

/** Module 3 – activity_routes.py */
@Injectable({ providedIn: 'root' })
export class ActivityService {
  private readonly api = inject(ApiService);

  daily(date?: string): Observable<DailyActivityView> {
    return this.api.get<DailyActivityView>('/activities', { date });
  }

  // ---- goals
  goals(date?: string): Observable<DailyGoal[]> {
    return this.api.get<DailyGoal[]>('/activities/goals', { date });
  }

  createGoals(goals: (string | GoalInput)[], date?: string): Observable<{ created: DailyGoal[]; goals: DailyGoal[] }> {
    return this.api.post('/activities/goals', date ? { goals, date } : { goals });
  }

  updateGoal(id: number, changes: { status?: GoalStatus; goal?: string; priority?: number }): Observable<DailyGoal> {
    return this.api.patch<DailyGoal>(`/activities/goals/${id}`, changes);
  }

  deleteGoal(id: number): Observable<{ deleted: number }> {
    return this.api.delete(`/activities/goals/${id}`);
  }

  // ---- check-ins
  /** Without date/start_time the backend uses the most recently finished hour. 409 if already checked in. */
  checkin(input: CheckinInput): Observable<ActivityLog> {
    return this.api.post<ActivityLog>('/activities/checkins', input);
  }

  pendingCheckins(date?: string): Observable<CheckinSlot[]> {
    return this.api.get<CheckinSlot[]>('/activities/checkins/pending', { date });
  }

  slots(date?: string): Observable<CheckinSlot[]> {
    return this.api.get<CheckinSlot[]>('/activities/slots', { date });
  }

  history(params: { start_date?: string; end_date?: string; category?: string; limit?: number } = {}): Observable<
    WithMeta<ActivityLog[]>
  > {
    return this.api.getWithMeta<ActivityLog[]>('/activities/history', params);
  }

  missed(params: { start_date?: string; end_date?: string } = {}): Observable<WithMeta<ActivityLog[]>> {
    return this.api.getWithMeta<ActivityLog[]>('/activities/missed', params);
  }

  get(id: number): Observable<ActivityLog> {
    return this.api.get<ActivityLog>(`/activities/${id}`);
  }

  /** Correction; previous values are kept in revision_history by the backend. */
  correct(id: number, body: ActivityCorrection): Observable<ActivityLog> {
    return this.api.patch<ActivityLog>(`/activities/${id}`, body);
  }
}
