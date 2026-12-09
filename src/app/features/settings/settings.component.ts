import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { API_BASE_URL } from '../../core/config/api.config';
import { PreferredLanguage } from '../../core/models/memory.models';
import { MemoryService } from '../../core/services/memory.service';
import { NotificationService } from '../../core/services/notification.service';
import { ThemeService } from '../../core/services/theme.service';
import { ToastService } from '../../core/services/toast.service';
import { AuthService } from '../../core/services/auth.service';
import { createLoader } from '../../core/utils/loader';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { ErrorStateComponent, SkeletonComponent } from '../../shared/components/state/state.components';
import { HumanizePipe } from '../../shared/pipes/format.pipes';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [ReactiveFormsModule, IconComponent, SkeletonComponent, ErrorStateComponent, HumanizePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>Settings</h1>
          <div class="sub">Appearance, language and your connection to the assistant backend.</div>
        </div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h2><app-icon name="sun" /> Appearance</h2></div>
          <div class="theme-pick">
            <button type="button" class="theme-opt" [class.active]="theme.theme() === 'light'" (click)="theme.set('light')">
              <span class="preview light"><span></span><span></span></span> Light
            </button>
            <button type="button" class="theme-opt" [class.active]="theme.theme() === 'dark'" (click)="theme.set('dark')">
              <span class="preview dark"><span></span><span></span></span> Dark
            </button>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2><app-icon name="languages" /> Assistant language</h2></div>
          <p class="muted small">The chatbot understands English, Tamil and Tanglish. Choose how it should reply.</p>
          <div class="chips lang">
            @for (l of languages; track l.key) {
              <button type="button" class="chip" [class.active]="memory.profile()?.user?.preferred_language === l.key"
                      (click)="setLanguage(l.key)" [disabled]="savingLang() || !memory.profile()">{{ l.label }}</button>
            }
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h2><app-icon name="user" /> Account</h2>
            <button type="button" class="btn btn-ghost btn-sm" (click)="auth.logout()"><app-icon name="log-out" [size]="14" /> Sign out</button>
          </div>
          <div class="kv"><span class="muted">Name</span><span>{{ auth.user()?.name || '—' }}</span></div>
          @if (auth.user()?.username) {
            <div class="kv"><span class="muted">Username</span><span>{{ auth.user()?.username }}</span></div>
          }
          <div class="kv"><span class="muted">Email</span><span>{{ auth.user()?.email || '—' }}</span></div>
          <form class="stack pw-form" [formGroup]="passwordForm" (ngSubmit)="changePassword()" novalidate>
            <div class="label">Change password</div>
            <input class="input" type="password" formControlName="current" autocomplete="current-password"
                   placeholder="Current password" aria-label="Current password" />
            <input class="input" type="password" formControlName="next" autocomplete="new-password"
                   placeholder="New password (at least 8 characters)" aria-label="New password" />
            @if (passwordForm.controls.next.touched && passwordForm.controls.next.invalid) {
              <div class="err small">The new password needs at least 8 characters.</div>
            }
            <div class="row">
              <button type="submit" class="btn btn-primary btn-sm" [disabled]="changingPassword()">
                {{ changingPassword() ? 'Saving…' : 'Change password' }}
              </button>
            </div>
            <p class="faint small">Changing the password signs out every other device.</p>
          </form>
        </div>

        <div class="card">
          <div class="card-head">
            <h2><app-icon name="server" /> Backend connection</h2>
            <button type="button" class="btn btn-ghost btn-sm" (click)="health.load()"><app-icon name="refresh" [size]="14" /> Test</button>
          </div>
          <div class="kv"><span class="muted">API URL</span><code>{{ apiUrl }}</code></div>
          @if (health.loading()) {
            <app-skeleton [rows]="3" />
          } @else if (health.errorMessage()) {
            <app-error-state [message]="health.errorMessage()!" (retry)="health.load()" />
          } @else if (health.data()) {
            <div class="kv"><span class="muted">Status</span>
              <span class="badge" [class.badge-success]="health.data()!.status === 'ok'" [class.badge-warning]="health.data()!.status !== 'ok'">{{ health.data()!.status }}</span></div>
            <div class="kv"><span class="muted">Database</span><span>{{ health.data()!.database }}</span></div>
            <div class="kv"><span class="muted">AI service</span>
              <span class="badge" [class.badge-success]="health.data()!.openai_configured" [class.badge-warning]="!health.data()!.openai_configured">
                {{ health.data()!.openai_configured ? 'Configured' : 'Not configured' }}</span></div>
            <div class="kv"><span class="muted">Server time</span><span>{{ health.data()!.server_time_local }} ({{ health.data()!.timezone }})</span></div>
          }
          <p class="faint small note"><app-icon name="info" [size]="12" /> API keys live only in the backend's .env file. The browser never sees them.</p>
        </div>

        <div class="card span-2">
          <div class="card-head">
            <h2><app-icon name="clock" /> Background scheduler</h2>
            <button type="button" class="btn btn-secondary btn-sm" (click)="runScheduler()" [disabled]="running()">
              @if (running()) { <span class="spinner" style="width: 13px; height: 13px"></span> } <app-icon name="refresh" [size]="14" /> Run catch-up now
            </button>
          </div>
          <p class="muted small">Sends check-in prompts every hour and builds your daily report at night. Catch-up is safe to run anytime. It only fills in what's missing.</p>
          @if (scheduler.loading() && !scheduler.data()) {
            <app-skeleton [rows]="3" />
          } @else if (scheduler.errorMessage()) {
            <app-error-state [message]="scheduler.errorMessage()!" (retry)="scheduler.load()" />
          } @else if (scheduler.data()) {
            <div class="sched-grid">
              <div class="kv"><span class="muted">Running</span>
                <span class="badge" [class.badge-success]="scheduler.data()!.running" [class.badge-warning]="!scheduler.data()!.running">{{ scheduler.data()!.running ? 'Yes' : 'No' }}</span></div>
              <div class="kv"><span class="muted">Tracking window</span><span>{{ scheduler.data()!.tracking_window }}</span></div>
              <div class="kv"><span class="muted">Last catch-up</span><span>{{ scheduler.data()!.last_reconcile || '—' }}</span></div>
              @if (scheduler.data()!.reason) { <div class="kv"><span class="muted">Note</span><span>{{ scheduler.data()!.reason }}</span></div> }
            </div>
            @if (scheduler.data()!.jobs.length) {
              <table class="table compact jobs">
                <thead><tr><th>Job</th><th>Next run</th></tr></thead>
                <tbody>
                  @for (j of scheduler.data()!.jobs; track j.id) {
                    <tr><td>{{ j.id | humanize }}</td><td class="mono">{{ j.next_run || '—' }}</td></tr>
                  }
                </tbody>
              </table>
            }
          }
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .theme-pick { display: flex; gap: 12px; }
      .theme-opt { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 12px; border-radius: 14px; border: 2px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-weight: 600; cursor: pointer; }
      .theme-opt.active { border-color: var(--primary); }
      .preview { width: 100%; height: 64px; border-radius: 10px; display: grid; grid-template-columns: 30% 1fr; overflow: hidden; border: 1px solid var(--border); }
      .preview.light span:first-child { background: #111827; } .preview.light span:last-child { background: #f8fafc; }
      .preview.dark span:first-child { background: #0d1119; } .preview.dark span:last-child { background: #161b26; }
      .lang { margin-top: 12px; }
      .pw-form { margin-top: 14px; gap: 10px; } .pw-form .input { max-width: 340px; }
      .err { color: var(--danger-text); margin-top: 6px; }
      .kv { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
      .kv:last-child { border-bottom: 0; }
      code { font-size: 12.5px; background: var(--surface-muted); padding: 2px 6px; border-radius: 6px; }
      .note { margin-top: 12px; display: flex; gap: 6px; align-items: center; }
      .sched-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 24px; margin-top: 8px; }
      .jobs { margin-top: 14px; }
      @media (max-width: 640px) { .sched-grid { grid-template-columns: minmax(0, 1fr); } }
    `,
  ],
})
export class SettingsComponent implements OnInit {
  readonly theme = inject(ThemeService);
  readonly memory = inject(MemoryService);
  readonly auth = inject(AuthService);
  private readonly notifications = inject(NotificationService);
  private readonly toast = inject(ToastService);
  readonly apiUrl = inject(API_BASE_URL);

  readonly languages: { key: PreferredLanguage; label: string }[] = [
    { key: 'auto', label: 'Auto-detect' },
    { key: 'en', label: 'English' },
    { key: 'ta', label: 'தமிழ் (Tamil)' },
  ];
  readonly savingLang = signal(false);
  readonly running = signal(false);
  readonly changingPassword = signal(false);
  /** Same minimum as the backend (app/utils/auth.py MIN_PASSWORD_LENGTH); the backend re-validates. */
  readonly passwordForm = new FormGroup({
    current: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    next: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(8)] }),
  });

  readonly health = createLoader(() => this.notifications.health());
  readonly scheduler = createLoader(() => this.notifications.schedulerStatus());

  ngOnInit(): void {
    this.health.load();
    this.scheduler.load();
    if (!this.memory.profile()) this.memory.loadProfile().subscribe({ error: () => undefined });
  }

  setLanguage(lang: PreferredLanguage): void {
    this.savingLang.set(true);
    this.memory.updateProfile({ preferred_language: lang }).subscribe({
      next: () => {
        this.savingLang.set(false);
        this.toast.success('Language preference saved.');
      },
      error: (e) => {
        this.savingLang.set(false);
        this.toast.error(e);
      },
    });
  }

  changePassword(): void {
    if (this.changingPassword()) return;
    if (this.passwordForm.invalid) {
      this.passwordForm.markAllAsTouched();
      return;
    }
    const { current, next } = this.passwordForm.getRawValue();
    this.changingPassword.set(true);
    this.auth.changePassword(current, next).subscribe({
      next: () => {
        this.changingPassword.set(false);
        this.passwordForm.reset();
        this.toast.success('Password changed. Other devices have been signed out.');
      },
      error: (e) => {
        this.changingPassword.set(false);
        this.toast.error(e);
      },
    });
  }

  runScheduler(): void {
    this.running.set(true);
    this.notifications.runScheduler().subscribe({
      next: () => {
        this.running.set(false);
        this.toast.success('Catch-up complete. Missed prompts and reports are up to date.');
        this.scheduler.load();
        this.notifications.list().subscribe({ error: () => undefined });
      },
      error: (e) => {
        this.running.set(false);
        this.toast.error(e);
      },
    });
  }
}
