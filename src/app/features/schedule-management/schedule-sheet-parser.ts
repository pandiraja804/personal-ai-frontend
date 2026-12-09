import { ExtractedEntry, RejectedRow } from '../../core/models/schedule.models';
import { addDays, todayIst } from '../../core/utils/time.utils';
import { SheetCell, readXlsx } from '../../core/utils/xlsx-reader';

/**
 * Reads a tabular schedule (Excel .xlsx or CSV) in the browser, mapping
 * columns by their normalized header names.
 *
 * Why this exists: the backend's header aliases treat "Day" as a synonym of
 * "Date" (document_service._HEADER_SYNONYMS), so in a sheet with both columns
 * the later "Day" column overwrites "Date" and every row gets a weekday name
 * as its date. Here "Day" is its own column (used only as a cross-check) and
 * "Category" is ignored. The resulting entries are sent with the existing
 * approve endpoint (`entries`), which re-validates them on the server.
 */

export interface SheetParseResult {
  /** A header row with Activity + Start/Time columns was found. */
  found: boolean;
  columns: string[];
  totalRows: number;
  entries: ExtractedEntry[];
  rejected: RejectedRow[];
  warnings: string[];
}

type Key = 'date' | 'day' | 'start' | 'end' | 'time' | 'activity' | 'notes' | 'category';

// Order matters only for display; matching uses exact normalized names.
const ALIASES: Record<Key, string[]> = {
  date: ['date', 'schedule date', 'activity date', 'task date', 'dt', 'on date'],
  day: ['day', 'weekday', 'day of week', 'day name', 'week day'],
  start: ['start', 'start time', 'starts', 'starting time', 'from', 'from time', 'time from', 'begin', 'begins', 'start at'],
  end: ['end', 'end time', 'ends', 'ending time', 'to', 'to time', 'time to', 'finish', 'finish time', 'until', 'end at'],
  time: ['time', 'timing', 'timings', 'slot', 'time slot', 'hours'],
  activity: ['activity', 'activity name', 'task', 'task name', 'title', 'event', 'subject', 'topic', 'plan', 'work', 'session'],
  notes: ['notes', 'note', 'remarks', 'remark', 'comment', 'comments', 'details', 'description'],
  category: ['category', 'type', 'tag', 'tags', 'group'],
};

const LABEL: Record<Key, string> = {
  date: 'Date', day: 'Day', start: 'Start Time', end: 'End Time', time: 'Time',
  activity: 'Activity', notes: 'Notes', category: 'Category',
};

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function normHeader(v: SheetCell['value']): string {
  return String(v ?? '')
    .toLowerCase()
    .replace(/[_\-./]+/g, ' ')
    .replace(/[^a-z ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function headerKey(v: SheetCell['value']): Key | null {
  const h = normHeader(v);
  if (!h) return null;
  for (const k of Object.keys(ALIASES) as Key[]) if (ALIASES[k].includes(h)) return k;
  return null;
}

function text(c: SheetCell | undefined): string {
  const v = c?.value;
  return v === null || v === undefined ? '' : String(v).trim();
}

// ------------------------------------------------------------------ dates

function iso(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

function fromSerial(serial: number, date1904: boolean): string {
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(base + Math.floor(serial) * 86400000).toISOString().slice(0, 10);
}

function weekdayOf(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** Returns an ISO date, or an error message. Weekday names are never dates. */
export function parseSheetDate(c: SheetCell | undefined, date1904 = false): { date?: string; error?: string } {
  const v = c?.value;
  if (typeof v === 'number') {
    if (c?.format === 'date' || c?.format === 'datetime' || (v > 20000 && v < 80000)) return { date: fromSerial(v, date1904) };
    return { error: `“${v}” is not a date` };
  }
  let s = text(c);
  if (!s) return {};
  if (/^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(day|nesday|rsday|urday)?\.?$/i.test(s)) {
    return { error: `“${s}” is a day name, not a date. Add the calendar date (for example 2026-12-07)` };
  }
  s = s.replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*[,.\s]+/i, '').replace(/(\d)(st|nd|rd|th)\b/gi, '$1').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (m) return ok(iso(+m[1], +m[2], +m[3]), s);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/); // day-first, like the backend
  if (m) return ok(iso(+m[3], +m[2], +m[1]), s);
  m = s.match(/^(\d{1,2})\s+([a-z]{3,9})\.?,?\s+(\d{4})$/i);
  if (m && MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) >= 0) return ok(iso(+m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]), s);
  m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/i);
  if (m && MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) >= 0) return ok(iso(+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]), s);
  return { error: `“${text(c)}” is not a recognised date. Use a date like 2026-12-07 or 07-12-2026` };
}

