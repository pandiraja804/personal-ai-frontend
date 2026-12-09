import { Injectable, inject, signal } from '@angular/core';
import { Observable, finalize, shareReplay, tap } from 'rxjs';
import { Memory, MemoryCategory, MemoryInput, ProfileResponse, ProfileUpdate } from '../models/memory.models';
import { ApiService } from './api.service';

/** Module 6 – memory_routes.py. Memories are only created explicitly by the user. */
@Injectable({ providedIn: 'root' })
export class MemoryService {
  private readonly api = inject(ApiService);

  /** Cached profile shared by header, dashboard, settings and memory pages. */
  readonly profile = signal<ProfileResponse | null>(null);
  private inflight: Observable<ProfileResponse> | null = null;

  loadProfile(force = false): Observable<ProfileResponse> {
    if (!force && this.inflight) return this.inflight;
    this.inflight = this.api.get<ProfileResponse>('/memory/profile').pipe(
      tap((p) => this.profile.set(p)),
      finalize(() => (this.inflight = null)),
      shareReplay(1),
    );
    return this.inflight;
  }

  updateProfile(changes: ProfileUpdate): Observable<ProfileResponse> {
    return this.api.put<ProfileResponse>('/memory/profile', changes).pipe(tap((p) => this.profile.set(p)));
  }

  list(params: { category?: MemoryCategory | ''; q?: string; include_inactive?: boolean } = {}): Observable<Memory[]> {
    return this.api.get<Memory[]>('/memory/memories', {
      category: params.category || undefined,
      q: params.q?.trim() || undefined,
      include_inactive: params.include_inactive ? 'true' : undefined,
    });
  }

  get(id: number): Observable<Memory> {
    return this.api.get<Memory>(`/memory/memories/${id}`);
  }

  create(input: MemoryInput): Observable<Memory> {
    return this.api.post<Memory>('/memory/memories', input);
  }

  update(id: number, input: Partial<MemoryInput>): Observable<Memory> {
    return this.api.patch<Memory>(`/memory/memories/${id}`, input);
  }

  /** Permanent delete. */
  delete(id: number): Observable<{ deleted: number }> {
    return this.api.delete(`/memory/memories/${id}`);
  }
}
