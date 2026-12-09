import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AppError, toAppError } from '../models/api.models';
import { PendingAction, ProposalResult, ScheduleUpdateRequest } from '../models/assistant.models';
import { ChatMessage, ChatReply } from '../models/chat.models';
import { ScheduleItem } from '../models/schedule.models';
import { AssistantService } from '../services/assistant.service';
import { ChatService } from '../services/chat.service';
import { ScheduleService } from '../services/schedule.service';
import { ScheduleSyncService } from '../services/schedule-sync.service';
import { addDays, prettyDate, to12h, todayIst } from '../utils/time.utils';
import { builtinTip } from './builtin-replies';
import { ChatActivity, ConfirmCard, UiMessage } from './chat.types';
import { LocalTurnsStore } from './local-turns.store';
import {
  ScheduleCommand,
  detectQuery,
  extractShift,
  extractTimes,
  fromMinutes,
  isAffirmative,
  isNegative,
  matchTargets,
  minutesOf,
  parseScheduleCommand,
  resolveSelection,
} from './schedule-language';

export const MAX_MESSAGE_LEN = 4000; // chat_service.MAX_MESSAGE_LEN

const PLAN_INTENTS = new Set(['TODAY_PLAN', 'TOMORROW_PLAN', 'CURRENT_ACTIVITY', 'NEXT_ACTIVITY', 'SCHEDULE_QUERY_TIME', 'WEEK_PLAN']);

interface PendingOp {
  kind: 'update' | 'cancel' | 'cancel-many' | 'create' | 'memory';
  /** Backend operation of a server-proposed action (update, cancel, create, forget_memory). */
  op?: string;
  cardKey: string | null;
  summary: string;
  actionId?: number;
  items: ScheduleItem[];
  date: string;
  create?: { activity: string; date: string; start_time: string; end_time: string };
}

interface Clarification {
  need: 'target' | 'change' | 'details' | 'create-time' | 'create-name';
  cmd: ScheduleCommand;
  date: string;
  options: ScheduleItem[];
  labels: string[];
  item?: ScheduleItem;
  attempts: number;
}

interface Failure {
  summary: string;
  reason: string;
}

/**
 * Owns one conversation: messages, the pending operation / clarification,
 * routing between local schedule handling and the backend chatbot, and the
 * AI-unavailable fallbacks. Provided per chat-thread component.
 *
 * Rules it enforces:
 * - Schedule changes are proposed first and only applied after an explicit yes.
 * - "Saved" is only said after the backend confirms; failures say "not saved".
 * - "yes"/"no" always refer to the pending operation, never a new intent.
 */
@Injectable()
export class ChatController {
  private readonly chat = inject(ChatService);
  private readonly assistant = inject(AssistantService);
  private readonly schedule = inject(ScheduleService);
  private readonly sync = inject(ScheduleSyncService);
  private readonly store = inject(LocalTurnsStore);

  readonly messages = signal<UiMessage[]>([]);
  readonly sending = signal(false);
  readonly historyLoading = signal(false);
  readonly historyError = signal<string | null>(null);
  readonly aiUnavailable = signal(false);
  readonly sessionId = signal<number | null>(null);

  onSessionCreated: (id: number) => void = () => undefined;
  onActivity: (a: ChatActivity) => void = () => undefined;

  private pending: PendingOp | null = null;
  private clarify: Clarification | null = null;
  private focus: ScheduleItem[] = [];
  private lastFailure: Failure | null = null;
  private turnKeys: string[] = [];
  private turnLocal = false;
  private seq = 0;
  private loadToken = 0;

  // ================================================================ sessions

  setSession(id: number | null): void {
    if (id === this.sessionId()) return;
    this.sessionId.set(id);
    this.pending = null;
    this.clarify = null;
    this.focus = [];
    id ? void this.loadHistory(id) : this.reset();
  }

  reset(): void {
    this.loadToken++;
    this.messages.set([]);
    this.historyError.set(null);
    this.historyLoading.set(false);
    void this.restorePending();
  }

  async loadHistory(id: number): Promise<void> {
    const token = ++this.loadToken;
    this.historyLoading.set(true);
    this.historyError.set(null);
    this.messages.set([]);
    try {
      const res = await firstValueFrom(this.chat.messages(id));
      if (token !== this.loadToken) return;
      const server = res.data.filter((m) => m.role !== 'system').map((m) => this.fromServer(m));
      const local = this.store.load(id);
      const merged = [...server, ...local].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      this.messages.set(merged);
      this.historyLoading.set(false);
      await this.restorePending();
    } catch (e) {
      if (token !== this.loadToken) return;
      const err = toAppError(e);
      this.historyLoading.set(false);
      if (err.status === 404) {
        // The stored conversation no longer exists: start fresh instead of getting stuck on an error.
        this.sessionId.set(null);
        this.messages.set([]);
        return;
      }
      this.historyError.set(err.message);
    }
  }

  /** A change proposed earlier (this chat, another page or a previous visit) is still waiting. */
  private async restorePending(): Promise<void> {
    let action: PendingAction | null = null;
    try {
      action = await firstValueFrom(this.assistant.pending());
    } catch {
      return;
    }
    // Close stale cards; reopen the one that matches the live pending action.
    let cardKey: string | null = null;
    this.messages.update((list) =>
      list.map((m) => {
        if (!m.confirm || m.confirm.actionId === undefined) return m;
        if (action && m.confirm.actionId === action.id) {
          cardKey = m.key;
          return { ...m, confirm: { ...m.confirm, state: 'pending' } };
        }
        return m.confirm.state === 'pending' ? { ...m, confirm: { ...m.confirm, state: 'closed' } } : m;
      }),
    );
    if (!action) return;
    if (!cardKey) {
      const msg = this.say(
        {
          content: 'You have a schedule change waiting for your confirmation:',
          confirm: this.card(action.summary, [], action.id),
          source: 'local',
        },
        false,
      );
      cardKey = msg.key;
    }
    this.pending = {
      kind: action.payload.operation === 'cancel' ? 'cancel' : 'update',
      cardKey,
      summary: action.summary,
      actionId: action.id,
      items: [],
      date: action.payload.changes?.date ?? todayIst(),
    };
  }

