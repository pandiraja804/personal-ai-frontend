import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, PLATFORM_ID, computed, effect, inject, signal, untracked } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { toAppError } from '../../core/models/api.models';
import { ConfirmResult, PendingAction, ProposalResult, ScheduleUpdateRequest } from '../../core/models/assistant.models';
import { ChatActivity } from '../../core/chat/chat.types';
import { ScheduleSyncService } from '../../core/services/schedule-sync.service';
import { ScheduleItem } from '../../core/models/schedule.models';
import { AssistantService } from '../../core/services/assistant.service';
import { ToastService } from '../../core/services/toast.service';
import { createLoader } from '../../core/utils/loader';
import { ChatSuggestion, ChatThreadComponent } from '../../shared/components/chat-thread/chat-thread.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonComponent } from '../../shared/components/state/state.components';
import { PrettyDatePipe, Time12Pipe, TimestampPipe } from '../../shared/pipes/format.pipes';

const SESSION_KEY = 'pai.assistantSession';

const SUGGESTIONS: ChatSuggestion[] = [
  { label: 'What should I do at 1 PM?', prompt: 'What should I do at 1 PM?', icon: 'clock' },
  { label: 'What should I do next?', prompt: 'What should I do next?', icon: 'arrow' },
  { label: "What's on today?", prompt: "What's my schedule for today?", icon: 'calendar' },
  { label: "Tomorrow's plan", prompt: "What's my plan for tomorrow?", icon: 'list' },
];

type Operation = 'reschedule' | 'rename' | 'cancel';

function needsChange(group: AbstractControl): ValidationErrors | null {
  const v = group.value as { operation: Operation; new_start_time: string; new_end_time: string; new_date: string; new_activity: string };
  if (v.operation === 'cancel') return null;
  if (v.operation === 'rename') return v.new_activity?.trim() ? null : { nothingToChange: true };
  return v.new_start_time || v.new_end_time || v.new_date ? null : { nothingToChange: true };
}

