import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, PLATFORM_ID, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MemoryService } from '../../core/services/memory.service';
import { NotificationService } from '../../core/services/notification.service';
import { HeaderComponent } from '../header/header.component';
import { SidebarComponent } from '../sidebar/sidebar.component';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [RouterOutlet, SidebarComponent, HeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-sidebar [open]="menuOpen()" (closed)="menuOpen.set(false)" />
    <div class="main">
      <app-header (menu)="menuOpen.set(true)" />
      <main class="content">
        <router-outlet />
      </main>
    </div>
  `,
  styles: [
    `
      .main { margin-left: var(--sidebar-w); min-height: 100vh; display: flex; flex-direction: column; }
      .content { flex: 1; padding: 28px; max-width: 1440px; width: 100%; margin: 0 auto; }
      @media (max-width: 1024px) {
        .main { margin-left: 0; }
        .content { padding: 18px 16px 32px; }
      }
    `,
  ],
})
export class MainLayoutComponent implements OnInit {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly memory = inject(MemoryService);
  private readonly notifications = inject(NotificationService);
  readonly menuOpen = signal(false);

  ngOnInit(): void {
    if (!this.browser) return;
    this.memory.loadProfile().subscribe({ error: () => undefined });
    this.notifications.startPolling();
  }
}
