import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { FieldErrors, RegisterRequest } from '../../core/models/auth.models';
import { toAppError } from '../../core/models/api.models';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { IconComponent } from '../../shared/components/icon/icon.component';

/** Same rules as the backend (app/utils/auth.py registration_errors); the backend re-validates everything. */
export const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;

type Field = keyof RegisterRequest;

/** Password needs a letter and a digit, and must not contain the username. */
const passwordStrength: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '');
  if (!v) return null;
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return { weak: true };
  const username = String(c.parent?.get('username')?.value ?? '').trim().toLowerCase();
  return username.length >= 3 && v.toLowerCase().includes(username) ? { containsUsername: true } : null;
};

const passwordsMatch: ValidatorFn = (g: AbstractControl): ValidationErrors | null => {
  const confirm = g.get('confirm_password');
  const mismatch = !!confirm?.value && confirm.value !== g.get('password')?.value;
  return mismatch ? { mismatch: true } : null;
};

/**
 * Sign-up page (POST /api/v1/auth/register). Same look as the sign-in page. On success the user is
 * sent to /login with the new username filled in; the account is not signed in automatically.
 */
@Component({
  selector: 'app-signup',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-page.css',
  template: `
    <div class="auth-page">
      <form class="card auth-card wide stack" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="brand">
          <div class="logo"><app-icon name="sparkle" [size]="20" /></div>
          <div>
            <h1>Create your account</h1>
            <div class="muted small">Personal AI keeps your schedule, chats and memories private to you</div>
          </div>
        </div>

        @if (error(); as message) {
          <div class="error" role="alert"><app-icon name="alert" [size]="16" /> {{ message }}</div>
        }

        <div class="field">
          <label for="full_name">Full name</label>
          <input id="full_name" class="input" type="text" formControlName="full_name" autocomplete="name"
                 maxlength="120" [attr.aria-invalid]="!!message('full_name')" autofocus />
          @if (message('full_name'); as m) { <div class="err">{{ m }}</div> }
        </div>

        <div class="row-2">
          <div class="field">
            <label for="username">Username</label>
            <input id="username" class="input" type="text" formControlName="username" autocomplete="username"
                   autocapitalize="none" spellcheck="false" maxlength="64" [attr.aria-invalid]="!!message('username')"
                   aria-describedby="username-hint" />
            @if (message('username'); as m) {
              <div class="err">{{ m }}</div>
            } @else {
              <div class="field-hint" id="username-hint">Letters, numbers, . _ -</div>
            }
          </div>

          <div class="field">
            <label for="email">Email</label>
            <input id="email" class="input" type="email" formControlName="email" autocomplete="email"
                   autocapitalize="none" spellcheck="false" maxlength="254" [attr.aria-invalid]="!!message('email')" />
            @if (message('email'); as m) { <div class="err">{{ m }}</div> }
          </div>
        </div>

        <div class="field">
          <label for="password">Password</label>
          <div class="password-wrap">
            <input id="password" class="input" [type]="showPassword() ? 'text' : 'password'" formControlName="password"
                   autocomplete="new-password" maxlength="128" [attr.aria-invalid]="!!message('password')"
                   aria-describedby="password-hint" />
            <button type="button" class="reveal" (click)="showPassword.set(!showPassword())"
                    [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'"
                    [attr.aria-pressed]="showPassword()" [attr.title]="showPassword() ? 'Hide password' : 'Show password'">
              <app-icon [name]="showPassword() ? 'eye-off' : 'eye'" [size]="17" />
            </button>
          </div>
          @if (message('password'); as m) {
            <div class="err">{{ m }}</div>
          } @else {
            <div class="field-hint" id="password-hint">At least {{ minPassword }} characters, with a letter and a number.</div>
          }
        </div>

        <div class="field">
          <label for="confirm_password">Confirm password</label>
          <div class="password-wrap">
            <input id="confirm_password" class="input" [type]="showConfirm() ? 'text' : 'password'"
                   formControlName="confirm_password" autocomplete="new-password" maxlength="128"
                   [attr.aria-invalid]="!!message('confirm_password')" />
            <button type="button" class="reveal" (click)="showConfirm.set(!showConfirm())"
                    [attr.aria-label]="showConfirm() ? 'Hide password' : 'Show password'"
                    [attr.aria-pressed]="showConfirm()" [attr.title]="showConfirm() ? 'Hide password' : 'Show password'">
              <app-icon [name]="showConfirm() ? 'eye-off' : 'eye'" [size]="17" />
            </button>
          </div>
          @if (message('confirm_password'); as m) { <div class="err">{{ m }}</div> }
        </div>

        <button type="submit" class="btn btn-primary submit" [disabled]="busy()">
          @if (busy()) {
            <span class="spinner" aria-hidden="true"></span>
          } @else {
            <app-icon name="user" [size]="15" />
          }
          {{ busy() ? 'Creating account…' : 'Create account' }}
        </button>

        <div class="switch">Already have an account? <a routerLink="/login">Sign in</a></div>
      </form>
    </div>
  `,
})
export class SignupComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly minPassword = MIN_PASSWORD;
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly showPassword = signal(false);
  readonly showConfirm = signal(false);
  /** Field messages from the backend (409 duplicate / 422 invalid); cleared when that field is edited. */
  private readonly serverErrors = signal<FieldErrors>({});

  readonly form = new FormGroup(
    {
      full_name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(120)] }),
      username: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.pattern(USERNAME_PATTERN)],
      }),
      email: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.pattern(EMAIL_PATTERN), Validators.maxLength(254)],
      }),
      password: new FormControl('', {
        nonNullable: true,
        validators: [
          Validators.required,
          Validators.minLength(MIN_PASSWORD),
          Validators.maxLength(MAX_PASSWORD),
          passwordStrength,
        ],
      }),
      confirm_password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    },
    { validators: passwordsMatch },
  );

  constructor() {
    for (const [name, control] of Object.entries(this.form.controls)) {
      control.valueChanges.subscribe(() => {
        if (this.serverErrors()[name as Field]) {
          this.serverErrors.update(({ [name as Field]: _removed, ...rest }) => rest);
        }
      });
    }
    // The username rule for the password depends on the username field.
    this.form.controls.username.valueChanges.subscribe(() =>
      this.form.controls.password.updateValueAndValidity({ emitEvent: false }),
    );
  }

  /** The message to show under a field, or null. */
  message(name: Field): string | null {
    const c = this.form.controls[name];
    const server = this.serverErrors()[name];
    if (server) return server;
    if (!(c.touched || c.dirty)) return null;
    const e = c.errors ?? {};
    switch (name) {
      case 'full_name':
        return e['required'] ? 'Enter your full name.' : e['maxlength'] ? 'At most 120 characters.' : null;
      case 'username':
        if (e['required']) return 'Choose a username.';
        return e['pattern'] ? '3-64 characters: letters, numbers, ".", "_" or "-", starting with a letter or number.' : null;
      case 'email':
        return e['required'] ? 'Enter your email address.' : e['pattern'] || e['maxlength'] ? 'Enter a valid email address.' : null;
      case 'password':
        if (e['required']) return 'Choose a password.';
        if (e['minlength']) return `Password must be at least ${MIN_PASSWORD} characters.`;
        if (e['maxlength']) return `Password must be at most ${MAX_PASSWORD} characters.`;
        if (e['weak']) return 'Password must contain at least one letter and one number.';
        return e['containsUsername'] ? 'Password must not contain your username.' : null;
      case 'confirm_password':
        if (e['required']) return 'Confirm your password.';
        return this.form.hasError('mismatch') ? 'Passwords do not match.' : null;
    }
  }

  submit(): void {
    if (this.busy()) return; // one request at a time
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    const body = this.form.getRawValue();
    this.form.disable({ emitEvent: false });
    this.auth
      .register(body)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: (user) => {
          const username = user.username ?? body.username.trim().toLowerCase();
          this.toast.success('Account created successfully.');
          this.auth.notice.set(`Account created. Sign in as ${username} with your new password.`);
          this.router.navigateByUrl('/login', { state: { username } });
        },
        error: (e) => {
          this.form.enable({ emitEvent: false });
          const err = toAppError(e);
          const fields = (err.details as { fields?: FieldErrors } | undefined)?.fields;
          if (fields && Object.keys(fields).length) {
            this.serverErrors.set(fields);
            this.error.set(err.status === 409 ? err.message : 'Please correct the highlighted fields.');
          } else {
            this.error.set(err.message);
          }
        },
      });
  }
}
