import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { todayIso } from '../../core/billing';
import { compressImage } from '../../core/image.util';
import { meterFactor } from '../../core/models';
import { OcrResult, OcrService } from '../../core/ocr.service';
import { StoreService } from '../../core/store.service';

function normalizeMeterNumber(n: string): string {
  return n.replace(/[\s.-]/g, '').toLowerCase();
}

@Component({
  selector: 'app-reading',
  imports: [FormsModule],
  templateUrl: './reading.page.html',
  styleUrl: './reading.page.scss',
})
export class ReadingPage {
  protected readonly store = inject(StoreService);
  private readonly ocr = inject(OcrService);
  private readonly router = inject(Router);

  protected readonly imageDataUrl = signal<string | null>(null);
  protected readonly ocrRunning = signal(false);
  protected readonly ocrResult = signal<OcrResult | null>(null);
  protected readonly saving = signal(false);
  protected readonly error = signal('');

  protected meterId = '';
  protected date = todayIso();
  protected value: number | null = null;
  protected note = '';

  protected readonly lastReading = computed(() => {
    const readings = this.store.readingsFor(this.meterIdSignal());
    return readings.length ? readings[readings.length - 1] : null;
  });
  private readonly meterIdSignal = signal('');

  protected readonly factor = computed(() =>
    meterFactor(this.store.meters().find((m) => m.id === this.meterIdSignal())),
  );

  /** Tatsächlicher Zählerstand: angezeigter Wert × Wandlerfaktor. */
  protected readonly actualValue = computed(() => {
    const displayed = this.valueSignal();
    return displayed === null ? null : displayed * this.factor();
  });

  protected onMeterChange(): void {
    this.meterIdSignal.set(this.meterId);
  }

  protected async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    await this.processFile(file);
  }

  // --- Drag & Drop ---
  protected readonly dragging = signal(false);

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  protected onDragLeave(): void {
    this.dragging.set(false);
  }

  protected async onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file && !file.type.startsWith('image/')) {
      this.error.set('Bitte eine Bilddatei ablegen (JPG, PNG, …).');
      return;
    }
    await this.processFile(file);
  }

  private async processFile(file: File | undefined): Promise<void> {
    if (!file) return;
    this.error.set('');
    this.ocrResult.set(null);
    try {
      const dataUrl = await compressImage(file);
      this.imageDataUrl.set(dataUrl);
      await this.runOcr(dataUrl);
    } catch (e) {
      this.error.set(`Foto konnte nicht verarbeitet werden: ${(e as Error).message}`);
    }
  }

  private async runOcr(dataUrl: string): Promise<void> {
    this.ocrRunning.set(true);
    try {
      const result = await this.ocr.recognize(dataUrl);
      this.ocrResult.set(result);
      if (result.value !== null) this.value = result.value;
      this.applyMeterMatch(result);
    } catch (e) {
      this.error.set(
        'Automatische Erkennung fehlgeschlagen – bitte Werte manuell eintragen. ' +
          `(${(e as Error).message})`,
      );
    } finally {
      this.ocrRunning.set(false);
    }
  }

  /** Zähler anhand erkannter Zählernummer (und ggf. OBIS-Register) vorauswählen. */
  private applyMeterMatch(result: OcrResult): void {
    if (!result.meterNumber) return;
    const wanted = normalizeMeterNumber(result.meterNumber);
    const matches = this.store
      .meters()
      .filter((m) => m.meterNumber && normalizeMeterNumber(m.meterNumber) === wanted);
    if (matches.length === 1) {
      this.meterId = matches[0].id;
    } else if (matches.length > 1 && result.register) {
      // Zweirichtungszähler: beide Register haben dieselbe Zählernummer.
      const kind = result.register.startsWith('2') ? 'grid_export' : 'grid_import';
      const match = matches.find((m) => m.kind === kind);
      if (match) this.meterId = match.id;
    }
    this.meterIdSignal.set(this.meterId);
  }

  protected readonly plausibilityWarning = computed(() => {
    const last = this.lastReading();
    const actual = this.actualValue();
    if (!last || actual === null) return '';
    if (actual < last.value) {
      return `Achtung: Der Wert liegt unter der letzten Ablesung (${last.value} kWh am ${last.date}).`;
    }
    return '';
  });
  private readonly valueSignal = signal<number | null>(null);

  protected onValueChange(): void {
    this.valueSignal.set(this.value);
  }

  protected async save(): Promise<void> {
    if (!this.meterId || this.value === null || !this.date) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const factor = this.factor();
      await this.store.saveReading(
        {
          meterId: this.meterId,
          date: this.date,
          value: this.value * factor,
          ...(factor !== 1 ? { displayedValue: this.value } : {}),
          ...(this.note ? { note: this.note } : {}),
        },
        this.imageDataUrl() ?? undefined,
      );
      this.router.navigate(['/zaehler', this.meterId]);
    } catch (e) {
      this.error.set(`Speichern fehlgeschlagen: ${(e as Error).message}`);
    } finally {
      this.saving.set(false);
    }
  }

  protected reset(): void {
    this.imageDataUrl.set(null);
    this.ocrResult.set(null);
    this.value = null;
    this.valueSignal.set(null);
    this.error.set('');
  }
}
