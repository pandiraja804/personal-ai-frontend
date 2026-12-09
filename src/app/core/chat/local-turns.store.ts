import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { UiMessage } from './chat.types';

const PREFIX = 'pai.localTurns.';
const MAX_PER_SESSION = 200;

/**
 * Conversation turns handled in the browser (schedule commands, confirmations,
 * AI-unavailable notices) cannot be written to the backend's chat history: the
 * only write endpoint, POST /chat/messages, would re-run them through the
 * backend chatbot. They are kept here, per chat session, and merged with the
 * server history when a conversation is reopened.
 */
@Injectable({ providedIn: 'root' })
export class LocalTurnsStore {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  load(sessionId: number): UiMessage[] {
    if (!this.browser) return [];
    try {
      const raw = localStorage.getItem(PREFIX + sessionId);
      const list = raw ? (JSON.parse(raw) as UiMessage[]) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  /** Insert or replace messages (by key). */
  upsert(sessionId: number, messages: UiMessage[]): void {
    if (!this.browser || !messages.length) return;
    const list = this.load(sessionId);
    for (const m of messages) {
      const clean: UiMessage = { ...m, status: undefined, local: true };
      if (clean.confirm?.state === 'working') clean.confirm = { ...clean.confirm, state: 'pending' };
      const i = list.findIndex((x) => x.key === m.key);
      i >= 0 ? (list[i] = clean) : list.push(clean);
    }
    try {
      localStorage.setItem(PREFIX + sessionId, JSON.stringify(list.slice(-MAX_PER_SESSION)));
    } catch {
      /* storage full or disabled: the conversation still works for this visit */
    }
  }

  clear(sessionId: number): void {
    if (this.browser) localStorage.removeItem(PREFIX + sessionId);
  }
}
