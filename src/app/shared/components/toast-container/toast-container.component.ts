import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../icon/icon.component';

const ICON: Record<string, string> = {
  success: 'check-circle',
  error: 'x-circle',
  warning: 'alert',
  info: 'info',
};

@Component({
  selector: 'app-toast-container',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toasts" role="status" aria-live="polite">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast toast-{{ t.kind }}">
          <app-icon [name]="icon[t.kind]" [size]="18" />
          <span class="text">{{ t.text }}</span>
          <button class="close" type="button" (click)="toast.dismiss(t.id)" aria-label="Dismiss">
            <app-icon name="x" [size]="14" />
          </button>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .toasts {
        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: 1000;
        display: flex;
        flex-direction: column;
        gap: 10px;
        max-width: min(420px, calc(100vw - 40px));
      }
      .toast {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 12px 14px;
        border-radius: 12px;
        background: var(--surface);
        border: 1px solid var(--border);
        box-shadow: var(--shadow-lg);
        font-size: 14px;
        color: var(--text);
        animation: toast-in 0.25s ease;
      }
      .text {
        flex: 1;
        line-height: 1.4;
      }
      .toast-success app-icon { color: var(--success); }
      .toast-error app-icon { color: var(--danger); }
      .toast-warning app-icon { color: var(--warning); }
      .toast-info app-icon { color: var(--primary); }
      .close {
        border: 0;
        background: none;
        color: var(--text-muted);
        cursor: pointer;
        padding: 2px;
      }
      @keyframes toast-in {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 1; transform: none; }
      }
    `,
  ],
})
export class ToastContainerComponent {
  readonly toast = inject(ToastService);
  readonly icon = ICON;
}
