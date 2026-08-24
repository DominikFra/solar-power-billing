import { describe, expect, it } from 'vitest';
import {
  baseFeeForRange,
  contractsMonthTotal,
  coveredMonths,
  daysInMonth,
  gridMonth,
  measuredConsumption,
  monthConsumption,
  monthRange,
  nextMonthStart,
  paymentsTotalUntil,
  tenantMonthCharge,
  valueAt,
} from './billing';
import { Reading, Tenant } from './models';

function r(date: string, value: number): Reading {
  return { id: date, meterId: 'm1', date, value, createdAt: 0 };
}

const tenant: Tenant = {
  id: 't1',
  name: 'Müller/Schmidt',
  unit: 'EG R',
  meterId: 'm1',
  contractStart: '2026-06-01',
  baseFeeMonthly: 10,
  pricePerKwh: 0.269,
  monthlyAdvance: 60,
  active: true,
};

describe('Datums-Helfer', () => {
  it('nextMonthStart inkl. Jahreswechsel', () => {
    expect(nextMonthStart('2026-06')).toBe('2026-07-01');
    expect(nextMonthStart('2026-12')).toBe('2027-01-01');
  });

  it('daysInMonth inkl. Schaltjahr', () => {
    expect(daysInMonth('2026-06')).toBe(30);
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
  });

  it('monthRange', () => {
    expect(monthRange('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });
});

describe('valueAt', () => {
  const readings = [r('2026-06-01', 1000), r('2026-07-01', 1300)];

  it('trifft exakte Ablesung', () => {
    expect(valueAt(readings, '2026-06-01')).toEqual({ value: 1000, extrapolated: false });
  });

  it('interpoliert linear dazwischen', () => {
    const v = valueAt(readings, '2026-06-16');
    expect(v!.extrapolated).toBe(false);
    expect(v!.value).toBeCloseTo(1000 + (300 * 15) / 30, 5);
  });

  it('extrapoliert nach hinten mit letzter Steigung', () => {
    const v = valueAt(readings, '2026-07-11'); // 10 Tage à 10 kWh
    expect(v!.extrapolated).toBe(true);
    expect(v!.value).toBeCloseTo(1400, 5);
  });

  it('liefert null bei weniger als zwei Ablesungen', () => {
    expect(valueAt([r('2026-06-01', 1000)], '2026-06-15')).toBeNull();
  });

  it('vor der ersten Ablesung wird rückwärts extrapoliert', () => {
    const v = valueAt(readings, '2026-05-22'); // 10 Tage vor 1000, Steigung 10/Tag
    expect(v!.extrapolated).toBe(true);
    expect(v!.value).toBeCloseTo(900, 5);
  });

  it('Zählerstart: erste Ablesung 0 → davor gilt Stand 0 als bekannt', () => {
    const fresh = [r('2026-06-15', 0), r('2026-07-15', 300)];
    expect(valueAt(fresh, '2026-03-01')).toEqual({ value: 0, extrapolated: false });
    // gilt auch schon mit nur einer Ablesung
    expect(valueAt([r('2026-06-15', 0)], '2026-03-01')).toEqual({ value: 0, extrapolated: false });
  });
});

describe('monthConsumption', () => {
  it('exakter Monat zwischen zwei Ablesungen', () => {
    const readings = [r('2026-06-01', 1000), r('2026-07-01', 1300)];
    const c = monthConsumption(readings, '2026-06');
    expect(c!.kwh).toBeCloseTo(300, 5);
    expect(c!.extrapolated).toBe(false);
  });

  it('markiert Hochrechnung, wenn Monatsende nach letzter Ablesung liegt', () => {
    const readings = [r('2026-06-01', 1000), r('2026-06-16', 1150)];
    const c = monthConsumption(readings, '2026-06');
    expect(c!.extrapolated).toBe(true);
    expect(c!.kwh).toBeCloseTo(300, 5); // 10 kWh/Tag hochgerechnet
  });

  it('Zählerstände sinken nie: Verbrauch wird nicht negativ', () => {
    const readings = [r('2026-06-01', 1000), r('2026-07-01', 1000)];
    expect(monthConsumption(readings, '2026-06')!.kwh).toBe(0);
  });
});

describe('coveredMonths', () => {
  it('von erster Ablesung bis heute', () => {
    const readings = [r('2026-05-15', 900), r('2026-06-10', 1100)];
    expect(coveredMonths(readings, '2026-08-10')).toEqual([
      '2026-05', '2026-06', '2026-07', '2026-08',
    ]);
  });
});

describe('tenantMonthCharge', () => {
  it('voller Monat: Grundgebühr + kWh × Arbeitspreis', () => {
    const charge = tenantMonthCharge(tenant, { month: '2026-06', kwh: 200, extrapolated: false });
    expect(charge!.baseFee).toBeCloseTo(10, 5);
    expect(charge!.energyCost).toBeCloseTo(200 * 0.269, 5);
    expect(charge!.total).toBeCloseTo(10 + 53.8, 5);
  });

  it('vor Vertragsbeginn: keine Forderung', () => {
    expect(tenantMonthCharge(tenant, { month: '2026-05', kwh: 200, extrapolated: false })).toBeNull();
  });

  it('anteiliger Monat bei Vertragsbeginn Mitte des Monats', () => {
    const midMonth: Tenant = { ...tenant, contractStart: '2026-06-16' };
    const charge = tenantMonthCharge(midMonth, { month: '2026-06', kwh: 300, extrapolated: false });
    expect(charge!.baseFee).toBeCloseTo(5, 5); // 15 von 30 Tagen
    expect(charge!.kwh).toBeCloseTo(150, 5);
  });

  it('anteiliger Monat bei Vertragsende Mitte des Monats (Mieterwechsel)', () => {
    const ending: Tenant = { ...tenant, contractEnd: '2026-08-15' };
    const charge = tenantMonthCharge(ending, { month: '2026-08', kwh: 310, extrapolated: false });
    // 1.–15. August = 15 von 31 Tagen
    expect(charge!.baseFee).toBeCloseTo(10 * (15 / 31), 5);
    expect(charge!.kwh).toBeCloseTo(150, 5);
  });

  it('nach Vertragsende: keine Forderung', () => {
    const ending: Tenant = { ...tenant, contractEnd: '2026-08-15' };
    expect(tenantMonthCharge(ending, { month: '2026-09', kwh: 200, extrapolated: false })).toBeNull();
  });

  it('Folgevertrag am selben Zähler: Monat teilt sich lückenlos auf', () => {
    const old: Tenant = { ...tenant, contractEnd: '2026-08-15' };
    const next: Tenant = { ...tenant, id: 't2', name: 'Nachmieter', contractStart: '2026-08-16' };
    const consumption = { month: '2026-08', kwh: 310, extrapolated: false };
    const total =
      tenantMonthCharge(old, consumption)!.kwh + tenantMonthCharge(next, consumption)!.kwh;
    expect(total).toBeCloseTo(310, 5);
  });
});

describe('measuredConsumption', () => {
  const readings = [r('2026-06-01', 1000), r('2026-07-01', 1300)];

  it('zählt den gemessenen Zeitraum, auch mitten im Monat', () => {
    expect(measuredConsumption(readings, '2026-01-01', '2027-01-01')).toBeCloseTo(300, 5);
    expect(measuredConsumption(readings, '2026-06-16', '2027-01-01')).toBeCloseTo(150, 5);
  });

  it('extrapoliert nicht über die letzte Ablesung hinaus', () => {
    // Bereich endet an der letzten Ablesung (01.07.), nicht am Jahresende
    expect(measuredConsumption(readings, '2026-06-01', '2026-12-31')).toBeCloseTo(300, 5);
  });

  it('null ohne Überlappung oder mit weniger als zwei Ablesungen', () => {
    expect(measuredConsumption(readings, '2026-08-01', '2026-09-01')).toBeNull();
    expect(measuredConsumption([r('2026-06-01', 1000)], '2026-01-01', '2027-01-01')).toBeNull();
  });

  it('Zählerstart bei 0: Zeitraum vor der ersten Ablesung zählt als 0-Verbrauch mit', () => {
    const fresh = [r('2026-06-15', 0), r('2026-07-15', 300)];
    expect(measuredConsumption(fresh, '2026-01-01', '2027-01-01')).toBeCloseTo(300, 5);
    // Juni: 0 am Monatsanfang (Zählerstart), interpoliert bis Monatsende
    expect(measuredConsumption(fresh, '2026-06-01', '2026-07-01')).toBeCloseTo(160, 5);
  });
});

describe('baseFeeForRange', () => {
  it('voller Monat = volle Gebühr', () => {
    expect(baseFeeForRange(10, '2026-06-01', '2026-07-01')).toBeCloseTo(10, 5);
  });

  it('halber Monat = halbe Gebühr', () => {
    expect(baseFeeForRange(10, '2026-06-01', '2026-06-16')).toBeCloseTo(5, 5);
  });

  it('über Monatsgrenzen hinweg tagesgenau', () => {
    // Juni + Juli voll, August 10 von 31 Tagen
    expect(baseFeeForRange(10, '2026-06-01', '2026-08-11')).toBeCloseTo(20 + (10 * 10) / 31, 5);
  });

  it('leerer Zeitraum = 0', () => {
    expect(baseFeeForRange(10, '2026-06-01', '2026-06-01')).toBe(0);
  });
});

describe('paymentsTotalUntil', () => {
  it('Einmalzahlungen zählen einfach, zukünftige nicht', () => {
    const payments = [
      { date: '2026-06-15', amount: 100 },
      { date: '2026-09-01', amount: 50 },
    ];
    expect(paymentsTotalUntil(payments, '2026-08-10')).toBe(100);
  });

  it('monatlicher Abschlag zählt ab seinem Monat bis heute', () => {
    const payments = [{ date: '2026-06-01', amount: 60, recurring: true }];
    // Juni, Juli, August
    expect(paymentsTotalUntil(payments, '2026-08-10')).toBe(180);
  });

  it('neuer recurring-Eintrag löst den alten ab (Abschlagsänderung)', () => {
    const payments = [
      { date: '2026-06-01', amount: 60, recurring: true },
      { date: '2026-08-01', amount: 80, recurring: true },
    ];
    // Juni + Juli à 60, August à 80
    expect(paymentsTotalUntil(payments, '2026-08-10')).toBe(120 + 80);
  });

  it('recurring in der Zukunft zählt noch nicht', () => {
    const payments = [
      { date: '2026-06-01', amount: 60, recurring: true },
      { date: '2026-10-01', amount: 80, recurring: true },
    ];
    expect(paymentsTotalUntil(payments, '2026-08-10')).toBe(180);
  });

  it('Ablösung im selben Monat: nur der neue Betrag zählt', () => {
    const payments = [
      { date: '2026-06-01', amount: 60, recurring: true },
      { date: '2026-06-20', amount: 80, recurring: true },
    ];
    expect(paymentsTotalUntil(payments, '2026-06-25')).toBe(80);
  });

  it('mischt Abschläge und Einmalzahlungen', () => {
    const payments = [
      { date: '2026-06-01', amount: 60, recurring: true },
      { date: '2026-07-10', amount: 200 },
    ];
    expect(paymentsTotalUntil(payments, '2026-08-10')).toBe(180 + 200);
  });

  it('recurringUntil kappt Abschläge am Vertragsende, Einmalzahlung danach zählt', () => {
    const payments = [
      { date: '2026-05-29', amount: 108.95, recurring: true },
      // Abschlussrechnung, beglichen nach Vertragsende
      { date: '2026-08-17', amount: 87.33 },
    ];
    // Vertrag endete 2026-06-25: Abschläge nur Mai + Juni
    expect(paymentsTotalUntil(payments, '2026-08-24', '2026-06-25')).toBe(
      2 * 108.95 + 87.33,
    );
  });

  it('recurringUntil in der Zukunft kappt trotzdem bei heute', () => {
    const payments = [{ date: '2026-06-01', amount: 60, recurring: true }];
    expect(paymentsTotalUntil(payments, '2026-08-10', '2026-12-31')).toBe(180);
  });

  it('Einmalzahlung nach heute zählt auch mit recurringUntil nicht', () => {
    const payments = [{ date: '2026-09-01', amount: 50 }];
    expect(paymentsTotalUntil(payments, '2026-08-10', '2026-06-25')).toBe(0);
  });
});

/** Netzvertrag (Kosten- bzw. Einspeise-Vertrag) auf einem Summenzähler-Register. */
function gridContract(overrides: Partial<Tenant>): Tenant {
  return {
    id: 'g1',
    name: 'Vattenfall',
    unit: 'Netzbezug',
    meterId: 'grid',
    contractStart: '2026-01-01',
    baseFeeMonthly: 16.9,
    pricePerKwh: 0.331,
    monthlyAdvance: 0,
    active: true,
    ...overrides,
  };
}

describe('contractsMonthTotal', () => {
  const consumption = { month: '2026-06', kwh: 100, extrapolated: false };

  it('voller Monat: Grundgebühr + kWh × Arbeitspreis', () => {
    expect(contractsMonthTotal([gridContract({})], consumption)).toBeCloseTo(16.9 + 33.1, 5);
  });

  it('null ohne Verbrauch oder ohne abdeckenden Vertrag', () => {
    expect(contractsMonthTotal([gridContract({})], null)).toBeNull();
    expect(contractsMonthTotal([], consumption)).toBeNull();
    expect(
      contractsMonthTotal([gridContract({ contractStart: '2026-08-01' })], consumption),
    ).toBeNull();
  });

  it('Versorgerwechsel im Monat: beide Verträge anteilig nach Tagen', () => {
    const old = gridContract({ contractEnd: '2026-06-15' });
    const next = gridContract({
      id: 'g2', name: 'Neuer Versorger', contractStart: '2026-06-16', pricePerKwh: 0.28,
    });
    // 15/30 Tage à altem, 15/30 Tage à neuem Preis; Grundgebühr je zur Hälfte
    const expected = 0.5 * (16.9 + 100 * 0.331) + 0.5 * (16.9 + 100 * 0.28);
    expect(contractsMonthTotal([old, next], consumption)).toBeCloseTo(expected, 5);
  });
});

describe('gridMonth', () => {
  const imp = [r('2026-06-01', 5000), r('2026-07-01', 5100)];
  const exp = [r('2026-06-01', 2000), r('2026-07-01', 2400)];
  const importContract = gridContract({});
  const exportContract = gridContract({
    id: 'e1', name: 'Einspeisevergütung', unit: 'Einspeisung',
    baseFeeMonthly: 0, pricePerKwh: 0.07,
  });

  it('bewertet Bezug und Einspeisung über die Verträge', () => {
    const g = gridMonth('2026-06', imp, exp, [importContract], [exportContract]);
    expect(g.importKwh).toBeCloseTo(100, 5);
    expect(g.importCost).toBeCloseTo(16.9 + 33.1, 5);
    expect(g.exportRevenue).toBeCloseTo(28, 5);
  });

  it('ohne Vertrag bleiben Kosten/Vergütung null (kein stilles 0 €)', () => {
    const g = gridMonth('2026-06', imp, exp, [], []);
    expect(g.importKwh).toBeCloseTo(100, 5);
    expect(g.importCost).toBeNull();
    expect(g.exportRevenue).toBeNull();
  });
});
