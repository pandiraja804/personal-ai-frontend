/**
 * Deterministic understanding of schedule commands (English + Tanglish).
 *
 * Pure functions only: no HTTP, no Angular. The chat controller uses these to
 * keep schedule changes working without OpenAI and to resolve follow-up
 * replies ("yes", "no", "the second one", "7 PM") against the pending context.
 * Actual changes always go through the backend's validated REST endpoints.
 */

export interface ParsedTime {
  hhmm: string;
  raw: string;
  index: number;
  end: number;
  explicit: boolean; // had am/pm or 24h form
}

export interface TimeError {
  raw: string;
  reason: string;
}

export interface TimeRange {
  start: string;
  end: string;
}

export type DayRef = 'today' | 'tomorrow';
export type Period = 'morning' | 'afternoon' | 'evening' | 'night';
export type CommandKind = 'update' | 'cancel' | 'create';

export interface ScheduleCommand {
  kind: CommandKind;
  date: DayRef;
  /** Words describing which existing activity is meant (update/cancel). */
  activityHint: string;
  targetTime?: string;
  targetRange?: TimeRange;
  period?: Period;
  pronoun: boolean;
  all: boolean;
  /** Request is too vague to act on ("change today's plan"). */
  vague: boolean;
  // update
  newStart?: string;
  newEnd?: string;
  shiftMinutes?: number;
  newDate?: DayRef;
  newActivity?: string;
  // create
  activity?: string;
  start?: string;
  end?: string;
  timeErrors: TimeError[];
}

export interface Matchable {
  id: number;
  activity: string;
  start_time: string;
  end_time: string;
}

// ------------------------------------------------------------------ yes / no

const YES_RE =
  /^(yes|y|yeah|yea|yep|yup|ok|okay|k|sure|confirm(ed)?|save( it)?|do it|go ahead|apply( it)?|proceed|please do|change it|update it|move it|add it|done|correct|right|haan|haa|ha|aama|aamaa|ama|seri|sari|ok pannu|pannu|pannunga|yes please|sure thing|of course|absolutely)$/;
