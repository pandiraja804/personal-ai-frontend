import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  DailyReport,
  LiveDailyMetrics,
  PeriodAnalysis,
  PlanVsActualRow,
  TimeWastage,
  Trends,
} from '../models/productivity.models';
import { ApiService } from './api.service';

/** Module 5 – productivity_routes.py. All metrics are computed by the backend. */
@Injectable({ providedIn: 'root' })
export class ProductivityService {
  private readonly api = inject(ApiService);

  /** Generate + store the daily report (include_ai adds AI feedback). */
  generateDaily(date?: string, includeAi = true): Observable<DailyReport> {
    return this.api.post<DailyReport>('/productivity/reports/daily', { date, include_ai: includeAi });
  }

  /** Stored report; 404 when not generated yet. */
  daily(date?: string): Observable<DailyReport> {
    return this.api.get<DailyReport>('/productivity/reports/daily', { date });
  }

  dailyHistory(start_date?: string, end_date?: string): Observable<DailyReport[]> {
    return this.api.get<DailyReport[]>('/productivity/reports/daily/history', { start_date, end_date });
  }

  /** Measured metrics computed on the fly (not stored, no AI). */
  live(date?: string): Observable<LiveDailyMetrics> {
    return this.api.get<LiveDailyMetrics>('/productivity/reports/daily/live', { date });
  }

  weekly(date?: string, includeAi = false): Observable<PeriodAnalysis> {
    return this.api.get<PeriodAnalysis>('/productivity/weekly', { date, include_ai: includeAi });
  }

  monthly(date?: string, includeAi = false): Observable<PeriodAnalysis> {
    return this.api.get<PeriodAnalysis>('/productivity/monthly', { date, include_ai: includeAi });
  }

  planVsActual(start_date?: string, end_date?: string): Observable<PlanVsActualRow[]> {
    return this.api.get<PlanVsActualRow[]>('/productivity/plan-vs-actual', { start_date, end_date });
  }

  /** days: 7..90 */
  trends(days = 7): Observable<Trends> {
    return this.api.get<Trends>('/productivity/trends', { days });
  }

  timeWastage(start_date?: string, end_date?: string): Observable<TimeWastage> {
    return this.api.get<TimeWastage>('/productivity/time-wastage', { start_date, end_date });
  }
}
