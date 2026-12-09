import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, PLATFORM_ID, computed, effect, inject, signal, untracked } from '@angular/core';
import { ScheduleSyncService } from '../../core/services/schedule-sync.service';
import { RouterLink } from '@angular/router';
import { AssistantService } from '../../core/services/assistant.service';
import { MemoryService } from '../../core/services/memory.service';
import { ProductivityService } from '../../core/services/productivity.service';
import { createLoader } from '../../core/utils/loader';
import { addDays, greetingIst, prettyDate, todayIst } from '../../core/utils/time.utils';
import { CATEGORY_SERIES, StackedBarDatum } from '../../shared/components/charts/chart.models';
import { ProgressRingComponent } from '../../shared/components/charts/progress-ring.component';
import { StackedBarChartComponent } from '../../shared/components/charts/stacked-bar-chart.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonComponent } from '../../shared/components/state/state.components';
import { DurationPipe, PrettyDatePipe, Time12Pipe } from '../../shared/pipes/format.pipes';

/** Short, static encouragement shown in the welcome banner (UI copy, not data). */
const MOTIVATION = [
  'Small steps every hour add up to a big day.',
  'Focus on the next task, not the whole list.',
  'Progress beats perfection — start with 25 focused minutes.',
  'You planned it; now let’s make it happen.',
  'Consistency is your superpower today.',
];

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    RouterLink,
    IconComponent,
    ProgressRingComponent,
    StackedBarChartComponent,
    SkeletonComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    Time12Pipe,
    DurationPipe,
    PrettyDatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent implements OnInit {
  private readonly assistant = inject(AssistantService);
  private readonly productivity = inject(ProductivityService);
  private readonly memory = inject(MemoryService);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly destroyRef = inject(DestroyRef);
  private readonly sync = inject(ScheduleSyncService);

  readonly plan = createLoader(() => this.assistant.today());
  readonly current = createLoader(() => this.assistant.current());
  readonly live = createLoader(() => this.productivity.live());
  readonly trends = createLoader(() => this.productivity.trends(7));

  readonly now = signal(new Date());
  readonly today = todayIst();
  readonly greeting = computed(() => greetingIst(this.now()));
  readonly motivation = MOTIVATION[new Date().getDate() % MOTIVATION.length];
  readonly name = computed(() => {
    const p = this.memory.profile();
    const full = p?.profile.full_name || p?.user.name;
    if (!full || full === 'Default User') return '';
    return full.split(' ')[0];
  });

  readonly activeItems = computed(() => (this.plan.data()?.items ?? []).filter((i) => i.status !== 'cancelled'));
  readonly currentItem = computed(() => this.current.data()?.current[0] ?? null);
  readonly nextItem = computed(() => this.current.data()?.next ?? null);

  readonly series = CATEGORY_SERIES.slice(0, 3);
  readonly weekData = computed<StackedBarDatum[]>(() => {
    const t = this.trends.data();
    if (!t) return [];
    const byDate = new Map(t.series.map((p) => [p.date, p]));
    const end = t.end_date || this.today;
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(end, i - 6);
      const p = byDate.get(d);
      return {
        label: prettyDate(d, { weekday: 'short' }),
        sublabel: prettyDate(d) + (p ? '' : ' · no check-ins'),
        values: {
          productive_work: p?.productive_minutes ?? 0,
          learning: p?.learning_minutes ?? 0,
          distraction: p?.distraction_minutes ?? 0,
        },
      };
    });
  });

  readonly focusShare = computed(() => {
    const m = this.live.data()?.minutes;
    if (!m) return null;
    const total = m.productive_work + m.learning + m.distraction;
    if (!total) return null;
    return {
      productive: ((m.productive_work + m.learning) / total) * 100,
      distraction: (m.distraction / total) * 100,
    };
  });

  readonly quickActions = [
    { label: 'Chat with AI', icon: 'chat', link: '/chat', query: {}, tone: 'indigo' },
    { label: 'Upload schedule', icon: 'upload', link: '/schedule', query: {}, tone: 'blue' },
    { label: 'Track my activity', icon: 'activity', link: '/activity', query: {}, tone: 'green' },
    { label: 'Analyze productivity', icon: 'chart', link: '/productivity', query: {}, tone: 'amber' },
    { label: 'Motivate me', icon: 'zap', link: '/chat', query: { prompt: 'Motivate me! I need some energy to finish today strong.' }, tone: 'pink' },
  ];

  /** Reload when a schedule change is saved anywhere (chat, assistant, My Schedule). */
  private readonly syncStart = this.sync.version();
  private readonly syncEffect = effect(() => {
    if (this.sync.version() !== this.syncStart) untracked(() => this.refresh());
  });

  ngOnInit(): void {
    this.refresh();
    if (this.browser) {
      const id = setInterval(() => this.now.set(new Date()), 60_000);
      this.destroyRef.onDestroy(() => clearInterval(id));
    }
  }

  refresh(): void {
    this.plan.load();
    this.current.load();
    this.live.load();
    this.trends.load();
  }
}
