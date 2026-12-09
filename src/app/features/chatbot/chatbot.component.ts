import { isPlatformBrowser } from '@angular/common';
import { AfterViewInit, ChangeDetectionStrategy, Component, OnInit, PLATFORM_ID, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { debounceTime, distinctUntilChanged, of, switchMap, catchError } from 'rxjs';
import { LocalTurnsStore } from '../../core/chat/local-turns.store';
import { ChatMessage, ChatSession } from '../../core/models/chat.models';
import { ChatService } from '../../core/services/chat.service';
import { ToastService } from '../../core/services/toast.service';
import { createLoader } from '../../core/utils/loader';
import { ChatSuggestion, ChatThreadComponent } from '../../shared/components/chat-thread/chat-thread.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { ModalComponent } from '../../shared/components/modal/modal.component';
import { ErrorStateComponent, SkeletonComponent } from '../../shared/components/state/state.components';
import { RelativeTimePipe } from '../../shared/pipes/format.pipes';

const SESSION_KEY = 'pai.chatSession';

/** The backend has no "mode" parameter: modes are prompts its intent detection understands. */
const SUGGESTIONS: ChatSuggestion[] = [
  { label: 'Motivate me', prompt: 'Motivate me! I need some energy to keep going today.', icon: 'zap' },
  { label: 'Help me focus', prompt: "I'm getting distracted. Help me concentrate and focus on my current task.", icon: 'focus' },
  { label: "What's my plan today?", prompt: "What's my plan for today?", icon: 'calendar' },
  { label: 'What should I do next?', prompt: 'What should I do next?', icon: 'arrow' },
  { label: 'Tamil-la pesu', prompt: 'Inniku enna plan? Tamil-la sollunga.', icon: 'languages' },
  { label: 'Tell me something funny', prompt: 'Tell me something funny to cheer me up, then remind me what is next on my schedule.', icon: 'coffee' },
];

@Component({
  selector: 'app-chatbot',
  standalone: true,
  imports: [ReactiveFormsModule, ChatThreadComponent, IconComponent, ModalComponent, SkeletonComponent, ErrorStateComponent, RelativeTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chatbot.component.html',
  styleUrl: './chatbot.component.css',
})
export class ChatbotComponent implements OnInit, AfterViewInit {
  private readonly chat = inject(ChatService);
  private readonly toast = inject(ToastService);
  private readonly localTurns = inject(LocalTurnsStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly thread = viewChild.required(ChatThreadComponent);

  readonly suggestions = SUGGESTIONS;
  readonly sessions = createLoader(() => this.chat.listSessions(50));
  readonly activeId = signal<number | null>(null);
  readonly showSessions = signal(false);
  readonly confirmDelete = signal<ChatSession | null>(null);
  readonly deleting = signal(false);

  readonly search = new FormControl('', { nonNullable: true });
  readonly searchResults = signal<ChatMessage[] | null>(null);
  readonly searching = signal(false);

  constructor() {
    this.search.valueChanges
      .pipe(
        debounceTime(350),
        distinctUntilChanged(),
        switchMap((q) => {
          if (q.trim().length < 2) {
            this.searching.set(false);
            return of(null);
          }
          this.searching.set(true);
          return this.chat.search(q.trim()).pipe(catchError((e) => (this.toast.error(e), of([] as ChatMessage[]))));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((r) => {
        this.searching.set(false);
        this.searchResults.set(r);
      });
  }

  ngOnInit(): void {
    this.sessions.load();
    if (this.browser && !this.route.snapshot.queryParamMap.get('prompt')) {
      const saved = Number(localStorage.getItem(SESSION_KEY));
      if (saved > 0) this.activeId.set(saved);
    }
  }

  ngAfterViewInit(): void {
    const prompt = this.route.snapshot.queryParamMap.get('prompt');
    if (prompt && this.browser) {
      setTimeout(() => this.thread().send(prompt));
      this.router.navigate([], { queryParams: {}, replaceUrl: true });
    }
  }

  select(s: ChatSession): void {
    this.activeId.set(s.id);
    this.remember(s.id);
    this.showSessions.set(false);
  }

  openFromSearch(m: ChatMessage): void {
    this.search.setValue('');
    this.searchResults.set(null);
    this.activeId.set(m.session_id);
    this.remember(m.session_id);
    this.showSessions.set(false);
  }

  newChat(): void {
    this.activeId.set(null);
    this.remember(null);
    this.showSessions.set(false);
  }

  onSessionCreated(id: number): void {
    this.activeId.set(id);
    this.remember(id);
  }

  onActivity(): void {
    this.sessions.load();
  }

  activeSession(): ChatSession | undefined {
    return this.sessions.data()?.data.find((s) => s.id === this.activeId());
  }

  askDelete(s?: ChatSession): void {
    const target = s ?? this.activeSession();
    if (target) this.confirmDelete.set(target);
  }

  doDelete(): void {
    const s = this.confirmDelete();
    if (!s) return;
    this.deleting.set(true);
    this.chat.deleteSession(s.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.confirmDelete.set(null);
        this.localTurns.clear(s.id);
        if (this.activeId() === s.id) this.newChat();
        this.sessions.load();
        this.toast.success('Conversation cleared.');
      },
      error: (e) => {
        this.deleting.set(false);
        this.toast.error(e);
      },
    });
  }

  private remember(id: number | null): void {
    if (!this.browser) return;
    id ? localStorage.setItem(SESSION_KEY, String(id)) : localStorage.removeItem(SESSION_KEY);
  }
}
