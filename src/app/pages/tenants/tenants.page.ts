import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  TenantMonthCharge,
  euro,
  formatMonth,
  kwh,
  monthConsumption,
  monthKey,
  monthRange,
  paymentsTotalUntil,
  tenantMonthCharge,
  todayIso,
} from '../../core/billing';
import {
  ContractBonus,
  MeterKind,
  Payment,
  Tenant,
  isExpenseContractMeter,
  isVirtualContractMeter,
} from '../../core/models';
import { StoreService } from '../../core/store.service';

interface TenantView {
  tenant: Tenant;
  meterName: string;
  /** true = Kosten-Vertrag (Netzbezug): die Forderungen zahle ICH. */
  expense: boolean;
  /** true = Einspeise-Vertrag: der Netzbetreiber vergütet mir die kWh. */
  feedIn: boolean;
  /** true = virtueller Vertrag (eigener Zähler): Forderungen sind Ersparnis. */
  virtual: boolean;
  ended: boolean;
  charges: TenantMonthCharge[];
  chargesTotal: number;
  paymentsTotal: number;
  payments: Payment[];
  boni: ContractBonus[];
  /** Summe aller Boni (offen + ausgezahlt) – Gutschriften im Saldo. */
  bonusTotal: number;
  /**
   * Zahlungen + Boni − Forderungen. Bei Einnahme-Verträgen positiv = Guthaben
   * des Vertragspartners (Rückzahlung); bei Kosten-Verträgen positiv = ich
   * habe mehr an den Versorger gezahlt als gefordert.
   */
  balance: number;
}

@Component({
  selector: 'app-tenants',
  imports: [FormsModule],
  templateUrl: './tenants.page.html',
  styleUrl: './tenants.page.scss',
})
export class TenantsPage {
  protected readonly store = inject(StoreService);

  protected readonly views = computed<TenantView[]>(() =>
    this.store
      .tenants()
      .map((tenant) => {
        const readings = this.store.readingsFor(tenant.meterId);
        const today = todayIso();
        const ended = !!tenant.contractEnd && tenant.contractEnd < today;
        // Nach Vertragsende laufen weder Forderungen noch Abschläge weiter.
        const until = ended ? tenant.contractEnd! : today;
        const months =
          tenant.contractStart <= until
            ? monthRange(monthKey(tenant.contractStart), monthKey(until))
            : [];
        const charges = months
          .map((month) => {
            const consumption = monthConsumption(readings, month);
            return consumption ? tenantMonthCharge(tenant, consumption) : null;
          })
          .filter((c): c is TenantMonthCharge => c !== null);

        const chargesTotal = charges.reduce((sum, c) => sum + c.total, 0);
        const payments = this.store.paymentsFor(tenant.id);
        // Abschläge enden mit dem Vertrag; Einmalzahlungen (z. B. die
        // Abschlussrechnung) können auch danach noch eingehen.
        const paymentsTotal = paymentsTotalUntil(payments, today, until);
        const boni = tenant.boni ?? [];
        const bonusTotal = boni.reduce((sum, b) => sum + b.amount, 0);
        const meter = this.store.meters().find((m) => m.id === tenant.meterId);

        return {
          tenant,
          meterName: meter?.name ?? '?',
          expense: meter ? isExpenseContractMeter(meter.kind) : false,
          feedIn: meter?.kind === 'grid_export',
          virtual: meter ? isVirtualContractMeter(meter.kind) : false,
          ended,
          charges,
          chargesTotal,
          payments,
          paymentsTotal,
          boni,
          bonusTotal,
          balance: paymentsTotal + bonusTotal - chargesTotal,
        };
      })
      .sort(
        (a, b) =>
          Number(a.ended) - Number(b.ended) ||
          // Netz-Verträge (Bezug/Einspeisung) hinter die Mieterverträge
          Number(a.expense || a.feedIn) - Number(b.expense || b.feedIn) ||
          a.tenant.unit.localeCompare(b.tenant.unit),
      ),
  );

  // --- Neuen Vertrag anlegen ---
  protected readonly addingContract = signal(false);
  protected newContract = this.emptyContract();

  private emptyContract() {
    return {
      name: '',
      unit: '',
      meterId: '',
      contractStart: todayIso(),
      baseFeeMonthly: 10,
      pricePerKwh: 0.269,
      monthlyAdvance: 0,
    };
  }

  /**
   * Zähler, für die ein Vertrag angelegt werden kann: Mieter, Allgemeinstrom,
   * die beiden Summenzähler-Register (Netzbezug = Kosten-Vertrag, Einspeisung
   * = Vergütung) und der eigene Zähler (virtueller Ersparnis-Vertrag).
   */
  protected readonly contractMeters = computed(() =>
    this.store
      .sortedMeters()
      .filter((m) =>
        (
          ['tenant', 'common', 'landlord', 'grid_import', 'grid_export'] as MeterKind[]
        ).includes(m.kind),
      ),
  );

  /** Art des im Formular gewählten Zählers (für die Richtungs-Hinweise). */
  protected newContractMeterKind(): MeterKind | null {
    return this.store.meters().find((m) => m.id === this.newContract.meterId)?.kind ?? null;
  }