  // ================================================================ sending

  async send(text: string, retryKey?: string): Promise<void> {
    const message = text.trim().slice(0, MAX_MESSAGE_LEN);
    if (!message || this.sending()) return;
    if (retryKey) this.messages.update((l) => l.filter((m) => m.key !== retryKey));

    const user: UiMessage = { key: this.key(), role: 'user', content: message, createdAt: new Date().toISOString(), status: 'sending' };
    this.messages.update((l) => [...l, user]);
    this.sending.set(true);
    this.turnKeys = [];
    this.turnLocal = false;
    let intent: string | null = null;
    let changed = false;
    try {
      const r = await this.route(message, user);
      intent = r.intent;
      changed = r.changed;
    } catch (e) {
      this.patch(user.key, { status: 'error', error: toAppError(e).message, retryable: true });
    } finally {
      this.sending.set(false);
      this.persistTurn(user.key);
      this.onActivity({ intent, scheduleChanged: changed });
    }
  }

  retry(key: string): void {
    const m = this.messages().find((x) => x.key === key);
    if (m) void this.send(m.content, key);
  }

  private async route(text: string, user: UiMessage): Promise<{ intent: string | null; changed: boolean }> {
    // 1) A change is waiting for yes / no.
    if (this.pending) {
      if (isAffirmative(text)) return this.local(user, 'CONFIRMATION', () => this.executePending());
      if (isNegative(text)) return this.local(user, 'CONFIRMATION', () => this.dropPending(true));
      const cmd = parseScheduleCommand(text);
      const adjust = this.adjustment(text, cmd);
      if (adjust) return this.local(user, 'SCHEDULE_UPDATE', () => this.withDropped(() => this.handleCommand(adjust.cmd, adjust.items)));
      if (cmd && !cmd.vague) return this.local(user, 'SCHEDULE_UPDATE', () => this.withDropped(() => this.handleCommand(cmd)));
      const r = await this.forward(text, user);
      if (this.pending) {
        this.say({ content: `Reminder: “${this.pending.summary}” is still waiting. Reply “yes” to save it or “no” to discard it.`, kind: 'notice', tone: 'info', source: 'local' });
      }
      return r;
    }

    // 2) I asked a clarifying question.
    if (this.clarify) {
      if (isNegative(text)) {
        return this.local(user, 'SCHEDULE_UPDATE', async () => {
          this.clarify = null;
          this.say({ content: 'Okay, I won’t change anything.', source: 'local' });
          return false;
        });
      }
      const cmd = parseScheduleCommand(text);
      if (cmd && !cmd.vague && (cmd.activityHint || cmd.targetTime || cmd.targetRange || cmd.kind === 'create' || cmd.period)) {
        this.clarify = null;
        return this.local(user, 'SCHEDULE_UPDATE', () => this.handleCommand(cmd));
      }
      const c = this.clarify;
      const handled = await this.local(user, 'SCHEDULE_UPDATE', () => this.answerClarification(c, text));
      if (handled.handled) return handled;
      // Not an answer: a new topic? Let the chatbot take it and drop the question.
      if (detectQuery(text) || /\?\s*$/.test(text)) {
        this.clarify = null;
        this.turnLocal = false;
        this.patch(user.key, { status: 'sending', local: false });
        return this.forward(text, user);
      }
      return this.local(user, 'SCHEDULE_UPDATE', async () => {
        if (c.attempts >= 1) {
          this.clarify = null;
          this.say({
            content: 'I still couldn’t tell which change you want, so I’ve left your schedule as it is. You can try again with the activity and the new time, e.g. “Move Python Learning to 5 PM”.',
            source: 'local',
          });
        } else {
          this.clarify = { ...c, attempts: c.attempts + 1 };
          this.askAgain(this.clarify);
        }
        return false;
      });
    }

    // 3) A schedule command.
    const cmd = parseScheduleCommand(text);
    if (cmd) return this.local(user, 'SCHEDULE_UPDATE', () => this.handleCommand(cmd));

    // 4) A stray yes / no with nothing pending here: maybe a change proposed elsewhere.
    if (isAffirmative(text) || isNegative(text)) {
      return this.local(user, 'CONFIRMATION', async () => {
        await this.restorePending();
        if (this.pending) return isAffirmative(text) ? this.executePending() : this.dropPending(true);
        this.say({ content: 'There’s nothing waiting for your confirmation right now. What would you like to do?', source: 'local' });
        return false;
      });
    }

    // 5) Everything else: the backend chatbot.
    return this.forward(text, user);
  }

  /** Run a locally-handled turn (stored in the browser, not in the backend chat history). */
  private async local(
    user: UiMessage,
    intent: string,
    fn: () => Promise<boolean>,
  ): Promise<{ intent: string | null; changed: boolean; handled: boolean }> {
    this.turnLocal = true;
    this.patch(user.key, { status: undefined, local: true });
    await this.ensureSession(user.content);
    const result = await fn();
    // answerClarification returns false when the text wasn't an answer; it then says nothing.
    const said = this.turnKeys.length > 0;
    if (!said) {
      this.turnLocal = false;
      return { intent, changed: false, handled: false };
    }
    return { intent, changed: result, handled: true };
  }

  private async withDropped(fn: () => Promise<boolean>): Promise<boolean> {
    await this.dropPending(false);
    return fn();
  }

  private async ensureSession(title: string): Promise<void> {
    if (this.sessionId()) return;
    try {
      const s = await firstValueFrom(this.chat.createSession(title.slice(0, 60)));
      this.sessionId.set(s.id);
      this.onSessionCreated(s.id);
    } catch {
      /* keep chatting in memory if the session can't be created */
    }
  }

  // ================================================================ backend chatbot

