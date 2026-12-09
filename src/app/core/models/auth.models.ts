/** Shapes from app/routes/auth_routes.py (User.to_dict + the login/change-password session payload). */
export interface AuthUser {
  id: number;
  /** Stable public id. */
  uuid?: string;
  /** Display name (same value as full_name). */
  name: string;
  full_name?: string;
  email: string | null;
  /** Login name, e.g. "admin" (null for accounts that sign in by email). */
  username?: string | null;
  role?: 'user' | 'admin';
  is_active?: boolean;
  is_verified?: boolean;
  last_login_at?: string | null;
  [key: string]: unknown;
}

/** POST /auth/register body. */
export interface RegisterRequest {
  username: string;
  email: string;
  full_name: string;
  password: string;
  confirm_password: string;
}

/** POST /auth/register response data (201). The account is created but not signed in. */
export interface RegisterResponse {
  user: AuthUser;
}

/** Field errors the backend returns in error.details.fields for 409 / 422 (register). */
export type FieldErrors = Partial<Record<keyof RegisterRequest, string>>;

/** POST /auth/login and POST /auth/change-password. */
export interface LoginResponse {
  /** JWT access token. */
  access_token: string;
  /** Same token under its original name (older backends send only this one). */
  token: string;
  token_type: 'Bearer';
  /** Seconds until the token expires (backend AUTH_TOKEN_TTL_HOURS). */
  expires_in: number;
  user: AuthUser;
}

/** What the browser keeps between visits. Never contains the password. */
export interface StoredSession {
  token: string;
  /** Epoch milliseconds after which the token is treated as expired. */
  expiresAt: number;
  user: AuthUser;
}