function ok(date: string | null, raw: string): { date?: string; error?: string } {
  return date ? { date } : { error: `“${raw}” is not a real calendar date` };
}

// ------------------------------------------------------------------ times

/** Returns HH:MM, or an error message. */
export function parseSheetTime(c: SheetCell | undefined): { time?: string; error?: string } {
  const v = c?.value;
  if (typeof v === 'number') {
    const frac = v >= 1 ? v - Math.floor(v) : v;
    if (v < 0) return { error: `“${v}” is not a time` };
    const minutes = Math.round(frac * 1440) % 1440;
    return { time: hhmm(Math.floor(minutes / 60), minutes % 60) };
  }
  return parseTimeText(text(c));
}

function parseTimeText(raw: string): { time?: string; error?: string } {
  const s = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return {};
  if (s === 'noon' || s === 'midday') return { time: '12:00' };
  if (s === 'midnight') return { time: '00:00' };
  // "2026-12-07 09:00" / "09:00:00"
  const m = s.match(/^(?:\d{4}-\d{2}-\d{2}[t ])?(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?$/);
  if (!m) return { error: `“${raw}” is not a recognised time. Use 9:00 AM or 09:00` };
  let h = +m[1];
  const min = m[2] ? +m[2] : 0;
  const mer = m[3] ? (m[3].startsWith('p') ? 'pm' : 'am') : null;
  if (min > 59) return { error: `“${raw}” has invalid minutes` };
  if (mer) {
    if (h < 1 || h > 12) return { error: `“${raw}” is not a valid 12-hour time` };
    h = (h % 12) + (mer === 'pm' ? 12 : 0);
  } else if (h > 23) {
    return { error: `“${raw}” is not a valid time` };
  }
  return { time: hhmm(h, min) };
}

function hhmm(h: number, m: number): string {
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** "9 - 10 AM", "09:00 AM to 10:00 AM" → [start, end] with a shared meridiem. */
function splitRange(raw: string): [string, string] | null {
  const m = raw.match(/^\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:[ap]\.?\s?m\.?)?)\s*(?:-|–|—|to|till|until)\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:[ap]\.?\s?m\.?)?)\s*$/i);
  if (!m) return null;
  let [a, b] = [m[1].trim(), m[2].trim()];
  const mer = (s: string) => s.match(/([ap])\.?\s?m/i)?.[1].toLowerCase();
  if (!mer(a) && mer(b)) {
    const ah = parseInt(a, 10);
    const bh = parseInt(b, 10);
    let guess = mer(b)!;
    if (guess === 'p' && ((bh === 12 && ah < 12) || (ah > bh && bh !== 12))) guess = 'a';
    a = `${a} ${guess}m`;
  }
  if (mer(a) && !mer(b)) b = `${b} ${mer(a)}m`;
  return [a, b];
}

// ------------------------------------------------------------------ table parsing

