/**
 * Category → chart color. Color follows the entity (same everywhere), assigned
 * in a fixed slot order that was validated for colorblind separation in both
 * themes. Values live in styles.css as --cat-* tokens (light + dark steps).
 */
export const CATEGORY_SERIES: { key: string; label: string; color: string }[] = [
  { key: 'productive_work', label: 'Productive work', color: 'var(--cat-productive)' },
  { key: 'learning', label: 'Learning', color: 'var(--cat-learning)' },
  { key: 'distraction', label: 'Distraction', color: 'var(--cat-distraction)' },
  { key: 'break', label: 'Break', color: 'var(--cat-break)' },
  { key: 'personal_activity', label: 'Personal', color: 'var(--cat-personal)' },
  { key: 'unclassified', label: 'Unclassified', color: 'var(--cat-other)' },
];

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface StackedBarDatum {
  label: string;
  sublabel?: string;
  values: Record<string, number>;
}

export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}
