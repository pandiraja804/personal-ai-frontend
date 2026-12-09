import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { toAppError } from '../../core/models/api.models';
import { MEMORY_CATEGORIES, Memory, MemoryCategory, MemoryInput, PreferredLanguage, ProfileUpdate } from '../../core/models/memory.models';
import { MemoryService } from '../../core/services/memory.service';
import { ToastService } from '../../core/services/toast.service';
import { createLoader } from '../../core/utils/loader';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { ModalComponent } from '../../shared/components/modal/modal.component';
import { EmptyStateComponent, ErrorStateComponent, SkeletonComponent } from '../../shared/components/state/state.components';
import { TagInputComponent } from '../../shared/components/tag-input/tag-input.component';
import { RelativeTimePipe } from '../../shared/pipes/format.pipes';

type PrefGroup = FormGroup<{ key: FormControl<string>; value: FormControl<string> }>;

const CATEGORY_ICON: Record<MemoryCategory, string> = {
  personal_profile: 'user',
  project: 'file',
  decision: 'check-circle',
  preference: 'star',
  career: 'trending-up',
  skill: 'zap',
  interest: 'sparkle',
  goal: 'target',
  learning: 'brain',
  important_info: 'alert',
  other: 'tag',
};

@Component({
  selector: 'app-personal-memory',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    IconComponent,
    ModalComponent,
    SkeletonComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    TagInputComponent,
    RelativeTimePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './personal-memory.component.html',
  styleUrl: './personal-memory.component.css',
})
export class PersonalMemoryComponent implements OnInit {
  private readonly memory = inject(MemoryService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);

  readonly categories = MEMORY_CATEGORIES;
  readonly categoryIcon = CATEGORY_ICON;
  readonly categoryLabel = Object.fromEntries(MEMORY_CATEGORIES.map((c) => [c.key, c.label])) as Record<MemoryCategory, string>;

