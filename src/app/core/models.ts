/** Art des Zählers. */
export type MeterKind =
  | 'landlord' // Eigener Verbrauch (Vermieter)
  | 'common' // Allgemeinstrom
  | 'tenant' // Mieter-Zähler (Mieterstromvertrag)
  | 'grid_import' // Summenzähler: Bezug aus dem Netz (1.8.0)
  | 'grid_export'; // Summenzähler: Einspeisung ins Netz (2.8.0)

export interface Meter {
  id: string;
  name: string;
  /** Aufgedruckte Zählernummer, wird auch per OCR erkannt. */
  meterNumber: string;
  kind: MeterKind;
  /**
   * Wandlerfaktor: tatsächlicher Verbrauch = angezeigter Wert × factor.
   * Standard 1; der Summenzähler läuft über Stromwandler mit Faktor 50.
   */
  factor?: number;
  sortOrder: number;
  active: boolean;
}

/** Wandlerfaktor eines Zählers (Standard 1). */
export function meterFactor(meter: Pick<Meter, 'factor'> | null | undefined): number {
  return meter?.factor || 1;
}

/**
 * Ein Stromvertrag. Pro Zähler kann es mehrere, zeitlich aufeinanderfolgende
 * Verträge geben (Mieterwechsel, Versorgerwechsel, Preisänderung).
 *
 * Die Zahlungsrichtung ergibt sich aus dem Zähler:
 * - tenant/common: Mieterstrom bzw. Allgemeinstrom – der Mieter zahlt an mich.
 * - grid_import: Netzbezug (z. B. Vattenfall) – ICH zahle an den Versorger.
 * - grid_export: Einspeisevergütung – der Netzbetreiber zahlt an mich.
 * - landlord: virtueller Vertrag – niemand zahlt. Hier stehen die Konditionen,
 *   die ich einem Versorger für meinen eigenen Verbrauch zahlen müsste; die
 *   Forderungen zählen als Ersparnis (Gewinn), ohne Abschläge oder Salden.
 */
export interface Tenant {
  id: string;
  name: string;
  /** Wohnungslage, z. B. "EG R", oder "Allgemeinstrom" */
  unit: string;
  meterId: string;
  /** Vertragsbeginn, ISO-Datum (YYYY-MM-DD). */
  contractStart: string;
  /** Letzter Vertragstag (inklusive). Fehlt bei laufenden Verträgen. */
  contractEnd?: string;
  /** Grundgebühr €/Monat */
  baseFeeMonthly: number;
  /** Arbeitspreis €/kWh */
  pricePerKwh: number;
  /** Vereinbarter Abschlag €/Monat */
  monthlyAdvance: number;
  /** Zugesagte Boni/Gutschriften (z. B. Sofort- und Treue-Bonus des Versorgers). */
  boni?: ContractBonus[];
  active: boolean;
}

/**
 * Bonus/Gutschrift aus einem Vertrag, z. B. Sofort- oder Treue-Bonus des
 * Netz-Versorgers. Zählt ab Erfassung als Gutschrift im Vertragssaldo (drückt
 * also die voraussichtliche Nachzahlung), auch solange er noch offen ist.
 * `paidDate` gesetzt = ausgezahlt/verrechnet, sonst Status "offen".
 */
export interface ContractBonus {
  id: string;
  /** z. B. "Sofort-Bonus", "Treue-Bonus" */
  label: string;
  amount: number;
  /** Angekündigter Auszahlungstermin (ISO-Datum), falls bekannt. */
  dueDate?: string;
  /** Tatsächliches Auszahlungsdatum – gesetzt = nicht mehr offen. */
  paidDate?: string;
}

export interface Reading {
  id: string;
  meterId: string;
  /** Ablesedatum, ISO-Datum (YYYY-MM-DD). */
  date: string;
  /** Tatsächlicher Zählerstand in kWh (angezeigter Wert × Wandlerfaktor). */
  value: number;
  /** Auf dem Zähler angezeigter Wert – nur gespeichert, wenn Faktor ≠ 1. */
  displayedValue?: number;
  /** Verweis auf readingImages/{id}, falls ein Foto gespeichert wurde. */
  imageId?: string;
  note?: string;
  createdAt: number;
}

/** Foto einer Ablesung, clientseitig komprimiert, als Data-URL gespeichert. */
export interface ReadingImage {
  id: string;
  meterId: string;
  dataUrl: string;
  createdAt: number;
}

/**
 * Zahlung eines Mieters. Mit `recurring` gilt der Betrag als monatlicher
 * Abschlag ab dem Monat von `date` – bis ein späterer recurring-Eintrag
 * ihn ablöst. Ohne Flag ist es eine Einmalzahlung.
 */
export interface Payment {
  id: string;
  tenantId: string;
  date: string;
  amount: number;
  recurring?: boolean;
  note?: string;
}

/**
 * Kosten-Vertrag: die Forderungen daraus muss ICH zahlen (Netzbezug).
 * Alle anderen Verträge sind Einnahmen (Mieterstrom, Allgemeinstrom,
 * Einspeisevergütung).
 */
export function isExpenseContractMeter(kind: MeterKind): boolean {
  return kind === 'grid_import';
}

/**
 * Virtueller Vertrag: auf dem eigenen Zähler (landlord) fließt kein Geld.
 * Die "Forderungen" sind ersparter Strom – ohne Zahlungen und Saldo.
 */
export function isVirtualContractMeter(kind: MeterKind): boolean {
  return kind === 'landlord';
}