const NO_RE =
  /^(no|n|nope|nah|cancel( it)?|cancel that|don'?t|do not|dont do it|stop|vendam|venam|venaam|illa|illai|leave it|never ?mind|keep it|keep (it )?as it is|forget it|not now|skip( it)?|no thanks|no thank you)$/;

function normalizeReply(text: string): string {
  return text
    .toLowerCase()
    .replace(/[!.,?]+/g, ' ')
    .replace(/\b(please|pls|plz)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isAffirmative(text: string): boolean {
  const t = normalizeReply(text);
  return !!t && YES_RE.test(t);
}

export function isNegative(text: string): boolean {
  const t = normalizeReply(text);
  return !!t && NO_RE.test(t);
}

// ------------------------------------------------------------------ times

const WORD_NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

const TIME_RE = /(?<![\d:.\/])(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?(?![\d:])/gi;
const DURATION_AFTER = /^\s*(hours?|hrs?|hr|h\b|minutes?|mins?|min\b|m\b|st\b|nd\b|rd\b|th\b|%|x\b|times?\b|days?\b|people\b)/i;

function maskDates(text: string): string {
  return text
    .replace(/\d{4}-\d{2}-\d{2}/g, (m) => ' '.repeat(m.length))
    .replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, (m) => ' '.repeat(m.length));
}

function contextMeridiem(text: string): 'am' | 'pm' | null {
  if (/\b(morning|kaalai|kalai|breakfast)\b/.test(text)) return 'am';
  if (/\b(evening|night|tonight|afternoon|dinner|saayangalam|sayangalam|maalai|malai|iravu|lunch)\b/.test(text)) return 'pm';
  return null;
}

interface RawToken {
  h: number;
  m: number;
  mer: 'am' | 'pm' | null;
  has24: boolean;
  raw: string;
  index: number;
  end: number;
}

/** Find every time mention. Invalid ones ("25:00", "13 PM") are reported, never guessed. */
export function extractTimes(input: string): { times: ParsedTime[]; errors: TimeError[] } {
  const text = maskDates(input.toLowerCase().replace(/[–—]/g, '-'));
  const tokens: RawToken[] = [];
  const errors: TimeError[] = [];

  // "noon" / "midnight"
  for (const m of text.matchAll(/\b(noon|midday|midnight)\b/g)) {
    tokens.push({ h: m[1] === 'midnight' ? 0 : 12, m: 0, mer: null, has24: true, raw: m[0], index: m.index!, end: m.index! + m[0].length });
  }
  for (const m of text.matchAll(TIME_RE)) {
    const idx = m.index!;
    const after = text.slice(idx + m[0].length);
    if (!m[3] && DURATION_AFTER.test(after)) continue; // "2 hours", "30 min"
    const h = Number(m[1]);
    const min = m[2] !== undefined ? Number(m[2]) : 0;
    const mer = m[3] ? (m[3].replace(/[.\s]/g, '').startsWith('p') ? 'pm' : 'am') : null;
    const raw = m[0].trim();
    if (min > 59) {
      errors.push({ raw, reason: 'minutes must be between 00 and 59' });
      continue;
    }
    if (mer && (h < 1 || h > 12)) {
      errors.push({ raw, reason: `${h} isn't a valid hour with ${mer.toUpperCase()}` });
      continue;
    }
    if (!mer && h > 23) {
      errors.push({ raw, reason: 'hours must be between 0 and 23' });
      continue;
    }
    // Ignore a bare small number that is clearly not a time (e.g. "option 2"), unless a time word is near.
    if (!mer && m[2] === undefined && /\b(option|number|no\.?|#)\s*$/.test(text.slice(0, idx))) continue;
    tokens.push({ h, m: min, mer, has24: !mer && (h >= 13 || h === 0 || (m[2] !== undefined && m[1].length === 2 && m[1].startsWith('0'))), raw, index: idx, end: idx + m[0].length });
  }
  tokens.sort((a, b) => a.index - b.index);

  // Ranges share a meridiem: "6-8 PM" → both PM.
  for (let i = 0; i < tokens.length - 1; i++) {
    const a = tokens[i];
    const b = tokens[i + 1];
    const between = text.slice(a.end, b.index);
    if (/^\s*(-|to|till|until|untill|and)\s*$/.test(between) && !a.mer && !a.has24 && b.mer) {
      a.mer = b.mer;
      if (to24(a) > to24(b)) a.mer = b.mer === 'pm' ? 'am' : 'pm';
    }
  }
  const ctx = contextMeridiem(text);
  const resolve = (t: RawToken): number => {
    if (t.mer) return to24(t);
    if (t.has24) return t.h;
    if (ctx === 'am') return t.h === 12 ? 0 : t.h;
    if (ctx === 'pm') return t.h < 12 ? t.h + 12 : 12;
    return t.h >= 1 && t.h <= 7 ? t.h + 12 : t.h; // like the backend: 1–7 means afternoon/evening
  };
  // A bare 8–11 next to an afternoon/evening time is evening too ("from 6 to 8" → 18:00 → 20:00).
  const anyPm = tokens.some((t) => resolve(t) >= 12);
  const times = tokens.map((t) => {
    let hh = resolve(t);
    if (!t.mer && !t.has24 && !ctx && anyPm && t.h >= 8 && t.h <= 11) hh = t.h + 12;
    return {
      hhmm: `${String(hh).padStart(2, '0')}:${String(t.m).padStart(2, '0')}`,
      raw: t.raw,
      index: t.index,
      end: t.end,
      explicit: !!t.mer || t.has24,
    };
  });
  return { times, errors };
}

function to24(t: { h: number; mer: 'am' | 'pm' | null }): number {
  if (t.mer === 'pm') return t.h % 12 + 12;
  if (t.mer === 'am') return t.h % 12;
  return t.h;
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function fromMinutes(total: number): string | null {
  if (total < 0 || total > 24 * 60) return null;
  const t = total === 24 * 60 ? 24 * 60 - 1 : total;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ durations

const SHIFT_RE =
  /(\d+(?:\.\d+)?|one|two|three|four|half an?|half|an?|thirty|fifteen|forty[- ]?five|ninety)\s*(hours?|hrs?|hr|h|minutes?|mins?|min)\s*(earlier|early|before|sooner|later|late|after|forward|ahead|back)/;
const SHIFT_BY_RE =
  /(earlier|later|before|after|prepone|postpone|delay|push(?:\s+(?:it|this|that))?\s+back)\s+(?:it\s+)?by\s+(\d+(?:\.\d+)?|one|two|three|half an?|an?|thirty|fifteen)\s*(hours?|hrs?|hr|h|minutes?|mins?|min)/;

function amountToMinutes(amount: string, unit: string): number {
  const a = amount.trim();
  let n: number;
  if (/^half/.test(a)) n = 0.5;
  else if (a === 'a' || a === 'an') n = 1;
  else if (a === 'thirty') n = 30;
  else if (a === 'fifteen') n = 15;
  else if (/^forty/.test(a)) n = 45;
  else if (a === 'ninety') n = 90;
  else n = WORD_NUM[a] ?? Number(a);
  const isHour = /^h/.test(unit);
  // "thirty/fifteen minutes" already in minutes; "half an hour" = 0.5h
  if (!isHour) return Math.round(n);
  return Math.round(n * 60);
}

export function extractShift(text: string): number | null {
  const t = text.toLowerCase();
  let m = t.match(SHIFT_RE);
  if (m) {
    const mins = amountToMinutes(m[1], m[2]);
    const dir = /^(earlier|early|before|sooner)$/.test(m[3]) ? -1 : m[3] === 'back' && !/\bpush/.test(t) ? -1 : 1;
    return mins * dir;
  }
  m = t.match(SHIFT_BY_RE);
  if (m) {
    const mins = amountToMinutes(m[2], m[3]);
    const dir = /^(earlier|before|prepone)/.test(m[1]) ? -1 : 1;
    return mins * dir;
  }
  if (/\b(prepone|earlier)\b/.test(t) && /\b(an|one) ?hour\b/.test(t)) return -60;
  return null;
}

// ------------------------------------------------------------------ commands

const CANCEL_RE = /\b(cancel|remove|delete|drop|clear|vendam|venam|venaam|thookidu|thookunga)\b/;
const CREATE_RE = /\b(add|create|insert|book|put|include|sethu|serthu|serthudu|podu|poodu|set up|plan an?|new (?:task|activity|entry|event))\b/;
const UPDATE_RE =
  /\b(change|move|reschedule|re-schedule|shift|postpone|prepone|push|pull|delay|bring|update|modify|edit|adjust|extend|shorten|rename|make|set|maathu|mathu|maathunga|mathunga|maathidu|maathi|matru|maatru|earlier|later)\b/;
const QUESTION_RE = /^(what|when|which|who|where|why|how|is|are|do|does|can i|should|shall i|enna|epo|eppo)\b/;

const STOP = new Set(
  (
    'a an the my me i to from at for of on in by and or with please pls it its this that these those is are was be ' +
    'schedule schedules scheduled task tasks activity activities entry entries slot slots time timing timings ' +
    'plan plans today todays tomorrow tomorrows tonight morning afternoon evening night hour hours minute minutes min mins ' +
    'earlier later early late before after back forward ahead instead also again then now so just can could would will want ' +
    'like need should change move reschedule shift postpone prepone push pull delay bring update modify edit adjust extend ' +
    'shorten rename make set cancel remove delete drop clear add create insert book put include new up all whole entire ' +
    'every both one two three half pm am ku ah la le pannu pannunga panna maathu mathu maathunga mathunga maathidu sethu ' +
    'podu vendam venam da di ga na nu oda kitta than thaan only till until upto end ends ending start starts starting ' +
    'what which whats about there here have has had do does did go get'
  ).split(/\s+/),
);

const SYNONYMS: Record<string, string[]> = {
  study: ['study', 'learn', 'revis', 'read', 'padi', 'cours', 'class', 'lectu', 'pract'],
  learn: ['learn', 'study', 'cours', 'tutor', 'pract'],
  gym: ['gym', 'worko', 'exerc', 'fitne', 'train', 'run'],
  workout: ['worko', 'gym', 'exerc', 'fitne'],
  exercise: ['exerc', 'gym', 'worko', 'yoga', 'walk'],
  meal: ['lunch', 'dinne', 'break', 'meal', 'food', 'sapad', 'sappa'],
  food: ['lunch', 'dinne', 'break', 'meal', 'food'],
  sapadu: ['lunch', 'dinne', 'break', 'meal'],
  meeting: ['meeti', 'call', 'sync', 'stand', 'scrum'],
  call: ['call', 'meeti'],
  coding: ['codin', 'devel', 'progr', 'angul', 'pytho', 'api'],
  work: ['work', 'devel', 'codin', 'proje'],
};

function stem(w: string): string {
  return w.slice(0, 5);
}

export function words(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9஀-௿]+/g) ?? []).filter((w) => w.length >= 2);
}

export function hintWords(s: string): string[] {
  return words(s).filter((w) => !STOP.has(w) && !/^\d+$/.test(w) && w.length >= 3);
}

function periodOf(text: string): Period | undefined {
  if (/\b(morning|kaalai|kalai)\b/.test(text)) return 'morning';
  if (/\b(afternoon|madhiyam|mathiyam)\b/.test(text)) return 'afternoon';
  if (/\b(evening|saayangalam|sayangalam|maalai|malai)\b/.test(text)) return 'evening';
  if (/\b(night|tonight|iravu)\b/.test(text)) return 'night';
  return undefined;
}

export function inPeriod(startHHMM: string, p: Period): boolean {
  const h = minutesOf(startHHMM) / 60;
  switch (p) {
    case 'morning':
      return h >= 4 && h < 12;
    case 'afternoon':
      return h >= 12 && h < 17;
    case 'evening':
      return h >= 16 && h < 21;
    case 'night':
      return h >= 19 || h < 4;
  }
}

function titleCase(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ');
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

/**
 * Parse a message into a schedule command, or null if it is not one
 * (questions, chat, check-ins… go to the backend chatbot).
 */
export function parseScheduleCommand(input: string): ScheduleCommand | null {
  const text = input.toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const negatedCancel = /\b(don'?t|do not|never)\s+(cancel|remove|delete)\b/.test(text);
  const hasCancel = CANCEL_RE.test(text) && !negatedCancel;
  const hasCreate = CREATE_RE.test(text);
  const hasUpdate = UPDATE_RE.test(text);
  if (!hasCancel && !hasCreate && !hasUpdate) return null;

  // Questions about the plan are not commands ("what should I change?", "can I move gym?" still is).
  if (QUESTION_RE.test(text) && !/\b(can you|could you|will you|would you|please)\b/.test(text) && !/^(can i|shall i)\b/.test(text)) {
    return null;
  }
  // "make" / "set" / "put" are too common; require a time or schedule word with them.
  const { times, errors } = extractTimes(text);
  const shift = extractShift(text);
  const scheduleWord = /\b(schedule|plan|task|activity|entry|slot|session|time|timing|meeting|class)\b/.test(text);
  const strongUpdate = /\b(change|move|reschedule|re-schedule|shift|postpone|prepone|push|delay|update|modify|reschedule|rename|maathu|mathu|maathunga|mathunga|maathidu|maathi|earlier|later|extend|shorten)\b/.test(text);
  if (!hasCancel && !hasCreate && !strongUpdate && !times.length && shift === null && !scheduleWord) return null;

  const kind: CommandKind = hasCancel && !strongUpdate ? 'cancel' : hasCreate && !strongUpdate ? 'create' : hasCancel && !times.length ? 'cancel' : 'update';
  const cmd: ScheduleCommand = {
    kind,
    date: /\btomorrow'?s?\b|\bnaalai|\bnalaiku|\bnaalaiku/.test(text) && !/\bto tomorrow\b/.test(text) ? 'tomorrow' : 'today',
    activityHint: '',
    pronoun: /\b(it|that|this|that one|this one|adha|atha|idha|itha)\b/.test(text),
    all: /\b(all|whole|entire|everything|every)\b/.test(text),
    vague: false,
    period: periodOf(text),
    timeErrors: errors,
  };
  if (/\bto tomorrow\b|\bnaalaiku maathu|\btomorrow(?:ku)? (?:maathu|mathu)/.test(text)) cmd.newDate = 'tomorrow';

  // Ranges: "6-8 pm", "6 pm to 8 pm", "from 7 to 8", "between 6 and 7".
  const ranges: { start: ParsedTime; end: ParsedTime; strong: boolean }[] = [];
  const used = new Set<number>();
  for (let i = 0; i < times.length - 1; i++) {
    if (used.has(i)) continue;
    const between = text.slice(times[i].end, times[i + 1].index);
    const before = text.slice(0, times[i].index);
    const dash = /^\s*(-|till|until|untill|upto|up to)\s*$/.test(between);
    const toAnd = /^\s*(to|and)\s*$/.test(between);
    const introduced = /\b(to|at|into|for|between|as)\s*$/.test(before) || /\bfrom\s*$/.test(before);
    if (dash || (toAnd && (introduced || kind === 'create' || times.length >= 4))) {
      ranges.push({ start: times[i], end: times[i + 1], strong: dash || /\b(between)\s*$/.test(before) || kind === 'create' || times.length >= 4 });
      used.add(i);
      used.add(i + 1);
      i++;
    }
  }
  const singles = times.filter((_, i) => !used.has(i));

  // Text with times removed, for activity extraction.
  let stripped = text;
  for (const t of [...times].sort((a, b) => b.index - a.index)) stripped = stripped.slice(0, t.index) + ' ' + stripped.slice(t.end);

  if (kind === 'create') {
    const r = ranges[0];
    if (r) {
      cmd.start = r.start.hhmm;
      cmd.end = r.end.hhmm;
    } else if (singles.length) {
      cmd.start = singles[0].hhmm;
      const dur = text.match(/\bfor\s+(\d+(?:\.\d+)?|one|two|half an?|an?|thirty)\s*(hours?|hrs?|hr|h|minutes?|mins?|min)\b/);
      if (dur) cmd.end = fromMinutes(minutesOf(cmd.start) + amountToMinutes(dur[1], dur[2])) ?? undefined;
    }
    const m = stripped.match(CREATE_RE);
    let name = m ? stripped.slice(m.index! + m[0].length) : stripped;
    name = name
      .replace(/\b(to|in|into|on) (my )?(today'?s |tomorrow'?s )?(schedule|plan|calendar)\b.*$/, ' ')
      .replace(/\b(from|at|between|for \d.*|for (one|two|half|an?)\b.*|today|tomorrow|tonight|this evening|this morning)\b.*$/, ' ');
    const kept = words(name).filter((w) => !['a', 'an', 'the', 'my', 'some', 'new', 'task', 'activity', 'entry', 'slot', 'session', 'time', 'timing', 'called', 'named', 'for', 'ku', 'oru'].includes(w));
    cmd.activity = titleCase(kept.join(' '));
    return cmd;
  }

  // ---- update / cancel: what is the target, what is the change?
  const toIdx = (() => {
    const m = text.match(/\b(to|into|at|till|until|by)\b(?!.*\b(to|into)\b)/);
    return m ? m.index! : -1;
  })();

  if (ranges.length >= 2) {
    cmd.targetRange = { start: ranges[0].start.hhmm, end: ranges[0].end.hhmm };
    cmd.newStart = ranges[1].start.hhmm;
    cmd.newEnd = ranges[1].end.hhmm;
  } else if (ranges.length === 1) {
    const r = ranges[0];
    const beforeR = text.slice(0, r.start.index);
    const fromRange = /\bfrom\s*$/.test(beforeR);
    if (fromRange && !r.strong && singles.length === 0) {
      // "move study from 6 to 8" (update) → target 6, new start 8
      cmd.targetTime = r.start.hhmm;
      cmd.newStart = r.end.hhmm;
    } else if (fromRange && singles.length) {
      cmd.targetRange = { start: r.start.hhmm, end: r.end.hhmm };
      if (singles[0].index > r.end.index) cmd.newStart = singles[0].hhmm;
    } else if (kind === 'cancel') {
      cmd.targetRange = { start: r.start.hhmm, end: r.end.hhmm };
    } else {
      cmd.newStart = r.start.hhmm;
      cmd.newEnd = r.end.hhmm;
      if (singles.length && singles[0].index < r.start.index) cmd.targetTime = singles[0].hhmm;
    }
  } else if (singles.length >= 2) {
    // "change 7 PM to 8 PM", "move my 7 PM task to 8 PM"
    cmd.targetTime = singles[0].hhmm;
    cmd.newStart = singles[1].hhmm;
  } else if (singles.length === 1) {
    const t = singles[0];
    const before = text.slice(0, t.index);
    if (kind === 'cancel') cmd.targetTime = t.hhmm;
    else if (/\b(end|ends|ending|finish|finishes|till|until|upto|up to)\s*(at\s*)?$/.test(before)) cmd.newEnd = t.hhmm;
    else if (/\b(to|into|at|for|by|as|ku)\s*$/.test(before) || t.index > toIdx) cmd.newStart = t.hhmm;
    else cmd.targetTime = t.hhmm;
  }
  if (shift !== null && kind === 'update') cmd.shiftMinutes = shift;

  const rename = text.match(/\b(?:rename|call)\b(.+?)\b(?:to|as)\b\s+(.+)$/);
  if (rename && kind === 'update') {
    cmd.newActivity = titleCase(rename[2].replace(/[.!?]+$/, ''));
    stripped = rename[1];
  } else {
    // Activity words come before " to <new time>" (avoid reading the new value as the target).
    const cut = stripped.search(/\b(to|into|by)\b\s*(?:tomorrow|$|\s*$)|\bto\s*$/);
    if (cut > 0) stripped = stripped.slice(0, cut);
  }
  cmd.activityHint = hintWords(stripped).join(' ');

  const hasChange = !!(cmd.newStart || cmd.newEnd || cmd.shiftMinutes || cmd.newDate || cmd.newActivity);
  const hasTarget = !!(cmd.activityHint || cmd.targetTime || cmd.targetRange || cmd.period || cmd.pronoun);
  if (kind === 'update' && !hasChange && !hasTarget) cmd.vague = true;
  if (kind === 'cancel' && !hasTarget && !cmd.all) cmd.vague = true;
  if (kind === 'update' && !hasChange && !strongUpdate && !scheduleWord) return null;
  return cmd;
}

// ------------------------------------------------------------------ matching

function covers(item: Matchable, hhmm: string): boolean {
  const t = minutesOf(hhmm);
  return minutesOf(item.start_time) <= t && t < minutesOf(item.end_time);
}

function scoreActivity(hint: string[], activity: string): number {
  if (!hint.length) return 0;
  const aw = words(activity);
  const astems = new Set(aw.map(stem));
  let score = 0;
  for (const h of hint) {
    const hs = stem(h);
    if (astems.has(hs) || aw.some((w) => w.startsWith(h) || h.startsWith(w) && w.length >= 3)) {
      score += 3;
      continue;
    }
    const syn = SYNONYMS[h] ?? SYNONYMS[hs];
    if (syn && aw.some((w) => syn.some((s) => w.startsWith(s)))) score += 1;
  }
  if (activity.toLowerCase().includes(hint.join(' '))) score += 2;
  return score;
}

export interface MatchResult<T extends Matchable> {
  matches: T[];
  usedHints: boolean;
}

/** Resolve which existing items a command refers to. Never guesses between equal candidates. */
export function matchTargets<T extends Matchable>(cmd: ScheduleCommand, items: T[], focus: T[] = []): MatchResult<T> {
  let pool = items;
  let narrowed = false;

  if (cmd.targetRange) {
    const exact = pool.filter((i) => i.start_time === cmd.targetRange!.start && i.end_time === cmd.targetRange!.end);
    const overlapping = pool.filter(
      (i) => minutesOf(i.start_time) < minutesOf(cmd.targetRange!.end) && minutesOf(i.end_time) > minutesOf(cmd.targetRange!.start),
    );
    pool = exact.length ? exact : overlapping;
    narrowed = true;
  } else if (cmd.targetTime) {
    const exact = pool.filter((i) => i.start_time === cmd.targetTime);
    pool = exact.length ? exact : pool.filter((i) => covers(i, cmd.targetTime!));
    narrowed = true;
  }
  if (cmd.period) {
    const p = pool.filter((i) => inPeriod(i.start_time, cmd.period!));
    if (p.length || !narrowed) pool = p;
    narrowed = true;
  }
  const hint = cmd.activityHint ? cmd.activityHint.split(' ') : [];
  if (hint.length) {
    const scored = pool.map((i) => ({ i, s: scoreActivity(hint, i.activity) })).filter((x) => x.s > 0);
    if (scored.length) {
      const best = Math.max(...scored.map((x) => x.s));
      pool = scored.filter((x) => x.s === best).map((x) => x.i);
      narrowed = true;
    } else if (!narrowed) {
      return { matches: [], usedHints: true };
    }
  }
  if (!narrowed && cmd.pronoun && focus.length) {
    const ids = new Set(items.map((i) => i.id));
    return { matches: focus.filter((f) => ids.has(f.id)), usedHints: true };
  }
  if (!narrowed) return { matches: [], usedHints: false };
  return { matches: pool, usedHints: true };
}

/** Resolve a reply to a "which one?" question: "2", "second", "Python Learning", "3 PM", "both". */
export function resolveSelection<T extends Matchable>(text: string, options: T[], labels: string[] = []): T[] | null {
  const t = normalizeReply(text);
  if (!t) return null;
  const li = labels.findIndex((l) => normalizeReply(l) === t);
  if (li >= 0) return [options[li]];
  if (/^(all|both|all of them|everything|ellam|rendum)( of them)?$/.test(t)) return options;
  const ord: Record<string, number> = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5, last: options.length, one: 1, two: 2, three: 3 };
  const num = t.match(/^(?:option |number |no |#)?(\d{1,2})(?:st|nd|rd|th)?(?: one| option)?$/);
  if (num) {
    const n = Number(num[1]);
    return n >= 1 && n <= options.length ? [options[n - 1]] : null;
  }
  const ow = t.match(/^(?:the )?(first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th)(?: one| option)?$/);
  if (ow) {
    const n = ord[ow[1]];
    return n >= 1 && n <= options.length ? [options[n - 1]] : null;
  }
  const { times } = extractTimes(t);
  if (times.length === 1) {
    const at = options.filter((o) => o.start_time === times[0].hhmm || covers(o, times[0].hhmm));
    if (at.length === 1) return at;
  }
  const hw = hintWords(t);
  if (hw.length) {
    const scored = options.map((o) => ({ o, s: scoreActivity(hw, o.activity) })).filter((x) => x.s > 0);
    if (scored.length) {
      const best = Math.max(...scored.map((x) => x.s));
      const top = scored.filter((x) => x.s === best).map((x) => x.o);
      if (top.length === 1) return top;
    }
  }
  return null;
}

// ------------------------------------------------------------------ queries (used for offline answers)

export type QueryKind = 'today' | 'tomorrow' | 'next' | 'now' | 'motivation' | 'focus' | null;

export function detectQuery(text: string): QueryKind {
  const t = text.toLowerCase();
  if (/\b(motivat\w*|encourage\w*|inspire|demotivat\w*|cheer me|lazy|procrastinat\w*|i give up|feeling low|boost)\b/.test(t)) return 'motivation';
  if (/\b(focus\w*|concentrat\w*|distract\w*|attention|deep work|pomodoro)\b/.test(t)) return 'focus';
  if (/\b(next|upcoming|adutha|aduthu|after this)\b/.test(t)) return 'next';
  if (/\b(tomorrow|naalai|nalaiku|naalaiku)\b/.test(t)) return 'tomorrow';
  if (/\b(now|right now|currently|ippo|ipo)\b/.test(t) && /\b(what|enna|should|doing|do|schedule|plan)\b/.test(t)) return 'now';
  if (/\b(today|todays|today's|plan|schedule|inniki|innaiku|indraiku|agenda)\b/.test(t)) return 'today';
  return null;
}
