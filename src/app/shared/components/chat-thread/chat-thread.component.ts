import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  input,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { ChatController, MAX_MESSAGE_LEN } from '../../../core/chat/chat-controller';
import { ChatActivity, UiMessage } from '../../../core/chat/chat.types';
import { INTENT_LABELS } from '../../../core/models/chat.models';
import { IconComponent } from '../icon/icon.component';
import { ErrorStateComponent, SkeletonComponent } from '../state/state.components';
import { RelativeTimePipe, Time12Pipe } from '../../pipes/format.pipes';

export { MAX_MESSAGE_LEN };

export interface ChatSuggestion {
  label: string;
  prompt: string;
  icon?: string;
}

/**
 * Conversation view. All conversation logic (context, confirmations,
 * schedule commands, AI fallbacks) lives in ChatController; this component
 * renders it and handles input, scrolling and duplicate-submit protection.
 */
@Component({
  selector: 'app-chat-thread',
  standalone: true,
  imports: [ReactiveFormsModule, IconComponent, SkeletonComponent, ErrorStateComponent, RelativeTimePipe, Time12Pipe],
  providers: [ChatController],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-thread.component.html',
  styleUrl: './chat-thread.component.css',
})
export class ChatThreadComponent {
  readonly ctrl = inject(ChatController);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly sessionId = input<number | null>(null);
  readonly suggestions = input<ChatSuggestion[]>([]);
  readonly placeholder = input('Message your assistant…');
  readonly emptyTitle = input('How can I help today?');
  readonly emptyText = input('Ask about your schedule, check in your activity, or just chat — English, Tamil or Tanglish.');
  readonly compact = input(false);

  readonly sessionCreated = output<number>();
  readonly activity = output<ChatActivity>();

  readonly input = new FormControl('', { nonNullable: true, validators: [Validators.maxLength(MAX_MESSAGE_LEN)] });
  readonly maxLen = MAX_MESSAGE_LEN;
  readonly intentLabels = INTENT_LABELS;

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly textarea = viewChild<ElementRef<HTMLTextAreaElement>>('box');

  /** Only the latest assistant message may show quick-reply chips. */
  readonly lastAssistantKey = computed(() => {
    const list = this.ctrl.messages();
    for (let i = list.length - 1; i >= 0; i--) if (list[i].role === 'assistant') return list[i].key;
    return null;
  });

  constructor() {
    this.ctrl.onSessionCreated = (id) => this.sessionCreated.emit(id);
    this.ctrl.onActivity = (a) => this.activity.emit(a);
    effect(() => {
      const id = this.sessionId();
      if (this.browser) untracked(() => this.ctrl.setSession(id));
    });
    effect(() => {
      this.ctrl.messages();
      this.ctrl.sending();
      untracked(() => this.scrollToBottom());
    });
  }

  onKeydown(ev: KeyboardEvent): void {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      this.submit();
    }
  }

  autosize(): void {
    const el = this.textarea()?.nativeElement;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 180) + 'px';
  }

  submit(): void {
    const text = this.input.value.trim();
    if (!text || this.ctrl.sending() || this.input.invalid) return;
    this.input.setValue('');
    queueMicrotask(() => this.autosize());
    void this.ctrl.send(text);
  }

  /** Public so parents can send a prompt (quick actions, ?prompt=). */
  send(text: string): void {
    void this.ctrl.send(text);
  }

  answer(m: UiMessage, yes: boolean): void {
    if (m.confirm?.state !== 'pending' || this.ctrl.sending()) return;
    void this.ctrl.send(yes ? 'Yes' : 'No');
  }

  isHighlighted(m: UiMessage, id: number): boolean {
    return !!m.schedule?.highlightIds?.includes(id);
  }

  private scrollToBottom(): void {
    if (!this.browser) return;
    setTimeout(() => {
      const el = this.scroller()?.nativeElement;
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    });
  }
}
