import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { ApiEnvelope, WithMeta } from '../models/api.models';

export type QueryParams = Record<string, string | number | boolean | null | undefined>;

/**
 * Thin wrapper over HttpClient that targets the configured API base URL and
 * unwraps the backend's {success, data, error, meta} envelope.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  get<T>(path: string, params?: QueryParams): Observable<T> {
    return this.http.get<ApiEnvelope<T>>(this.url(path), { params: toParams(params) }).pipe(map((r) => r.data));
  }

  getWithMeta<T, M = Record<string, unknown>>(path: string, params?: QueryParams): Observable<WithMeta<T, M>> {
    return this.http
      .get<ApiEnvelope<T>>(this.url(path), { params: toParams(params) })
      .pipe(map((r) => ({ data: r.data, meta: (r.meta ?? {}) as M })));
  }

  post<T>(path: string, body: unknown = {}): Observable<T> {
    return this.http.post<ApiEnvelope<T>>(this.url(path), body).pipe(map((r) => r.data));
  }

  /** POST that also exposes the HTTP status (e.g. upload: 201 new vs 200 re-shown). */
  postWithStatus<T>(path: string, body: unknown): Observable<{ status: number; data: T }> {
    return this.http
      .post<ApiEnvelope<T>>(this.url(path), body, { observe: 'response' })
      .pipe(map((r) => ({ status: r.status, data: r.body!.data })));
  }

  put<T>(path: string, body: unknown): Observable<T> {
    return this.http.put<ApiEnvelope<T>>(this.url(path), body).pipe(map((r) => r.data));
  }

  patch<T>(path: string, body: unknown): Observable<T> {
    return this.http.patch<ApiEnvelope<T>>(this.url(path), body).pipe(map((r) => r.data));
  }

  delete<T>(path: string, body?: unknown): Observable<T> {
    return this.http.delete<ApiEnvelope<T>>(this.url(path), { body }).pipe(map((r) => r.data));
  }

  private url(path: string): string {
    return `${this.base}${path.startsWith('/') ? path : '/' + path}`;
  }
}

function toParams(params?: QueryParams): HttpParams | undefined {
  if (!params) return undefined;
  let hp = new HttpParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== '') hp = hp.set(k, String(v));
  }
  return hp;
}
