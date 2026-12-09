import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ConfirmResult,
  CurrentActivity,
  DayPlan,
  NextActivities,
  PendingAction,
  ProposalResult,
  ScheduleUpdateRequest,
} from '../models/assistant.models';
import { ApiService } from './api.service';

/** Module 4 – assistant_routes.py (propose → confirm/cancel workflow). */
@Injectable({ providedIn: 'root' })
export class AssistantService {
  private readonly api = inject(ApiService);

  current(): Observable<CurrentActivity> {
    return this.api.get<CurrentActivity>('/assistant/current');
  }

  next(limit = 3): Observable<NextActivities> {
    return this.api.get<NextActivities>('/assistant/next', { limit });
  }

  today(): Observable<DayPlan> {
    return this.api.get<DayPlan>('/assistant/today');
  }

  tomorrow(): Observable<DayPlan> {
    return this.api.get<DayPlan>('/assistant/tomorrow');
  }

  /** Never changes the schedule; returns a pending action that must be confirmed. */
  propose(req: ScheduleUpdateRequest): Observable<ProposalResult> {
    return this.api.post<ProposalResult>('/assistant/schedule-update', req);
  }

  pending(): Observable<PendingAction | null> {
    return this.api.get<PendingAction | null>('/assistant/actions/pending');
  }

  confirm(actionId: number): Observable<ConfirmResult> {
    return this.api.post<ConfirmResult>(`/assistant/actions/${actionId}/confirm`);
  }

  cancel(actionId: number): Observable<PendingAction> {
    return this.api.post<PendingAction>(`/assistant/actions/${actionId}/cancel`);
  }
}