  private async forward(text: string, user: UiMessage, retried = false): Promise<{ intent: string | null; changed: boolean; handled: boolean }> {
    await this.ensureSession(text);
    const sentFrom = this.sessionId();
    try {
      const reply = await firstValueFrom(this.chat.send(text, sentFrom));
      // The user switched conversation while this was in flight: don't show it in the wrong thread.
      if (sentFrom !== null && this.sessionId() !== sentFrom) return { intent: reply.intent, changed: false, handled: true };
      const assistantMsg = this.fromReply(reply);
      this.messages.update((l) => [...l.map((m) => (m.key === user.key ? this.fromServer(reply.user_message) : m)), assistantMsg]);
      if (reply.session_id !== this.sessionId()) {
        this.sessionId.set(reply.session_id);
        this.onSessionCreated(reply.session_id);
      }
      // Warn only when an answer actually needed AI and couldn't get it (not for answers from your data).
      const source = reply.response_source;
      if (source === 'offline_limited' || (source === undefined && reply.ai_fallback_used)) this.aiUnavailable.set(true);
      else if (source === 'ai') this.aiUnavailable.set(false);

      const data = (reply.data ?? {}) as Record<string, any>;
      if (data['status'] === 'pending_confirmation' && data['action']) {
        const a = data['action'] as PendingAction;
        const op = a.payload.operation as string;
        this.pending = {
          kind: op === 'cancel' ? 'cancel' : op === 'forget_memory' ? 'memory' : 'update',
          op,
          cardKey: assistantMsg.key,
          summary: a.summary,
          actionId: a.id,
          items: [],
          date: a.payload.changes?.date ?? todayIst(),
        };
      }
      let changed = false;
      if (reply.intent === 'CONFIRMATION' && data['confirmed']) {
        this.pending = null;
        this.lastFailure = null;
        changed = true;
        this.sync.changed();
      }
      const focusItems = this.itemsFromData(reply.intent, data);
      if (focusItems.length) this.focus = focusItems;
      if (PLAN_INTENTS.has(reply.intent)) this.attachFailureNote(assistantMsg.key);
      return { intent: reply.intent, changed, handled: true };
    } catch (e) {
      const err = toAppError(e);
      if (!retried && err.status === 404 && /chat session/i.test(err.backendMessage ?? err.message)) {
        // The stored conversation no longer exists (e.g. deleted): start a new one and resend once.
        this.sessionId.set(null);
        return this.forward(text, user, true);
      }
      if (err.isAiProblem) {
        // The backend saved the user message before the AI call failed.
        this.patch(user.key, { status: undefined });
        this.aiUnavailable.set(true);
        this.turnLocal = false; // only the assistant notices are stored locally
        await this.offlineAnswer(text, err);
        return { intent: null, changed: false, handled: true };
      }
      this.patch(user.key, {
        status: 'error',
        error: err.isNetwork ? err.message : `Not sent: ${err.message}`,
        retryable: err.isNetwork || err.status >= 500,
      });
      return { intent: null, changed: false, handled: true };
    }
  }

  /** Deterministic answers when the AI service is unavailable (no invented content). */
  private async offlineAnswer(text: string, err: AppError): Promise<void> {
    const quota = err.code === 'AI_QUOTA_EXCEEDED';
    const banner = quota
      ? 'AI-generated answers are temporarily unavailable (the AI service is out of credits).'
      : 'AI-generated answers are temporarily unavailable.';
    const q = detectQuery(text);
    if (q === 'motivation' || q === 'focus') {
      this.say({ content: `${banner} Here’s a built-in ${q === 'focus' ? 'focus' : 'motivation'} tip instead:`, kind: 'notice', tone: 'warning', source: 'local' });
      this.say({ content: builtinTip(q), source: 'builtin' });
      return;
    }
    if (q === 'today' || q === 'tomorrow' || q === 'next' || q === 'now') {
      this.say({ content: `${banner} Here’s what your schedule data says:`, kind: 'notice', tone: 'warning', source: 'local' });
      await this.scheduleAnswer(q);
      return;
    }
    this.say({
      content: `${banner} I can still show your schedule, tell you what’s next, and add, move or cancel activities. Try one of these:`,
      kind: 'notice',
      tone: 'warning',
      source: 'local',
      options: [{ label: 'What’s my plan today?' }, { label: 'What should I do next?' }, { label: 'Help me focus' }],
    });
  }

  private async scheduleAnswer(q: 'today' | 'tomorrow' | 'next' | 'now'): Promise<void> {
    try {
      if (q === 'today' || q === 'tomorrow') {
        const plan = await firstValueFrom(q === 'today' ? this.assistant.today() : this.assistant.tomorrow());
        const items = plan.items.filter((i) => i.status !== 'cancelled');
        const day = q === 'today' ? 'today' : 'tomorrow';
        const m = this.say({
          content: items.length ? `You have ${items.length} ${items.length === 1 ? 'activity' : 'activities'} ${day}:` : `You have nothing scheduled ${day}.`,
          source: 'local',
          schedule: items.length ? { title: q === 'today' ? 'Today' : 'Tomorrow', date: plan.date, items } : undefined,
        });
        this.focus = items;
        this.attachFailureNote(m.key);
      } else {
        const cur = await firstValueFrom(this.assistant.current());
        const parts: string[] = [];
        if (cur.current.length) parts.push(`Right now: ${cur.current.map((c) => `${c.activity} (until ${to12h(c.end_time)})`).join(', ')}.`);
        parts.push(cur.next ? `Next up: ${cur.next.activity} at ${to12h(cur.next.start_time)}.` : 'Nothing else is scheduled for today.');
        const items = [...cur.current, ...(cur.next ? [cur.next] : [])];
        const m = this.say({ content: parts.join(' '), source: 'local', schedule: items.length ? { title: 'Now & next', items } : undefined });
        this.focus = items;
        this.attachFailureNote(m.key);
      }
    } catch (e) {
      this.say({ content: `I couldn’t load your schedule: ${toAppError(e).message}`, kind: 'notice', tone: 'error', source: 'local' });
    }
  }

  // ================================================================ schedule commands

