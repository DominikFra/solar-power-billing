import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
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

  protected async signOut(): Promise<void> {
    this.store.stop();
    await this.auth.signOut();
    this.router.navigate(['/login']);
  }
}
