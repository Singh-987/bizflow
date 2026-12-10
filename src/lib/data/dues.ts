import "server-only";

export type LeaseRentChangeInput = {
  oldRent: number;
  newRent: number;
  effectiveMonth: string;
};

export type RentAdjustmentInput = {
  month: string;
  amount: number;
  reason?: string | null;
};

export type ElectricityBillInput = {
  month?: string;
  electricityBill: number;
};

export type LeasePaymentInput = {
  amount: number;
  paymentType: string;
  month?: string;
  note?: string | null;
};

export type LeaseDuesInput = {
  agreementStartsOn: string | Date;
  agreementEndsOn?: string | Date | null;
  status: string;
  rent: number;
  openingRentDue?: number | null;
  openingElectricityDue?: number | null;
  rentChanges?: LeaseRentChangeInput[];
  rentAdjustments?: RentAdjustmentInput[];
  electricityBills?: ElectricityBillInput[];
  payments?: LeasePaymentInput[];
  referenceMonth?: string;
};

export type LeaseDuesResult = {
  rentAccrued: number;
  rentPending: number;
  electricityPending: number;
  extraChargesPending: number;
  totalPending: number;
  overdueMonths: number;
  depositNetHeld: number;
  effectiveCurrentRent: number;
};

function getCurrentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function toYearMonth(value: string | Date | null | undefined): string | null {
  if (!value) return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}`;
  }

  const trimmed = value.trim();
  const match = /^(\d{4}-\d{2})/.exec(trimmed);
  if (match) return match[1];

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}`;
}

function listYearMonthsInclusive(startMonth: string, endMonth: string): string[] {
  if (startMonth > endMonth) return [];

  const [startYearStr, startMonthStr] = startMonth.split("-");
  const [endYearStr, endMonthStr] = endMonth.split("-");
  let year = Number(startYearStr);
  let month = Number(startMonthStr);
  const endYear = Number(endYearStr);
  const endM = Number(endMonthStr);

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(endYear) ||
    !Number.isInteger(endM)
  ) {
    return [];
  }

  const months: string[] = [];
  while (year < endYear || (year === endYear && month <= endM)) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/**
 * Resolves the effective monthly rent for a given `"YYYY-MM"` month using
 * `LeaseRentChange` history: months >= `effectiveMonth` use `newRent` (taking
 * the latest applicable change), and months before the first change use `oldRent`.
 */
export function getEffectiveRentForMonth(
  month: string,
  baseRent: number,
  rentChanges: LeaseRentChangeInput[] = []
): number {
  if (!rentChanges.length) {
    return Number(baseRent) || 0;
  }

  const sorted = [...rentChanges].sort((a, b) =>
    a.effectiveMonth.localeCompare(b.effectiveMonth)
  );

  if (month < sorted[0].effectiveMonth) {
    return Number(sorted[0].oldRent) || 0;
  }

  let effective = Number(sorted[0].newRent) || 0;
  for (const change of sorted) {
    if (change.effectiveMonth <= month) {
      effective = Number(change.newRent) || 0;
    } else {
      break;
    }
  }

  return effective;
}

/**
 * Computes accrued rent, pending rent/electricity dues, overdue month count,
 * and net security deposit held for a lease.
 */
