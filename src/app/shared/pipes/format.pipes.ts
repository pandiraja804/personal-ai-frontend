import { Pipe, PipeTransform } from '@angular/core';
import { formatMinutes, formatTimestamp, prettyDate, relativeTime, to12h } from '../../core/utils/time.utils';

/** "13:30" → "1:30 PM" */
@Pipe({ name: 'time12', standalone: true })
export class Time12Pipe implements PipeTransform {
  transform(v: string | null | undefined): string {
    return to12h(v);
  }
}

/** minutes → "2h 15m" */
@Pipe({ name: 'duration', standalone: true })
export class DurationPipe implements PipeTransform {
  transform(v: number | null | undefined): string {
    return formatMinutes(v);
  }
}

/** UTC "…Z" timestamp → IST "3 Dec, 12:08 pm" */
@Pipe({ name: 'timestamp', standalone: true })
export class TimestampPipe implements PipeTransform {
  transform(v: string | null | undefined): string {
    return formatTimestamp(v);
  }
}

@Pipe({ name: 'relative', standalone: true })
export class RelativeTimePipe implements PipeTransform {
  transform(v: string | null | undefined): string {
    return relativeTime(v);
  }
}

/** "2026-12-03" → "Thu, 3 Dec" */
@Pipe({ name: 'prettyDate', standalone: true })
export class PrettyDatePipe implements PipeTransform {
  transform(v: string | null | undefined, style: 'short' | 'long' = 'short'): string {
    if (!v) return '';
    return style === 'long'
      ? prettyDate(v, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : prettyDate(v);
  }
}

/** "productive_work" → "Productive work" */
@Pipe({ name: 'humanize', standalone: true })
export class HumanizePipe implements PipeTransform {
  transform(v: string | null | undefined): string {
    if (!v) return '';
    const s = v.replace(/_/g, ' ').toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
}

export const FORMAT_PIPES = [Time12Pipe, DurationPipe, TimestampPipe, RelativeTimePipe, PrettyDatePipe, HumanizePipe] as const;