export function parseScheduleRows(rows: SheetCell[][], date1904 = false): SheetParseResult {
  const result: SheetParseResult = { found: false, columns: [], totalRows: 0, entries: [], rejected: [], warnings: [] };
  const today = todayIst();
  const minDate = addDays(today, -366);
  const maxDate = addDays(today, 366);
  const seen = new Set<string>();
  let header: Partial<Record<Key, number>> | null = null;
  let lastDate: string | null = null;

  rows.forEach((cells, idx) => {
    const rowNo = idx + 1;
    if (!cells.some((c) => text(c))) {
      header = null; // blank row ends a table
      return;
    }
    // Header row: first occurrence of each column wins (never overwritten by a later alias).
    const mapped: Partial<Record<Key, number>> = {};
    cells.forEach((c, i) => {
      const k = headerKey(c?.value ?? null);
      if (k && mapped[k] === undefined) mapped[k] = i;
    });
    if (mapped.activity !== undefined && (mapped.start !== undefined || mapped.time !== undefined)) {
      header = mapped;
      lastDate = null;
      if (!result.found) {
        result.columns = (Object.keys(mapped) as Key[]).sort((a, b) => mapped[a]! - mapped[b]!).map((k) => LABEL[k]);
      }
      result.found = true;
      return;
    }
    const h: Partial<Record<Key, number>> | null = header;
    if (!h) return;
    const get = (k: Key): SheetCell | undefined => (h[k] !== undefined ? cells[h[k]!] : undefined);

    result.totalRows++;
    const activity = text(get('activity'));
    const raw = {
      date: text(get('date')) || (typeof get('date')?.value === 'number' ? String(get('date')!.value) : ''),
      day: text(get('day')),
      start_time: text(get('start')) || text(get('time')),
      end_time: text(get('end')),
      activity,
    };
    const reject = (reason: string): void => {
      result.rejected.push({ row: rowNo, entry: raw, reason });
    };

    if (!activity) return reject('Missing activity');

    // Date: the Date column only. Day is a cross-check, never a date.
    let date: string | null = null;
    if (h.date !== undefined) {
      const d = parseSheetDate(get('date'), date1904);
      if (d.error) return reject(d.error);
      date = d.date ?? lastDate; // blank date cell → same date as the row above
    }
    if (!date) {
      return reject(h.date === undefined ? 'The sheet has no Date column (a Day name alone is not enough)' : 'Missing date');
    }
    if (date < minDate || date > maxDate) return reject(`Date ${date} is outside the allowed range (±1 year)`);
    lastDate = date;

    // Times: Start/End columns, or a single Time range column.
    let startCell = get('start');
    let endCell = get('end');
    let start: { time?: string; error?: string };
    let end: { time?: string; error?: string };
    const rangeText = h.start === undefined ? text(get('time')) : !text(endCell) ? text(startCell) : '';
    const rng = rangeText ? splitRange(rangeText) : null;
    if (rng) {
      start = parseTimeText(rng[0]);
      end = parseTimeText(rng[1]);
    } else {
      if (h.start === undefined) startCell = get('time');
      start = parseSheetTime(startCell);
      end = parseSheetTime(endCell);
    }
    if (start.error) return reject(`Start time: ${start.error}`);
    if (end.error) return reject(`End time: ${end.error}`);
    if (!start.time) return reject('Missing start time');
    if (!end.time) return reject('Missing end time');
    if (end.time <= start.time) return reject(`End time ${end.time} must be after start time ${start.time}`);

    const day = raw.day.toLowerCase().replace(/\.$/, '');
    if (day && WEEKDAYS.some((w) => w.startsWith(day.slice(0, 3)))) {
      const actual = weekdayOf(date);
      if (!actual.startsWith(day.slice(0, 3))) {
        result.warnings.push(`Row ${rowNo}: Day says “${raw.day}” but ${date} is a ${actual[0].toUpperCase() + actual.slice(1)}. The Date column was used.`);
      }
    }

    const notes = text(get('notes')) || null;
    const key = `${date}|${start.time}|${end.time}|${activity.toLowerCase()}`;
    if (seen.has(key)) return reject('Duplicate row within the document');
    seen.add(key);
    result.entries.push({ date, start_time: start.time, end_time: end.time, activity: activity.slice(0, 255), notes });
    return;
  });

  result.entries.sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
  for (let i = 1; i < result.entries.length; i++) {
    const a = result.entries[i - 1];
    const b = result.entries[i];
    if (a.date === b.date && b.start_time < a.end_time) {
      result.warnings.push(`${a.date}: '${a.activity}' (${a.start_time}-${a.end_time}) overlaps '${b.activity}' (${b.start_time}-${b.end_time})`);
    }
  }
  return result;
}

// ------------------------------------------------------------------ files

function parseCsv(textIn: string): SheetCell[][] {
  const textData = textIn.replace(/^﻿/, '');
  const firstLine = textData.split(/\r?\n/, 1)[0] ?? '';
  const delim = [',', ';', '\t', '|'].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ',');
  const rows: SheetCell[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < textData.length; i++) {
    const ch = textData[i];
    if (quoted) {
      if (ch === '"' && textData[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && textData[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row.map((v) => ({ value: v, format: null })));
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row.map((v) => ({ value: v, format: null })));
  }
  return rows;
}

/** Parse an uploaded .xlsx or .csv file. Returns null for other types or unreadable files. */
export async function parseScheduleFile(file: File): Promise<SheetParseResult | null> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  try {
    if (ext === 'xlsx') {
      const wb = await readXlsx(file);
      // Sheets are separated by a blank row, like the backend reader.
      const rows: SheetCell[][] = [];
      for (const s of wb.sheets) rows.push(...s.rows, []);
      return parseScheduleRows(rows, wb.date1904);
    }
    if (ext === 'csv') return parseScheduleRows(parseCsv(await file.text()));
  } catch {
    return null;
  }
  return null;
}
