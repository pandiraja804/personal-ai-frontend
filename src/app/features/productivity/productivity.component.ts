import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { catchError, of, throwError } from 'rxjs';
import { toAppError } from '../../core/models/api.models';
import { CategoryMinutes, PeriodAnalysis, PlanStatus } from '../../core/models/productivity.models';
import { ProductivityService } from '../../core/services/productivity.service';
import { ToastService } from '../../core/services/toast.service';
import { createLoader } from '../../core/utils/loader';
import { addDays, prettyDate, todayIst } from '../../core/utils/time.utils';
import { CATEGORY_SERIES, DonutSegment, StackedBarDatum } from '../../shared/components/charts/chart.models';
import { DonutChartComponent } from '../../shared/components/charts/donut-chart.component';
import { ProgressRingComponent } from '../../shared/components/charts/progress-ring.component';
import { StackedBarChartComponent } from '../../shared/components/charts/stacked-bar-chart.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonComponent } from '../../shared/components/state/state.components';
import { DurationPipe, HumanizePipe, PrettyDatePipe, Time12Pipe, TimestampPipe } from '../../shared/pipes/format.pipes';

type Period = 'daily' | 'weekly' | 'monthly';

const STATUS_BADGE: Record<PlanStatus, { cls: string; label: string }> = {
  completed: { cls: 'badge-success', label: 'Completed' },
  incomplete: { cls: 'badge-danger', label: 'Incomplete' },
  no_data: { cls: '', label: 'No check-in' },
  upcoming: { cls: 'badge-info', label: 'Upcoming' },
};

const TREND_LABELS: Record<string, string> = {
  focus_ratio_percent: 'Focus score',
  adherence_percent: 'Adherence',
  productive_minutes: 'Productive time',
  learning_minutes: 'Learning time',
  distraction_minutes: 'Distraction',
};

/**
 * Module 5. Every number shown here comes from the backend's productivity
 * endpoints; the page only formats them (minutes → hours) and draws them.
 */
