import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { WithMeta } from '../models/api.models';
import {
  ApproveResult,
  DayOverview,
  ExtractedEntry,
  ItemMutationResult,
  ScheduleChange,
  ScheduleItem,
  ScheduleItemInput,
  ScheduleItemWithChanges,
  SchedulePlan,
  UploadedDocument,
} from '../models/schedule.models';
import { ApiService } from './api.service';

/** Module 2 – schedule_routes.py */
@Injectable({ providedIn: 'root' })
export class ScheduleService {
  private readonly api = inject(ApiService);

  // ---- documents
  /** multipart/form-data, field "file". 201 = new preview, 200 = re-shown pending preview, 409 = already imported. */
  upload(file: File): Observable<{ status: number; data: UploadedDocument }> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.api.postWithStatus<UploadedDocument>('/schedules/upload', form);
  }

  documents(): Observable<UploadedDocument[]> {
    return this.api.get<UploadedDocument[]>('/schedules/documents');
  }

  preview(docId: number): Observable<UploadedDocument> {
    return this.api.get<UploadedDocument>(`/schedules/documents/${docId}/preview`);
  }

  approve(docId: number, title?: string, entries?: ExtractedEntry[]): Observable<ApproveResult> {
    const body: { title?: string; entries?: ExtractedEntry[] } = {};
    if (title) body.title = title;
    if (entries) body.entries = entries;
    return this.api.post<ApproveResult>(`/schedules/documents/${docId}/approve`, body);
  }

  reject(docId: number): Observable<UploadedDocument> {
    return this.api.post<UploadedDocument>(`/schedules/documents/${docId}/reject`);
  }

  // ---- plans
  plans(): Observable<SchedulePlan[]> {
    return this.api.get<SchedulePlan[]>('/schedules/plans');
  }

  setPlanActive(planId: number, isActive: boolean): Observable<SchedulePlan> {
    return this.api.patch<SchedulePlan>(`/schedules/plans/${planId}`, { is_active: isActive });
  }

  // ---- views
  today(): Observable<DayOverview> {
    return this.api.get<DayOverview>('/schedules/today');
  }

  tomorrow(): Observable<DayOverview> {
    return this.api.get<DayOverview>('/schedules/tomorrow');
  }

  week(date?: string): Observable<WithMeta<DayOverview[], { start_date: string; end_date: string }>> {
    return this.api.getWithMeta('/schedules/week', { date });
  }

  byDate(date: string): Observable<DayOverview> {
    return this.api.get<DayOverview>('/schedules', { date });
  }

  current(): Observable<{ now: string; current: ScheduleItem[] }> {
    return this.api.get('/schedules/current');
  }

  upcoming(limit = 1): Observable<ScheduleItem[]> {
    return this.api.get<ScheduleItem[]>('/schedules/upcoming', { limit });
  }

  // ---- items
  createItem(input: ScheduleItemInput): Observable<ItemMutationResult> {
    return this.api.post<ItemMutationResult>('/schedules/items', input);
  }

  getItem(id: number): Observable<ScheduleItemWithChanges> {
    return this.api.get<ScheduleItemWithChanges>(`/schedules/items/${id}`);
  }

  updateItem(id: number, input: ScheduleItemInput): Observable<ItemMutationResult> {
    return this.api.patch<ItemMutationResult>(`/schedules/items/${id}`, input);
  }

  /** Soft cancel (status → cancelled). */
  cancelItem(id: number, reason?: string): Observable<ScheduleItem> {
    return this.api.delete<ScheduleItem>(`/schedules/items/${id}`, reason ? { reason } : undefined);
  }

  restoreItem(id: number, reason?: string): Observable<ScheduleItem> {
    return this.api.post<ScheduleItem>(`/schedules/items/${id}/restore`, reason ? { reason } : {});
  }

  changes(params: { item_id?: number; start_date?: string; end_date?: string } = {}): Observable<ScheduleChange[]> {
    return this.api.get<ScheduleChange[]>('/schedules/changes', params);
  }
}
