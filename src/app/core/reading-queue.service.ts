import { Injectable, computed, inject, signal } from '@angular/core';
import { compressImage } from './image.util';
import { OcrResult, OcrService } from './ocr.service';

/** Status eines Fotos in der Ablese-Warteschlange. */
export type QueueItemStatus =
  | 'pending' // wartet auf Erkennung (ggf. auf Netzempfang)
  | 'recognizing' // Gemini-Anfrage läuft
  | 'ready' // erkannt, wartet auf Bestätigung
  | 'error'; // Erkennung fehlgeschlagen – manuell bestätigen oder erneut versuchen

export interface QueueItem {
  id: string;
  /** Komprimiertes Zählerfoto als Data-URL. */
  imageDataUrl: string;
  /** Aufnahmezeitpunkt – vorbelegt das Ablesedatum beim Bestätigen. */
  createdAt: number;
  status: QueueItemStatus;
  result?: OcrResult;
  error?: string;
}

// --- IndexedDB-Persistenz -------------------------------------------------
// Die Warteschlange überlebt Reload und Offline-Phasen lokal im Browser;
// Firestore kommt erst beim Bestätigen ins Spiel (Fotos können also auch
// ohne Empfang gesammelt werden).

const DB_NAME = 'ablese-queue';
const STORE_NAME = 'items';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbRequest<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const req = run(db.transaction(STORE_NAME, mode).objectStore(STORE_NAME));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Warteschlange für Zählerfotos: Fotos werden sofort übernommen, die
 * Gemini-Erkennung läuft nacheinander im Hintergrund. Ohne Netzempfang
 * sammelt die Queue nur; sobald der Browser wieder online ist, startet
 * die Erkennung automatisch.
 */
@Injectable({ providedIn: 'root' })
export class ReadingQueueService {
  private readonly ocr = inject(OcrService);

  /** Alle Fotos der Warteschlange, älteste zuerst. */
  readonly items = signal<QueueItem[]>([]);
  /** Netzstatus des Browsers. */
  readonly online = signal(navigator.onLine);

  readonly readyItems = computed(() => this.items().filter((i) => i.status === 'ready'));
  readonly pendingCount = computed(() => this.count('pending'));
  readonly recognizingCount = computed(() => this.count('recognizing'));
  readonly errorCount = computed(() => this.count('error'));

  private processing = false;

  constructor() {
    window.addEventListener('online', () => {
      this.online.set(true);
      void this.process();
    });
    window.addEventListener('offline', () => this.online.set(false));
    void this.restore();
  }

  /** Foto komprimieren und einreihen; die Erkennung läuft danach im Hintergrund. */
  async enqueue(file: File): Promise<void> {
    const imageDataUrl = await compressImage(file);
    const item: QueueItem = {
      id: crypto.randomUUID(),
      imageDataUrl,
      createdAt: Date.now(),
      status: 'pending',
    };
    this.items.update((list) => [...list, item]);
    await this.persist(item);
    void this.process();
  }

  remove(id: string): void {
    this.items.update((list) => list.filter((i) => i.id !== id));
    void idbRequest('readwrite', (s) => s.delete(id)).catch(() => {});
  }

  /** Fehlgeschlagene Erkennung erneut anstoßen. */
  retry(id: string): void {
    this.patch(id, { status: 'pending', error: undefined });
    void this.process();
  }

  private count(status: QueueItemStatus): number {
    return this.items().filter((i) => i.status === status).length;
  }

  /** Beim App-Start gespeicherte Fotos laden; abgebrochene Erkennungen neu starten. */
  private async restore(): Promise<void> {
    try {
      const stored = await idbRequest<QueueItem[]>('readonly', (s) => s.getAll());
      const items = stored
        .map((i) => (i.status === 'recognizing' ? { ...i, status: 'pending' as const } : i))
        .sort((a, b) => a.createdAt - b.createdAt);
      this.items.update((list) => [...items, ...list]);
    } catch {
      // Ohne IndexedDB (z. B. private Fenster) funktioniert die Queue trotzdem,
      // nur ohne Reload-/Offline-Persistenz.
    }
    void this.process();
  }

  private patch(id: string, changes: Partial<QueueItem>): void {
    let updated: QueueItem | undefined;
    this.items.update((list) =>
      list.map((i) => (i.id === id ? (updated = { ...i, ...changes }) : i)),
    );
    if (updated) void this.persist(updated);
  }

  private async persist(item: QueueItem): Promise<void> {
    // Nur Datenfelder klonen – Signals/Proxies haben hier nichts verloren.
    await idbRequest('readwrite', (s) => s.put({ ...item })).catch(() => {});
  }

  /** Arbeitet ausstehende Fotos nacheinander ab, solange Empfang besteht. */
  private async process(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.online()) {
        const next = this.items().find((i) => i.status === 'pending');
        if (!next) break;
        this.patch(next.id, { status: 'recognizing' });
        try {
          const result = await this.ocr.recognize(next.imageDataUrl);
          this.patch(next.id, { status: 'ready', result });
        } catch (e) {
          if (!navigator.onLine) {
            // Verbindung während der Anfrage verloren: zurückstellen,
            // das online-Event startet die Verarbeitung neu.
            this.patch(next.id, { status: 'pending' });
            break;
          }
          this.patch(next.id, { status: 'error', error: (e as Error).message });
        }
      }
    } finally {
      this.processing = false;
    }
  }
}
