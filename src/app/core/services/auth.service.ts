import { isPlatformBrowser } from '@angular/common';
import { Injectable, NgZone, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, finalize, of, tap, catchError, map } from 'rxjs';
import { AuthUser, LoginResponse, RegisterRequest, RegisterResponse, StoredSession } from '../models/auth.models';
import { ApiService } from './api.service';
import { UserContextService } from './user-context.service';

const KEY = 'pai.auth';
/** Treat the token as expired a little early so a request never races the server-side expiry. */
const EXPIRY_SKEW_MS = 30_000;
/** Per-user data the app keeps in localStorage; removed on sign-out so the next user never sees it. */
const USER_SCOPED_KEYS = ['pai.chatSession', 'pai.assistantSession'];
const USER_SCOPED_PREFIXES = ['pai.localTurns.'];

/**
 * Sign-in state for the Flask auth API (app/routes/auth_routes.py):
 *   POST /auth/register {username, email, full_name, password, confirm_password} -> 201 {user}
 *   POST /auth/login {username, password} -> {access_token, token_type, expires_in, user}
 *   (username may also be the account's email address)
 *   GET  /auth/me, POST /auth/logout (revokes all tokens), POST /auth/change-password (returns a new token)
 *
 * The token is kept in localStorage with its expiry time. All password checks, hashing, token signing
 * and revocation happen in the backend; this service only stores and forwards the token.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);
  private readonly userContext = inject(UserContextService);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly session = signal<StoredSession | null>(this.read());
  private expiryTimer?: ReturnType<typeof setTimeout>;

  readonly user = computed<AuthUser | null>(() => this.session()?.user ?? null);
  readonly isAuthenticated = computed(() => this.valid(this.session()));
  /** Message shown on the login page after an automatic sign-out (expired / revoked token). */
  readonly notice = signal<string | null>(null);

  constructor() {
    this.scheduleExpiry();
  }

  /** The bearer token, or null when signed out or expired. */
  token(): string | null {
    const s = this.session();
    return this.valid(s) ? s!.token : null;
  }

  login(username: string, password: string): Observable<AuthUser> {
    return this.api
      .post<LoginResponse>('/auth/login', { username: username.trim(), password })
      .pipe(tap((r) => this.store(r)), map((r) => r.user));
  }

  /** Creates an account. Does not sign in: the caller sends the user to the login page. */
  register(body: RegisterRequest): Observable<AuthUser> {
    const payload: RegisterRequest = {
      ...body,
      username: body.username.trim().toLowerCase(),
      email: body.email.trim().toLowerCase(),
      full_name: body.full_name.trim(),
    };
    return this.api.post<RegisterResponse>('/auth/register', payload).pipe(map((r) => r.user));
  }

  changePassword(currentPassword: string, newPassword: string): Observable<AuthUser> {
    // The backend revokes every older token and returns a fresh one for this browser.
    return this.api
      .post<LoginResponse>('/auth/change-password', { current_password: currentPassword, new_password: newPassword })
      .pipe(tap((r) => this.store(r)), map((r) => r.user));
  }

  /** Refreshes the signed-in user from GET /auth/me (also proves the token is still accepted). */
  refreshUser(): Observable<AuthUser | null> {
    if (!this.token()) return of(null);
    return this.api.get<AuthUser>('/auth/me').pipe(
      tap((user) => {
        const s = this.session();
        if (s) this.write({ ...s, user });
      }),
    );
  }

  /** Signs out on the server (revokes the token on all devices) and locally, then shows the login page. */
  logout(): void {
    if (!this.token()) {
      this.finishSignOut(null);
      return;
    }
    this.api
      .post('/auth/logout')
      .pipe(
        catchError(() => of(null)), // an expired/revoked token or a network error must not block signing out
        finalize(() => this.finishSignOut(null)),
      )
      .subscribe();
  }

  /** Called on any 401 from the API: the token expired or was revoked elsewhere. */
  handleUnauthorized(message = 'Your session has expired. Please sign in again.'): void {
    if (!this.session()) return; // already signed out (e.g. several requests failing at once)
    this.finishSignOut(message);
  }

  // ------------------------------------------------------------------ internals

  private finishSignOut(notice: string | null): void {
    const returnUrl = this.browser ? this.currentUrl() : '/';
    this.clear();
    this.notice.set(notice);
    if (!this.browser) return;
    // A full page load resets every in-memory cache (profile, notifications, chat state), so nothing
    // from this user is left on screen for the next person who signs in.
    const query = returnUrl && returnUrl !== '/' && !returnUrl.startsWith('/login')
      ? `?returnUrl=${encodeURIComponent(returnUrl)}`
      : '';
    if (notice) sessionStorage.setItem('pai.authNotice', notice);
    this.redirect(`/login${query}`);
  }

  /** Full page load (separate method so tests can replace it). */
  redirect(url: string): void {
    window.location.assign(url);
  }

  private currentUrl(): string {
    return this.router.url || window.location.pathname;
  }

  private store(r: LoginResponse): void {
    this.write({ token: r.access_token ?? r.token, expiresAt: Date.now() + r.expires_in * 1000 - EXPIRY_SKEW_MS, user: r.user });
    // Keep the legacy X-User-Id header in step with the signed-in account (the backend ignores it
    // when AUTH_REQUIRED=true, but local AUTH_REQUIRED=false setups still use it).
    this.userContext.setUserId(r.user.id);
    this.notice.set(null);
    this.scheduleExpiry();
  }

  private write(s: StoredSession): void {
    this.session.set(s);
    if (this.browser) localStorage.setItem(KEY, JSON.stringify(s));
  }

  private clear(): void {
    this.session.set(null);
    clearTimeout(this.expiryTimer);
    if (!this.browser) return;
    localStorage.removeItem(KEY);
    for (const k of USER_SCOPED_KEYS) localStorage.removeItem(k);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && USER_SCOPED_PREFIXES.some((p) => k.startsWith(p))) localStorage.removeItem(k);
    }
  }

  private read(): StoredSession | null {
    if (!this.browser) return null;
    const notice = sessionStorage.getItem('pai.authNotice');
    if (notice) {
      sessionStorage.removeItem('pai.authNotice');
      queueMicrotask(() => this.notice.set(notice));
    }
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as StoredSession | null;
      if (s && typeof s.token === 'string' && typeof s.expiresAt === 'number' && s.user) {
        if (this.valid(s)) return s;
        localStorage.removeItem(KEY); // expired while the browser was closed
        if (!notice) queueMicrotask(() => this.notice.set('Your session has expired. Please sign in again.'));
      }
    } catch {
      localStorage.removeItem(KEY);
    }
    return null;
  }

  private valid(s: StoredSession | null): boolean {
    return !!s && Date.now() < s.expiresAt;
  }

  /** Signs the user out when the token expires while the app is open. */
  private scheduleExpiry(): void {
    clearTimeout(this.expiryTimer);
    const s = this.session();
    if (!this.browser || !s) return;
    const ms = Math.min(s.expiresAt - Date.now(), 2_147_000_000); // setTimeout's 32-bit limit
    this.zone.runOutsideAngular(() => {
      this.expiryTimer = setTimeout(() => this.zone.run(() => this.handleUnauthorized()), Math.max(ms, 0));
    });
  }
}
