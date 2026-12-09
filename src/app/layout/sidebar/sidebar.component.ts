import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MemoryService } from '../../core/services/memory.service';
import { NotificationService } from '../../core/services/notification.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { NAV_ITEMS } from '../nav-items';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="sidebar" [class.open]="open()">
      <div class="brand">
        <div class="logo"><app-icon name="sparkle" [size]="20" /></div>
        <div>
          <div class="brand-name">Personal AI</div>
          <div class="brand-sub">Your daily copilot</div>
        </div>
        <button type="button" class="close-btn" (click)="closed.emit()" aria-label="Close menu">
          <app-icon name="x" [size]="18" />
        </button>
      </div>

      <nav aria-label="Main">
        <div class="section-label">Workspace</div>
        @for (item of items; track item.path) {
          @if (item.path === '/settings') {
            <div class="section-label">Account</div>
          }
          <a [routerLink]="item.path" routerLinkActive="active" class="nav-link" (click)="closed.emit()">
            <app-icon [name]="item.icon" [size]="18" />
            <span>{{ item.label }}</span>
          </a>
        }
      </nav>

      <div class="foot">
        <a routerLink="/memory" class="profile" (click)="closed.emit()">
          <div class="avatar">{{ initials() }}</div>
          <div class="grow">
            <div class="pname truncate">{{ name() }}</div>
            <div class="status">
              <span class="dot" [class.on]="online() === true" [class.off]="online() === false"></span>
              {{ online() === null ? 'Connecting…' : online() ? 'Backend online' : 'Backend offline' }}
            </div>
          </div>
        </a>
      </div>
    </aside>
    @if (open()) {
      <div class="scrim" (click)="closed.emit()"></div>
    }
  `,
  styles: [
    `
      .sidebar {
        position: fixed; inset: 0 auto 0 0; width: var(--sidebar-w); z-index: 50;
        display: flex; flex-direction: column; background: var(--sidebar-bg); color: var(--sidebar-text);
        border-right: 1px solid rgba(255, 255, 255, 0.04);
        transition: transform 0.25s ease;
      }
      .brand { display: flex; align-items: center; gap: 12px; padding: 20px 20px 18px; }
      .logo {
        width: 38px; height: 38px; border-radius: 12px; display: grid; place-items: center; color: #fff;
        background: var(--gradient); box-shadow: 0 6px 18px rgba(99, 102, 241, 0.45);
      }
      .brand-name { color: #fff; font-weight: 700; font-size: 15.5px; letter-spacing: -0.01em; }
      .brand-sub { font-size: 12px; color: #6b7280; }
      .close-btn { display: none; margin-left: auto; background: none; border: 0; color: inherit; cursor: pointer; }
      nav { flex: 1; overflow-y: auto; padding: 4px 12px; display: flex; flex-direction: column; gap: 2px; }
      .section-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #4b5563; padding: 14px 10px 6px; font-weight: 600; }
      .nav-link {
        display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 10px;
        color: var(--sidebar-text); font-size: 14px; font-weight: 500; position: relative;
        transition: background-color 0.15s, color 0.15s;
      }
      .nav-link:hover { background: var(--sidebar-hover); color: #e5e7eb; }
      .nav-link.active { background: linear-gradient(90deg, rgba(99, 102, 241, 0.22), rgba(139, 92, 246, 0.08)); color: #fff; }
      .nav-link.active::before {
        content: ''; position: absolute; left: -12px; top: 9px; bottom: 9px; width: 3px; border-radius: 0 3px 3px 0; background: #818cf8;
      }
      .nav-link.active app-icon { color: #a5b4fc; }
      .foot { padding: 14px 12px 16px; border-top: 1px solid rgba(255, 255, 255, 0.06); }
      .profile { display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: 12px; color: inherit; }
      .profile:hover { background: var(--sidebar-hover); }
      .avatar {
        width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center;
        background: linear-gradient(135deg, #10b981, #6366f1); color: #fff; font-weight: 700; font-size: 13px; flex-shrink: 0;
      }
      .pname { color: #e5e7eb; font-weight: 600; font-size: 13.5px; }
      .status { font-size: 12px; display: flex; align-items: center; gap: 6px; }
      .dot { background: #6b7280; }
      .dot.on { background: #10b981; box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.2); }
      .dot.off { background: #ef4444; }
      .scrim { display: none; }
      @media (max-width: 1024px) {
        .sidebar { transform: translateX(-100%); box-shadow: var(--shadow-lg); }
        .sidebar.open { transform: none; }
        .close-btn { display: block; }
        .scrim { display: block; position: fixed; inset: 0; z-index: 40; background: rgba(15, 23, 42, 0.45); }
      }
    `,
  ],
})
export class SidebarComponent {
  readonly open = input(false);
  readonly closed = output<void>();

  private readonly memory = inject(MemoryService);
  readonly online = inject(NotificationService).backendOnline;
  readonly items = NAV_ITEMS;

  readonly name = computed(() => {
    const p = this.memory.profile();
    return p?.profile.full_name || p?.user.name || 'You';
  });
  readonly initials = computed(() =>
    this.name()
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase(),
  );
}