  private async handleCommand(cmd: ScheduleCommand, preselected?: ScheduleItem[]): Promise<boolean> {
    this.clarify = null;
    if (cmd.timeErrors.length) {
      const e = cmd.timeErrors[0];
      this.say({
        content: `I couldn’t read “${e.raw}” as a time (${e.reason}). Please use a format like 6 PM, 6:30 PM or 18:30. Nothing was changed.`,
        kind: 'notice',
        tone: 'error',
        source: 'local',
      });
      return false;
    }
    const date = cmd.date === 'tomorrow' ? addDays(todayIst(), 1) : todayIst();
    if (cmd.kind === 'create') return this.handleCreate(cmd, date);

    const items = preselected ? null : await this.loadDay(date);
    if (!preselected && items === null) return false;
    const dayItems = items ?? [];

    if (cmd.vague && !preselected) {
      if (!dayItems.length) {
        this.say({ content: `You have nothing scheduled ${this.dayWord(date)}, so there’s nothing to ${cmd.kind === 'cancel' ? 'cancel' : 'change'}. You can add something, e.g. “Add study from 6 PM to 7 PM”.`, source: 'local' });
        return false;
      }
      this.askTarget(cmd, date, dayItems, cmd.kind === 'cancel' ? 'Which activity should I cancel?' : 'What would you like to change? Pick an activity, or tell me the activity and the new time (e.g. “Move Python Learning to 5 PM”).', 'details');
      return false;
    }

    if (!preselected && !dayItems.length) {
      this.say({ content: `You have nothing scheduled ${this.dayWord(date)}, so there’s nothing to ${cmd.kind === 'cancel' ? 'cancel' : 'change'}.`, source: 'local' });
      return false;
    }

    const matches = preselected ?? matchTargets(cmd, dayItems, this.focus).matches;
    if (!matches.length) {
      const what = cmd.activityHint ? `“${cmd.activityHint}”` : cmd.targetTime ? `anything at ${to12h(cmd.targetTime)}` : 'that activity';
      this.askTarget(cmd, date, dayItems, `I couldn’t find ${what} in ${this.dayWord(date)}’s schedule. Which one do you mean?`, 'target');
      return false;
    }
    if (matches.length > 1) {
      if (cmd.kind === 'cancel' && cmd.all) return this.proposeCancelMany(matches, date);
      const q =
        cmd.kind === 'cancel'
          ? `You have ${matches.length} matching activities. Which one should I cancel?`
          : `That could mean ${matches.length} activities. Which one should I change?`;
      this.askTarget(cmd, date, matches, q, 'target', cmd.kind === 'cancel');
      return false;
    }
    const item = matches[0];
    this.focus = [item];
    return cmd.kind === 'cancel' ? this.proposeCancel(item, date) : this.proposeUpdate(cmd, item, date);
  }

  private async proposeUpdate(cmd: ScheduleCommand, item: ScheduleItem, date: string): Promise<boolean> {
    let start = cmd.newStart;
    let end = cmd.newEnd;
    if (cmd.shiftMinutes) {
      const s = fromMinutes(minutesOf(item.start_time) + cmd.shiftMinutes);
      const e = fromMinutes(minutesOf(item.end_time) + cmd.shiftMinutes);
      if (!s || !e || minutesOf(e) <= minutesOf(s)) {
        this.say({ content: `Moving “${item.activity}” that much would push it outside the day, so I didn’t change anything.`, kind: 'notice', tone: 'error', source: 'local' });
        return false;
      }
      start = s;
      end = e;
    }
    const newDate = cmd.newDate === 'tomorrow' ? addDays(todayIst(), 1) : undefined;
    if (!start && !end && !newDate && !cmd.newActivity) {
      this.clarify = { need: 'change', cmd, date, options: [item], labels: [], item, attempts: 0 };
      this.say({
        content: `What should I change about “${item.activity}” (${to12h(item.start_time)}–${to12h(item.end_time)})? Tell me the new time, e.g. “7 PM” or “6 PM to 7 PM”.`,
        source: 'local',
      });
      return false;
    }
    if (start && end && minutesOf(end) <= minutesOf(start)) {
      this.say({ content: `The end time (${to12h(end)}) must be after the start time (${to12h(start)}). Nothing was changed.`, kind: 'notice', tone: 'error', source: 'local' });
      return false;
    }
    if (!end && start && cmd.targetRange === undefined && !cmd.shiftMinutes) {
      const dur = minutesOf(item.end_time) - minutesOf(item.start_time);
      if (!fromMinutes(minutesOf(start) + dur)) {
        this.say({ content: `Starting “${item.activity}” at ${to12h(start)} would run past midnight. Please pick an earlier time. Nothing was changed.`, kind: 'notice', tone: 'error', source: 'local' });
        return false;
      }
    }
    const same = (!start || start === item.start_time) && (!end || end === item.end_time) && !newDate && (!cmd.newActivity || cmd.newActivity === item.activity);
    if (same) {
      this.say({ content: `“${item.activity}” is already at ${to12h(item.start_time)}–${to12h(item.end_time)}, so there’s nothing to change.`, source: 'local' });
      return false;
    }
    const req: ScheduleUpdateRequest = { activity: item.activity, date: item.date, time: item.start_time, reason: 'Requested in chat' };
    if (start) req.new_start_time = start;
    if (end) req.new_end_time = end;
    if (newDate) req.new_date = newDate;
    if (cmd.newActivity) req.new_activity = cmd.newActivity;
    return this.propose(req, [item], date, 'update');
  }

  private async proposeCancel(item: ScheduleItem, date: string): Promise<boolean> {
    return this.propose(
      { activity: item.activity, date: item.date, time: item.start_time, operation: 'cancel', reason: 'Cancelled in chat' },
      [item],
      date,
      'cancel',
    );
  }

