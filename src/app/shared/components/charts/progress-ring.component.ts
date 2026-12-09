import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Single headline percentage (value comes from the backend; null = no data). */
@Component({
  selector: 'app-progress-ring',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ring" [style.width.px]="size()" [style.height.px]="size()" role="img"
         [attr.aria-label]="label() + ': ' + (value() === null ? 'no data' : value() + '%')">
      <svg [attr.viewBox]="'0 0 ' + size() + ' ' + size()">
        <circle class="track" [attr.cx]="c()" [attr.cy]="c()" [attr.r]="r()" [attr.stroke-width]="thickness()" />
        @if (value() !== null) {
          <circle class="bar" [attr.cx]="c()" [attr.cy]="c()" [attr.r]="r()" [attr.stroke-width]="thickness()"
                  [attr.stroke]="color()" [attr.stroke-dasharray]="circ()" [attr.stroke-dashoffset]="offset()"
                  [attr.transform]="'rotate(-90 ' + c() + ' ' + c() + ')'" />
        }
      </svg>
      <div class="center">
        <div class="val">{{ value() === null ? '—' : (value() | number: '1.0-0') + '%' }}</div>
        @if (caption()) {
          <div class="cap">{{ caption() }}</div>
        }
      </div>
    </div>
  `,
  imports: [DecimalPipe],
  styles: [
    `
      .ring { position: relative; }
      svg { width: 100%; height: 100%; }
      circle { fill: none; }
      .track { stroke: var(--surface-muted); }
      .bar { stroke-linecap: round; transition: stroke-dashoffset 0.8s ease; }
      .center {
        position: absolute; inset: 0; display: flex; flex-direction: column;
        align-items: center; justify-content: center; text-align: center;
      }
      .val { font-size: 26px; font-weight: 700; letter-spacing: -0.02em; color: var(--text); }
      .cap { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
    `,
  ],
})
export class ProgressRingComponent {
  readonly value = input<number | null>(null);
  readonly size = input(132);
  readonly thickness = input(12);
  readonly color = input('var(--primary)');
  readonly label = input('Progress');
  readonly caption = input('');

  readonly c = computed(() => this.size() / 2);
  readonly r = computed(() => this.size() / 2 - this.thickness() / 2 - 1);
  readonly circ = computed(() => 2 * Math.PI * this.r());
  readonly offset = computed(() => {
    const v = Math.max(0, Math.min(100, this.value() ?? 0));
    return this.circ() * (1 - v / 100);
  });
}
