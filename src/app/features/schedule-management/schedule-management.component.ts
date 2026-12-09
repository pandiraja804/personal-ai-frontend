import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { ScheduleSyncService } from '../../core/services/schedule-sync.service';
import { FormsModule } from '@angular/forms';
import { ScheduleItem, ScheduleItemWithChanges, SchedulePlan, UploadedDocument } from '../../core/models/schedule.models';
import { ScheduleService } from '../../core/services/schedule.service';
import { ToastService } from '../../core/services/toast.service';
import { createLoader } from '../../core/utils/loader';
import { addDays, todayIst } from '../../core/utils/time.utils';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { ModalComponent } from '../../shared/components/modal/modal.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonComponent } from '../../shared/components/state/state.components';
import { HumanizePipe, PrettyDatePipe, Time12Pipe, TimestampPipe } from '../../shared/pipes/format.pipes';
import { ItemFormComponent } from './item-form/item-form.component';
import { UploadPanelComponent } from './upload-panel/upload-panel.component';

@Component({
  selector: 'app-schedule-management',
  standalone: true,
  imports: [
    FormsModule,
    IconComponent,
    ModalComponent,
    SkeletonComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    UploadPanelComponent,
    ItemFormComponent,
    Time12Pipe,
    PrettyDatePipe,
    TimestampPipe,
    HumanizePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './schedule-management.component.html',
  styleUrl: './schedule-management.component.css',
})
export class ScheduleManagementComponent implements OnInit {
  private readonly schedule = inject(ScheduleService);
  private readonly toast = inject(ToastService);
  private readonly sync = inject(ScheduleSyncService);

  readonly today = todayIst();
  readonly date = signal(this.today);
  readonly view = signal<'day' | 'week'>('day');

  readonly day = createLoader(() => this.schedule.byDate(this.date()));
  readonly week = createLoader(() => this.schedule.week(this.date()));
  readonly documents = createLoader(() => this.schedule.documents());
  readonly plans = createLoader(() => this.schedule.plans());

  readonly reviewDocId = signal<number | null>(null);
  readonly formItem = signal<ScheduleItem | null | undefined>(undefined); // undefined = closed, null = create
  readonly cancelTarget = signal<ScheduleItem | null>(null);
  readonly cancelReason = signal('');
  readonly busyId = signal<number | null>(null);
  readonly history = signal<ScheduleItemWithChanges | null>(null);
  readonly historyLoading = signal(false);

  readonly pendingDocs = computed(() => (this.documents.data() ?? []).filter((d) => d.status === 'extracted').length);
  readonly sortedItems = computed(() =>
    [...(this.day.data()?.items ?? [])].sort((a, b) => a.start_time.localeCompare(b.start_time)),
  );

  /** Reload when a schedule change is saved anywhere (chat, assistant, My Schedule). */
  private readonly syncStart = this.sync.version();
  private readonly syncEffect = effect(() => {
    if (this.sync.version() !== this.syncStart) untracked(() => this.onSyncChange());
  });

  onSyncChange(): void {
    this.loadSchedule();
    this.plans.load();
  }

  ngOnInit(): void {
    this.loadSchedule();
    this.documents.load();
    this.plans.load();
  }

  // helpers so the template can call loaders as signals
  documentsList(): UploadedDocument[] {
    return this.documents.data() ?? [];
  }

  loadSchedule(): void {
    this.view() === 'day' ? this.day.load() : this.week.load();
  }

  setView(v: 'day' | 'week'): void {
    this.view.set(v);
    this.loadSchedule();
  }

  shift(days: number): void {
    this.date.set(addDays(this.date(), this.view() === 'week' ? days * 7 : days));
    this.loadSchedule();
  }

  goToday(): void {
    this.date.set(this.today);
    this.loadSchedule();
  }

  pickDate(v: string): void {
    if (!v) return;
    this.date.set(v);
    this.loadSchedule();
  }

  openDay(d: string): void {
    this.date.set(d);
    this.setView('day');
  }

  onImported(): void {
    this.reviewDocId.set(null);
    this.documents.load();
    this.plans.load();
    this.loadSchedule();
  }

  review(doc: UploadedDocument): void {
    this.reviewDocId.set(null);
    queueMicrotask(() => this.reviewDocId.set(doc.id));
  }

  onSaved(): void {
    this.formItem.set(undefined);
    this.plans.load();
    this.loadSchedule();
  }

  confirmCancel(): void {
    const it = this.cancelTarget();
    if (!it) return;
    this.busyId.set(it.id);
    this.schedule.cancelItem(it.id, this.cancelReason().trim() || undefined).subscribe({
      next: () => {
        this.busyId.set(null);
        this.cancelTarget.set(null);
        this.cancelReason.set('');
        this.toast.success(`“${it.activity}” was cancelled. You can restore it anytime.`);
        this.loadSchedule();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.error(e);
      },
    });
  }

  restore(it: ScheduleItem): void {
    this.busyId.set(it.id);
    this.schedule.restoreItem(it.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toast.success(`“${it.activity}” restored.`);
        this.loadSchedule();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.error(e);
      },
    });
  }

  markDone(it: ScheduleItem): void {
    this.busyId.set(it.id);
    this.schedule.updateItem(it.id, { status: it.status === 'completed' ? 'planned' : 'completed' }).subscribe({
      next: () => {
        this.busyId.set(null);
        this.loadSchedule();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.error(e);
      },
    });
  }

  showHistory(it: ScheduleItem): void {
    this.historyLoading.set(true);
    this.history.set(null);
    this.schedule.getItem(it.id).subscribe({
      next: (h) => {
        this.historyLoading.set(false);
        this.history.set(h);
      },
      error: (e) => {
        this.historyLoading.set(false);
        this.toast.error(e);
      },
    });
  }

  togglePlan(p: SchedulePlan): void {
    this.schedule.setPlanActive(p.id, !p.is_active).subscribe({
      next: () => {
        this.toast.success(p.is_active ? `“${p.title}” paused — its activities are hidden.` : `“${p.title}” is active again.`);
        this.plans.load();
        this.loadSchedule();
      },
      error: (e) => this.toast.error(e),
    });
  }

  changeText(values: Record<string, unknown> | null): string {
    if (!values) return '—';
    return Object.entries(values)
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v ?? '—'}`)
      .join(', ');
  }
}
