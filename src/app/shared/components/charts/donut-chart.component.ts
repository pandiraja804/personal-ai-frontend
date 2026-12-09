import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { formatMinutes } from '../../../core/utils/time.utils';
import { DonutSegment } from './chart.models';

/** Share-of-total breakdown with a labelled legend (values always visible). */
@Component({
  selector: 'app-donut-chart',
  imports: [DecimalPipe],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <div class="donut" [style.width.px]="size()" [style.height.px]="size()">
        <svg [attr.viewBox]="'0 0 ' + size() + ' ' + size()" role="img" [attr.aria-label]="ariaLabel()">
          <circle class="track" [attr.cx]="c()" [attr.cy]="c()" [attr.r]="r()" [attr.stroke-width]="thick()" />
          @for (a of arcs(); track a.key) {
            <circle class="arc" [attr.cx]="c()" [attr.cy]="c()" [attr.r]="r()" [attr.stroke-width]="hover() === a.key ? thick() + 4 : thick()"
                    [attr.stroke]="a.color" [attr.stroke-dasharray]="a.dash" [attr.stroke-dashoffset]="a.offset"
                    [attr.transform]="'rotate(-90 ' + c() + ' ' + c() + ')'"
                    (mouseenter)="hover.set(a.key)" (mouseleave)="hover.set(null)" />
          }
        </svg>
        <div class="center">
          @if (hovered(); as h) {
            <div class="val">{{ fmt(h.value) }}</div>
            <div class="cap">{{ h.label }}</div>
          } @else {
            <div class="val">{{ fmt(total()) }}</div>
            <div class="cap">{{ centerLabel() }}</div>
          }
        </div>
      </div>
      <ul class="legend">
        @for (s of segments(); track s.key) {
          <li (mouseenter)="hover.set(s.key)" (mouseleave)="hover.set(null)" [class.active]="hover() === s.key">
            <span class="swatch" [style.background]="s.color"></span>
            <span class="name">{{ s.label }}</span>
            <span class="v">{{ fmt(s.value) }}</span>
            <span class="pct">{{ total() ? ((s.value / total()) * 100 | number: '1.0-0') + '%' : '—' }}</span>
          </li>
        }
      </ul>
    </div>
  `,
  styles: [
    `
      .wrap { display: flex; align-items: center; gap: 24px; flex-wrap: wrap; }
      .donut { position: relative; flex-shrink: 0; }
      svg { width: 100%; height: 100%; }
      circle { fill: none; }
      .track { stroke: var(--surface-muted); }
      .arc { transition: stroke-width 0.15s; cursor: default; }
      .center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; pointer-events: none; }
      .val { font-size: 20px; font-weight: 700; color: var(--text); }
      .cap { font-size: 12px; color: var(--text-muted); }
      .legend { list-style: none; margin: 0; padding: 0; flex: 1; min-width: 200px; display: flex; flex-direction: column; gap: 4px; }
      li { display: flex; align-items: center; gap: 8px; font-size: 13px; padding: 5px 8px; border-radius: 8px; }
      li.active { background: var(--surface-muted); }
      .swatch { width: 10px; height: 10px; border-radius: 3px; flex-shrink: 0; }
      .name { flex: 1; color: var(--text-muted); }
      .v { color: var(--text); font-variant-numeric: tabular-nums; }
      .pct { width: 40px; text-align: right; color: var(--text-faint); font-variant-numeric: tabular-nums; }
    `,
  ],
})
export class DonutChartComponent {
  readonly segments = input.required<DonutSegment[]>();
  readonly size = input(160);
  readonly centerLabel = input('tracked');
  readonly formatter = input<(v: number) => string>(formatMinutes);

  readonly hover = signal<string | null>(null);
  readonly thick = computed(() => Math.round(this.size() * 0.12));
  readonly c = computed(() => this.size() / 2);
  readonly r = computed(() => this.size() / 2 - this.thick() / 2 - 3);
  readonly total = computed(() => this.segments().reduce((a, s) => a + s.value, 0));
  readonly hovered = computed(() => this.segments().find((s) => s.key === this.hover()) ?? null);
  readonly ariaLabel = computed(() =>
    this.segments()
      .map((s) => `${s.label} ${this.fmt(s.value)}`)
      .join(', '),
  );

  readonly arcs = computed(() => {
    const total = this.total();
    const circ = 2 * Math.PI * this.r();
    const gap = 2;
    let acc = 0;
    return this.segments()
      .filter((s) => s.value > 0)
      .map((s) => {
        const len = total ? (s.value / total) * circ : 0;
        const visible = Math.max(0, len - gap);
        const arc = { key: s.key, color: s.color, dash: `${visible} ${circ - visible}`, offset: -acc };
        acc += len;
        return arc;
      });
  });

  fmt(v: number): string {
    return this.formatter()(v);
  }
}
