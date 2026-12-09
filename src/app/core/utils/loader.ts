import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, PLATFORM_ID, Signal, computed, inject, signal } from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import { AppError, toAppError } from '../models/api.models';

export interface Loader<T> {
  readonly data: Signal<T | null>;
  readonly loading: Signal<boolean>;
  readonly error: Signal<AppError | null>;
  readonly errorMessage: Signal<string | null>;
  /** True once a load has finished (successfully or not). */
  readonly loaded: Signal<boolean>;
  load(): void;
  set(value: T | null): void;
}

/**
 * Loading / data / error state for one backend request.
 * Must be created in an injection context (e.g. a component field initializer).
 * A new load() cancels the previous in-flight request, so rapid reloads never
 * produce duplicate or out-of-order responses. Nothing runs during SSR.
 */
export function createLoader<T>(source: () => Observable<T>): Loader<T> {
  const browser = isPlatformBrowser(inject(PLATFORM_ID));
  const data = signal<T | null>(null);
  const loading = signal<boolean>(!browser);
  const error = signal<AppError | null>(null);
  const loaded = signal(false);
  let sub: Subscription | undefined;

  inject(DestroyRef).onDestroy(() => sub?.unsubscribe());

  return {
    data,
    loading,
    error,
    loaded,
    errorMessage: computed(() => error()?.message ?? null),
    load() {
      if (!browser) return;
      sub?.unsubscribe();
      loading.set(true);
      error.set(null);
      sub = source().subscribe({
        next: (v) => data.set(v),
        error: (e) => {
          error.set(toAppError(e));
          loading.set(false);
          loaded.set(true);
        },
        complete: () => {
          loading.set(false);
          loaded.set(true);
        },
      });
    },
    set(value: T | null) {
      data.set(value);
    },
  };
}
