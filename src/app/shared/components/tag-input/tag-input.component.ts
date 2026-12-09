import { ChangeDetectionStrategy, Component, forwardRef, input, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { IconComponent } from '../icon/icon.component';

/** Chip-style editor for string[] values (Reactive Forms compatible). */
@Component({
  selector: 'app-tag-input',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => TagInputComponent), multi: true }],
  template: `
    <div class="tag-input" [class.disabled]="disabled()" (click)="box.focus()">
      @for (t of tags(); track t) {
        <span class="tag">{{ t }}
          <button type="button" (click)="remove(t); $event.stopPropagation()" [attr.aria-label]="'Remove ' + t" [disabled]="disabled()">
            <app-icon name="x" [size]="11" />
          </button>
        </span>
      }
      <input #box [placeholder]="tags().length ? '' : placeholder()" (keydown)="onKey($event, box)" (blur)="commit(box); touched()"
             [disabled]="disabled()" [attr.aria-label]="placeholder()" [attr.maxlength]="maxLength()" />
    </div>
  `,
  styles: [
    `
      .tag-input {
        display: flex; flex-wrap: wrap; gap: 6px; align-items: center; min-height: 40px; padding: 6px 8px;
        border: 1px solid var(--border); border-radius: 10px; background: var(--surface); cursor: text;
        transition: border-color 0.15s, box-shadow 0.15s;
      }
      .tag-input:focus-within { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.18); }
      .tag-input.disabled { opacity: 0.6; }
      .tag { background: var(--primary-soft); color: var(--primary-text); font-weight: 550; }
      input { flex: 1; min-width: 120px; border: 0; outline: none; background: transparent; color: var(--text); font: inherit; font-size: 13.5px; padding: 3px 2px; }
    `,
  ],
})
export class TagInputComponent implements ControlValueAccessor {
  readonly placeholder = input('Type and press Enter');
  readonly maxTags = input(50);
  readonly maxLength = input(100);

  readonly tags = signal<string[]>([]);
  readonly disabled = signal(false);
  private onChange: (v: string[]) => void = () => undefined;
  touched: () => void = () => undefined;

  writeValue(v: string[] | null): void {
    this.tags.set(Array.isArray(v) ? [...v] : []);
  }
  registerOnChange(fn: (v: string[]) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.touched = fn;
  }
  setDisabledState(d: boolean): void {
    this.disabled.set(d);
  }

  onKey(ev: KeyboardEvent, box: HTMLInputElement): void {
    if (ev.key === 'Enter' || ev.key === ',') {
      ev.preventDefault();
      this.commit(box);
    } else if (ev.key === 'Backspace' && !box.value && this.tags().length) {
      this.remove(this.tags()[this.tags().length - 1]);
    }
  }

  commit(box: HTMLInputElement): void {
    const parts = box.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    box.value = '';
    if (!parts.length) return;
    const next = [...this.tags()];
    for (const p of parts) {
      if (!next.some((t) => t.toLowerCase() === p.toLowerCase()) && next.length < this.maxTags()) next.push(p);
    }
    this.tags.set(next);
    this.onChange(next);
  }

  remove(t: string): void {
    const next = this.tags().filter((x) => x !== t);
    this.tags.set(next);
    this.onChange(next);
  }
}
