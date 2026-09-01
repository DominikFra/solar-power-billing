import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';
import { AuthService } from './core/auth.service';
import { StoreService } from './core/store.service';
import { QueueBannerComponent } from './shared/queue-banner.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, QueueBannerComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly auth = inject(AuthService);
  private readonly store = inject(StoreService);
  private readonly router = inject(Router);

  /** Nach einem Deploy: Service Worker hat eine neue Version geladen. */
  protected readonly updateAvailable = signal(false);

  constructor() {
    const updates = inject(SwUpdate);
    if (updates.isEnabled) {
      updates.versionUpdates
        .pipe(filter((e) => e.type === 'VERSION_READY'))
        .subscribe(() => this.updateAvailable.set(true));
    }
  }

  protected reloadApp(): void {
    location.reload();
  }

  protected async signOut(): Promise<void> {
    this.store.stop();
    await this.auth.signOut();
    this.router.navigate(['/login']);
  }
}