  protected startAddContract(): void {
    this.newContract = this.emptyContract();
    this.addingContract.set(true);
  }

  protected async saveNewContract(): Promise<void> {
    if (!this.newContract.name.trim() || !this.newContract.meterId) return;
    await this.store.saveTenant({
      ...this.newContract,
      name: this.newContract.name.trim(),
      unit: this.newContract.unit.trim(),
      active: true,
    });
    this.addingContract.set(false);
  }

  // --- Vertrag bearbeiten ---
  protected readonly editingTenantId = signal<string | null>(null);
  protected draft: Partial<Tenant> = {};

  protected startEdit(tenant: Tenant): void {
    this.draft = { ...tenant };
    this.editingTenantId.set(tenant.id);
  }

  protected async saveEdit(): Promise<void> {
    const tenant = { ...(this.draft as Tenant) };
    // Firestore akzeptiert kein undefined/leeres Vertragsende – Feld entfernen.
    if (!tenant.contractEnd) delete tenant.contractEnd;
    await this.store.saveTenant(tenant);
    this.editingTenantId.set(null);
  }

  // --- Zahlung erfassen ---
  protected readonly payingTenantId = signal<string | null>(null);
  protected paymentDate = todayIso();
  protected paymentAmount: number | null = null;
  protected paymentRecurring = true;
  protected paymentNote = '';

  protected startPayment(view: TenantView): void {
    this.paymentDate = todayIso();
    this.paymentAmount = view.tenant.monthlyAdvance || null;
    this.paymentRecurring = true;
    this.paymentNote = '';
    this.payingTenantId.set(view.tenant.id);
  }

  protected async savePayment(): Promise<void> {
    const tenantId = this.payingTenantId();
    if (!tenantId || this.paymentAmount === null) return;
    await this.store.savePayment({
      tenantId,
      date: this.paymentDate,
      amount: this.paymentAmount,
      ...(this.paymentRecurring ? { recurring: true } : {}),
      ...(this.paymentNote ? { note: this.paymentNote } : {}),
    });
    // Der aktuelle Abschlag am Vertrag dient als Vorbelegung fürs nächste Mal.
    if (this.paymentRecurring) {
      const tenant = this.store.tenants().find((t) => t.id === tenantId);
      if (tenant && tenant.monthlyAdvance !== this.paymentAmount) {
        await this.store.saveTenant({ ...tenant, monthlyAdvance: this.paymentAmount });
      }
    }
    this.payingTenantId.set(null);
  }

  protected async deletePayment(payment: Payment): Promise<void> {
    if (!confirm(`Zahlung vom ${payment.date} über ${euro(payment.amount)} löschen?`)) return;
    await this.store.deletePayment(payment.id);
  }

  // --- Boni (Sofort-/Treue-Bonus des Versorgers) erfassen ---
  protected readonly bonusTenantId = signal<string | null>(null);
  protected bonusDraft: {
    id?: string;
    label: string;
    amount: number | null;
    dueDate: string;
    paidDate: string;
  } = { label: '', amount: null, dueDate: '', paidDate: '' };

  protected startAddBonus(view: TenantView): void {
    this.bonusDraft = { label: 'Sofort-Bonus', amount: null, dueDate: '', paidDate: '' };
    this.bonusTenantId.set(view.tenant.id);
  }

  protected startEditBonus(view: TenantView, bonus: ContractBonus): void {
    this.bonusDraft = {
      id: bonus.id,
      label: bonus.label,
      amount: bonus.amount,
      dueDate: bonus.dueDate ?? '',
      paidDate: bonus.paidDate ?? '',
    };
    this.bonusTenantId.set(view.tenant.id);
  }

  protected async saveBonus(): Promise<void> {
    const tenantId = this.bonusTenantId();
    const tenant = this.store.tenants().find((t) => t.id === tenantId);
    if (!tenant || !this.bonusDraft.label.trim() || this.bonusDraft.amount === null) return;
    // Firestore akzeptiert kein undefined – leere Datumsfelder weglassen.
    await this.store.saveContractBonus(tenant, {
      ...(this.bonusDraft.id ? { id: this.bonusDraft.id } : {}),
      label: this.bonusDraft.label.trim(),
      amount: this.bonusDraft.amount,
      ...(this.bonusDraft.dueDate ? { dueDate: this.bonusDraft.dueDate } : {}),
      ...(this.bonusDraft.paidDate ? { paidDate: this.bonusDraft.paidDate } : {}),
    });
    this.bonusTenantId.set(null);
  }

  protected async markBonusPaid(tenant: Tenant, bonus: ContractBonus): Promise<void> {
    await this.store.saveContractBonus(tenant, { ...bonus, paidDate: todayIso() });
  }

  protected async deleteBonus(tenant: Tenant, bonus: ContractBonus): Promise<void> {
    if (!confirm(`Bonus „${bonus.label}“ über ${euro(bonus.amount)} löschen?`)) return;
    await this.store.deleteContractBonus(tenant, bonus.id);
  }

  protected readonly euro = euro;
  protected readonly kwh = kwh;
  protected readonly formatMonth = formatMonth;
}
