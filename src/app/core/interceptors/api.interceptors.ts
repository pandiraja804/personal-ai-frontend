import { isPlatformServer } from '@angular/common';
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, PLATFORM_ID } from '@angular/core';
import { EMPTY, catchError, throwError } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { toFriendlyError } from '../errors/friendly-error';
import { AppError } from '../models/api.models';
import { AuthService } from '../services/auth.service';
import { UserContextService } from '../services/user-context.service';

/**
 * The backend data is per-user and the user ID lives in the browser, so API
 * calls are skipped during server-side rendering / prerendering. The page
 * renders its loading state on the server and fetches real data once it
 * boots in the browser.
 */
export const serverSkipInterceptor: HttpInterceptorFn = (req, next) => {
  const base = inject(API_BASE_URL);
  if (isPlatformServer(inject(PLATFORM_ID)) && req.url.startsWith(base)) {
    return EMPTY;
  }
  return next(req);
};

/**
 * Adds the legacy X-User-Id header. With AUTH_REQUIRED=true (production) the backend ignores it and
 * identifies the user only from the Bearer token; it is kept for local AUTH_REQUIRED=false setups.
 */
export const userIdInterceptor: HttpInterceptorFn = (req, next) => {
  const base = inject(API_BASE_URL);
  if (!req.url.startsWith(base)) return next(req);
  const userId = inject(UserContextService).userId();
  return next(req.clone({ setHeaders: { 'X-User-Id': String(userId) } }));
};

/** Public auth endpoints: never sent a token, and their 401s are wrong credentials, not an expired session. */
const PUBLIC_AUTH_PATHS = ['/auth/login', '/auth/register'];

/**
 * Sends `Authorization: Bearer <token>` with every API call while signed in. A 401 from any endpoint
 * other than login / register means the token expired or was revoked (logout / password change
 * on another device): the session is cleared and the login page is shown.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const base = inject(API_BASE_URL);
  if (!req.url.startsWith(base)) return next(req);
  const auth = inject(AuthService);
  const token = auth.token();
  const isLogin = PUBLIC_AUTH_PATHS.some((p) => req.url === `${base}${p}`);
  const authed = token && !isLogin ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  return next(authed).pipe(
    catchError((err: unknown) => {
      const status = err instanceof HttpErrorResponse || err instanceof AppError ? err.status : undefined;
      if (status === 401 && !isLogin) auth.handleUnauthorized();
      return throwError(() => err);
    }),
  );
};

/** Converts every backend failure into a friendly AppError. */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const base = inject(API_BASE_URL);
  return next(req).pipe(
    catchError((err: unknown) =>
      throwError(() => (err instanceof HttpErrorResponse ? toFriendlyError(err, base) : err)),
    ),
  );
};
