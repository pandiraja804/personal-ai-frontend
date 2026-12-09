import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { environment } from '../../../environments/environment';

const KEY = 'pai.userId';

/**
 * Holds the user ID sent in the legacy X-User-Id header. With sign-in on (AUTH_REQUIRED=true) the
 * backend identifies the user from the Bearer token only; AuthService keeps this value equal to the
 * signed-in account for local AUTH_REQUIRED=false setups (app/utils/current_user.py).
 */
@Injectable({ providedIn: 'root' })
export class UserContextService {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly userId = signal<number>(this.read());

  setUserId(id: number): void {
    if (!Number.isInteger(id) || id < 1) return;
    this.userId.set(id);
    if (this.browser) localStorage.setItem(KEY, String(id));
  }

  private read(): number {
    if (!this.browser) return environment.defaultUserId;
    const v = Number(localStorage.getItem(KEY));
    return Number.isInteger(v) && v > 0 ? v : environment.defaultUserId;
  }
}
