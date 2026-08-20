import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StoreService } from '../../core/store.service';
import { Meter } from '../../core/models';
import { Reading } from '../../core/models';

@Component({
  selector: 'app-meters',
  imports: [RouterLink],
  template: `
    <h1>Zähler</h1>

    @for (meter of store.sortedMeters(); track meter.id) {
      <a class="card meter-card" [routerLink]="['/zaehler', meter.id]">
        <div>
          <strong>{{ meter.name }}</strong>
          <div class="muted">
            Nr. {{ meter.meterNumber || 'noch nicht erfasst' }}
          </div>
        </div>
        <div class="last">
          @if (lastReading(meter); as last) {
            <strong>{{ last.value }} kWh</strong>
            <div class="muted">{{ last.date }}</div>
          } @else {
            <span class="muted">keine Ablesung</span>
          }
        </div>
      </a>
    } @empty {
      <p class="muted">
        Noch keine Zähler angelegt – unter <a routerLink="/einstellungen">Einstellungen</a>
        die Stammdaten anlegen.
      </p>
    }
  `,
  styles: `
    .meter-card {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      text-decoration: none;
      color: inherit;

      .last {
        text-align: right;
      }
    }
  `,
})
export class MetersPage {
  protected readonly store = inject(StoreService);

  protected lastReading(meter: Meter): Reading | null {
    const readings = this.store.readingsFor(meter.id);
    return readings.length ? readings[readings.length - 1] : null;
  }
}
