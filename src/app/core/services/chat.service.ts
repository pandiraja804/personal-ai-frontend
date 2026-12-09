import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { PageMeta, WithMeta } from '../models/api.models';
import { ChatMessage, ChatReply, ChatSession } from '../models/chat.models';
import { ApiService } from './api.service';

/** Module 1 – chat_routes.py */
@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly api = inject(ApiService);

  /** POST /chat/messages — session_id optional (backend creates a session). */
  send(message: string, sessionId?: number | null): Observable<ChatReply> {
    const body: { message: string; session_id?: number } = { message };
    if (sessionId) body.session_id = sessionId;
    return this.api.post<ChatReply>('/chat/messages', body);
  }

  createSession(title?: string): Observable<ChatSession> {
    return this.api.post<ChatSession>('/chat/sessions', title ? { title } : {});
  }

  listSessions(limit = 50, offset = 0): Observable<WithMeta<ChatSession[], PageMeta>> {
    return this.api.getWithMeta<ChatSession[], PageMeta>('/chat/sessions', { limit, offset });
  }

  messages(sessionId: number, limit = 500): Observable<WithMeta<ChatMessage[], PageMeta>> {
    return this.api.getWithMeta<ChatMessage[], PageMeta>(`/chat/sessions/${sessionId}/messages`, { limit });
  }

  deleteSession(sessionId: number): Observable<{ deleted: number }> {
    return this.api.delete<{ deleted: number }>(`/chat/sessions/${sessionId}`);
  }

  search(q: string): Observable<ChatMessage[]> {
    return this.api.get<ChatMessage[]>('/chat/history/search', { q });
  }
}
