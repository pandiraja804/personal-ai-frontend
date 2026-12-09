import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { formatMinutes } from '../../../core/utils/time.utils';
import { ChartSeries, StackedBarDatum } from './chart.models';

/**
 * Stacked columns (one per day) of backend-provided minute values.
 * Legend always shown, per-column hover tooltip, and a table view toggle.
 */
@Component({
  selector: 'app-stacked-bar-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="legend-row">
      <div class="legend">
        @for (s of series(); track s.key) {
          <span class="legend-item"><span class="swatch" [style.background]="s.color"></span>{{ s.label }}</span>
        }
      </div>
      <button type="button" class="link-btn" (click)="showTable.set(!showTable())">
        {{ showTable() ? 'Chart view' : 'Table view' }}
      </button>
    </div>

    @if (!showTable()) {
      <div class="plot" [style.height.px]="height()">
        <div class="grid">
          @for (t of ticks(); track t) {
            <div class="gridline" [style.bottom.%]="(t / max()) * 100">
              <span class="tick">{{ fmt(t) }}</span>
            </div>
          }
        </div>
        <div class="cols">
          @for (d of data(); track d.label; let i = $index) {
            <div class="col" tabindex="0" (mouseenter)="hover.set(i)" (mouseleave)="hover.set(null)"
                 (focus)="hover.set(i)" (blur)="hover.set(null)" [class.dim]="hover() !== null && hover() !== i">
              <div class="stack">
                @for (s of series(); track s.key) {
                  @if ((d.values[s.key] || 0) > 0) {
                    <div class="seg" [style.height.%]="((d.values[s.key] || 0) / max()) * 100" [style.background]="s.color"></div>
                  }
                }
              </div>
              <div class="x">{{ d.label }}</div>
              @if (hover() === i) {
                <div class="tip" role="tooltip">
                  <div class="tip-title">{{ d.sublabel || d.label }}</div>
                  @for (s of series(); track s.key) {
                    <div class="tip-row">
                      <span class="swatch" [style.background]="s.color"></span>
                      <span class="tip-label">{{ s.label }}</span>
                      <span class="tip-val">{{ fmt(d.values[s.key] || 0) }}</span>
                    </div>
                  }
                </div>
              }
            </div>
          }
        </div>
      </div>
    } @else {
      <div class="table-wrap">
        <table class="table compact">
          <thead>
            <tr>
              <th>Day</th>
              @for (s of series(); track s.key) {
                <th class="num">{{ s.label }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (d of data(); track d.label) {
              <tr>
                <td>{{ d.sublabel || d.label }}</td>
                @for (s of series(); track s.key) {
                  <td class="num">{{ fmt(d.values[s.key] || 0) }}</td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: [
    `
      :host { display: block; }
      .legend-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
      .legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; color: var(--text-muted); }
      .legend-item { display: inline-flex; align-items: center; gap: 6px; }
      .swatch { width: 10px; height: 10px; border-radius: 3px; display: inline-block; flex-shrink: 0; }
      .plot { position: relative; padding-left: 40px; padding-bottom: 22px; }
      .grid { position: absolute; inset: 0 0 22px 40px; }
      .gridline { position: absolute; left: 0; right: 0; border-top: 1px solid var(--grid); }
      .tick { position: absolute; left: -40px; top: -8px; width: 34px; text-align: right; font-size: 11px; color: var(--text-faint); }
      .cols { position: relative; display: flex; align-items: stretch; gap: 6px; height: 100%; }
      .col { flex: 1; position: relative; display: flex; flex-direction: column; justify-content: flex-end; outline: none; transition: opacity 0.15s; }
      .col.dim { opacity: 0.45; }
      .stack { flex: 1; display: flex; flex-direction: column-reverse; justify-content: flex-start; gap: 2px; max-width: 36px; width: 100%; margin: 0 auto; }
      .seg { width: 100%; min-height: 2px; }
      .stack .seg:last-child { border-radius: 4px 4px 0 0; }
      .x { position: absolute; bottom: -20px; left: 0; right: 0; text-align: center; font-size: 11px; color: var(--text-muted); white-space: nowrap; }
      .tip {
        position: absolute; bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%);
        z-index: 5; min-width: 170px; padding: 10px 12px; border-radius: 10px;
        background: var(--surface); border: 1px solid var(--border); box-shadow: var(--shadow-lg); font-size: 12px; pointer-events: none;
      }
      .col:first-child .tip { left: 0; transform: none; }
      .col:last-child .tip { left: auto; right: 0; transform: none; }
      .tip-title { font-weight: 600; margin-bottom: 6px; color: var(--text); }
      .tip-row { display: flex; align-items: center; gap: 6px; color: var(--text-muted); line-height: 1.7; }
      .tip-label { flex: 1; }
      .tip-val { color: var(--text); font-variant-numeric: tabular-nums; }
      .table-wrap { overflow-x: auto; }
    `,
  ],
})
export class StackedBarChartComponent {
  readonly data = input.required<StackedBarDatum[]>();
  readonly series = input.required<ChartSeries[]>();
  readonly height = input(200);
  readonly formatter = input<(v: number) => string>(formatMinutes);

  readonly hover = signal<number | null>(null);
  readonly showTable = signal(false);

  readonly max = computed(() => {
    let m = 0;
    for (const d of this.data()) {
      const total = this.series().reduce((a, s) => a + (d.values[s.key] || 0), 0);
      m = Math.max(m, total);
    }
    return niceMax(m);
  });

  readonly ticks = computed(() => {
    const m = this.max();
    return [0, m / 4, m / 2, (3 * m) / 4, m];
  });

  fmt(v: number): string {
    return this.formatter()(v);
  }
}

function niceMax(v: number): number {
  if (v <= 0) return 60;
  const step = v <= 120 ? 30 : v <= 480 ? 60 : 120;
  return Math.ceil(v / step) * step;
}