export function calculateLeaseDues(input: LeaseDuesInput): LeaseDuesResult {
  const currentMonth = input.referenceMonth ?? getCurrentYearMonth();
  const startMonth = toYearMonth(input.agreementStartsOn);
  const leaseEndMonth = toYearMonth(input.agreementEndsOn);

  const rentChanges = input.rentChanges ?? [];
  const rentAdjustments = input.rentAdjustments ?? [];
  const electricityBills = input.electricityBills ?? [];
  const payments = input.payments ?? [];

  const effectiveCurrentRent = getEffectiveRentForMonth(
    currentMonth,
    input.rent,
    rentChanges
  );

  let accruedMonths: string[] = [];
  if (startMonth && input.status !== "UPCOMING" && startMonth <= currentMonth) {
    const endMonth =
      leaseEndMonth && leaseEndMonth < currentMonth ? leaseEndMonth : currentMonth;
    accruedMonths = listYearMonthsInclusive(startMonth, endMonth);
  }

  const waiversByMonth = new Map<string, number>();
  let totalWaivers = 0;
  let extraChargesAccrued = 0;
  for (const adj of rentAdjustments) {
    const amount = Number(adj.amount) || 0;
    if (amount < 0) {
      const waiver = Math.abs(amount);
      totalWaivers += waiver;
      waiversByMonth.set(
        adj.month,
        (waiversByMonth.get(adj.month) ?? 0) + waiver
      );
    } else if (amount > 0) {
      extraChargesAccrued += amount;
    }
  }

  let rentAccrued = 0;
  for (const month of accruedMonths) {
    rentAccrued += getEffectiveRentForMonth(month, input.rent, rentChanges);
  }

  const openingRentDue = Math.max(0, Number(input.openingRentDue) || 0);
  const openingElectricityDue = Math.max(
    0,
    Number(input.openingElectricityDue) || 0
  );

  let rentPaid = 0;
  let electricityPaid = 0;
  let extraChargesPaid = 0;
  let depositReceived = 0;
  let depositRefunded = 0;

  for (const payment of payments) {
    const amount = Number(payment.amount) || 0;
    switch (payment.paymentType) {
      case "RENT":
        rentPaid += amount;
        break;
      case "ELECTRICITY":
        electricityPaid += amount;
        break;
      case "EXTRA_CHARGE":
      case "FINE":
      case "OTHER":
        extraChargesPaid += amount;
        break;
      case "SECURITY_DEPOSIT":
        depositReceived += amount;
        break;
      case "DEPOSIT_REFUND":
        depositRefunded += amount;
        break;
      default:
        break;
    }
  }

  let rentPending = Math.max(0, rentAccrued + openingRentDue - rentPaid);

  const electricityBilled = electricityBills.reduce(
    (sum, bill) => sum + Math.max(0, Number(bill.electricityBill) || 0),
    0
  );
  let electricityPending = Math.max(
    0,
    electricityBilled + openingElectricityDue - electricityPaid
  );

  let extraChargesPending = Math.max(
    0,
    extraChargesAccrued - extraChargesPaid
  );

  let remainingWaiver = totalWaivers;
  if (remainingWaiver > 0) {
    const appliedToRent = Math.min(rentPending, remainingWaiver);
    rentPending -= appliedToRent;
    remainingWaiver -= appliedToRent;
  }
  if (remainingWaiver > 0) {
    const appliedToElectricity = Math.min(electricityPending, remainingWaiver);
    electricityPending -= appliedToElectricity;
    remainingWaiver -= appliedToElectricity;
  }
  if (remainingWaiver > 0) {
    const appliedToExtra = Math.min(extraChargesPending, remainingWaiver);
    extraChargesPending -= appliedToExtra;
    remainingWaiver -= appliedToExtra;
  }

  const totalPending = rentPending + electricityPending + extraChargesPending;
  const depositNetHeld = depositReceived - depositRefunded;

  // Compute overdue months chronologically (FIFO against opening rent due, then each month)
  let overdueMonths = 0;
  if (rentPending > 0 && accruedMonths.length > 0) {
    const accruedSet = new Set(accruedMonths);
    let unallocatedWaivers = 0;
    for (const [month, amount] of waiversByMonth.entries()) {
      if (!accruedSet.has(month)) {
        unallocatedWaivers += amount;
      }
    }

    let creditRemaining = rentPaid + unallocatedWaivers - openingRentDue;
    for (const month of accruedMonths) {
      const monthRent = getEffectiveRentForMonth(month, input.rent, rentChanges);
      const monthWaiver = waiversByMonth.get(month) ?? 0;
      const monthNetDue = Math.max(0, monthRent - monthWaiver);

      if (monthNetDue <= 0) continue;

      if (creditRemaining >= monthNetDue) {
        creditRemaining -= monthNetDue;
      } else {
        creditRemaining = 0;
        overdueMonths += 1;
      }
    }
  }

  return {
    rentAccrued,
    rentPending,
    electricityPending,
    extraChargesPending,
    totalPending,
    overdueMonths,
    depositNetHeld,
    effectiveCurrentRent,
  };
}