  private async propose(req: ScheduleUpdateRequest, items: ScheduleItem[], date: string, kind: 'update' | 'cancel'): Promise<boolean> {
    let res: ProposalResult;
    try {
      res = await firstValueFrom(this.assistant.propose(req));
    } catch (e) {
      const err = toAppError(e);
      this.failed(`${kind === 'cancel' ? 'Cancel' : 'Change'} “${items[0].activity}”`, err);
      return false;
    }
    if (res.status === 'pending_confirmation') {
      const warnings = res.warnings.map((w) => `${w}. That activity won’t be changed.`);
      const msg = this.say({
        content: warnings.length
          ? 'Heads up: this overlaps another activity. Should I save it anyway?'
          : kind === 'cancel'
            ? 'Should I cancel this activity?'
            : 'Should I save this change?',
        confirm: this.card(res.action.summary, [], res.action.id, warnings, kind === 'cancel' ? 'Yes, cancel it' : 'Yes, save it'),
        source: 'local',
      });
      this.pending = { kind, cardKey: msg.key, summary: res.action.summary, actionId: res.action.id, items, date };
      return false;
    }
    if (res.status === 'no_changes') {
      this.say({ content: `“${items[0].activity}” already matches that, so there’s nothing to change.`, source: 'local' });
    } else {
      this.say({ content: 'That activity no longer matches your schedule (it may have just changed). Please ask again.', kind: 'notice', tone: 'warning', source: 'local' });
    }
    return false;
  }

  private async proposeCancelMany(items: ScheduleItem[], date: string): Promise<boolean> {
    const summary = `Cancel ${items.length} activities on ${prettyDate(date)}`;
    const msg = this.say({
      content: 'Should I cancel all of these?',
      confirm: this.card(summary, items.map((i) => `${to12h(i.start_time)}–${to12h(i.end_time)} · ${i.activity}`), undefined, [], 'Yes, cancel them'),
      source: 'local',
    });
    this.pending = { kind: 'cancel-many', cardKey: msg.key, summary, items, date };
    return false;
  }

  private async handleCreate(cmd: ScheduleCommand, date: string): Promise<boolean> {
    if (!cmd.activity) {
      this.clarify = { need: 'create-name', cmd, date, options: [], labels: [], attempts: 0 };
      this.say({ content: 'What should I call the new activity?', source: 'local' });
      return false;
    }
    if (!cmd.start) {
      this.clarify = { need: 'create-time', cmd, date, options: [], labels: [], attempts: 0 };
      this.say({ content: `What time should I add “${cmd.activity}”? For example “7 PM to 8 PM”.`, source: 'local' });
      return false;
    }
    const start = cmd.start;
    const end = cmd.end ?? fromMinutes(minutesOf(start) + 60);
    if (!end || minutesOf(end) <= minutesOf(start)) {
      this.say({ content: `The end time must be after the start time (${to12h(start)}). Nothing was added.`, kind: 'notice', tone: 'error', source: 'local' });
      return false;
    }
    const items = await this.loadDay(date);
    if (items === null) return false;
    const dup = items.find((i) => i.activity.toLowerCase() === cmd.activity!.toLowerCase() && i.start_time === start && i.end_time === end);
    if (dup) {
      this.say({ content: `“${dup.activity}” is already in your schedule at ${to12h(start)}–${to12h(end)}, so I didn’t add it again.`, source: 'local', schedule: { title: this.dayTitle(date), date, items, highlightIds: [dup.id] } });
      return false;
    }
    const overlaps = items.filter((i) => minutesOf(i.start_time) < minutesOf(end) && minutesOf(i.end_time) > minutesOf(start));
    const warnings = overlaps.map((o) => `Overlaps “${o.activity}” (${to12h(o.start_time)}–${to12h(o.end_time)}). It won’t be changed or split.`);
    const summary = `Add “${cmd.activity}” on ${prettyDate(date)}, ${to12h(start)}–${to12h(end)}`;
    const details = cmd.end ? [] : ['No end time given, so I used 1 hour. Say a different end time to change it.'];
    const msg = this.say({
      content: warnings.length ? 'Heads up: this overlaps your schedule. Should I add it anyway?' : 'Should I add this to your schedule?',
      confirm: this.card(summary, details, undefined, warnings, 'Yes, add it'),
      source: 'local',
    });
    this.pending = { kind: 'create', cardKey: msg.key, summary, items: overlaps, date, create: { activity: cmd.activity, date, start_time: start, end_time: end } };
    return false;
  }

  // ================================================================ confirm / cancel

  private async executePending(): Promise<boolean> {
    const p = this.pending;
    if (!p) return false;
    this.setCard(p.cardKey, { state: 'working' });
    try {
      if (p.kind === 'cancel-many') return await this.executeCancelMany(p);
      if (p.kind === 'create') return await this.executeCreate(p);
      const res = await firstValueFrom(this.assistant.confirm(p.actionId!));
      this.pending = null;
      this.lastFailure = null;
      if (p.kind === 'memory') {
        const mem = (res as unknown as { memory?: { content: string } }).memory;
        this.setCard(p.cardKey, { state: 'done', result: 'Forgotten' });
        this.say({
          content: `Done — I’ve forgotten “${mem?.content ?? 'that memory'}”. It’s hidden, not erased: you can restore it on the Personal Memory page.`,
          tone: 'success',
          source: 'local',
        });
        return true;
      }
      const item = res.item;
      const result =
        p.kind === 'cancel'
          ? `Cancelled “${item.activity}” (${to12h(item.start_time)}–${to12h(item.end_time)}). It’s kept in history and can be restored.`
          : p.op === 'create'
            ? `Added “${item.activity}” on ${prettyDate(item.date)}, ${to12h(item.start_time)}–${to12h(item.end_time)}.`
            : `Saved. “${item.activity}” is now ${to12h(item.start_time)}–${to12h(item.end_time)}${item.date !== todayIst() ? ` on ${prettyDate(item.date)}` : ''}.`;
      this.setCard(p.cardKey, { state: 'done', result: 'Saved' });
      this.sync.changed();
      const fresh = await this.loadDay(item.date, true);
      this.say({
        content: result + (res.warnings.length ? ` Note: ${res.warnings.join('; ')}.` : ''),
        tone: 'success',
        source: 'local',
        schedule: fresh ? { title: `Updated schedule · ${this.dayTitle(item.date)}`, date: item.date, items: fresh, highlightIds: [item.id] } : undefined,
      });
      this.focus = p.kind === 'cancel' ? [] : [item];
      return true;
    } catch (e) {
      return this.executionFailed(p, toAppError(e));
    }
  }