  // ---------- profile
  readonly profile = createLoader(() => this.memory.loadProfile(true));
  readonly editingProfile = signal(false);
  readonly profileSaving = signal(false);
  readonly profileForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    preferred_language: ['auto' as PreferredLanguage],
    full_name: ['', Validators.maxLength(150)],
    occupation: ['', Validators.maxLength(150)],
    career_summary: ['', Validators.maxLength(5000)],
    bio: ['', Validators.maxLength(5000)],
    skills: [[] as string[]],
    interests: [[] as string[]],
    personal_goals: [[] as string[]],
    learning_interests: [[] as string[]],
    preferences: this.fb.array<PrefGroup>([]),
  });
  readonly preferenceEntries = computed(() => Object.entries(this.profile.data()?.profile.preferences ?? {}));

  // ---------- memories
  readonly category = signal<MemoryCategory | ''>('');
  readonly includeInactive = signal(false);
  readonly search = new FormControl('', { nonNullable: true });
  readonly query = signal('');
  readonly memories = createLoader(() =>
    this.memory.list({ category: this.category(), q: this.query(), include_inactive: this.includeInactive() }),
  );

  readonly editing = signal<Memory | null | undefined>(undefined); // undefined closed, null new
  readonly memorySaving = signal(false);
  readonly memoryError = signal<string | null>(null);
  readonly memoryForm = this.fb.nonNullable.group({
    category: ['goal' as MemoryCategory, Validators.required],
    title: ['', Validators.maxLength(200)],
    content: ['', [Validators.required, Validators.maxLength(2000)]],
    importance: [3],
    tags: [[] as string[]],
    is_active: [true],
  });
  readonly deleting = signal<Memory | null>(null);
  readonly deleteBusy = signal(false);

  constructor() {
    this.search.valueChanges.pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed()).subscribe((q) => {
      this.query.set(q.trim());
      this.memories.load();
    });
  }

  ngOnInit(): void {
    this.profile.load();
    this.memories.load();
  }

  get prefs(): FormArray<PrefGroup> {
    return this.profileForm.controls.preferences;
  }

  prefGroup(key = '', value = ''): PrefGroup {
    return new FormGroup({
      key: new FormControl(key, { nonNullable: true, validators: Validators.maxLength(100) }),
      value: new FormControl(value, { nonNullable: true, validators: Validators.maxLength(500) }),
    });
  }

  // ---------- profile actions
  startEditProfile(): void {
    const p = this.profile.data();
    if (!p) return;
    this.profileForm.reset({
      name: p.user.name,
      preferred_language: p.user.preferred_language,
      full_name: p.profile.full_name ?? '',
      occupation: p.profile.occupation ?? '',
      career_summary: p.profile.career_summary ?? '',
      bio: p.profile.bio ?? '',
      skills: p.profile.skills,
      interests: p.profile.interests,
      personal_goals: p.profile.personal_goals,
      learning_interests: p.profile.learning_interests,
    });
    this.prefs.clear();
    for (const [k, v] of Object.entries(p.profile.preferences)) this.prefs.push(this.prefGroup(k, String(v)));
    this.editingProfile.set(true);
  }

  addPref(): void {
    this.prefs.push(this.prefGroup());
  }

  removePref(i: number): void {
    this.prefs.removeAt(i);
  }

  saveProfile(): void {
    this.profileForm.markAllAsTouched();
    if (this.profileForm.invalid || this.profileSaving()) return;
    const v = this.profileForm.getRawValue();
    const preferences: Record<string, string> = {};
    for (const p of v.preferences) if (p.key.trim()) preferences[p.key.trim()] = p.value.trim();
    const body: ProfileUpdate = {
      name: v.name.trim(),
      preferred_language: v.preferred_language,
      full_name: v.full_name.trim() || null,
      occupation: v.occupation.trim() || null,
      career_summary: v.career_summary.trim() || null,
      bio: v.bio.trim() || null,
      skills: v.skills,
      interests: v.interests,
      personal_goals: v.personal_goals,
      learning_interests: v.learning_interests,
      preferences,
    };
    this.profileSaving.set(true);
    this.memory.updateProfile(body).subscribe({
      next: (p) => {
        this.profileSaving.set(false);
        this.profile.set(p);
        this.editingProfile.set(false);
        this.toast.success('Profile saved. Your assistant will use it in conversations.');
      },
      error: (e) => {
        this.profileSaving.set(false);
        this.toast.error(e);
      },
    });
  }

  // ---------- memory actions
  setCategory(c: MemoryCategory | ''): void {
    this.category.set(c);
    this.memories.load();
  }

  toggleInactive(): void {
    this.includeInactive.update((v) => !v);
    this.memories.load();
  }

  openMemory(m: Memory | null): void {
    this.memoryError.set(null);
    this.memoryForm.reset(
      m
        ? { category: m.category, title: m.title, content: m.content, importance: m.importance, tags: m.tags, is_active: m.is_active }
        : { category: this.category() || 'goal', title: '', content: '', importance: 3, tags: [], is_active: true },
    );
    this.editing.set(m);
  }

  saveMemory(): void {
    this.memoryForm.markAllAsTouched();
    if (this.memoryForm.invalid || this.memorySaving()) return;
    const v = this.memoryForm.getRawValue();
    const body: MemoryInput = {
      category: v.category,
      content: v.content.trim(),
      importance: Number(v.importance),
      tags: v.tags,
      ...(v.title.trim() ? { title: v.title.trim() } : {}),
    };
    const current = this.editing();
    if (current) body.is_active = v.is_active;
    this.memorySaving.set(true);
    this.memoryError.set(null);
    const req = current ? this.memory.update(current.id, body) : this.memory.create(body);
    req.subscribe({
      next: () => {
        this.memorySaving.set(false);
        this.editing.set(undefined);
        this.toast.success(current ? 'Memory updated.' : 'Saved. I’ll remember that.');
        this.memories.load();
      },
      error: (e) => {
        this.memorySaving.set(false);
        this.memoryError.set(toAppError(e).message);
      },
    });
  }

  confirmDelete(): void {
    const m = this.deleting();
    if (!m) return;
    this.deleteBusy.set(true);
    this.memory.delete(m.id).subscribe({
      next: () => {
        this.deleteBusy.set(false);
        this.deleting.set(null);
        this.toast.success('Memory deleted permanently.');
        this.memories.load();
      },
      error: (e) => {
        this.deleteBusy.set(false);
        this.toast.error(e);
      },
    });
  }

  stars(n: number): number[] {
    return [1, 2, 3, 4, 5].map((i) => (i <= n ? 1 : 0));
  }

  languageLabel(l: string): string {
    return l === 'en' ? 'English' : l === 'ta' ? 'தமிழ் (Tamil)' : 'Auto-detect';
  }
}
