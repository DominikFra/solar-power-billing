import { Meter, Tenant } from './models';
import { StoreService } from './store.service';

/**
 * Legt die Stammdaten für das Haus an: die 6 Zähler im Keller, den
 * Zweirichtungs-Summenzähler (als zwei Register), die Mieterverträge und
 * die Netzverträge (Bezug = Kosten-Vertrag, Einspeisevergütung).
 * Wird über die Einstellungen-Seite einmalig ausgelöst; Zählernummern und
 * Namen sind neutrale Platzhalter und werden danach in der App gepflegt
 * (echte Namen gehören nicht ins öffentliche Repo).
 */
export async function seedInitialData(store: StoreService): Promise<void> {
  const meters: Array<Omit<Meter, 'id'>> = [
    { name: 'Mein Strom (EG L)', meterNumber: '', kind: 'landlord', sortOrder: 1, active: true },
    { name: 'Allgemeinstrom', meterNumber: '', kind: 'common', sortOrder: 2, active: true },
    { name: 'Mieter 1 (EG R)', meterNumber: '', kind: 'tenant', sortOrder: 3, active: true },
    { name: 'Mieter 2 (1.OG L)', meterNumber: '', kind: 'tenant', sortOrder: 4, active: true },
    { name: 'Mieter 3 (1.OG RV) – unbewohnt', meterNumber: '', kind: 'tenant', sortOrder: 5, active: true },
    { name: 'Mieter 4 (1.OG RH) – unbewohnt', meterNumber: '', kind: 'tenant', sortOrder: 6, active: true },
    // Der Summenzähler misst über Stromwandler: angezeigter Wert × 50 = kWh.
    { name: 'Netz – Bezug (1.8.0)', meterNumber: '', kind: 'grid_import', factor: 50, sortOrder: 7, active: true },
    { name: 'Netz – Einspeisung (2.8.0)', meterNumber: '', kind: 'grid_export', factor: 50, sortOrder: 8, active: true },
  ];

  const meterIds: string[] = [];
  for (const meter of meters) {
    meterIds.push(await store.saveMeter(meter));
  }

  const tenants: Array<Omit<Tenant, 'id'>> = [
    {
      name: 'Mieter EG R', unit: 'EG R', meterId: meterIds[2],
      contractStart: '2026-06-01', baseFeeMonthly: 10, pricePerKwh: 0.269,
      monthlyAdvance: 0, active: true,
    },
    {
      name: 'Mieter 1.OG L', unit: '1.OG L', meterId: meterIds[3],
      contractStart: '2026-06-01', baseFeeMonthly: 10, pricePerKwh: 0.269,
      monthlyAdvance: 0, active: true,
    },
    // Netzverträge auf dem Summenzähler: Bezug zahle ICH (Kosten-Vertrag),
    // die Einspeisung wird mir vergütet.
    {
      name: 'Netzversorger', unit: 'Netzbezug', meterId: meterIds[6],
      contractStart: '2026-06-01', baseFeeMonthly: 16.9, pricePerKwh: 0.331,
      monthlyAdvance: 0, active: true,
    },
    {
      name: 'Einspeisevergütung', unit: 'Einspeisung', meterId: meterIds[7],
      contractStart: '2026-06-01', baseFeeMonthly: 0, pricePerKwh: 0.07,
      monthlyAdvance: 0, active: true,
    },
  ];
  for (const tenant of tenants) {
    await store.saveTenant(tenant);
  }
}