  private async executeCreate(p: PendingOp): Promise<boolean> {
    const c = p.create!;
    // Re-check right before saving so a double "yes" can never create a duplicate.
    const items = await this.loadDay(c.date, true);
    const dup = items?.find((i) => i.activity.toLowerCase() === c.activity.toLowerCase() && i.start_time === c.start_time && i.end_time === c.end_time);
    if (dup) {
      this.pending = null;
      this.setCard(p.cardKey, { state: 'done', result: 'Already saved' });
      this.say({ content: `“${dup.activity}” is already in your schedule at ${to12h(dup.start_time)}–${to12h(dup.end_time)}. I didn’t add a duplicate.`, source: 'local' });
      return false;
    }
    const res = await firstValueFrom(this.schedule.createItem(c));
    this.pending = null;
    this.lastFailure = null;
    this.setCard(p.cardKey, { state: 'done', result: 'Added' });
    this.sync.changed();
    const fresh = await this.loadDay(c.date, true);
    this.say({
      content: `Added “${res.item.activity}” on ${prettyDate(res.item.date)}, ${to12h(res.item.start_time)}–${to12h(res.item.end_time)}.` + (res.warnings.length ? ` Note: ${res.warnings.join('; ')}.` : ''),
      tone: 'success',
      source: 'local',
      schedule: fresh ? { title: `Updated schedule · ${this.dayTitle(c.date)}`, date: c.date, items: fresh, highlightIds: [res.item.id] } : undefined,
    });
    this.focus = [res.item];
    return true;
  }

  private async executeCancelMany(p: PendingOp): Promise<boolean> {
    const ok: ScheduleItem[] = [];
    const failed: { item: ScheduleItem; reason: string }[] = [];
    for (const it of p.items) {
      try {
        ok.push(await firstValueFrom(this.schedule.cancelItem(it.id, 'Cancelled in chat')));
      } catch (e) {
        const err = toAppError(e);
        if (err.isNetwork && !ok.length) return this.executionFailed(p, err);
        failed.push({ item: it, reason: err.message });
      }
    }
    this.pending = null;
    if (ok.length) this.sync.changed();
    this.setCard(p.cardKey, { state: failed.length ? (ok.length ? 'done' : 'failed') : 'done', result: failed.length ? 'Partly saved' : 'Saved' });
    const fresh = await this.loadDay(p.date, true);
    let text = ok.length ? `Cancelled ${ok.map((i) => `“${i.activity}”`).join(', ')}.` : '';
    if (failed.length) {
      text += ` ${failed.length} ${failed.length === 1 ? 'activity was' : 'activities were'} NOT cancelled: ${failed.map((f) => `“${f.item.activity}” (${f.reason})`).join('; ')}.`;
      this.lastFailure = { summary: p.summary, reason: failed[0].reason };
    } else this.lastFailure = null;
    this.say({
      content: text.trim(),
      tone: failed.length ? 'warning' : 'success',
      source: 'local',
      schedule: fresh ? { title: `Updated schedule · ${this.dayTitle(p.date)}`, date: p.date, items: fresh } : undefined,
    });
    return ok.length > 0;
  }

  private executionFailed(p: PendingOp, err: AppError): boolean {
    if (err.isNetwork) {
      // The pending action is still valid on the server: let the user retry.
      this.setCard(p.cardKey, { state: 'pending' });
      this.say({ content: `${err.message} Nothing was saved yet. Reply “yes” to try again or “no” to discard the change.`, kind: 'notice', tone: 'error', source: 'local' });
      return false;
    }
    this.pending = null;
    this.setCard(p.cardKey, { state: 'failed', result: 'Not saved' });
    this.failed(p.summary, err);
    // Close the server-side proposal too, so it can't resurface later as "pending".
    if (p.actionId) this.assistant.cancel(p.actionId).subscribe({ error: () => undefined });
    return false;
  }

  private failed(summary: string, err: AppError): void {
    this.lastFailure = { summary, reason: err.message };
    this.say({
      content: `That change was NOT saved: ${err.message} Your schedule still has the previous time.`,
      kind: 'notice',
      tone: 'error',
      source: 'local',
    });
  }

  private async dropPending(announce: boolean): Promise<boolean> {
    const p = this.pending;
    this.pending = null;
    if (!p) return false;
    if (p.actionId) {
      try {
        await firstValueFrom(this.assistant.cancel(p.actionId));
      } catch {
        /* already expired or resolved: nothing was applied either way */
      }
    }
    this.setCard(p.cardKey, { state: 'cancelled', result: 'Not changed' });
    if (announce) this.say({ content: 'Okay, I left your schedule unchanged.', source: 'local' });
    return false;
  }

  /** "make it 7 PM instead" / "7 PM" while a change is waiting → re-propose with the new time. */
  private adjustment(text: string, cmd: ScheduleCommand | null): { cmd: ScheduleCommand; items: ScheduleItem[] } | null {
    const p = this.pending;
    if (!p || p.kind !== 'update' || p.items.length !== 1) return null;
    const { times, errors } = extractTimes(text);
    const shift = extractShift(text);
    const onlyTime = !cmd && (times.length || shift !== null) && text.replace(/[^a-z]/gi, ' ').split(/\s+/).filter((w) => w.length > 2).length <= 4;
    const retarget = cmd && cmd.kind === 'update' && !cmd.activityHint && !cmd.targetTime && !cmd.targetRange && !cmd.period && (cmd.newStart || cmd.newEnd || cmd.shiftMinutes);
    if (!onlyTime && !retarget) return null;
    const base: ScheduleCommand = cmd ?? { kind: 'update', date: 'today', activityHint: '', pronoun: true, all: false, vague: false, timeErrors: errors };
    if (!cmd) {
      if (shift !== null) base.shiftMinutes = shift;
      else if (times.length >= 2) {
        base.newStart = times[0].hhmm;
        base.newEnd = times[1].hhmm;
      } else if (/\b(end|till|until|finish)\b/i.test(text)) base.newEnd = times[0].hhmm;
      else base.newStart = times[0].hhmm;
    }
    return { cmd: base, items: p.items };
  }

