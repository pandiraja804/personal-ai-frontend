import { ChangeDetectionStrategy, Component, ElementRef, HostListener, computed, inject, output, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { ThemeService } from '../../core/services/theme.service';
import { ToastService } from '../../core/services/toast.service';
import { AppNotification } from '../../core/models/notification.models';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { RelativeTimePipe } from '../../shared/pipes/format.pipes';
import { NAV_ITEMS } from '../nav-items';

const NOTIF_ICON: Record<string, string> = {
  daily_goal_prompt: 'target',
  hourly_checkin_prompt: 'clock',
  daily_closure: 'moon',
  daily_report: 'chart',
  missed_checkin_recovery: 'alert',
};

const NOTIF_LINK: Record<string, string> = {
  daily_goal_prompt: '/activity',
  hourly_checkin_prompt: '/activity',
  missed_checkin_recovery: '/activity',
  daily_closure: '/productivity',
  daily_report: '/productivity',
};

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [IconComponent, RouterLink, RelativeTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="header">
      <button type="button" class="icon-btn menu" (click)="menu.emit()" aria-label="Open menu">
        <app-icon name="menu" [size]="20" />
      </button>
      <div class="title">
        <h2>{{ current().label }}</h2>
        <div class="desc">{{ current().description }}</div>
      </div>

      <div class="actions">
        <a routerLink="/chat" class="btn btn-gradient btn-sm ask">
          <app-icon name="sparkle" [size]="15" /> Ask AI
        </a>
        <button type="button" class="icon-btn" (click)="theme.toggle()"
                [attr.aria-label]="theme.theme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'">
          <app-icon [name]="theme.theme() === 'dark' ? 'sun' : 'moon'" [size]="19" />
        </button>
        <div class="notif">
          <button type="button" class="icon-btn" (click)="toggleNotifications()" aria-label="Notifications"
                  [attr.aria-expanded]="showNotifications()">
            <app-icon name="bell" [size]="19" />
            @if (notifications.unread() > 0) {
              <span class="count">{{ notifications.unread() > 9 ? '9+' : notifications.unread() }}</span>
            }
          </button>
          @if (showNotifications()) {
            <div class="panel">
              <div class="panel-head">
                <strong>Notifications</strong>
                @if (notifications.unread() > 0) {
                  <button type="button" class="link-btn" (click)="markAll()">Mark all read</button>
                }
              </div>
              <div class="list">
                @for (n of notifications.items(); track n.id) {
                  <div class="item" [class.unread]="n.status === 'unread'">
                    <div class="n-icon"><app-icon [name]="icon(n)" [size]="16" /></div>
                    <button type="button" class="n-body" (click)="open(n)">
                      <div class="n-title">{{ n.title }}</div>
                      <div class="n-msg">{{ n.message }}</div>
                      <div class="n-time">{{ n.created_at | relative }}</div>
                    </button>
                    <button type="button" class="icon-btn sm" (click)="dismiss(n)" aria-label="Dismiss">
                      <app-icon name="x" [size]="14" />
                    </button>
                  </div>
                } @empty {
                  <div class="none">
                    <app-icon name="bell" [size]="20" />
                    <div>You're all caught up.</div>
                    <div class="faint small">Check-in reminders and daily reports appear here.</div>
                  </div>
                }
              </div>
            </div>
          }
        </div>
        <button type="button" class="icon-btn" (click)="auth.logout()"
                [attr.aria-label]="'Sign out' + (auth.user()?.email || auth.user()?.username ? ' ' + (auth.user()?.email || auth.user()?.username) : '')"
                [attr.title]="'Sign out' + (auth.user()?.email || auth.user()?.username ? ' (' + (auth.user()?.email || auth.user()?.username) + ')' : '')">
          <app-icon name="log-out" [size]="19" />
        </button>
      </div>
    </header>
  `,
  styles: [
    `
      .header {
        position: sticky; top: 0; z-index: 30; height: var(--header-h);
        display: flex; align-items: center; gap: 14px; padding: 0 28px;
        background: color-mix(in srgb, var(--bg) 82%, transparent);
        backdrop-filter: saturate(160%) blur(12px);
        border-bottom: 1px solid var(--border);
      }
      .menu { display: none; }
      .title { flex: 1; min-width: 0; }
      .title h2 { font-size: 17px; }
      .desc { font-size: 12.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .actions { display: flex; align-items: center; gap: 6px; }
      .ask { margin-right: 6px; }
      .notif { position: relative; }
      .count {
        position: absolute; top: 3px; right: 2px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 999px;
        background: var(--danger); color: #fff; font-size: 10px; font-weight: 700; display: grid; place-items: center;
        border: 2px solid var(--bg);
      }
      .panel {
        position: absolute; right: 0; top: calc(100% + 8px); width: 370px; max-width: calc(100vw - 24px);
        background: var(--surface); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow-lg);
        overflow: hidden; animation: drop 0.18s ease;
      }
      @keyframes drop { from { opacity: 0; transform: translateY(-6px); } }
      .panel-head { display: flex; justify-content: space-between; align-items: center; padding: 14px 16px; border-bottom: 1px solid var(--border); }
      .list { max-height: 420px; overflow-y: auto; }
      .item { display: flex; gap: 10px; padding: 12px 12px 12px 16px; border-bottom: 1px solid var(--border); align-items: flex-start; }
      .item:last-child { border-bottom: 0; }
      .item.unread { background: var(--primary-soft); }
      .n-icon { width: 30px; height: 30px; border-radius: 9px; background: var(--surface-muted); display: grid; place-items: center; color: var(--primary-text); flex-shrink: 0; }
      .n-body { flex: 1; min-width: 0; text-align: left; background: none; border: 0; padding: 0; cursor: pointer; color: inherit; font: inherit; }
      .n-title { font-weight: 600; font-size: 13.5px; }
      .n-msg { font-size: 12.5px; color: var(--text-muted); margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
      .n-time { font-size: 11px; color: var(--text-faint); margin-top: 4px; }
      .none { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 32px 16px; color: var(--text-muted); text-align: center; }
      @media (max-width: 1024px) {
        .header { padding: 0 16px; }
        .menu { display: inline-grid; }
      }
      @media (max-width: 560px) {
        .ask, .desc { display: none; }
      }
    `,
  ],
})
export class HeaderComponent {
  readonly menu = output<void>();
  readonly theme = inject(ThemeService);
  readonly notifications = inject(NotificationService);
  readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly showNotifications = signal(false);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  readonly current = computed(() => {
    const path = '/' + (this.url().split(/[?#]/)[0].split('/')[1] ?? '');
    return NAV_ITEMS.find((n) => n.path === path) ?? NAV_ITEMS[0];
  });

  @HostListener('document:click', ['$event'])
  onDocClick(ev: MouseEvent): void {
    if (this.showNotifications() && !this.host.nativeElement.contains(ev.target as Node)) {
      this.showNotifications.set(false);
    }
  }

  toggleNotifications(): void {
    this.showNotifications.update((v) => !v);
    if (this.showNotifications()) this.notifications.list().subscribe({ error: () => undefined });
  }

  icon(n: AppNotification): string {
    return NOTIF_ICON[n.type] ?? 'bell';
  }

  open(n: AppNotification): void {
    if (n.status === 'unread') this.notifications.markRead(n.id).subscribe({ error: (e) => this.toast.error(e) });
    this.showNotifications.set(false);
    this.router.navigateByUrl(NOTIF_LINK[n.type] ?? '/dashboard');
  }

  dismiss(n: AppNotification): void {
    this.notifications.dismiss(n.id).subscribe({ error: (e) => this.toast.error(e) });
  }

  markAll(): void {
    this.notifications.markAllRead().subscribe({ error: (e) => this.toast.error(e) });
  }
}
