/** Backend response envelope (app/utils/response.py). */
export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  error: ApiErrorBody | null;
  message?: string;
  meta?: Record<string, unknown>;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface WithMeta<T, M = Record<string, unknown>> {
  data: T;
  meta: M;
}

export interface PageMeta {
  total: number;
  limit: number;
  offset: number;
}

/**
 * Normalised error every service/component receives (built by the error interceptor).
 * `message` is always safe to show to the user.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly backendMessage?: string,
  ) {
    super(message);
    this.name = 'AppError';
  }

  get isNetwork(): boolean {
    return this.status === 0;
  }

  get isConflict(): boolean {
    return this.status === 409;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isAiProblem(): boolean {
    return this.code === 'AI_QUOTA_EXCEEDED' || this.code === 'AI_SERVICE_ERROR';
  }
}

export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const msg = err instanceof Error ? err.message : 'Something went wrong.';
  return new AppError(-1, 'CLIENT_ERROR', msg);
}