  // ================================================================ clarification

  private askTarget(cmd: ScheduleCommand, date: string, options: ScheduleItem[], question: string, need: 'target' | 'details', allowAll = false): void {
    const labels = options.map((o) => `${o.activity} (${to12h(o.start_time)})`);
    const chips = labels.map((label) => ({ label }));
    if (allowAll && options.length > 1) chips.push({ label: 'All of them' });
    this.clarify = { need, cmd, date, options, labels, attempts: 0 };
    this.say({
      content: question,
      source: 'local',
      options: chips,
      schedule: { title: this.dayTitle(date), date, items: options },
    });
  }

  private askAgain(c: Clarification): void {
    if (c.need === 'target' || c.need === 'details') {
      this.say({
        content: 'Sorry, I didn’t catch which one. Tap an activity below, or reply with its number (1, 2, …) or its name.',
        source: 'local',
        options: c.labels.map((label) => ({ label })),
      });
    } else if (c.need === 'change' || c.need === 'create-time') {
      this.say({ content: 'Please give me a time like “7 PM”, “7:30 PM” or “6 PM to 7 PM”. Or say “cancel” to stop.', source: 'local' });
    } else {
      this.say({ content: 'Please type a short name for the activity, e.g. “Dinner”. Or say “cancel” to stop.', source: 'local' });
    }
  }

  /** Returns true when the text answered the question (and the flow continued). Says nothing otherwise. */
  private async answerClarification(c: Clarification, text: string): Promise<boolean> {
    switch (c.need) {
      case 'target':
      case 'details': {
        const stripped = text.replace(/\bto\b.*$/i, '');
        let sel = resolveSelection(text, c.options, c.labels) ?? resolveSelection(stripped, c.options, c.labels);
        if (!sel && isAffirmative(text) && c.options.length === 1) sel = c.options;
        if (!sel && /^all( of them)?$/i.test(text.trim()) && c.cmd.kind === 'cancel') sel = c.options;
        if (!sel) return false;
        this.clarify = null;
        if (c.cmd.kind === 'cancel') return sel.length > 1 ? this.proposeCancelMany(sel, c.date) : this.proposeCancel(sel[0], c.date);
        // The reply may also carry the new time: "Python Learning to 5 PM".
        const extra = this.changeFrom(text, sel[0]);
        const cmd = { ...c.cmd, ...extra, vague: false };
        this.focus = [sel[0]];
        return this.proposeUpdate(cmd, sel[0], c.date);
      }
      case 'change': {
        const extra = this.changeFrom(text, c.item!);
        if (!extra) return false;
        if (extra.timeErrors?.length) {
          this.say({ content: `I couldn’t read “${extra.timeErrors[0].raw}” as a time (${extra.timeErrors[0].reason}). Please use a format like 6 PM or 18:30.`, kind: 'notice', tone: 'error', source: 'local' });
          return true;
        }
        this.clarify = null;
        return this.proposeUpdate({ ...c.cmd, ...extra }, c.item!, c.date);
      }
      case 'create-time': {
        const { times, errors } = extractTimes(text);
        if (errors.length) {
          this.say({ content: `I couldn’t read “${errors[0].raw}” as a time (${errors[0].reason}). Please use a format like 7 PM or 19:00.`, kind: 'notice', tone: 'error', source: 'local' });
          return true;
        }
        if (!times.length) return false;
        this.clarify = null;
        return this.handleCreate({ ...c.cmd, start: times[0].hhmm, end: times[1]?.hhmm }, c.date);
      }
      case 'create-name': {
        const name = text.trim().replace(/[.!?]+$/, '');
        if (!name || name.length > 255 || extractTimes(name).times.length) return false;
        this.clarify = null;
        return this.handleCreate({ ...c.cmd, activity: name.charAt(0).toUpperCase() + name.slice(1) }, c.date);
      }
    }
  }

  private changeFrom(text: string, item: ScheduleItem): Partial<ScheduleCommand> | null {
    const { times, errors } = extractTimes(text);
    if (errors.length) return { timeErrors: errors };
    const shift = extractShift(text);
    if (shift !== null) return { shiftMinutes: shift };
    if (/\btomorrow\b/i.test(text) && !times.length) return { newDate: 'tomorrow' };
    if (!times.length) return null;
    if (times.length >= 2) return { newStart: times[0].hhmm, newEnd: times[1].hhmm };
    if (/\b(end|ends|till|until|finish)\b/i.test(text)) return { newEnd: times[0].hhmm };
    if (times[0].hhmm === item.start_time && /\bfrom\b/i.test(text)) return null;
    return { newStart: times[0].hhmm };
  }

  // ================================================================ helpers

  private async loadDay(date: string, quiet = false): Promise<ScheduleItem[] | null> {
    try {
      const ov = await firstValueFrom(date === todayIst() ? this.assistant.today() : this.schedule.byDate(date));
      return ov.items.filter((i) => i.status !== 'cancelled').sort((a, b) => a.start_time.localeCompare(b.start_time));
    } catch (e) {
      if (!quiet) {
        this.say({ content: `I couldn’t load your schedule, so nothing was changed: ${toAppError(e).message}`, kind: 'notice', tone: 'error', source: 'local' });
      }
      return null;
    }
  }

  private attachFailureNote(key: string): void {
    if (!this.lastFailure) return;
    const f = this.lastFailure;
    this.lastFailure = null;
    this.patch(key, { note: `Your earlier change (“${f.summary}”) was not saved (${f.reason.replace(/\.$/, '')}), so this still shows the previous schedule.` });
  }

