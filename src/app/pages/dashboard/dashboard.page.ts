import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  MonthConsumption,
  TenantMonthCharge,
  addDaysIso,
  baseFeeForRange,
  euro,
  formatMonth,
  gridMonth,
  kwh,
  measuredConsumption,
  monthConsumption,
  monthKey,
  prevMonthKey,
  tenantMonthCharge,
  todayIso,
} from '../../core/billing';
import { Meter, isExpenseContractMeter, isVirtualContractMeter } from '../../core/models';
import { StoreService } from '../../core/store.service';

interface DashboardRow {
  meter: Meter;
  consumption: MonthConsumption | null;
  /** Summe der Forderungen aller Verträge auf diesem Zähler im Monat. */
  chargeTotal: number | null;
  /** true = Kosten-Vertrag (Netzbezug): der Betrag ist eine Ausgabe. */
  expense: boolean;
  /** true = virtueller Vertrag (eigener Zähler): der Betrag ist Ersparnis. */
  virtual: boolean;
}

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink],
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
})
export class DashboardPage {
  protected readonly store = inject(StoreService);

  protected readonly month = signal(monthKey(todayIso()));

  /** Jüngster blätterbarer Monat: der aktuelle. */
  protected readonly maxMonth = monthKey(todayIso());

  /**
   * Ältester blätterbarer Monat: Monat der ersten Ablesung minus 1 (davor
   * gibt es nichts zu sehen). Memoisiert – rechnet nur neu, wenn sich die
   * Ablesungen ändern. Ohne Ablesungen bleibt nur der aktuelle Monat.
   */
  protected readonly minMonth = computed(() => {
    const readings = this.store.readings();
    if (readings.length === 0) return this.maxMonth;
    const first = readings.reduce((min, r) => (r.date < min ? r.date : min), readings[0].date);
    return prevMonthKey(monthKey(first));
  });

  protected readonly rows = computed<DashboardRow[]>(() =>
    this.store
      .sortedMeters()
      .filter((m) => m.active)
      .map((meter) => {
        const consumption = monthConsumption(this.store.readingsFor(meter.id), this.month());
        // Bei Mieter-/Versorgerwechsel können mehrere Verträge im selben Monat
        // anteilig gelten.
        const charges = consumption
          ? this.store
              .contractsFor(meter.id)
              .map((t) => tenantMonthCharge(t, consumption))
              .filter((c): c is TenantMonthCharge => c !== null)
          : [];
        const chargeTotal = charges.length
          ? charges.reduce((sum, c) => sum + c.total, 0)
          : null;
        return {
          meter,
          consumption,
          chargeTotal,
          expense: isExpenseContractMeter(meter.kind),
          virtual: isVirtualContractMeter(meter.kind),
        };
      }),
  );

  protected readonly grid = computed(() => {
    const meters = this.store.meters();
    const imp = meters.find((m) => m.kind === 'grid_import');
    const exp = meters.find((m) => m.kind === 'grid_export');
    return gridMonth(
      this.month(),
      imp ? this.store.readingsFor(imp.id) : [],
      exp ? this.store.readingsFor(exp.id) : [],
      imp ? this.store.contractsFor(imp.id) : [],
      exp ? this.store.contractsFor(exp.id) : [],
    );
  });

  /** Verbrauch gemessen, aber kein Vertrag hinterlegt → Kosten unbekannt. */
  protected readonly gridContractMissing = computed(() => {
    const g = this.grid();
    return (
      (g.importKwh !== null && g.importCost === null) ||
      (g.exportKwh !== null && g.exportRevenue === null)
    );
  });

  // Nur Mieter-/Allgemeinstrom: Netzbezug, Einspeisung und Eigenverbrauch
  // stehen in der Wirtschaftlichkeits-Tabelle als eigene Positionen.
  protected readonly tenantRevenue = computed(() =>
    this.rows()
      .filter((r) => r.meter.kind !== 'grid_import' && r.meter.kind !== 'grid_export' && !r.virtual)
      .reduce((sum, r) => sum + (r.chargeTotal ?? 0), 0),
  );

