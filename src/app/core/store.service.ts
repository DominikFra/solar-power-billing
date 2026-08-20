import { Injectable, computed, signal } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import { ContractBonus, Meter, Payment, Reading, ReadingImage, Tenant } from './models';

function newId(): string {
  return doc(collection(db, '_')).id;
}

/**
 * Zentraler Datenzugriff: hält alle Sammlungen als Live-Signale
 * (Firestore onSnapshot) und bietet die Schreiboperationen an.
 */
@Injectable({ providedIn: 'root' })
export class StoreService {
  readonly meters = signal<Meter[]>([]);
  readonly tenants = signal<Tenant[]>([]);
  readonly readings = signal<Reading[]>([]);
  readonly payments = signal<Payment[]>([]);
  readonly loaded = signal(false);

  private started = false;
  private unsubs: (() => void)[] = [];

  readonly sortedMeters = computed(() =>
    [...this.meters()].sort((a, b) => a.sortOrder - b.sortOrder),
  );

  /** Nach dem Login aufrufen – vorher verbieten die Rules jeden Zugriff. */
  start(): void {
    if (this.started) return;
    this.started = true;

    const watch = <T>(name: string, target: (items: T[]) => void) => {
      const unsub = onSnapshot(collection(db, name), (snap) => {
        target(snap.docs.map((d) => ({ ...(d.data() as T), id: d.id })));
        this.loaded.set(true);
      });
      this.unsubs.push(unsub);
    };

    watch<Meter>('meters', (m) => this.meters.set(m));
    watch<Tenant>('tenants', (t) => this.tenants.set(t));
    watch<Reading>('readings', (r) => this.readings.set(r));
    watch<Payment>('payments', (p) => this.payments.set(p));
  }

  stop(): void {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    this.started = false;
  }

  readingsFor(meterId: string): Reading[] {
    return this.readings()
      .filter((r) => r.meterId === meterId)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Alle Verträge eines Zählers (auch beendete). */
  contractsFor(meterId: string): Tenant[] {
    return this.tenants().filter((t) => t.meterId === meterId);
  }

  paymentsFor(tenantId: string): Payment[] {
    return this.payments()
      .filter((p) => p.tenantId === tenantId)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  async saveMeter(meter: Omit<Meter, 'id'> & { id?: string }): Promise<string> {
    const id = meter.id ?? newId();
    await setDoc(doc(db, 'meters', id), { ...meter, id });
    return id;
  }

  /**
   * Zähler-Einstellungen setzen. Der Name gilt pro Zähler; Zählernummer und
   * Wandlerfaktor werden bei Bezug (1.8.0) und Einspeisung (2.8.0) immer für
   * beide gemeinsam gesetzt, weil sie zwei Register desselben physischen
   * Summenzählers sind.
   */
  async updateMeterSettings(
    meter: Meter,
    settings: { name: string; meterNumber: string; factor: number },
  ): Promise<void> {
    const gridKinds: Meter['kind'][] = ['grid_import', 'grid_export'];
    const targets = gridKinds.includes(meter.kind)
      ? this.meters().filter((m) => gridKinds.includes(m.kind))
      : [meter];
    for (const target of targets) {
      await this.saveMeter({
        ...target,
        meterNumber: settings.meterNumber,
        factor: settings.factor,
        ...(target.id === meter.id ? { name: settings.name } : {}),
      });
    }
  }

  async saveTenant(tenant: Omit<Tenant, 'id'> & { id?: string }): Promise<string> {
    const id = tenant.id ?? newId();
    await setDoc(doc(db, 'tenants', id), { ...tenant, id });
    return id;
  }

  /** Bonus am Vertrag anlegen bzw. (per gleicher id) aktualisieren. */
  async saveContractBonus(
    tenant: Tenant,
    bonus: Omit<ContractBonus, 'id'> & { id?: string },
  ): Promise<void> {
    const full: ContractBonus = { ...bonus, id: bonus.id ?? newId() };
    const boni = [...(tenant.boni ?? [])];
    const index = boni.findIndex((b) => b.id === full.id);
    if (index >= 0) boni[index] = full;
    else boni.push(full);
    await this.saveTenant({ ...tenant, boni });
  }

  async deleteContractBonus(tenant: Tenant, bonusId: string): Promise<void> {
    await this.saveTenant({
      ...tenant,
      boni: (tenant.boni ?? []).filter((b) => b.id !== bonusId),
    });
  }

  async saveReading(
    reading: Omit<Reading, 'id' | 'createdAt' | 'imageId'>,
    imageDataUrl?: string,
  ): Promise<string> {
    const id = newId();
    let imageId: string | undefined;
    if (imageDataUrl) {
      imageId = newId();
      const image: ReadingImage = {
        id: imageId,
        meterId: reading.meterId,
        dataUrl: imageDataUrl,
        createdAt: Date.now(),
      };
      await setDoc(doc(db, 'readingImages', imageId), image);
    }
    const full: Reading = { ...reading, id, createdAt: Date.now() };
    if (imageId) full.imageId = imageId;
    await setDoc(doc(db, 'readings', id), full);
    return id;
  }

  async deleteReading(reading: Reading): Promise<void> {
    if (reading.imageId) {
      await deleteDoc(doc(db, 'readingImages', reading.imageId)).catch(() => {});
    }
    await deleteDoc(doc(db, 'readings', reading.id));
  }

  async loadImage(imageId: string): Promise<ReadingImage | null> {
    const snap = await getDoc(doc(db, 'readingImages', imageId));
    return snap.exists() ? (snap.data() as ReadingImage) : null;
  }

  async savePayment(payment: Omit<Payment, 'id'> & { id?: string }): Promise<string> {
    const id = payment.id ?? newId();
    await setDoc(doc(db, 'payments', id), { ...payment, id });
    return id;
  }

  async deletePayment(id: string): Promise<void> {
    await deleteDoc(doc(db, 'payments', id));
  }
}