  private itemsFromData(intent: string, data: Record<string, any>): ScheduleItem[] {
    if (data['schedule']?.items) return (data['schedule'].items as ScheduleItem[]).filter((i) => i.status !== 'cancelled');
    if (intent === 'SCHEDULE_QUERY_TIME' && Array.isArray(data['items'])) return data['items'];
    if (intent === 'CURRENT_ACTIVITY' && Array.isArray(data['current'])) return [...data['current'], ...(data['next'] ? [data['next']] : [])];
    if (intent === 'NEXT_ACTIVITY' && Array.isArray(data['next'])) return data['next'];
    return [];
  }

  /** Badge source from the backend's `response_source` (falls back to the older ai_fallback flag). */
  private sourceOf(responseSource: unknown, aiFallback: unknown): UiMessage['source'] {
    switch (responseSource) {
      case 'ai': return 'ai';
      case 'database': return 'data';
      case 'rules': return 'rules';
      case 'offline_limited': return 'backend';
      default: return aiFallback ? 'backend' : 'ai';
    }
  }

  private fromReply(r: ChatReply): UiMessage {
    const m = this.fromServer(r.assistant_message);
    m.source = this.sourceOf(r.response_source, r.ai_fallback_used);
    const data = (r.data ?? {}) as Record<string, any>;
    this.decorate(m, r.intent, data, true);
    return m;
  }

  private fromServer(msg: ChatMessage): UiMessage {
    const m: UiMessage = {
      key: `srv-${msg.id}`,
      role: msg.role === 'user' ? 'user' : 'assistant',
      content: msg.content,
      createdAt: msg.created_at,
      intent: msg.intent,
      language: msg.language,
      source: msg.role === 'assistant' ? this.sourceOf(msg.metadata?.['response_source'], msg.metadata?.['ai_fallback']) : undefined,
    };
    if (msg.role === 'assistant' && msg.metadata?.data && typeof msg.metadata.data === 'object') {
      this.decorate(m, msg.intent ?? '', msg.metadata.data as Record<string, any>, false);
    }
    return m;
  }

  private decorate(m: UiMessage, intent: string, data: Record<string, any>, live: boolean): void {
    if (data['status'] === 'pending_confirmation' && data['action']) {
      const a = data['action'] as PendingAction;
      m.confirm = this.card(a.summary, [], a.id, (data['warnings'] as string[]) ?? [], a.payload.operation === 'cancel' ? 'Yes, cancel it' : 'Yes, save it');
      m.confirm.state = live ? 'pending' : 'closed';
    }
    if (data['confirmed']?.item) m.tone = 'success';
    const saved = data['memory_saved'];
    if (Array.isArray(saved) && saved.length) {
      m.memorySaved = saved.map((s: any) => String(s?.content ?? s?.title ?? '')).filter(Boolean);
    }
    const items = this.itemsFromData(intent, data);
    if (items.length && PLAN_INTENTS.has(intent)) {
      const date: string | undefined = data['requested_date'] ?? data['schedule']?.date ?? data['date'];
      const win = data['time_window'] as { name?: string; label?: string } | undefined;
      const period = win ? ` · ${win.name && win.name !== 'custom' ? win.name[0].toUpperCase() + win.name.slice(1) : win.label}` : '';
      const title =
        intent === 'NEXT_ACTIVITY' ? 'Up next'
          : intent === 'CURRENT_ACTIVITY' ? 'Now & next'
            : intent === 'WEEK_PLAN' ? 'Week'
              : intent === 'SCHEDULE_QUERY_TIME' && data['time'] ? `${date ? this.dayTitle(date) + ' · ' : ''}${to12h(data['time'])}`
                : (date ? this.dayTitle(date) : 'Today') + period;
      m.schedule = { title, date, items };
    }
  }

  private card(summary: string, details: string[], actionId?: number, warnings: string[] = [], confirmLabel = 'Yes, save it'): ConfirmCard {
    return { summary, details, warnings, state: 'pending', actionId, confirmLabel };
  }

  private say(partial: Partial<UiMessage> & { content: string }, record = true): UiMessage {
    const m: UiMessage = { key: this.key(), role: 'assistant', createdAt: new Date().toISOString(), kind: 'text', ...partial };
    this.messages.update((l) => [...l, m]);
    if (record) this.turnKeys.push(m.key);
    return m;
  }

  private patch(key: string, changes: Partial<UiMessage>): void {
    this.messages.update((l) => l.map((m) => (m.key === key ? { ...m, ...changes } : m)));
  }

  private setCard(key: string | null, changes: Partial<ConfirmCard>): void {
    if (!key) return;
    this.messages.update((l) => l.map((m) => (m.key === key && m.confirm ? { ...m, confirm: { ...m.confirm, ...changes } } : m)));
    const id = this.sessionId();
    const msg = this.messages().find((m) => m.key === key);
    if (id && msg?.local) this.store.upsert(id, [msg]);
  }

  /** Save this turn's local messages so the conversation survives a reload. */
  private persistTurn(userKey: string): void {
    const id = this.sessionId();
    if (!id) return;
    const keys = new Set(this.turnKeys);
    if (this.turnLocal) keys.add(userKey);
    const list = this.messages().filter((m) => keys.has(m.key) && !m.key.startsWith('srv-'));
    if (list.length) {
      this.messages.update((l) => l.map((m) => (keys.has(m.key) && !m.key.startsWith('srv-') ? { ...m, local: true } : m)));
      this.store.upsert(id, list);
    }
  }

  private dayWord(date: string): string {
    return date === todayIst() ? 'today' : date === addDays(todayIst(), 1) ? 'tomorrow' : prettyDate(date);
  }

  private dayTitle(date: string): string {
    return date === todayIst() ? 'Today' : date === addDays(todayIst(), 1) ? 'Tomorrow' : prettyDate(date);
  }

  private key(): string {
    return `loc-${Date.now().toString(36)}-${++this.seq}`;
  }
}
