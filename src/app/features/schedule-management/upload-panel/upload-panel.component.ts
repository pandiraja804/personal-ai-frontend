import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { environment } from '../../../../environments/environment';
import { AppError, toAppError } from '../../../core/models/api.models';
import { ApproveResult, ExtractedEntry, UploadedDocument } from '../../../core/models/schedule.models';
import { ScheduleService } from '../../../core/services/schedule.service';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { SkeletonComponent } from '../../../shared/components/state/state.components';
import { PrettyDatePipe, TimestampPipe } from '../../../shared/pipes/format.pipes';
import { SheetParseResult, parseScheduleFile } from '../schedule-sheet-parser';

/** Matches ALLOWED_UPLOAD_EXTENSIONS in the backend config. */
const ALLOWED = ['pdf', 'xlsx', 'csv', 'docx'];
const MAX_BYTES = environment.maxUploadMb * 1024 * 1024;

interface EditableEntry extends ExtractedEntry {
  _key: number;
}

@Component({
  selector: 'app-upload-panel',
  standalone: true,
  imports: [FormsModule, IconComponent, SkeletonComponent, PrettyDatePipe, TimestampPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './upload-panel.component.html',
  styleUrl: './upload-panel.component.css',
})
export class UploadPanelComponent {
  private readonly schedule = inject(ScheduleService);
  private readonly toast = inject(ToastService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Open an existing document's preview (from the documents list). */
  readonly reviewDocId = input<number | null>(null);
  readonly imported = output<ApproveResult>();
  readonly changed = output<void>();

  readonly allowed = ALLOWED;
  readonly maxMb = environment.maxUploadMb;
  readonly dragging = signal(false);
  readonly file = signal<File | null>(null);
  readonly fileError = signal<string | null>(null);
  readonly localPreview = signal<{ kind: 'text'; lines: string[] } | { kind: 'pdf'; url: SafeResourceUrl } | null>(null);

  readonly uploading = signal(false);
  readonly uploadError = signal<AppError | null>(null);
  readonly doc = signal<UploadedDocument | null>(null);
  readonly reshown = signal(false);
  readonly entries = signal<EditableEntry[]>([]);
  readonly title = signal('');
  readonly approving = signal(false);
  readonly rejecting = signal(false);
  readonly result = signal<ApproveResult | null>(null);
  readonly loadingDoc = signal(false);

  readonly preview = computed(() => this.doc()?.preview ?? null);
  /** Rows read in the browser from an .xlsx/.csv (used when they beat the server's preview). */
  readonly sheet = signal<SheetParseResult | null>(null);
  readonly reviewRejected = computed(() => (this.sheet() ? this.sheet()!.rejected : (this.preview()?.rejected ?? [])));
  readonly reviewWarnings = computed(() => (this.sheet() ? this.sheet()!.warnings : (this.preview()?.warnings ?? [])));
  readonly totalRows = computed(() =>
    this.sheet() ? this.sheet()!.totalRows : (this.preview()?.counts?.valid ?? 0) + (this.preview()?.counts?.rejected ?? 0),
  );
  /** Extracted by the server, or a server "failed" that the spreadsheet reader could read. */
  readonly canReview = computed(() => this.doc()?.status === 'extracted' || (this.doc()?.status === 'failed' && !!this.sheet()));
  readonly duplicateInfo = computed(() => {
    const e = this.uploadError();
    if (!e?.isConflict) return null;
    const d = (e.details ?? {}) as { document_id?: number; imported_at?: string };
    return { message: e.message, documentId: d.document_id, importedAt: d.imported_at };
  });

  private objectUrl: string | null = null;
  private seq = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.revokeUrl());
    effect(() => {
      const id = this.reviewDocId();
      if (id) untracked(() => this.openDocument(id));
    });
  }

  // ---------- file selection
  onDragOver(ev: DragEvent): void {
    ev.preventDefault();
    this.dragging.set(true);
  }

  onDrop(ev: DragEvent): void {
    ev.preventDefault();
    this.dragging.set(false);
    const f = ev.dataTransfer?.files?.[0];
    if (f) this.pick(f);
  }

  onFileInput(ev: Event): void {
    const el = ev.target as HTMLInputElement;
    const f = el.files?.[0];
    if (f) this.pick(f);
    el.value = '';
  }

  pick(f: File): void {
    this.clearReview();
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!ALLOWED.includes(ext)) {
      this.fileError.set(
        ext === 'xls' || ext === 'doc'
          ? `.${ext} is an older format. Please save it as .${ext}x and upload again.`
          : `Unsupported file type ".${ext}". Upload a PDF, Excel (.xlsx), CSV or Word (.docx) file.`,
      );
      this.file.set(null);
      return;
    }
    if (f.size === 0) {
      this.fileError.set('That file is empty.');
      return;
    }
    if (f.size > MAX_BYTES) {
      this.fileError.set(`That file is ${(f.size / 1048576).toFixed(1)} MB. The limit is ${this.maxMb} MB.`);
      return;
    }
    this.fileError.set(null);
    this.file.set(f);
    this.buildLocalPreview(f, ext);
  }

  clearFile(): void {
    this.file.set(null);
    this.fileError.set(null);
    this.localPreview.set(null);
    this.revokeUrl();
  }

  // ---------- upload / review
  upload(): void {
    const f = this.file();
    if (!f || this.uploading()) return;
    this.uploading.set(true);
    this.uploadError.set(null);
    const sheetParse = parseScheduleFile(f);
    this.schedule.upload(f).subscribe({
      next: async ({ status, data }) => {
        const sheet = await sheetParse;
        this.uploading.set(false);
        this.reshown.set(status === 200 || data.is_new_upload === false);
        this.setDoc(data, sheet);
        this.changed.emit();
        if (data.status === 'failed' && !this.sheet()) this.toast.warning(data.error_message || 'Could not extract a schedule from this file.');
      },
      error: (e) => {
        this.uploading.set(false);
        this.uploadError.set(toAppError(e));
      },
    });
  }

  openDocument(id: number): void {
    this.clearFile();
    this.clearReview();
    this.loadingDoc.set(true);
    this.schedule.preview(id).subscribe({
      next: (d) => {
        this.loadingDoc.set(false);
        this.setDoc(d);
      },
      error: (e) => {
        this.loadingDoc.set(false);
        this.toast.error(e);
      },
    });
  }

  addRow(): void {
    const last = this.entries().at(-1);
    this.entries.update((l) => [
      ...l,
      { _key: ++this.seq, date: last?.date ?? '', start_time: '', end_time: '', activity: '', notes: null },
    ]);
  }

  removeRow(key: number): void {
    this.entries.update((l) => l.filter((e) => e._key !== key));
  }

  updateRow(key: number, field: keyof ExtractedEntry, value: string): void {
    this.entries.update((l) => l.map((e) => (e._key === key ? { ...e, [field]: value || (field === 'notes' ? null : '') } : e)));
  }

  approve(): void {
    const d = this.doc();
    if (!d || this.approving()) return;
    const rows = this.entries().map(({ _key, ...e }) => e);
    if (!rows.length) {
      this.toast.warning('There are no entries to save.');
      return;
    }
    this.approving.set(true);
    this.schedule.approve(d.id, this.title().trim() || undefined, rows).subscribe({
      next: (r) => {
        this.approving.set(false);
        this.result.set(r);
        this.doc.set(null);
        this.clearFile();
        this.imported.emit(r);
        this.toast.success(`Saved ${r.saved} ${r.saved === 1 ? 'activity' : 'activities'} to “${r.plan.title}”.`);
      },
      error: (e) => {
        this.approving.set(false);
        this.toast.error(e);
      },
    });
  }

  reject(): void {
    const d = this.doc();
    if (!d || this.rejecting()) return;
    this.rejecting.set(true);
    this.schedule.reject(d.id).subscribe({
      next: () => {
        this.rejecting.set(false);
        this.clearReview();
        this.clearFile();
        this.changed.emit();
        this.toast.info('Preview discarded. Nothing was added to your schedule.');
      },
      error: (e) => {
        this.rejecting.set(false);
        this.toast.error(e);
      },
    });
  }

  dismissResult(): void {
    this.result.set(null);
  }

  formatSize(bytes: number): string {
    return bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
  }

  /** Rejected rows in a fixed, readable order (the API returns JSON keys alphabetically). */
  rejectedEntry(entry: unknown): string {
    if (!entry || typeof entry !== 'object') return String(entry ?? '');
    const e = entry as Record<string, unknown>;
    const s = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
    const time = s(e['start_time']) || s(e['end_time']) ? `${s(e['start_time']) || '?'} – ${s(e['end_time']) || '?'}` : '';
    return [s(e['date']), s(e['day']), time, s(e['activity'])].filter(Boolean).join(' · ');
  }

  private setDoc(d: UploadedDocument, sheet: SheetParseResult | null = null): void {
    this.doc.set(d);
    this.result.set(null);
    this.title.set(d.original_filename.replace(/\.[^.]+$/, ''));
    const serverEntries = (d.preview?.entries ?? []).filter((e) => typeof e === 'object');
    // Prefer the column-mapped spreadsheet rows only when they are clearly better
    // (e.g. a "Day" column next to "Date", which the server reads as the date).
    const useSheet = !!sheet?.found && (d.status === 'extracted' || d.status === 'failed') && sheet.entries.length > serverEntries.length;
    this.sheet.set(useSheet ? sheet : null);
    const source = useSheet ? sheet!.entries : serverEntries;
    this.entries.set(source.map((e) => ({ ...e, _key: ++this.seq })));
  }

  private clearReview(): void {
    this.doc.set(null);
    this.uploadError.set(null);
    this.reshown.set(false);
    this.sheet.set(null);
    this.entries.set([]);
  }

  private buildLocalPreview(f: File, ext: string): void {
    this.revokeUrl();
    this.localPreview.set(null);
    if (!this.browser) return;
    if (ext === 'csv') {
      f.slice(0, 4096)
        .text()
        .then((t) => this.localPreview.set({ kind: 'text', lines: t.split(/\r?\n/).filter(Boolean).slice(0, 8) }));
    } else if (ext === 'pdf') {
      this.objectUrl = URL.createObjectURL(f);
      // Blob URL of the user's own local file, used only for an in-page preview.
      this.localPreview.set({ kind: 'pdf', url: this.sanitizer.bypassSecurityTrustResourceUrl(this.objectUrl) });
    }
  }

  private revokeUrl(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
  }
}
