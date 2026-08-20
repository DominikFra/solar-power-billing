import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { seedInitialData } from '../../core/seed';
import { StoreService } from '../../core/store.service';

@Component({
  selector: 'app-settings',
  imports: [RouterLink],
  template: `
    <h1>Einstellungen</h1>

    <div class="card">
      <h2>Tarife</h2>
      <p class="muted">
        Alle Konditionen werden als Verträge auf der Seite
        <a routerLink="/vertraege">Verträge</a> gepflegt – Mieterstrom und
        Allgemeinstrom genauso wie Netzbezug (Kosten-Vertrag, den ich zahle)
        und Einspeisevergütung auf dem Summenzähler. Preisänderungen oder ein
        Versorgerwechsel = alten Vertrag beenden, Folgevertrag anlegen.
      </p>
    </div>

    @if (store.meters().length === 0) {
      <div class="card">
        <h2>Stammdaten anlegen</h2>
        <p>
          Legt die 6 Kellerzähler, den Summenzähler (Bezug + Einspeisung), die
          Mieterstromverträge (ab 01.06.2026) sowie die Netzverträge
          (Netzbezug, Einspeisevergütung) an. Namen sind Platzhalter und
          werden danach hier in der App gepflegt.
        </p>
        <button class="btn" (click)="seed()" [disabled]="seeding()">
          {{ seeding() ? 'Wird angelegt …' : 'Stammdaten jetzt anlegen' }}
        </button>
      </div>
    }
  `,
})
export class SettingsPage {
  protected readonly store = inject(StoreService);
  protected readonly seeding = signal(false);

  protected async seed(): Promise<void> {
    this.seeding.set(true);
    try {
      await seedInitialData(this.store);
    } finally {
      this.seeding.set(false);
    }
  }
}