@Component({
  selector: 'app-schedule-assistant',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    ChatThreadComponent,
    IconComponent,
    SkeletonComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    Time12Pipe,
    PrettyDatePipe,
    TimestampPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './schedule-assistant.component.html',
  styleUrl: './schedule-assistant.component.css',
})
export class ScheduleAssistantComponent implements OnInit {
  private readonly assistant = inject(AssistantService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  private readonly sync = inject(ScheduleSyncService);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly suggestions = SUGGESTIONS;
  readonly day = signal<'today' | 'tomorrow'>('today');
  readonly mode = signal<'chat' | 'form'>('chat');
  readonly sessionId = signal<number | null>(null);

  readonly plan = createLoader(() => (this.day() === 'today' ? this.assistant.today() : this.assistant.tomorrow()));
  readonly current = createLoader(() => this.assistant.current());
  readonly pending = createLoader(() => this.assistant.pending());

  readonly form = this.fb.nonNullable.group(
    {
      itemId: [0, Validators.min(1)],
      operation: ['reschedule' as Operation],
      new_start_time: [''],
      new_end_time: [''],
      new_date: [''],
      new_activity: ['', Validators.maxLength(255)],
      reason: ['', Validators.maxLength(255)],
    },
    { validators: needsChange },
  );
  readonly proposing = signal(false);
  readonly proposal = signal<ProposalResult | null>(null);
  readonly resolving = signal(false);
  readonly lastConfirmed = signal<ConfirmResult | null>(null);

  readonly items = computed(() => (this.plan.data()?.items ?? []).filter((i) => i.status !== 'cancelled'));
  readonly pendingAction = computed<PendingAction | null>(() => {
    const p = this.proposal();
    if (p?.status === 'pending_confirmation') return p.action;
    return this.pending.data() ?? null;
  });
  readonly pendingItem = computed(() => {
    const id = this.pendingAction()?.payload.item_id;
    return id ? (this.items().find((i) => i.id === id) ?? null) : null;
  });
  readonly proposalWarnings = computed(() => {
    const p = this.proposal();
    return p?.status === 'pending_confirmation' ? p.warnings : [];
  });

  /** Reload when a schedule change is saved anywhere (chat, assistant, My Schedule). */
  private readonly syncStart = this.sync.version();
  private readonly syncEffect = effect(() => {
    if (this.sync.version() !== this.syncStart) untracked(() => this.reloadAll());
  });

  reloadAll(): void {
    this.plan.load();
    this.current.load();
    this.pending.load();
  }

  ngOnInit(): void {
    if (this.browser) {
      const saved = Number(localStorage.getItem(SESSION_KEY));
      if (saved > 0) this.sessionId.set(saved);
    }
    this.plan.load();
    this.current.load();
    this.pending.load();
  }

  setDay(d: 'today' | 'tomorrow'): void {
    this.day.set(d);
    this.form.patchValue({ itemId: 0 });
    this.plan.load();
  }

  onSessionCreated(id: number): void {
    this.sessionId.set(id);
    if (this.browser) localStorage.setItem(SESSION_KEY, String(id));
  }

  newConversation(): void {
    this.sessionId.set(null);
    if (this.browser) localStorage.removeItem(SESSION_KEY);
  }

  onActivity(a: ChatActivity): void {
    if (a.scheduleChanged || a.intent === 'SCHEDULE_UPDATE' || a.intent === 'CONFIRMATION') {
      this.pending.load();
      this.proposal.set(null);
    }
  }

  selectedItem(): ScheduleItem | null {
    return this.items().find((i) => i.id === Number(this.form.controls.itemId.value)) ?? null;
  }

  propose(override?: { time?: string; date?: string; activity?: string }): void {
    this.form.markAllAsTouched();
    const it = this.selectedItem();
    if ((!it && !override) || (this.form.invalid && !override) || this.proposing()) return;
    const v = this.form.getRawValue();
    const req: ScheduleUpdateRequest = {
      activity: override?.activity ?? it!.activity,
      date: override?.date ?? it!.date,
      time: override?.time ?? it!.start_time,
    };
    if (v.operation === 'cancel') req.operation = 'cancel';
    if (v.operation === 'reschedule') {
      if (v.new_start_time) req.new_start_time = v.new_start_time;
      if (v.new_end_time) req.new_end_time = v.new_end_time;
      if (v.new_date) req.new_date = v.new_date;
    }
    if (v.operation === 'rename' && v.new_activity.trim()) req.new_activity = v.new_activity.trim();
    if (v.reason.trim()) req.reason = v.reason.trim();

    this.proposing.set(true);
    this.lastConfirmed.set(null);
    this.assistant.propose(req).subscribe({
      next: (res) => {
        this.proposing.set(false);
        this.proposal.set(res);
        if (res.status === 'pending_confirmation') this.pending.set(res.action);
      },
      error: (e) => {
        this.proposing.set(false);
        this.toast.error(e);
      },
    });
  }

  pickCandidate(c: ScheduleItem): void {
    this.propose({ activity: c.activity, date: c.date, time: c.start_time });
  }

  confirm(action: PendingAction): void {
    this.resolving.set(true);
    this.assistant.confirm(action.id).subscribe({
      next: (res) => {
        this.resolving.set(false);
        this.lastConfirmed.set(res);
        this.proposal.set(null);
        this.pending.set(null);
        this.form.reset({ itemId: 0, operation: 'reschedule' });
        this.toast.success('Your schedule has been updated.');
        this.sync.changed();
        if (res.warnings.length) this.toast.warning(res.warnings.join(' · '));
        this.plan.load();
        this.current.load();
      },
      error: (e) => {
        this.resolving.set(false);
        const err = toAppError(e);
        this.toast.error(err);
        if (err.isConflict || err.isNotFound) {
          this.proposal.set(null);
          this.pending.load();
          this.plan.load();
        }
      },
    });
  }

  cancel(action: PendingAction): void {
    this.resolving.set(true);
    this.assistant.cancel(action.id).subscribe({
      next: () => {
        this.resolving.set(false);
        this.proposal.set(null);
        this.pending.set(null);
        this.toast.info('No problem — your schedule was left unchanged.');
      },
      error: (e) => {
        this.resolving.set(false);
        this.toast.error(e);
        this.pending.load();
      },
    });
  }

  changes(a: PendingAction): { label: string; value: string }[] {
    const c = a.payload.changes ?? {};
    const out: { label: string; value: string }[] = [];
    if (a.payload.operation === 'cancel') return [{ label: 'Action', value: 'Cancel this activity' }];
    if (c.date) out.push({ label: 'Date', value: c.date });
    if (c.start_time && c.end_time) out.push({ label: 'Time', value: `${c.start_time}–${c.end_time}` });
    if (c.activity) out.push({ label: 'Activity', value: c.activity });
    return out;
  }
}
