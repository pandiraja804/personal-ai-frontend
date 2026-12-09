import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import {
  ActivityCategory,
  ActivityLog,
  CATEGORY_LABELS,
  CheckinSlot,
  DailyGoal,
  GoalStatus,
  USER_CATEGORIES,
} from '../../core/models/activity.models';
import { AppError, toAppError } from '../../core/models/api.models';
import { ScheduleItem } from '../../core/models/schedule.models';
import { ActivityService } from '../../core/services/activity.service';
import { ProductivityService } from '../../core/services/productivity.service';
import { ScheduleService } from '../../core/services/schedule.service';
import { ToastService } from '../../core/services/toast.service';
import { createLoader } from '../../core/utils/loader';
import { addDays, hhmmToMinutes, nowMinutesIst, todayIst } from '../../core/utils/time.utils';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { ModalComponent } from '../../shared/components/modal/modal.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonComponent } from '../../shared/components/state/state.components';
import { DurationPipe, PrettyDatePipe, Time12Pipe, TimestampPipe } from '../../shared/pipes/format.pipes';

export type RowState = 'completed' | 'missed' | 'due' | 'upcoming';

export interface HourRow {
  start: string;
  end: string;
  slot: CheckinSlot | null;
  activity: ActivityLog | null;
  planned: ScheduleItem | null;
  state: RowState;
}

const CATEGORY_TONE: Record<string, string> = {
  productive_work: 'cat-productive',
  learning: 'cat-learning',
  distraction: 'cat-distraction',
  break: 'cat-break',
  personal_activity: 'cat-personal',
  unclassified: 'cat-other',
  missed_checkin: 'cat-missed',
};