@Component({
  selector: 'app-productivity',
  standalone: true,
  imports: [
    FormsModule,
    IconComponent,
    ProgressRingComponent,
    DonutChartComponent,
    StackedBarChartComponent,
    SkeletonComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    DurationPipe,
    PrettyDatePipe,
    Time12Pipe,
    TimestampPipe,
    HumanizePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './productivity.component.html',
  styleUrl: './productivity.component.css',
})
export class ProductivityComponent implements OnInit {
  private readonly productivity = inject(ProductivityService);
  private readonly toast = inject(ToastService);

  readonly today = todayIst();
  readonly date = signal(this.today);
  readonly period = signal<Period>('daily');
  readonly trendDays = signal(14);

  readonly live = createLoader(() => this.productivity.live(this.date()));
  /** Stored daily report; a 404 just means it hasn't been generated yet → null. */
  readonly report = createLoader(() =>
    this.productivity.daily(this.date()).pipe(
      catchError((e) => (toAppError(e).isNotFound ? of(null) : throwError(() => e))),
    ),
  );
  readonly periodData = createLoader(() =>
    this.period() === 'monthly' ? this.productivity.monthly(this.date(), false) : this.productivity.weekly(this.date(), false),
  );
  readonly trends = createLoader(() => this.productivity.trends(this.trendDays()));
  readonly wastage = createLoader(() => this.productivity.timeWastage(addDays(this.date(), -6), this.date()));

  readonly generating = signal(false);
  readonly periodAi = signal<PeriodAnalysis['ai_generated'] | null>(null);
  readonly periodAiLoading = signal(false);

  readonly statusBadge = STATUS_BADGE;
  readonly series3 = CATEGORY_SERIES.slice(0, 3);
  readonly allSeries = CATEGORY_SERIES;

  readonly breakdown = computed<DonutSegment[]>(() => {
    const m = this.period() === 'daily' ? this.live.data()?.minutes : this.periodData.data()?.measured.minutes;
    return m ? toSegments(m) : [];
  });
  readonly hasBreakdown = computed(() => this.breakdown().some((s) => s.value > 0));

  readonly trendChart = computed<StackedBarDatum[]>(() => {
    const t = this.trends.data();
    if (!t) return [];
    const byDate = new Map(t.series.map((p) => [p.date, p]));
    const days = this.trendDays();
    return Array.from({ length: days }, (_, i) => {
      const d = addDays(t.end_date, i - days + 1);
      const p = byDate.get(d);
      return {
        label: days > 14 ? prettyDate(d, { day: 'numeric' }) : prettyDate(d, { weekday: 'narrow' }),
        sublabel: prettyDate(d) + (p ? ` · focus ${p.focus_ratio_percent ?? '—'}%` : ' · no check-ins'),
        values: {
          productive_work: p?.productive_minutes ?? 0,
          learning: p?.learning_minutes ?? 0,
          distraction: p?.distraction_minutes ?? 0,
        },
      };
    });
  });

  readonly trendDirections = computed(() => {
    const t = this.trends.data()?.trend ?? {};
    return Object.entries(t).map(([key, v]) => ({ key, label: TREND_LABELS[key] ?? key, ...v }));
  });

  readonly periodChart = computed<StackedBarDatum[]>(() => {
    const p = this.periodData.data()?.measured;
    if (!p) return [];
    const byDate = new Map(p.daily.map((d) => [d.date, d]));
    const out: StackedBarDatum[] = [];
    for (let d = p.start_date; d <= p.end_date; d = addDays(d, 1)) {
      const row = byDate.get(d);
      out.push({
        label: p.period_type === 'weekly' ? prettyDate(d, { weekday: 'short' }) : prettyDate(d, { day: 'numeric' }),
        sublabel: prettyDate(d) + (row ? '' : ' · no check-ins'),
        values: row ? { ...row.minutes } : {},
      });
    }
    return out;
  });

  readonly hourBars = computed(() => {
    const src = this.period() === 'daily' ? this.wastage.data()?.by_hour : this.periodData.data()?.measured.distraction_by_hour;
    const entries = Object.entries(src ?? {});
    const max = Math.max(1, ...entries.map(([, v]) => v));
    return entries.map(([hour, count]) => ({ hour, count, pct: (count / max) * 100 }));
  });

  ngOnInit(): void {
    this.loadAll();
  }

  loadAll(): void {
    this.trends.load();
    this.loadPeriod();
  }

  loadPeriod(): void {
    this.periodAi.set(null);
    if (this.period() === 'daily') {
      this.live.load();
      this.report.load();
      this.wastage.load();
    } else {
      this.periodData.load();
    }
  }

  setPeriod(p: Period): void {
    this.period.set(p);
    this.loadPeriod();
  }

  setTrendDays(d: number): void {
    this.trendDays.set(d);
    this.trends.load();
  }

  pickDate(v: string): void {
    if (!v || v > this.today) return;
    this.date.set(v);
    this.loadPeriod();
  }

  shift(n: number): void {
    const step = this.period() === 'weekly' ? 7 : this.period() === 'monthly' ? 30 : 1;
    const next = addDays(this.date(), n * step);
    this.date.set(next > this.today ? this.today : next);
    this.loadPeriod();
  }

  generate(includeAi = true): void {
    this.generating.set(true);
    this.productivity.generateDaily(this.date(), includeAi).subscribe({
      next: (r) => {
        this.generating.set(false);
        this.report.set(r);
        this.toast.success('Daily report generated.');
      },
      error: (e) => {
        this.generating.set(false);
        const err = toAppError(e);
        this.toast.error(err);
        if (includeAi && err.isAiProblem) this.toast.info('Tip: you can still generate the measured report without AI feedback.');
      },
    });
  }

  loadPeriodAi(): void {
    this.periodAiLoading.set(true);
    const req = this.period() === 'monthly' ? this.productivity.monthly(this.date(), true) : this.productivity.weekly(this.date(), true);
    req.subscribe({
      next: (r) => {
        this.periodAiLoading.set(false);
        this.periodAi.set(r.ai_generated);
        this.periodData.set(r);
      },
      error: (e) => {
        this.periodAiLoading.set(false);
        this.toast.error(e);
      },
    });
  }

}

function toSegments(m: CategoryMinutes): DonutSegment[] {
  return CATEGORY_SERIES.map((s) => ({
    key: s.key,
    label: s.label,
    color: s.color,
    value: (m as unknown as Record<string, number>)[s.key] ?? 0,
  }));
}
