import { Payment, Reading, Tenant } from './models';

/**
 * Reine Berechnungslogik für die Abrechnung – keine Abhängigkeiten zu
 * Angular oder Firebase, damit alles unit-testbar bleibt.
 *
 * Grundprinzip: Zählerstände werden unregelmäßig abgelesen. Der Stand zu
 * einem beliebigen Datum wird linear zwischen den umliegenden Ablesungen
 * interpoliert. Liegt das Datum außerhalb des abgelesenen Bereichs, wird
 * mit der Steigung der nächstgelegenen beiden Ablesungen extrapoliert
 * (= "Hochrechnung", im UI entsprechend gekennzeichnet).
 */

const MS_PER_DAY = 86_400_000;

export function dayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / MS_PER_DAY;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** 'YYYY-MM' des Datums */
export function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/** Erster Tag des Monats als ISO-Datum */
export function monthStart(month: string): string {
  return `${month}-01`;
}

/** Erster Tag des Folgemonats als ISO-Datum */
export function nextMonthStart(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

export function daysInMonth(month: string): number {
  return dayNumber(nextMonthStart(month)) - dayNumber(monthStart(month));
}

/** Alle Monate von 'from' bis 'to' (jeweils 'YYYY-MM', inklusive). */
export function monthRange(from: string, to: string): string[] {
  const result: string[] = [];
  let cur = from;
  while (cur <= to) {
    result.push(cur);
    cur = monthKey(nextMonthStart(cur));
  }
  return result;
}

export function formatMonth(month: string): string {
  const names = [
    'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
  ];
  const [y, m] = month.split('-').map(Number);
  return `${names[m - 1]} ${y}`;
}

export interface ValueAt {
  value: number;
  /** true, wenn außerhalb des abgelesenen Bereichs extrapoliert wurde. */
  extrapolated: boolean;
}

/**
 * Zählerstand zu einem Datum, linear interpoliert bzw. extrapoliert.
 * Liefert null, wenn weniger als zwei Ablesungen vorliegen (außer das
 * Datum trifft exakt eine Ablesung).
 *
 * Sonderfall Zählerstart: Ist die erste Ablesung 0, war der Zähler vorher
 * offensichtlich unbenutzt – vor der ersten Ablesung gilt dann der Stand 0
 * als bekannt (keine Hochrechnung).
 */
export function valueAt(readings: Reading[], isoDate: string): ValueAt | null {
  const sorted = [...readings].sort((a, b) => a.date.localeCompare(b.date));
  const exact = sorted.find((r) => r.date === isoDate);
  if (exact) return { value: exact.value, extrapolated: false };
  if (sorted.length >= 1 && isoDate < sorted[0].date && sorted[0].value === 0) {
    return { value: 0, extrapolated: false };
  }
  if (sorted.length < 2) return null;

  const t = dayNumber(isoDate);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  let a: Reading;
  let b: Reading;
  let extrapolated = false;
  if (isoDate < first.date) {
    [a, b] = [sorted[0], sorted[1]];
    extrapolated = true;
  } else if (isoDate > last.date) {
    [a, b] = [sorted[sorted.length - 2], sorted[sorted.length - 1]];
    extrapolated = true;
  } else {
    let i = 0;
    while (sorted[i + 1].date < isoDate) i++;
    [a, b] = [sorted[i], sorted[i + 1]];
  }

  const ta = dayNumber(a.date);
  const tb = dayNumber(b.date);
  if (tb === ta) return { value: b.value, extrapolated };
  const value = a.value + ((b.value - a.value) * (t - ta)) / (tb - ta);
  return { value, extrapolated };
}

export interface MonthConsumption {
  month: string;
  kwh: number;
  /** true = Hochrechnung (mind. ein Monatsende außerhalb der Ablesungen) */
  extrapolated: boolean;
}

/** Verbrauch eines Zählers in einem Monat ('YYYY-MM'). */
export function monthConsumption(readings: Reading[], month: string): MonthConsumption | null {
  const start = valueAt(readings, monthStart(month));
  const end = valueAt(readings, nextMonthStart(month));
  if (!start || !end) return null;
  return {
    month,
    kwh: Math.max(0, end.value - start.value),
    extrapolated: start.extrapolated || end.extrapolated,
  };
}

/**
 * Monate, für die sich sinnvoll etwas anzeigen lässt: vom Monat der ersten
 * Ablesung bis zum aktuellen Monat (bzw. der letzten Ablesung, je nachdem
 * was später ist).
 */
export function coveredMonths(readings: Reading[], today: string): string[] {
  if (readings.length === 0) return [];
  const dates = readings.map((r) => r.date).sort();
  const from = monthKey(dates[0]);
  const to = monthKey(dates[dates.length - 1] > today ? dates[dates.length - 1] : today);
  return monthRange(from, to);
}

export interface TenantMonthCharge {
  month: string;
  kwh: number;
  extrapolated: boolean;
  baseFee: number;
  energyCost: number;
  total: number;
}

/**
 * Forderung aus einem Vertrag für einen Monat. Beginnt oder endet der
 * Vertrag mitten im Monat, werden Grundgebühr und Verbrauch anteilig nach
 * Tagen berechnet. Außerhalb der Vertragslaufzeit: null.
 */
export function tenantMonthCharge(
  tenant: Tenant,
  consumption: MonthConsumption,
): TenantMonthCharge | null {
  const month = consumption.month;
  const monthStartDay = dayNumber(monthStart(month));
  const monthEndDay = dayNumber(nextMonthStart(month)); // exklusiv
  const startDay = Math.max(monthStartDay, dayNumber(tenant.contractStart));
  // contractEnd ist der letzte Vertragstag, zählt also noch mit.
  const endDay = tenant.contractEnd
    ? Math.min(monthEndDay, dayNumber(tenant.contractEnd) + 1)
    : monthEndDay;
  if (endDay <= startDay) return null;

  const fraction = (endDay - startDay) / (monthEndDay - monthStartDay);

  const kwh = consumption.kwh * fraction;
  const baseFee = tenant.baseFeeMonthly * fraction;
  const energyCost = kwh * tenant.pricePerKwh;
  return {
    month,
    kwh,
    extrapolated: consumption.extrapolated,
    baseFee,
    energyCost,
    total: baseFee + energyCost,
  };
}

export function addDaysIso(isoDate: string, days: number): string {
  return new Date((dayNumber(isoDate) + days) * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Tatsächlich gemessener Verbrauch im Zeitraum [from, to) – begrenzt auf den
 * abgelesenen Bereich, es wird also nie über die erste/letzte Ablesung hinaus
 * extrapoliert. null, wenn der Zeitraum keine zwei Ablesungen überlappt.
 */
export function measuredConsumption(
  readings: Reading[],
  fromIso: string,
  toIso: string,
): number | null {
  if (readings.length < 2) return null;
  const sorted = [...readings].sort((a, b) => a.date.localeCompare(b.date));
  const dates = sorted.map((r) => r.date);
  // Erste Ablesung 0 = Zählerstart: davor gilt der Stand 0 als gemessen.
  const from =
    sorted[0].value === 0 ? fromIso : fromIso > dates[0] ? fromIso : dates[0];
  const to = toIso < dates[dates.length - 1] ? toIso : dates[dates.length - 1];
  if (to <= from) return null;
  const start = valueAt(readings, from);
  const end = valueAt(readings, to);
  if (!start || !end) return null;
  return Math.max(0, end.value - start.value);
}

/**
 * Zeitanteilige Grundgebühr für den Zeitraum [from, toExclusive) –
 * tagesgenau je Monat (Monatsgebühr × überlappende Tage / Monatstage).
 */
export function baseFeeForRange(
  monthlyFee: number,
  fromIso: string,
  toExclusiveIso: string,
): number {
  if (toExclusiveIso <= fromIso) return 0;
  let total = 0;
  let month = monthKey(fromIso);
  const lastMonth = monthKey(addDaysIso(toExclusiveIso, -1));
  while (month <= lastMonth) {
    const overlapStart = Math.max(dayNumber(monthStart(month)), dayNumber(fromIso));
    const overlapEnd = Math.min(dayNumber(nextMonthStart(month)), dayNumber(toExclusiveIso));
    if (overlapEnd > overlapStart) {
      total += (monthlyFee * (overlapEnd - overlapStart)) / daysInMonth(month);
    }
    month = monthKey(nextMonthStart(month));
  }
  return total;
}

/** Letzter Monat vor `month` ('YYYY-MM'). */
export function prevMonthKey(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * Summe der bis `today` erhaltenen Zahlungen.
 *
 * Einmalzahlungen zählen einfach. Wiederkehrende Zahlungen (recurring)
 * zählen monatlich ab dem Monat ihres Datums; ein späterer recurring-
 * Eintrag löst den vorherigen ab (Abschlagsänderung). Der jeweils letzte
 * gilt bis zum aktuellen Monat — bzw. bis `recurringUntil`, wenn die
 * Abschläge früher enden (Vertragsende). Einmalzahlungen zählen dagegen
 * immer bis `today`, denn z. B. eine Abschlussrechnung wird naturgemäß
 * erst nach Vertragsende beglichen.
 */
export function paymentsTotalUntil(
  payments: Pick<Payment, 'date' | 'amount' | 'recurring'>[],
  today: string,
  recurringUntil: string = today,
): number {
  const lastRecurringMonth = monthKey(
    recurringUntil < today ? recurringUntil : today,
  );

  let total = payments
    .filter((p) => !p.recurring && p.date <= today)
    .reduce((sum, p) => sum + p.amount, 0);

  const recurring = payments
    .filter((p) => p.recurring)
    .sort((a, b) => a.date.localeCompare(b.date));

  recurring.forEach((payment, i) => {
    const start = monthKey(payment.date);
    if (start > lastRecurringMonth) return;
    const next = recurring[i + 1];
    let end = next ? prevMonthKey(monthKey(next.date)) : lastRecurringMonth;
    if (end > lastRecurringMonth) end = lastRecurringMonth;
    if (end >= start) {
      total += monthRange(start, end).length * payment.amount;
    }
  });

  return total;
}

/**
 * Summe der Forderungen aller Verträge eines Zählers für einen Monats-
 * verbrauch (bei Vertragswechsel im Monat anteilig nach Tagen). null, wenn
 * der Verbrauch fehlt oder kein Vertrag den Monat abdeckt – dann fehlt ein
 * Vertrag und es soll kein stillschweigendes 0 € entstehen.
 */
export function contractsMonthTotal(
  contracts: Tenant[],
  consumption: MonthConsumption | null,
): number | null {
  if (!consumption) return null;
  const charges = contracts
    .map((c) => tenantMonthCharge(c, consumption))
    .filter((c): c is TenantMonthCharge => c !== null);
  if (charges.length === 0) return null;
  return charges.reduce((sum, c) => sum + c.total, 0);
}

export interface GridMonth {
  month: string;
  importKwh: number | null;
  exportKwh: number | null;
  /** Grundgebühr + Arbeitspreis laut Netzbezugs-Verträgen; null ohne Vertrag. */
  importCost: number | null;
  /** Vergütung laut Einspeise-Verträgen; null ohne Vertrag. */
  exportRevenue: number | null;
  extrapolated: boolean;
}

/**
 * Netzbezug/-einspeisung eines Monats bewerten. Preise kommen aus den
 * Verträgen auf den beiden Summenzähler-Registern (zeitlich veränderlich,
 * wie bei Mieterverträgen).
 */
export function gridMonth(
  month: string,
  importReadings: Reading[],
  exportReadings: Reading[],
  importContracts: Tenant[],
  exportContracts: Tenant[],
): GridMonth {
  const imp = monthConsumption(importReadings, month);
  const exp = monthConsumption(exportReadings, month);
  return {
    month,
    importKwh: imp?.kwh ?? null,
    exportKwh: exp?.kwh ?? null,
    importCost: contractsMonthTotal(importContracts, imp),
    exportRevenue: contractsMonthTotal(exportContracts, exp),
    extrapolated: (imp?.extrapolated ?? false) || (exp?.extrapolated ?? false),
  };
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function euro(n: number | null | undefined): string {
  if (n === null || n === undefined) return '–';
  return n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

export function kwh(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined) return '–';
  return `${n.toLocaleString('de-DE', { maximumFractionDigits: digits })} kWh`;
}
