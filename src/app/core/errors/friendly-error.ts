import { HttpErrorResponse } from '@angular/common/http';
import { AppError, ApiErrorBody } from '../models/api.models';

/**
 * Turns an HttpErrorResponse from the Flask backend into an AppError with a
 * message that is safe and friendly to display.
 *
 * Backend 4xx messages (ValidationError, ConflictError, NotFoundError) are
 * already written for people, so they are shown as-is. 5xx details are never
 * shown raw, except the AI service messages which the backend words for users.
 */
export function toFriendlyError(res: HttpErrorResponse, apiBaseUrl: string): AppError {
  const body = (res.error && typeof res.error === 'object' ? res.error : null) as
    | { error?: ApiErrorBody }
    | null;
  const apiErr = body?.error ?? null;
  const code = apiErr?.code ?? (res.status === 0 ? 'NETWORK_ERROR' : `HTTP_${res.status}`);
  const backendMsg = apiErr?.message;
  const details = apiErr?.details;

  let message: string;
  switch (true) {
    case res.status === 0:
      message = `Can't reach the assistant backend. Make sure the Flask server is running at ${apiBaseUrl}.`;
      break;
    case code === 'DB_UNAVAILABLE':
      message = 'The database is unavailable right now. Please try again in a moment.';
      break;
    case code === 'AI_QUOTA_EXCEEDED':
      message =
        'The AI service has run out of credits. Schedule and tracking features still work; AI answers will be basic until credits are added.';
      break;
    case code === 'AI_SERVICE_ERROR':
      message = backendMsg ?? 'The AI service is temporarily unavailable. Please try again shortly.';
      break;
    case res.status === 413:
      message = 'That file is too large. Please upload a smaller file (max 10 MB).';
      break;
    case res.status === 401:
      // Backend wording: "Invalid username or password." / "Your session has expired. Please log in again." ...
      message = backendMsg ?? 'Your session has expired. Please sign in again.';
      break;
    case res.status === 429:
      // Login throttling (TOO_MANY_ATTEMPTS): the backend says how long to wait.
      message = backendMsg ?? 'Too many attempts. Please wait a few minutes and try again.';
      break;
    case code === 'ACCOUNT_DISABLED' || code === 'REGISTRATION_DISABLED' || code === 'REGISTRATION_FAILED':
      // Written for people by the backend (auth_routes.py / auth_service.py).
      message = backendMsg ?? 'Something went wrong on the server. Please try again in a moment.';
      break;
    case res.status === 403:
      message = "You don't have permission to do that.";
      break;
    case res.status === 404 && !!backendMsg && /^User \d+/.test(backendMsg):
      message = `${backendMsg} Please sign out and sign in again.`;
      break;
    case res.status >= 400 && res.status < 500:
      message = backendMsg ?? defaultClientMessage(res.status);
      break;
    default:
      message = 'Something went wrong on the server. Please try again in a moment.';
  }
  return new AppError(res.status, code, message, details, backendMsg);
}

function defaultClientMessage(status: number): string {
  switch (status) {
    case 400:
      return 'The request was not valid.';
    case 404:
      return "We couldn't find that item. It may have been deleted.";
    case 409:
      return 'This conflicts with existing data.';
    case 422:
      return 'Some fields are invalid. Please check and try again.';
    default:
      return 'The request could not be completed.';
  }
}
