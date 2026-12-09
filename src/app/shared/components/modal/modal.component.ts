import { ChangeDetectionStrategy, Component, HostListener, input, output } from '@angular/core';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-modal',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="backdrop" (click)="close.emit()"></div>
    <div class="dialog" role="dialog" aria-modal="true" [attr.aria-label]="title()" [style.max-width.px]="width()">
      <header>
        <h3>{{ title() }}</h3>
        <button type="button" class="icon-btn" (click)="close.emit()" aria-label="Close">
          <app-icon name="x" [size]="18" />
        </button>
      </header>
      <div class="body"><ng-content /></div>
      <footer><ng-content select="[modal-footer]" /></footer>
    </div>
  `,
  styles: [
    `
      :host {
        position: fixed;
        inset: 0;
        z-index: 900;
        display: grid;
        place-items: center;
        padding: 16px;
      }
      .backdrop {
        position: absolute;
        inset: 0;
        background: rgba(15, 23, 42, 0.5);
        backdrop-filter: blur(3px);
        animation: fade 0.2s ease;
      }
      .dialog {
        position: relative;
        width: 100%;
        max-height: calc(100vh - 32px);
        display: flex;
        flex-direction: column;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 18px;
        box-shadow: var(--shadow-lg);
        animation: pop 0.22s ease;
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 18px 20px 8px;
      }
      h3 { margin: 0; font-size: 17px; }
      .body { padding: 8px 20px 4px; overflow: auto; }
      footer { display: flex; justify-content: flex-end; gap: 8px; padding: 14px 20px 18px; }
      footer:empty { display: none; }
      @keyframes fade { from { opacity: 0; } }
      @keyframes pop { from { opacity: 0; transform: translateY(8px) scale(0.98); } }
    `,
  ],
})
export class ModalComponent {
  readonly title = input.required<string>();
  readonly width = input(520);
  readonly close = output<void>();

  @HostListener('document:keydown.escape')
  onEsc(): void {
    this.close.emit();
  }
}