@Component({
  selector: 'app-activity-tracker',
  standalone: true,
  imports: [
    FormsModule,
    ReactiveFormsModule,
    IconComponent,
    ModalComponent,
    SkeletonComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    Time12Pipe,
    PrettyDatePipe,
    DurationPipe,
    TimestampPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './activity-tracker.component.html',
  styleUrl: './activity-tracker.component.css',
})
export class ActivityTrackerComponent implements OnInit {
  private readonly activity = inject(ActivityService);
  private readonly schedule = inject(ScheduleService);
  private readonly productivity = inject(ProductivityService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly destroyRef = inject(DestroyRef);

  readonly today = todayIst();
  readonly date = signal(this.today);
  readonly nowMin = signal(nowMinutesIst());
  readonly isToday = computed(() => this.date() === this.today);

  readonly view = createLoader(() =>
    forkJoin({
      daily: this.activity.daily(this.date()),
      plan: this.schedule.byDate(this.date()),
      pending: this.activity.pendingCheckins(this.date()),
    }),
  );
  readonly live = createLoader(() => this.productivity.live(this.date()));

  readonly categories = USER_CATEGORIES;
  readonly labels = CATEGORY_LABELS;
  readonly tone = CATEGORY_TONE;
  readonly goalStatuses: { key: GoalStatus; label: string }[] = [
    { key: 'pending', label: 'Pending' },
    { key: 'achieved', label: 'Achieved' },
    { key: 'partial', label: 'Partial' },
    { key: 'not_achieved', label: 'Not achieved' },
  ];

  // quick check-in (most recently finished hour)
  readonly quickForm = this.fb.nonNullable.group({ response: ['', [Validators.required, Validators.maxLength(2000)]] });
  readonly quickSaving = signal(false);
  readonly quickConflict = signal<AppError | null>(null);

  // per-row check-in
  readonly checkinRow = signal<string | null>(null);
  readonly rowText = signal('');
  readonly rowSaving = signal(false);

  // correction modal
  readonly correcting = signal<ActivityLog | null>(null);
  readonly correctForm = this.fb.nonNullable.group({
    category: ['' as ActivityCategory | ''],
    user_response: ['', Validators.maxLength(2000)],
    reason: ['', Validators.maxLength(500)],
  });
  readonly correctSaving = signal(false);
  readonly correctError = signal<string | null>(null);

  // goals
  readonly goalForm = this.fb.nonNullable.group({
    goal: ['', [Validators.required, Validators.maxLength(500)]],
    priority: [3],
  });
  readonly goalSaving = signal(false);
  readonly goalBusy = signal<number | null>(null);

  readonly goals = computed<DailyGoal[]>(() => this.view.data()?.daily.goals ?? []);
  readonly pendingSlots = computed(() => (this.view.data()?.pending ?? []).filter((s) => s.slot_type === 'hourly'));

  readonly rows = computed<HourRow[]>(() => {
    const v = this.view.data();
    if (!v) return [];
    const activities = v.daily.activities;
    const items = v.plan.items.filter((i) => i.status !== 'cancelled');
    const pendingIds = new Set(v.pending.map((p) => p.id));
    const byStart = new Map<string, HourRow>();

    const plannedFor = (start: string, end: string) => {
      const s = hhmmToMinutes(start);
      const e = hhmmToMinutes(end);
      return items.find((i) => hhmmToMinutes(i.start_time) < e && hhmmToMinutes(i.end_time) > s) ?? null;
    };

    for (const slot of v.daily.slots.filter((s) => s.slot_type === 'hourly')) {
      const act =
        activities.find((a) => a.id === slot.activity_log_id) ?? activities.find((a) => a.start_time === slot.start_time) ?? null;
      byStart.set(slot.start_time, {
        start: slot.start_time,
        end: slot.end_time,
        slot,
        activity: act,
        planned: (act?.schedule_item_id && items.find((i) => i.id === act.schedule_item_id)) || plannedFor(slot.start_time, slot.end_time),
        state: this.stateOf(slot, act, pendingIds),
      });
    }
    for (const a of activities) {
      if (byStart.has(a.start_time)) continue;
      byStart.set(a.start_time, {
        start: a.start_time,
        end: a.end_time,
        slot: null,
        activity: a,
        planned: plannedFor(a.start_time, a.end_time),
        state: a.category === 'missed_checkin' ? 'missed' : 'completed',
      });
    }
    return [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start));
  });

  readonly counts = computed(() => {
    const c = { completed: 0, missed: 0, due: 0, upcoming: 0 };
    for (const r of this.rows()) c[r.state]++;
    return c;
  });
  readonly elapsed = computed(() => this.counts().completed + this.counts().missed + this.counts().due);
  readonly checkinRate = computed(() => (this.elapsed() ? Math.round((this.counts().completed / this.elapsed()) * 100) : null));
  readonly currentHour = computed(() => {
    if (!this.isToday()) return null;
    const n = this.nowMin();
    return this.rows().find((r) => hhmmToMinutes(r.start) <= n && hhmmToMinutes(r.end) > n)?.start ?? null;
  });

  ngOnInit(): void {
    this.reload();
    if (this.browser) {
      const id = setInterval(() => this.nowMin.set(nowMinutesIst()), 60_000);
      this.destroyRef.onDestroy(() => clearInterval(id));
    }
  }

  reload(): void {
    this.view.load();
    this.live.load();
  }

  shift(days: number): void {
    const next = addDays(this.date(), days);
    if (next > this.today) return;
    this.date.set(next);
    this.checkinRow.set(null);
    this.reload();
  }

  goToday(): void {
    this.date.set(this.today);
    this.reload();
  }

  // ---------- check-ins
  quickCheckin(): void {
    this.quickForm.markAllAsTouched();
    if (this.quickForm.invalid || this.quickSaving()) return;
    this.quickSaving.set(true);
    this.quickConflict.set(null);
    this.activity.checkin({ response: this.quickForm.getRawValue().response.trim() }).subscribe({
      next: (a) => {
        this.quickSaving.set(false);
        this.quickForm.reset();
        this.toast.success(`Checked in for ${this.hourLabel(a)} — ${a.category_label}.`);
        if (this.date() !== this.today) this.date.set(this.today);
        this.reload();
      },
      error: (e) => {
        this.quickSaving.set(false);
        const err = toAppError(e);
        err.isConflict ? this.quickConflict.set(err) : this.toast.error(err);
      },
    });
  }

  correctConflict(): void {
    const id = (this.quickConflict()?.details as { activity_id?: number } | undefined)?.activity_id;
    if (!id) return;
    this.activity.get(id).subscribe({
      next: (a) => {
        this.quickConflict.set(null);
        this.openCorrection(a);
        this.correctForm.patchValue({ user_response: this.quickForm.getRawValue().response });
      },
      error: (e) => this.toast.error(e),
    });
  }

  startRowCheckin(r: HourRow): void {
    this.checkinRow.set(r.start);
    this.rowText.set('');
  }

  submitRowCheckin(r: HourRow): void {
    const text = this.rowText().trim();
    if (!text || this.rowSaving()) return;
    this.rowSaving.set(true);
    this.activity.checkin({ response: text, date: this.date(), start_time: r.start }).subscribe({
      next: (a) => {
        this.rowSaving.set(false);
        this.checkinRow.set(null);
        this.toast.success(`Saved ${this.hourLabel(a)} as ${a.category_label}.`);
        this.reload();
      },
      error: (e) => {
        this.rowSaving.set(false);
        this.toast.error(e);
      },
    });
  }

  // ---------- corrections
  openCorrection(a: ActivityLog): void {
    this.correctError.set(null);
    this.correctForm.reset({
      category: a.category === 'missed_checkin' ? '' : a.category,
      user_response: a.user_response ?? '',
      reason: '',
    });
    this.correcting.set(a);
  }

  saveCorrection(): void {
    const a = this.correcting();
    if (!a || this.correctSaving()) return;
    const v = this.correctForm.getRawValue();
    const body: { category?: ActivityCategory; user_response?: string; reason?: string } = {};
    const responseChanged = v.user_response.trim() && v.user_response.trim() !== (a.user_response ?? '');
    if (responseChanged) body.user_response = v.user_response.trim();
    // When only the text changes, let the backend re-classify it; send category only if the user changed it.
    if (v.category && v.category !== a.category) body.category = v.category;
    if (!body.category && !body.user_response) {
      this.correctError.set(a.category === 'missed_checkin' ? 'Tell me what you did during this hour.' : 'Change the category or the description first.');
      return;
    }
    if (v.reason.trim()) body.reason = v.reason.trim();
    this.correctSaving.set(true);
    this.activity.correct(a.id, body).subscribe({
      next: (res) => {
        this.correctSaving.set(false);
        this.correcting.set(null);
        this.toast.success(`Updated ${this.hourLabel(res)} → ${res.category_label}.`);
        this.reload();
      },
      error: (e) => {
        this.correctSaving.set(false);
        this.correctError.set(toAppError(e).message);
      },
    });
  }

  // ---------- goals
  addGoal(): void {
    this.goalForm.markAllAsTouched();
    if (this.goalForm.invalid || this.goalSaving()) return;
    const v = this.goalForm.getRawValue();
    this.goalSaving.set(true);
    this.activity.createGoals([{ goal: v.goal.trim(), priority: Number(v.priority) }], this.date()).subscribe({
      next: () => {
        this.goalSaving.set(false);
        this.goalForm.reset({ goal: '', priority: 3 });
        this.view.load();
      },
      error: (e) => {
        this.goalSaving.set(false);
        this.toast.error(e);
      },
    });
  }

  setGoalStatus(g: DailyGoal, status: GoalStatus): void {
    this.goalBusy.set(g.id);
    this.activity.updateGoal(g.id, { status }).subscribe({
      next: () => {
        this.goalBusy.set(null);
        if (status === 'achieved') this.toast.success('Goal achieved — nice work! 🎉');
        this.view.load();
      },
      error: (e) => {
        this.goalBusy.set(null);
        this.toast.error(e);
      },
    });
  }

  deleteGoal(g: DailyGoal): void {
    this.goalBusy.set(g.id);
    this.activity.deleteGoal(g.id).subscribe({
      next: () => {
        this.goalBusy.set(null);
        this.view.load();
      },
      error: (e) => {
        this.goalBusy.set(null);
        this.toast.error(e);
      },
    });
  }

  hourLabel(a: { start_time: string; end_time: string }): string {
    const f = (t: string) => {
      const [h, m] = t.split(':').map(Number);
      return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''}${h >= 12 ? ' PM' : ' AM'}`;
    };
    return `${f(a.start_time)}–${f(a.end_time)}`;
  }

  private stateOf(slot: CheckinSlot, act: ActivityLog | null, pendingIds: Set<number>): RowState {
    if (act && act.category !== 'missed_checkin') return 'completed';
    if (slot.status === 'missed' || act?.category === 'missed_checkin') return 'missed';
    if (slot.status === 'completed') return 'completed';
    if (pendingIds.has(slot.id)) return 'due';
    if (this.date() < this.today) return 'due';
    return hhmmToMinutes(slot.end_time) <= this.nowMin() ? 'due' : 'upcoming';
  }
}
