import { environment } from '../../../environments/environment';

const TZ = environment.timezone;

function parts(d: Date = new Date()): Record<string, string> {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const out: Record<string, string> = {};
  for (const p of fmt.formatToParts(d)) out[p.type] = p.value;
  return out;
}

/** Today's date in Asia/Kolkata as YYYY-MM-DD (the backend's local date). */
export function todayIst(d: Date = new Date()): string {
  const p = parts(d);
  return `${p['year']}-${p['month']}-${p['day']}`;
}

/** Current time-of-day in Asia/Kolkata as minutes since midnight. */
export function nowMinutesIst(d: Date = new Date()): number {
  const p = parts(d);
  return Number(p['hour']) * 60 + Number(p['minute']);
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
}

/** "13:30" → "1:30 PM" */
export function to12h(hhmm: string | null | undefined): string {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:${String(m || 0).padStart(2, '0')} ${suffix}`;
}

export function greetingIst(d: Date = new Date()): 'Good morning' | 'Good afternoon' | 'Good evening' {
  const h = Math.floor(nowMinutesIst(d) / 60);
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** 135 → "2h 15m", 45 → "45m", 0 → "0m" */
export function formatMinutes(min: number | null | undefined): string {
  if (min === null || min === undefined) return '—';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

/** Shift a YYYY-MM-DD date by n days (pure calendar arithmetic). */
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** "2026-12-03" → "Thu, 3 Dec" */
export function prettyDate(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Audit timestamps are UTC with a Z suffix; show them in IST. */
export function formatTimestamp(utc: string | null | undefined): string {
  if (!utc) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: TZ,
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(utc));
}

export function relativeTime(utc: string | null | undefined, now: Date = new Date()): string {
  if (!utc) return '';
  const diff = Math.round((now.getTime() - new Date(utc).getTime()) / 60000);
  if (diff < 1) return 'just now';
  if (diff < 60) return `${diff}m ago`;
  if (diff < 1440) return `${Math.floor(diff / 60)}h ago`;
  return formatTimestamp(utc);
}
