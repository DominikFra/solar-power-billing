import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  coveredMonths,
  formatMonth,
  kwh,
  monthConsumption,
  todayIso,
} from '../../core/billing';
import { Reading, meterFactor } from '../../core/models';
import { StoreService } from '../../core/store.service';

@Component({
  selector: 'app-meter-detail',
  imports: [FormsModule, RouterLink],
  templateUrl: './meter-detail.page.html',
  styleUrl: './meter-detail.page.scss',
})
export class MeterDetailPage {
  protected readonly store = inject(StoreService);

  /** Route-Parameter :id (withComponentInputBinding). */
  readonly id = input.required<string>();

  protected readonly meter = computed(() =>
    this.store.meters().find((m) => m.id === this.id()),
  );

  protected readonly readings = computed(() =>
    [...this.store.readingsFor(this.id())].reverse(),
  );

  protected readonly months = computed(() => {
    const readings = this.store.readingsFor(this.id());
    return coveredMonths(readings, todayIso())
      .map((month) => monthConsumption(readings, month))
      .filter((c) => c !== null)
      .reverse();
  });

  protected readonly maxMonthKwh = computed(() =>
    Math.max(1, ...this.months().map((m) => m.kwh)),
  );

  protected readonly imageUrl = signal<string | null>(null);
  protected editing = signal(false);
  protected nameDraft = '';
  protected numberDraft = '';
  protected factorDraft = 1;

  protected readonly isGridMeter = computed(() => {
    const kind = this.meter()?.kind;
    return kind === 'grid_import' || kind === 'grid_export';
  });

  protected readonly factor = computed(() => meterFactor(this.meter()));

  protected startEdit(): void {
    const meter = this.meter();
    if (!meter) return;
    this.nameDraft = meter.name;
    this.numberDraft = meter.meterNumber;
    this.factorDraft = meterFactor(meter);
    this.editing.set(true);
  }

  protected async saveSettings(): Promise<void> {
    const meter = this.meter();
    if (!meter) return;
    await this.store.updateMeterSettings(meter, {
      name: this.nameDraft.trim() || meter.name,
      meterNumber: this.numberDraft.trim(),
      factor: this.factorDraft > 0 ? this.factorDraft : 1,
    });
    this.editing.set(false);
  }

  protected async showImage(reading: Reading): Promise<void> {
    if (!reading.imageId) return;
    const image = await this.store.loadImage(reading.imageId);
    // Die App speichert ausschließlich JPEG-Data-URLs (image.util.ts);
    // alles andere wäre ein manipuliertes Dokument und wird verworfen.
    const dataUrl = image?.dataUrl ?? '';
    this.imageUrl.set(dataUrl.startsWith('data:image/jpeg') ? dataUrl : null);
  }

  protected async deleteReading(reading: Reading): Promise<void> {
    if (!confirm(`Ablesung vom ${reading.date} (${reading.value} kWh) wirklich löschen?`)) return;
    await this.store.deleteReading(reading);
  }

  protected readonly kwh = kwh;
  protected readonly formatMonth = formatMonth;
}
