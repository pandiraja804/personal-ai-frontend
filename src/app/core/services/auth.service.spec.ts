import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { API_BASE_URL } from '../config/api.config';
import { authGuard, guestGuard } from '../guards/auth.guard';
import { authInterceptor, errorInterceptor, userIdInterceptor } from '../interceptors/api.interceptors';
import { AppError } from '../models/api.models';
import { AuthService } from './auth.service';

const BASE = 'http://api.test/api/v1';
const USER = { id: 7, name: 'Owner', email: 'owner@example.com' };

describe('AuthService + authInterceptor + guards', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let auth: AuthService;
  let redirects: string[];

  function setup(): void {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([userIdInterceptor, authInterceptor, errorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: BASE },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    redirects = [];
    spyOn(auth, 'redirect').and.callFake((url: string) => redirects.push(url));
  }

  function signIn(expiresIn = 3600): void {
    auth.login('  owner@example.com ', 'secret-pass').subscribe();
    const req = ctrl.expectOne(`${BASE}/auth/login`);
    expect(req.request.body).toEqual({ username: 'owner@example.com', password: 'secret-pass' });
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({ success: true, data: { token: 'tok-1', token_type: 'Bearer', expires_in: expiresIn, user: USER } });
  }

  function runGuard(guard: typeof authGuard, url: string): boolean | UrlTree {
    return TestBed.runInInjectionContext(
      () => guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot) as boolean | UrlTree,
    );
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    ctrl.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('logs in, stores the session and sends the bearer token on API calls', () => {
    setup();
    signIn();
    expect(auth.isAuthenticated()).toBeTrue();
    expect(auth.user()?.email).toBe('owner@example.com');
    expect(JSON.parse(localStorage.getItem('pai.auth')!).token).toBe('tok-1');
    expect(JSON.parse(localStorage.getItem('pai.auth')!).password).toBeUndefined();

    http.get(`${BASE}/notifications`).subscribe();
    const req = ctrl.expectOne(`${BASE}/notifications`);
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok-1');
    expect(req.request.headers.get('X-User-Id')).toBe('7'); // kept in step with the account
    req.flush({ success: true, data: [] });
  });

  it('does not send a token to other hosts', () => {
    setup();
    signIn();
    http.get('https://elsewhere.example.com/x').subscribe();
    expect(ctrl.expectOne('https://elsewhere.example.com/x').request.headers.has('Authorization')).toBeFalse();
  });

  it('a wrong password shows the backend message and does not sign in or redirect', () => {
    setup();
    let error: AppError | undefined;
    auth.login('owner@example.com', 'wrong').subscribe({ error: (e) => (error = e) });
    ctrl.expectOne(`${BASE}/auth/login`).flush(
      { success: false, data: null, error: { code: 'UNAUTHORIZED', message: 'Invalid username or password.' } },
      { status: 401, statusText: 'Unauthorized' },
    );
    expect(error?.message).toBe('Invalid username or password.');
    expect(auth.isAuthenticated()).toBeFalse();
    expect(redirects).toEqual([]);
  });

  it('shows the lockout message on 429', () => {
    setup();
    let error: AppError | undefined;
    auth.login('owner@example.com', 'x').subscribe({ error: (e) => (error = e) });
    ctrl.expectOne(`${BASE}/auth/login`).flush(
      { success: false, data: null,
        error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many failed login attempts. Please wait and try again.' } },
      { status: 429, statusText: 'Too Many Requests' },
    );
    expect(error?.message).toContain('Too many failed login attempts');
  });

  it('prefers access_token (JWT) over the legacy token field', () => {
    setup();
    auth.login('owner', 'secret-pass').subscribe();
    ctrl.expectOne(`${BASE}/auth/login`).flush({
      success: true,
      data: { access_token: 'jwt-1', token: 'jwt-1', token_type: 'Bearer', expires_in: 3600, user: USER },
    });
    expect(auth.token()).toBe('jwt-1');
  });

  it('shows the backend message for a disabled account (403)', () => {
    setup();
    let error: AppError | undefined;
    auth.login('owner', 'secret-pass').subscribe({ error: (e) => (error = e) });
    ctrl.expectOne(`${BASE}/auth/login`).flush(
      { success: false, data: null,
        error: { code: 'ACCOUNT_DISABLED', message: 'This account has been deactivated. Please contact the administrator.' } },
      { status: 403, statusText: 'Forbidden' },
    );
    expect(error?.message).toContain('deactivated');
    expect(auth.isAuthenticated()).toBeFalse();
  });

  it('register posts the normalised form without a token and does not sign in', () => {
    setup();
    signIn(); // even with a stale session, the public endpoint gets no Authorization header
    let created: unknown;
    auth
      .register({ username: ' Asha_K ', email: ' Asha@Example.com ', full_name: ' Asha ', password: 'Pass12345',
        confirm_password: 'Pass12345' })
      .subscribe((u) => (created = u));
    const req = ctrl.expectOne(`${BASE}/auth/register`);
    expect(req.request.body).toEqual({ username: 'asha_k', email: 'asha@example.com', full_name: 'Asha',
      password: 'Pass12345', confirm_password: 'Pass12345' });
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({ success: true, message: 'Account created successfully', data: { user: { ...USER, id: 8 } } }, {
      status: 201, statusText: 'Created' });
    expect((created as { id: number }).id).toBe(8);
    expect(auth.token()).toBe('tok-1'); // unchanged
  });

  it('a 409 from register keeps the field errors and never signs anyone out', () => {
    setup();
    signIn();
    let error: AppError | undefined;
    auth
      .register({ username: 'owner', email: 'o@example.com', full_name: 'O', password: 'Pass12345',
        confirm_password: 'Pass12345' })
      .subscribe({ error: (e) => (error = e) });
    ctrl.expectOne(`${BASE}/auth/register`).flush(
      { success: false, data: null, error: { code: 'CONFLICT', message: 'This username is already taken.',
        details: { fields: { username: 'This username is already taken.' } } } },
      { status: 409, statusText: 'Conflict' },
    );
    expect(error?.message).toBe('This username is already taken.');
    expect((error?.details as { fields: Record<string, string> }).fields['username']).toBeDefined();
    expect(redirects).toEqual([]);
  });

  it('a 401 from a data endpoint signs out and goes to the login page', () => {
    setup();
    signIn();
    localStorage.setItem('pai.chatSession', '12');
    localStorage.setItem('pai.localTurns.12', '[]');
    localStorage.setItem('pai.theme', 'dark');
    http.get(`${BASE}/memory/profile`).subscribe({ error: () => undefined });
    ctrl.expectOne(`${BASE}/memory/profile`).flush(
      { success: false, data: null, error: { code: 'UNAUTHORIZED', message: 'Invalid authentication token.' } },
      { status: 401, statusText: 'Unauthorized' },
    );
    expect(auth.isAuthenticated()).toBeFalse();
    expect(localStorage.getItem('pai.auth')).toBeNull();
    expect(localStorage.getItem('pai.chatSession')).toBeNull(); // per-user data removed
    expect(localStorage.getItem('pai.localTurns.12')).toBeNull();
    expect(localStorage.getItem('pai.theme')).toBe('dark'); // device preference kept
    expect(redirects.length).toBe(1);
    expect(redirects[0]).toMatch(/^\/login/);
    expect(sessionStorage.getItem('pai.authNotice')).toContain('expired');
  });

  it('logout revokes the token on the server, then clears the session', () => {
    setup();
    signIn();
    auth.logout();
    const req = ctrl.expectOne(`${BASE}/auth/logout`);
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok-1');
    req.flush({ success: true, data: { logged_out: true } });
    expect(auth.isAuthenticated()).toBeFalse();
    expect(redirects).toEqual(['/login']);
  });

  it('logout still signs out locally when the server is unreachable', () => {
    setup();
    signIn();
    auth.logout();
    ctrl.expectOne(`${BASE}/auth/logout`).error(new ProgressEvent('error'));
    expect(auth.isAuthenticated()).toBeFalse();
    expect(redirects).toEqual(['/login']);
  });

  it('an expired stored session is not used', () => {
    localStorage.setItem('pai.auth', JSON.stringify({ token: 'old', expiresAt: Date.now() - 1000, user: USER }));
    setup();
    expect(auth.isAuthenticated()).toBeFalse();
    expect(auth.token()).toBeNull();
    expect(localStorage.getItem('pai.auth')).toBeNull();
    http.get(`${BASE}/notifications`).subscribe({ error: () => undefined });
    expect(ctrl.expectOne(`${BASE}/notifications`).request.headers.has('Authorization')).toBeFalse();
  });

  it('change password stores the new token returned by the backend', () => {
    setup();
    signIn();
    auth.changePassword('secret-pass', 'new-long-pass').subscribe();
    const req = ctrl.expectOne(`${BASE}/auth/change-password`);
    expect(req.request.body).toEqual({ current_password: 'secret-pass', new_password: 'new-long-pass' });
    req.flush({ success: true, data: { token: 'tok-2', token_type: 'Bearer', expires_in: 3600, user: USER } });
    expect(auth.token()).toBe('tok-2');
  });

  it('authGuard sends signed-out users to /login with the page they wanted', () => {
    setup();
    const result = runGuard(authGuard, '/chat');
    expect(result instanceof UrlTree).toBeTrue();
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/login?returnUrl=%2Fchat');
    signIn();
    expect(runGuard(authGuard, '/chat')).toBeTrue();
  });

  it('guestGuard sends signed-in users away from /login', () => {
    setup();
    expect(runGuard(guestGuard, '/login')).toBeTrue();
    signIn();
    const result = runGuard(guestGuard, '/login') as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/dashboard');
  });
});
