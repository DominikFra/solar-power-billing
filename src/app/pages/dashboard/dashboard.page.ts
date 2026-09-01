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

/** Wirtschaftlichkeit eines Monats (Positionen wie in der Monats-Tabelle). */
interface MonthEconomics {
  month: string;
  /** Einnahmen Mieter-/Allgemeinstrom (Grundgebühr + Arbeitspreis). */
  tenantRevenue: number;
  /** Ersparnis aus virtuellen Verträgen (eigener Verbrauch, kein Geldfluss). */
  ownSavings: number;
  hasOwnSavings: boolean;
  exportKwh: number | null;
  exportRevenue: number | null;
  importKwh: number | null;
  importCost: number | null;
  result: number;
  extrapolated: boolean;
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

  protected readonly grid = computed(() => this.gridFor(this.month()));

  private gridFor(month: string) {
    const meters = this.store.meters();
    const imp = meters.find((m) => m.kind === 'grid_import');
    const exp = meters.find((m) => m.kind === 'grid_export');
    return gridMonth(
      month,
      imp ? this.store.readingsFor(imp.id) : [],
      exp ? this.store.readingsFor(exp.id) : [],
      imp ? this.store.contractsFor(imp.id) : [],
      exp ? this.store.contractsFor(exp.id) : [],
    );
  }

  /**
   * Wirtschaftlichkeit eines Monats – dieselbe Rechnung wie die Monats-Tabelle,
   * wiederverwendet für die aufklappbare Jahresübersicht.
   */
  private monthEconomics(month: string): MonthEconomics {
    let tenantRevenue = 0;
    let ownSavings = 0;
    let hasOwnSavings = false;
    let extrapolated = false;

    for (const meter of this.store.meters().filter((m) => m.active)) {
      if (meter.kind === 'grid_import' || meter.kind === 'grid_export') continue;
      const consumption = monthConsumption(this.store.readingsFor(meter.id), month);
      if (!consumption) continue;
      if (consumption.extrapolated) extrapolated = true;
      const charges = this.store
        .contractsFor(meter.id)
        .map((t) => tenantMonthCharge(t, consumption))
        .filter((c): c is TenantMonthCharge => c !== null);
      const total = charges.reduce((sum, c) => sum + c.total, 0);
      if (isVirtualContractMeter(meter.kind)) {
        ownSavings += total;
        if (charges.length) hasOwnSavings = true;
      } else {
        tenantRevenue += total;
      }
    }

    const grid = this.gridFor(month);
    if (grid.extrapolated) extrapolated = true;
    return {
      month,
      tenantRevenue,
      ownSavings,
      hasOwnSavings,
      exportKwh: grid.exportKwh,
      exportRevenue: grid.exportRevenue,
      importKwh: grid.importKwh,
      importCost: grid.importCost,
      result: tenantRevenue + ownSavings + (grid.exportRevenue ?? 0) - (grid.importCost ?? 0),
      extrapolated,
    };
  }

  protected readonly economics = computed(() => this.monthEconomics(this.month()));

  /** Verbrauch gemessen, aber kein Vertrag hinterlegt → Kosten unbekannt. */
  protected readonly gridContractMissing = computed(() => {
    const g = this.grid();
    return (
      (g.importKwh !== null && g.importCost === null) ||
      (g.exportKwh !== null && g.exportRevenue === null)
    );
  });

  // --- Aufklappbare Jahresübersicht: Wirtschaftlichkeit pro Monat ---

  protected readonly yearOpen = signal(false);

  /** Alle blätterbaren Monate des ausgewählten Jahres, chronologisch. */
  protected readonly yearBreakdown = computed<MonthEconomics[]>(() => {
    const year = this.month().slice(0, 4);
    const months: MonthEconomics[] = [];
    for (let m = 1; m <= 12; m++) {
      const key = `${year}-${String(m).padStart(2, '0')}`;
      if (key < this.minMonth() || key > this.maxMonth) continue;
      months.push(this.monthEconomics(key));
    }
    return months;
  });

  protected readonly yearHasSavings = computed(() =>
    this.yearBreakdown().some((m) => m.hasOwnSavings),
  );

  protected readonly yearTotals = computed(() => {
    const months = this.yearBreakdown();
    return {
      tenantRevenue: months.reduce((s, m) => s + m.tenantRevenue, 0),
      ownSavings: months.reduce((s, m) => s + m.ownSavings, 0),
      exportRevenue: months.reduce((s, m) => s + (m.exportRevenue ?? 0), 0),
      importCost: months.reduce((s, m) => s + (m.importCost ?? 0), 0),
      result: months.reduce((s, m) => s + m.result, 0),
    };
  });

  /** Monatsname ohne Jahr, z. B. "Juni". */
  protected monthName(month: string): string {
    return formatMonth(month).split(' ')[0];
  }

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
