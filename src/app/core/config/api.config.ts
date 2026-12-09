import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';

/** Centralised API base URL. Override in app.config.ts if the backend moves. */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => environment.apiBaseUrl,
});
