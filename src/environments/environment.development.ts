/**
 * Development configuration (default `ng serve`): same Render backend as environment.ts,
 * with only the username pre-filled. The Render admin password is never put in source code.
 *
 * Frontend runtime configuration.
 *
 * Only public, non-secret values belong here. The OpenAI key and every other
 * secret stay in the Flask backend's .env file and never reach the browser.
 *
 * apiBaseUrl points at the deployed Flask backend on Render plus the blueprint
 * prefix registered in app/routes/__init__.py (/api/v1). It is the single
 * source of the API base URL (read via API_BASE_URL in core/config/api.config.ts).
 * The backend's CORS_ORIGINS must include the frontend origin
 * (http://localhost:4200 for `ng serve`).
 *
 * To use a local Flask server instead, run `ng serve --configuration local`
 * (swaps in environment.local.ts).
 */
export const environment = {
  production: false,
  apiBaseUrl: 'https://personal-ai-backend-2.onrender.com/api/v1',
  /** Legacy X-User-Id value, used only when the backend runs with AUTH_REQUIRED=false. With sign-in on, the user comes from the login token. */
  defaultUserId: 1,
  /** Backend business timezone (config TIMEZONE). */
  timezone: 'Asia/Kolkata',
  /** Backend MAX_UPLOAD_MB default. */
  maxUploadMb: 10,
  /** Notification polling interval (backend delivers notifications by polling). */
  notificationPollMs: 60_000,
  /** Login form defaults for development builds only. Always null in production. */
  devLogin: { username: 'admin', password: '' } as { username: string; password: string } | null,
};
