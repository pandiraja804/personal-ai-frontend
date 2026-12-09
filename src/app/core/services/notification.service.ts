import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { Observable, Subscription, catchError, of, tap, timer, switchMap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { WithMeta } from '../models/api.models';
import {
  AppNotification,
  HealthStatus,
  NotificationMeta,
  SchedulerStatus,
} from '../models/notification.models';
import { ApiService } from './api.service';

/** notification_routes.py + health_routes.py. Notifications are delivered by polling. */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly api = inject(ApiService);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly items = signal<AppNotification[]>([]);
  readonly unread = signal(0);
  readonly backendOnline = signal<boolean | null>(null);
  private poll?: Subscription;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.poll?.unsubscribe());
  }

  startPolling(): void {
    if (!this.browser || this.poll) return;
    this.poll = timer(0, environment.notificationPollMs)
      .pipe(switchMap(() => this.list().pipe(catchError(() => of(null)))))
      .subscribe((res) => this.backendOnline.set(res !== null));
  }

  list(limit = 20): Observable<WithMeta<AppNotification[], NotificationMeta>> {
    return this.api.getWithMeta<AppNotification[], NotificationMeta>('/notifications', { limit }).pipe(
      tap((r) => {
        this.items.set(r.data);
        this.unread.set(r.meta.unread ?? 0);
      }),
    );
  }

  markRead(id: number): Observable<AppNotification> {
    return this.api.post<AppNotification>(`/notifications/${id}/read`).pipe(
      tap((n) => {
        this.items.update((list) => list.map((x) => (x.id === n.id ? n : x)));
        this.unread.update((u) => Math.max(0, u - 1));
      }),
    );
  }

  dismiss(id: number): Observable<AppNotification> {
    return this.api.patch<AppNotification>(`/notifications/${id}`, { status: 'dismissed' }).pipe(
      tap((n) => {
        const wasUnread = this.items().find((x) => x.id === id)?.status === 'unread';
        this.items.update((list) => list.filter((x) => x.id !== n.id));
        if (wasUnread) this.unread.update((u) => Math.max(0, u - 1));
      }),
    );
  }

  markAllRead(): Observable<{ updated: number }> {
    return this.api.post<{ updated: number }>('/notifications/read-all').pipe(
      tap(() => {
        this.items.update((list) => list.map((x) => (x.status === 'unread' ? { ...x, status: 'read' as const } : x)));
        this.unread.set(0);
      }),
    );
  }

  health(): Observable<HealthStatus> {
    return this.api.get<HealthStatus>('/health');
  }

  schedulerStatus(): Observable<SchedulerStatus> {
    return this.api.get<SchedulerStatus>('/scheduler/status');
  }

  /** Idempotent reconcile pass; returns per-user totals. */
  runScheduler(): Observable<Record<string, unknown>> {
    return this.api.post<Record<string, unknown>>('/scheduler/run');
  }
}
