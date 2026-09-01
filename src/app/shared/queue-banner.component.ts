import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { ReadingQueueService } from '../core/reading-queue.service';

/**
 * Schwebende Statusanzeige der Ablese-Warteschlange – auf allen Seiten
 * sichtbar (außer auf der Ablesen-Seite selbst, dort steht die Queue inline)
 * und verlinkt direkt dorthin.
 */
@Component({
  selector: 'app-queue-banner',
  imports: [RouterLink],
  template: `
    @if (visible()) {
      <a class="queue-pill" routerLink="/ablesung">
        <span class="icon">📷</span>
        <span>{{ summary() }}</span>
        @if (!queue.online()) {
          <span class="offline">offline</span>
        }
      </a>
    }
  `,
  styles: `
    .queue-pill {
      position: fixed;
      right: 1rem;
      bottom: calc(1rem + env(safe-area-inset-bottom));
      z-index: 20;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.55rem 0.95rem;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 999px;
      box-shadow: 0 4px 16px rgb(16 32 48 / 0.18);
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--text);
      text-decoration: none;

      .icon {
        font-size: 1.1rem;
        line-height: 1;
      }

      .offline {
        color: var(--bad);
        font-size: 0.75rem;
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
    }

    /* Mobil: über der unteren Navigationsleiste einblenden */
    @media (max-width: 699px) {
      .queue-pill {
        left: 1rem;
        right: 1rem;
        bottom: calc(4.5rem + env(safe-area-inset-bottom));
        justify-content: center;
      }
    }
  `,
})
export class QueueBannerComponent {
  protected readonly queue = inject(ReadingQueueService);
  private readonly router = inject(Router);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  protected readonly visible = computed(
    () => this.queue.items().length > 0 && !this.url().startsWith('/ablesung'),
  );

  protected readonly summary = computed(() => {
    const parts: string[] = [];
    const recognizing = this.queue.recognizingCount();
    const pending = this.queue.pendingCount();
    const ready = this.queue.readyItems().length;
    const failed = this.queue.errorCount();
    if (recognizing) parts.push(`${recognizing} wird erkannt …`);
    if (pending) {
      parts.push(
        this.queue.online()
          ? `${pending} wartet${pending > 1 ? 'en' : ''}`
          : `${pending} wartet${pending > 1 ? 'en' : ''} auf Empfang`,
      );
    }
    if (ready) parts.push(`${ready} bereit zum Bestätigen`);
    if (failed) parts.push(`${failed} fehlgeschlagen`);
    return parts.join(' · ');
  });
}
