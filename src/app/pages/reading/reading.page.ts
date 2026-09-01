import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { todayIso } from '../../core/billing';
import { meterFactor } from '../../core/models';
import { OcrResult } from '../../core/ocr.service';
import { QueueItem, ReadingQueueService } from '../../core/reading-queue.service';
import { StoreService } from '../../core/store.service';

function normalizeMeterNumber(n: string): string {
  return n.replace(/[\s.-]/g, '').toLowerCase();
}

/** ISO-Datum eines Zeitstempels (analog zu todayIso, UTC). */
function isoDateOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Tatsächlicher Zählerstand aus angezeigtem Wert × Wandlerfaktor.
 * Rundet Float-Artefakte weg (z. B. 12345.6 × 50), Nachkommastellen bleiben erhalten.
 */
function toActualValue(displayed: number, factor: number): number {
  return Math.round(displayed * factor * 1000) / 1000;
}

/**
 * Ablesen im Stapel: Fotos landen sofort in der Warteschlange
 * (ReadingQueueService erkennt im Hintergrund, auch erst bei Empfang);
 * fertig erkannte Fotos werden hier nacheinander bestätigt.
 * Manuelle Erfassung ohne Foto geht weiterhin direkt im Formular.
 */
@Component({
  selector: 'app-reading',
  imports: [FormsModule, RouterLink],
  templateUrl: './reading.page.html',
  styleUrl: './reading.page.scss',
})
export class ReadingPage {
  protected readonly store = inject(StoreService);
  protected readonly queue = inject(ReadingQueueService);

  /** Foto aus der Warteschlange, das gerade bestätigt wird. */
  protected readonly current = signal<QueueItem | null>(null);
  protected readonly enqueuing = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly lastSaved = signal<{ meterId: string; meterName: string; value: number } | null>(
    null,
  );

  protected meterId = '';
  protected date = todayIso();
  protected value: number | null = null;
  protected note = '';

  private readonly meterIdSignal = signal('');
  private readonly valueSignal = signal<number | null>(null);

  constructor() {
    // Sobald ein Foto fertig erkannt und das Formular unberührt ist,
    // direkt zum Bestätigen laden – so geht der Stapel ohne Klicks durch.
    effect(() => {
      const ready = this.queue.readyItems();
      if (!this.current() && ready.length && this.valueSignal() === null && !this.meterIdSignal()) {
        this.load(ready[0]);
      }
    });
  }

  protected readonly lastReading = computed(() => {
    const readings = this.store.readingsFor(this.meterIdSignal());
    return readings.length ? readings[readings.length - 1] : null;
  });

  protected readonly factor = computed(() =>
    meterFactor(this.store.meters().find((m) => m.id === this.meterIdSignal())),
  );

  /** Tatsächlicher Zählerstand: angezeigter Wert × Wandlerfaktor. */
  protected readonly actualValue = computed(() => {
    const displayed = this.valueSignal();
    return displayed === null ? null : toActualValue(displayed, this.factor());
  });

  protected readonly plausibilityWarning = computed(() => {
    const last = this.lastReading();
    const actual = this.actualValue();
    if (!last || actual === null) return '';
    if (actual < last.value) {
      return `Achtung: Der Wert liegt unter der letzten Ablesung (${last.value} kWh am ${last.date}).`;
    }
    return '';
  });

  protected onMeterChange(): void {
    this.meterIdSignal.set(this.meterId);
  }

  protected onValueChange(): void {
    this.valueSignal.set(this.value);
  }

  // --- Fotos aufnehmen / einreihen ---

  protected async onFilesSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    await this.enqueueFiles(files);
  }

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
    await this.enqueueFiles(Array.from(event.dataTransfer?.files ?? []));
  }

  private async enqueueFiles(files: File[]): Promise<void> {
    if (!files.length) return;
    this.error.set('');
    this.enqueuing.set(true);
    try {
      for (const file of files) {
        if (!file.type.startsWith('image/')) {
          this.error.set('Bitte nur Bilddateien verwenden (JPG, PNG, …).');
          continue;
        }
        try {
          await this.queue.enqueue(file);
        } catch (e) {
          this.error.set(`Foto konnte nicht verarbeitet werden: ${(e as Error).message}`);
        }
      }
    } finally {
      this.enqueuing.set(false);
    }
  }

  // --- Bestätigen ---

  /** Queue-Foto ins Formular übernehmen (Werte aus der Erkennung vorbelegen). */
  protected load(item: QueueItem): void {
    this.current.set(item);
    this.error.set('');
    this.note = '';
    this.date = isoDateOf(item.createdAt);
    this.value = item.result?.value ?? null;
    this.valueSignal.set(this.value);
    this.meterId = '';
    this.meterIdSignal.set('');
    if (item.result) this.applyMeterMatch(item.result);
  }

  /** Zum nächsten fertigen Foto wechseln, ohne das aktuelle zu speichern. */
  protected skip(): void {
    const ready = this.queue.readyItems();
    const cur = this.current();
    if (!cur || ready.length < 2) return;
    const idx = ready.findIndex((i) => i.id === cur.id);
    this.load(ready[(idx + 1) % ready.length]);
  }

  /** Foto aus der Warteschlange entfernen (ohne zu speichern). */
  protected discard(item: QueueItem): void {
    this.queue.remove(item.id);
    if (this.current()?.id === item.id) this.clearForm();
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

  protected async save(): Promise<void> {
    if (!this.meterId || this.value === null || !this.date) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const factor = this.factor();
      const item = this.current();
      const meterId = this.meterId;
      const actual = toActualValue(this.value, factor);
      await this.store.saveReading(
        {
          meterId,
          date: this.date,
          value: actual,
          ...(factor !== 1 ? { displayedValue: this.value } : {}),
          ...(this.note ? { note: this.note } : {}),
        },
        item?.imageDataUrl,
      );
      if (item) this.queue.remove(item.id);
      const meterName = this.store.meters().find((m) => m.id === meterId)?.name ?? 'Zähler';
      this.clearForm();
      // Nach clearForm setzen, damit die Meldung stehen bleibt.
      this.lastSaved.set({ meterId, meterName, value: actual });
    } catch (e) {
      this.error.set(`Speichern fehlgeschlagen: ${(e as Error).message}`);
    } finally {
      this.saving.set(false);
    }
  }

  private clearForm(): void {
    this.current.set(null);
    this.value = null;
    this.valueSignal.set(null);
    this.meterId = '';
    this.meterIdSignal.set('');
    this.note = '';
    this.date = todayIso();
    this.error.set('');
  }
}
