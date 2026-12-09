import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ItemMutationResult, ScheduleItem, ScheduleItemInput } from '../../../core/models/schedule.models';
import { ScheduleService } from '../../../core/services/schedule.service';
import { ToastService } from '../../../core/services/toast.service';
import { toAppError } from '../../../core/models/api.models';
import { ModalComponent } from '../../../shared/components/modal/modal.component';

function timeOrder(group: AbstractControl): ValidationErrors | null {
  const s = group.get('start_time')?.value as string;
  const e = group.get('end_time')?.value as string;
  return s && e && e <= s ? { timeOrder: true } : null;
}

/** Create (POST /schedules/items) or edit (PATCH /schedules/items/{id}) a schedule entry. */
@Component({
  selector: 'app-item-form',
  standalone: true,
  imports: [ReactiveFormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [title]="item() ? 'Edit activity' : 'Add activity'" (close)="closed.emit()">
      <form [formGroup]="form" (ngSubmit)="save()" id="item-form" class="form-grid">
        <div class="field full">
          <label for="f-activity">Activity</label>
          <input id="f-activity" class="input" formControlName="activity" maxlength="255" placeholder="e.g. Angular practice" />
          @if (form.controls.activity.touched && form.controls.activity.invalid) {
            <span class="err">Activity is required (max 255 characters).</span>
          }
        </div>
        <div class="field full">
          <label for="f-date">Date</label>
          <input id="f-date" class="input" type="date" formControlName="date" />
        </div>
        <div class="field">
          <label for="f-start">Start time</label>
          <input id="f-start" class="input" type="time" formControlName="start_time" />
        </div>
        <div class="field">
          <label for="f-end">End time</label>
          <input id="f-end" class="input" type="time" formControlName="end_time" />
        </div>
        @if (form.errors?.['timeOrder'] && (form.controls.end_time.touched || form.controls.start_time.touched)) {
          <div class="field full"><span class="err">End time must be after the start time.</span></div>
        }
        <div class="field full">
          <label for="f-notes">Description <span class="faint">(optional)</span></label>
          <textarea id="f-notes" class="textarea" formControlName="notes" rows="2"></textarea>
        </div>
        @if (item()) {
          <div class="field">
            <label for="f-status">Status</label>
            <select id="f-status" class="select" formControlName="status">
              <option value="planned">Planned</option>
              <option value="completed">Completed</option>
              <option value="skipped">Skipped</option>
            </select>
          </div>
          <div class="field">
            <label for="f-reason">Reason for change <span class="faint">(optional)</span></label>
            <input id="f-reason" class="input" formControlName="reason" maxlength="500" placeholder="e.g. Meeting ran late" />
          </div>
          <div class="field full"><span class="help">Your original plan is kept in the change history.</span></div>
        }
        @if (serverError()) {
          <div class="field full"><div class="alert alert-danger">{{ serverError() }}</div></div>
        }
      </form>
      <div modal-footer>
        <button type="button" class="btn btn-secondary" (click)="closed.emit()">Cancel</button>
        <button type="submit" form="item-form" class="btn btn-primary" [disabled]="saving()">
          @if (saving()) { <span class="spinner" style="width: 14px; height: 14px"></span> }
          {{ item() ? 'Save changes' : 'Add activity' }}
        </button>
      </div>
    </app-modal>
  `,
})
export class ItemFormComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly schedule = inject(ScheduleService);
  private readonly toast = inject(ToastService);

  readonly item = input<ScheduleItem | null>(null);
  readonly defaultDate = input<string>('');
  readonly saved = output<ItemMutationResult>();
  readonly closed = output<void>();

  readonly saving = signal(false);
  readonly serverError = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group(
    {
      activity: ['', [Validators.required, Validators.maxLength(255)]],
      date: ['', Validators.required],
      start_time: ['', Validators.required],
      end_time: ['', Validators.required],
      notes: [''],
      status: ['planned' as ScheduleItem['status']],
      reason: ['', Validators.maxLength(500)],
    },
    { validators: timeOrder },
  );

  ngOnInit(): void {
    const it = this.item();
    if (it) {
      this.form.patchValue({
        activity: it.activity,
        date: it.date,
        start_time: it.start_time,
        end_time: it.end_time,
        notes: it.notes ?? '',
        status: it.status === 'cancelled' ? 'planned' : it.status,
      });
    } else {
      this.form.patchValue({ date: this.defaultDate() });
    }
  }

  save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;
    const v = this.form.getRawValue();
    const it = this.item();
    let body: ScheduleItemInput;
    if (it) {
      // Send only what changed (the backend rejects a no-op update).
      body = {};
      if (v.activity.trim() !== it.activity) body.activity = v.activity.trim();
      if (v.date !== it.date) body.date = v.date;
      if (v.start_time !== it.start_time) body.start_time = v.start_time;
      if (v.end_time !== it.end_time) body.end_time = v.end_time;
      if ((v.notes.trim() || null) !== (it.notes || null)) body.notes = v.notes.trim() || null;
      if (v.status !== it.status) body.status = v.status;
      if (!Object.keys(body).length) {
        this.closed.emit();
        return;
      }
      if (v.reason.trim()) body.reason = v.reason.trim();
    } else {
      body = {
        activity: v.activity.trim(),
        date: v.date,
        start_time: v.start_time,
        end_time: v.end_time,
        ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
      };
    }
    this.saving.set(true);
    this.serverError.set(null);
    const req = it ? this.schedule.updateItem(it.id, body) : this.schedule.createItem(body);
    req.subscribe({
      next: (r) => {
        this.saving.set(false);
        this.toast.success(it ? 'Activity updated.' : 'Activity added to your schedule.');
        if (r.warnings.length) this.toast.warning(r.warnings.join(' · '));
        this.saved.emit(r);
      },
      error: (e) => {
        this.saving.set(false);
        this.serverError.set(toAppError(e).message);
      },
    });
  }
}
