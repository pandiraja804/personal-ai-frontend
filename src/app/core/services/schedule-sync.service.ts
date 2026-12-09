import { Injectable, signal } from '@angular/core';

/**
 * App-wide "the schedule changed" signal. Anything that saves a schedule change
 * (chat confirmations, assistant form, My Schedule) bumps it; views that show
 * schedule data reload when it changes so they never show stale times.
 */
@Injectable({ providedIn: 'root' })
export class ScheduleSyncService {
  readonly version = signal(0);

  changed(): void {
    this.version.update((v) => v + 1);
  }
}
