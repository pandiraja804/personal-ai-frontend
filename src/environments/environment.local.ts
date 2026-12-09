/**
 * Local-backend configuration, used by `ng serve --configuration local`
 * (angular.json fileReplacements swap it in for environment.ts).
 * Targets the Flask dev server (app.py: HOST=127.0.0.1, PORT=5000) + /api/v1.
 */
export const environment = {
  production: false,
  apiBaseUrl: 'http://127.0.0.1:5000/api/v1',
  /** Legacy X-User-Id value, used only when the backend runs with AUTH_REQUIRED=false. With sign-in on, the user comes from the login token. */
  defaultUserId: 1,
  /** Backend business timezone (config TIMEZONE). */
  timezone: 'Asia/Kolkata',
  /** Backend MAX_UPLOAD_MB default. */
  maxUploadMb: 10,
  /** Notification polling interval (backend delivers notifications by polling). */
  notificationPollMs: 60_000,
  /**
   * Local development login (backend: `flask --app app auth init-admin` creates admin / 1234 when
   * FLASK_ENV=development). Never used by production builds.
   */
  devLogin: { username: 'admin', password: '1234' } as { username: string; password: string } | null,
};
