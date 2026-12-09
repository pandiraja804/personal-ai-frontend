import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { environment } from '../../../environments/environment';
import { toAppError } from '../../core/models/api.models';
import { AuthService } from '../../core/services/auth.service';
import { IconComponent } from '../../shared/components/icon/icon.component';

/** After this long without an answer, explain that the (Render) backend may be starting up. */
const SLOW_SERVER_MS = 6000;

/**
 * Sign-in page. Credentials are checked by POST /api/v1/auth/login (username or email + password);
 * nothing is validated here. Development builds pre-fill the form from environment.devLogin
 * (production builds have no defaults). Coming from sign-up, the new username is pre-filled.
 */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-page.css',
  template: `
    <div class="auth-page">
      <form class="card auth-card stack" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="brand">
          <div class="logo"><app-icon name="sparkle" [size]="20" /></div>
          <div>
            <h1>Personal AI</h1>
            <div class="muted small">Sign in to your assistant</div>
          </div>
        </div>

        @if (auth.notice(); as notice) {
          <div class="notice" role="status"><app-icon name="info" [size]="16" /> {{ notice }}</div>
        }
        @if (error(); as message) {
          <div class="error" role="alert"><app-icon name="alert" [size]="16" /> {{ message }}</div>
        }
        @if (slow()) {
          <div class="hint" role="status">
            <app-icon name="clock" [size]="16" /> The server is waking up. The first sign-in can take up to a minute.
          </div>
        }

        <div class="field">
          <label for="username">Username or email</label>
          <input id="username" class="input" type="text" formControlName="username" autocomplete="username"
                 autocapitalize="none" spellcheck="false" placeholder="admin or your email"
                 [attr.aria-invalid]="showError('username')" autofocus />
          @if (showError('username')) { <div class="err">Enter your username or email.</div> }
        </div>

        <div class="field">
          <label for="password">Password</label>
          <div class="password-wrap">
            <input id="password" class="input" [type]="showPassword() ? 'text' : 'password'" formControlName="password"
                   autocomplete="current-password" [attr.aria-invalid]="showError('password')" />
            <button type="button" class="reveal" (click)="showPassword.set(!showPassword())"
                    [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'"
                    [attr.aria-pressed]="showPassword()" [attr.title]="showPassword() ? 'Hide password' : 'Show password'">
              <app-icon [name]="showPassword() ? 'eye-off' : 'eye'" [size]="17" />
            </button>
          </div>
          @if (showError('password')) { <div class="err">Enter your password.</div> }
        </div>

        <button type="submit" class="btn btn-primary submit" [disabled]="busy()">
          @if (busy()) {
            <span class="spinner" aria-hidden="true"></span>
          } @else {
            <app-icon name="lock" [size]="15" />
          }
          {{ busy() ? 'Signing in…' : 'Sign in' }}
        </button>

        <div class="switch">New here? <a routerLink="/signup">Create an account</a></div>
      </form>
    </div>
  `,
})
export class LoginComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  /** Bound from the ?returnUrl= query parameter (withComponentInputBinding). */
  readonly returnUrl = input<string | undefined>();

  readonly busy = signal(false);
  readonly slow = signal(false);
  readonly error = signal<string | null>(null);
  readonly showPassword = signal(false);
  private slowTimer?: ReturnType<typeof setTimeout>;

  /** Username handed over by the sign-up page (router navigation state). */
  private readonly registeredUsername = this.router.getCurrentNavigation()?.extras.state?.['username'] as
    | string
    | undefined;

  readonly form = new FormGroup({
    username: new FormControl(this.registeredUsername ?? environment.devLogin?.username ?? '', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    password: new FormControl(this.registeredUsername ? '' : (environment.devLogin?.password ?? ''), {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.slowTimer));
  }

  showError(name: 'username' | 'password'): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || c.dirty);
  }

  submit(): void {
    if (this.busy()) return; // one request at a time
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    const { username, password } = this.form.getRawValue();
    this.form.disable({ emitEvent: false }); // no edits or second submit while the request runs
    this.slowTimer = setTimeout(() => this.slow.set(true), SLOW_SERVER_MS);
    this.auth
      .login(username, password)
      .pipe(
        // Runs on success, error and unsubscribe alike, so the button can never stay in "Signing in…".
        finalize(() => {
          clearTimeout(this.slowTimer);
          this.slow.set(false);
          this.busy.set(false);
        }),
      )
      .subscribe({
        next: () => this.router.navigateByUrl(this.safeReturnUrl()),
        error: (e) => {
          this.form.enable({ emitEvent: false });
          this.form.controls.password.reset();
          // 401: "Invalid username or password."; 403: account disabled; 0 / 5xx: friendly-error.ts text.
          this.error.set(toAppError(e).message);
        },
      });
  }

  /** Only in-app paths, never an external URL passed in the query string. */
  private safeReturnUrl(): string {
    const url = this.returnUrl();
    const blocked = ['/login', '/signup'];
    return url && url.startsWith('/') && !url.startsWith('//') && !blocked.some((b) => url.startsWith(b))
      ? url
      : '/dashboard';
  }
}