  /** Ersparnis aus virtuellen Verträgen (eigener Verbrauch, kein Geldfluss). */
  protected readonly ownSavings = computed(() =>
    this.rows()
      .filter((r) => r.virtual)
      .reduce((sum, r) => sum + (r.chargeTotal ?? 0), 0),
  );

  /** true, sobald ein virtueller Vertrag im Monat Werte liefert. */
  protected readonly hasOwnSavings = computed(() =>
    this.rows().some((r) => r.virtual && r.chargeTotal !== null),
  );

  protected readonly result = computed(() => {
    const g = this.grid();
    return this.tenantRevenue() + this.ownSavings() + (g.exportRevenue ?? 0) - (g.importCost ?? 0);
  });

  protected readonly anyEstimate = computed(
    () => this.rows().some((r) => r.consumption?.extrapolated) || this.grid().extrapolated,
  );

  /**
   * Jahreswerte (Jahr des ausgewählten Monats), tagesgenau:
   * Verbrauchswerte zählen den tatsächlich abgelesenen Zeitraum – auch bis zu
   * einer Ablesung mitten im Monat, aber nie extrapoliert darüber hinaus.
   * Grundgebühren laufen zeitanteilig bis heute auf (sie entstehen
   * unabhängig vom Ablesen). Alle Zähler rechnen einheitlich über ihre
   * Verträge; Netzbezugs-Verträge zählen als Kosten (negativ).
   */
  protected readonly yearStats = computed(() => {
    const year = this.month().slice(0, 4);
    const yearStart = `${year}-01-01`;
    const yearEnd = `${Number(year) + 1}-01-01`; // exklusiv
    // Gebühren nur bis heute auflaufen lassen (inkl. heutigem Tag).
    const feesEnd = (() => {
      const tomorrow = addDaysIso(todayIso(), 1);
      return tomorrow < yearEnd ? tomorrow : yearEnd;
    })();

    const meters = this.store.meters().filter((m) => m.active);
    const exp = meters.find((m) => m.kind === 'grid_export');

    let profit = 0;
    let consumptionKwh = 0;

    for (const meter of meters) {
      const readings = this.store.readingsFor(meter.id);
      if (meter.kind !== 'grid_import' && meter.kind !== 'grid_export') {
        consumptionKwh += measuredConsumption(readings, yearStart, yearEnd) ?? 0;
      }

      // Je Vertrag: Arbeitspreis auf den gemessenen Zeitraum, Grundgebühr
      // zeitanteilig für die Vertragslaufzeit im Jahr. Virtuelle Verträge
      // (eigener Zähler) zählen dabei bewusst als Ersparnis zum Gewinn.
      const sign = isExpenseContractMeter(meter.kind) ? -1 : 1;
      for (const contract of this.store.contractsFor(meter.id)) {
        const from = contract.contractStart > yearStart ? contract.contractStart : yearStart;
        const contractEndExcl = contract.contractEnd
          ? addDaysIso(contract.contractEnd, 1)
          : feesEnd;
        const to = contractEndExcl < feesEnd ? contractEndExcl : feesEnd;
        const kwh = measuredConsumption(readings, from, to < yearEnd ? to : yearEnd);
        profit += sign * (kwh ?? 0) * contract.pricePerKwh;
        profit += sign * baseFeeForRange(contract.baseFeeMonthly, from, to);
      }
    }

    const exportKwh = exp
      ? (measuredConsumption(this.store.readingsFor(exp.id), yearStart, yearEnd) ?? 0)
      : 0;

    return { year, profit, consumptionKwh, exportKwh };
  });

  protected readonly hasCharges = computed(() => this.rows().some((r) => r.chargeTotal !== null));

  protected shiftMonth(delta: number): void {
    const [y, m] = this.month().split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1 + delta, 1));
    const next = date.toISOString().slice(0, 7);
    if (next < this.minMonth() || next > this.maxMonth) return;
    this.month.set(next);
  }

  protected readonly euro = euro;
  protected readonly kwh = kwh;
  protected readonly formatMonth = formatMonth;
}
