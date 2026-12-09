import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { IconComponent } from '../icon/icon.component';

/** Shimmering placeholder rows while data loads. */
@Component({
  selector: 'app-skeleton',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (r of rowsArr(); track $index) {
      <div class="skeleton" [style.height.px]="height()" [style.width]="$last && rows() > 1 ? '60%' : '100%'"></div>
    }
  `,
  styles: [':host{display:flex;flex-direction:column;gap:10px}'],
})
export class SkeletonComponent {
  readonly rows = input(3);
  readonly height = input(16);
  rowsArr(): number[] {
    return Array.from({ length: this.rows() });
  }
}

@Component({
  selector: 'app-empty-state',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty">
      <div class="empty-icon"><app-icon [name]="icon()" [size]="22" /></div>
      <div class="empty-title">{{ title() }}</div>
      @if (text()) {
        <div class="empty-text">{{ text() }}</div>
      }
      <ng-content />
    </div>
  `,
})
export class EmptyStateComponent {
  readonly icon = input('sparkle');
  readonly title = input.required<string>();
  readonly text = input<string>('');
}

@Component({
  selector: 'app-error-state',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="error-box" role="alert">
      <app-icon name="alert" [size]="18" />
      <div class="msg">{{ message() }}</div>
      @if (retryable()) {
        <button type="button" class="btn btn-sm btn-ghost" (click)="retry.emit()">
          <app-icon name="refresh" [size]="14" /> Retry
        </button>
      }
    </div>
  `,
  styles: [
    `
      .error-box {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px 14px;
        border-radius: 12px;
        background: var(--danger-soft);
        color: var(--danger-text);
        font-size: 14px;
      }
      .msg { flex: 1; line-height: 1.45; }
    `,
  ],
})
export class ErrorStateComponent {
  readonly message = input.required<string>();
  readonly retryable = input(true);
  readonly retry = output<void>();
}

@Component({
  selector: 'app-spinner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="spinner" [style.width.px]="size()" [style.height.px]="size()" aria-label="Loading"></span>`,
})
export class SpinnerComponent {
  readonly size = input(16);
}
