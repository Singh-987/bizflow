import "server-only";
import { db } from "@/prisma/db";
import { calculateLeaseDues, type LeaseDuesResult } from "@/lib/data/dues";
import { compareNatural } from "@/lib/utils";

function getTodayDate() {
  const now = new Date();
  return (
    `${now.getFullYear()}-` +
    `${String(now.getMonth() + 1).padStart(2, "0")}-` +
    `${String(now.getDate()).padStart(2, "0")}`
  );
}

export type LeaseMemberItem = {
  id: number;
  leaseId: number;
  name: string;
  relationship: string | null;
  phone: string | null;
  govtId: string | null;
  createdAt: string;
};

export type LeaseRentChangeItem = {
  id: number;
  leaseId: number;
  oldRent: number;
  newRent: number;
  effectiveMonth: string;
  note: string | null;
  createdAt: string;
};

export type RentAdjustmentItem = {
  id: number;
  leaseId: number;
  month: string;
  amount: number;
  reason: string | null;
  createdAt: string;
};

export type LeaseListItem = {
  id: number;
  tenant: {
    id: number;
    name: string;
    phone: string;
  };
  property: {
    id: number;
    name: string;
  };
  unit: {
    id: number;
    number: number;
    type: string;
  };
  agreementStartsOn: string;
  agreementEndsOn: string | null;
  rent: number;
  securityDeposit: number;
  openingRentDue: number;
  openingElectricityDue: number;
  status: string;
  members: LeaseMemberItem[];
  rentChanges: LeaseRentChangeItem[];
  rentAdjustments: RentAdjustmentItem[];
  dues: LeaseDuesResult;
};

export async function getLeasesForUser(userId: string): Promise<LeaseListItem[]> {
  const [properties, allTenants] = await Promise.all([
    db.orm.public.Property.where({ userId }).all(),
    db.orm.public.Tenant.where({ userId }).all(),
  ]);

  if (!properties.length) return [];

  const propertyIds = properties.map((p) => p.id);
  const propertyMap = new Map(properties.map((p) => [p.id, p]));
  const tenantMap = new Map(allTenants.map((t) => [t.id, t]));

  const units = await db.orm.public.Unit.where((unit) =>
    unit.propertyId.in(propertyIds)
  ).all();

  if (!units.length) return [];

  const unitIds = units.map((u) => u.id);
  const unitMap = new Map(units.map((u) => [u.id, u]));

  const unitLeases = await db.orm.public.Lease.where((lease) =>
    lease.unitId.in(unitIds)
  ).all();

  if (!unitLeases.length) return [];

  const leaseIds = unitLeases.map((l) => l.id);
  const [allMembers, allRentChanges, allRentAdjustments, allElectricityBills, allPayments] =
    await Promise.all([
      db.orm.public.LeaseMember.where((m) => m.leaseId.in(leaseIds)).all(),
      db.orm.public.LeaseRentChange.where((c) => c.leaseId.in(leaseIds)).all(),
      db.orm.public.RentAdjustment.where((a) => a.leaseId.in(leaseIds)).all(),
      db.orm.public.ElectricityReading.where((e) => e.leaseId.in(leaseIds)).all(),
      db.orm.public.Payment.where((p) => p.leaseId.in(leaseIds)).all(),
    ]);

  const groupByLease = <T extends { leaseId: number }>(rows: T[]) => {
    const map = new Map<number, T[]>();
    for (const row of rows) {
      const list = map.get(row.leaseId) ?? [];
      list.push(row);
      map.set(row.leaseId, list);
    }
    return map;
  };

  const membersByLease = groupByLease(allMembers);
  const rentChangesByLease = groupByLease(allRentChanges);
  const adjustmentsByLease = groupByLease(allRentAdjustments);
  const billsByLease = groupByLease(allElectricityBills);
  const paymentsByLease = groupByLease(allPayments);

  const today = getTodayDate();
  const leasesToActivate: number[] = [];
  const unitsToOccupy: number[] = [];
  const leasesToEnd: number[] = [];
  const leases: LeaseListItem[] = [];

  for (const lease of unitLeases) {
    const unit = unitMap.get(lease.unitId);
    const tenant = tenantMap.get(lease.tenantId);
    if (!unit || !tenant) continue;

    const property = propertyMap.get(unit.propertyId);
    if (!property) continue;

    let currentStatus = lease.status;

    if (currentStatus === "UPCOMING" && lease.agreementStartsOn.slice(0, 10) <= today) {
      currentStatus = "ACTIVE";
      leasesToActivate.push(lease.id);
      unitsToOccupy.push(unit.id);
    } else if (
      currentStatus === "ACTIVE" &&
      lease.agreementEndsOn &&
      lease.agreementEndsOn.slice(0, 10) <= today
    ) {
      currentStatus = "ENDED";
      leasesToEnd.push(lease.id);
    }

    const members = membersByLease.get(lease.id) ?? [];
    const rentChanges = rentChangesByLease.get(lease.id) ?? [];
    const rentAdjustments = adjustmentsByLease.get(lease.id) ?? [];
    const electricityBills = billsByLease.get(lease.id) ?? [];
    const payments = paymentsByLease.get(lease.id) ?? [];

    const dues = calculateLeaseDues({
      agreementStartsOn: lease.agreementStartsOn,
      agreementEndsOn: lease.agreementEndsOn,
      status: currentStatus,
      rent: lease.rent,
      openingRentDue: lease.openingRentDue,
      openingElectricityDue: lease.openingElectricityDue,
      rentChanges,
      rentAdjustments,
      electricityBills,
      payments,
    });

    leases.push({
      id: lease.id,
      tenant: { id: tenant.id, name: tenant.name, phone: tenant.phone },
      property: { id: property.id, name: property.name },
      unit: { id: unit.id, number: unit.number, type: unit._type },
      agreementStartsOn: lease.agreementStartsOn,
      agreementEndsOn: lease.agreementEndsOn,
      rent: lease.rent,
      securityDeposit: lease.securityDeposit,
      openingRentDue: lease.openingRentDue,
      openingElectricityDue: lease.openingElectricityDue,
      status: currentStatus,
      members,
      rentChanges,
      rentAdjustments,
      dues,
    });
  }

  // Await pending updates before resolving so the serverless function exits cleanly
  const updates = [];
  if (leasesToActivate.length) {
    updates.push(
      db.orm.public.Lease.where((l) => l.id.in(leasesToActivate)).update({ status: "ACTIVE" })
    );
  }
  if (unitsToOccupy.length) {
    updates.push(
      db.orm.public.Unit.where((u) => u.id.in(unitsToOccupy)).update({ status: "OCCUPIED" })
    );
  }
  if (leasesToEnd.length) {
    updates.push(
      db.orm.public.Lease.where((l) => l.id.in(leasesToEnd)).update({ status: "ENDED" })
    );
  }
  if (updates.length) {
    await Promise.allSettled(updates);
  }

  const statusOrder: Record<string, number> = {
    ACTIVE: 1,
    UPCOMING: 2,
    ENDED: 3,
  };

  leases.sort((a, b) => {
    const propertyDiff = compareNatural(a.property.name, b.property.name);
    if (propertyDiff !== 0) return propertyDiff;

    const unitDiff = compareNatural(a.unit.number, b.unit.number);
    if (unitDiff !== 0) return unitDiff;

    const statusDiff =
      (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99);
    if (statusDiff !== 0) return statusDiff;

    return (
      new Date(b.agreementStartsOn).getTime() -
      new Date(a.agreementStartsOn).getTime()
    );
  });

  return leases;
}

// Add direct server fetcher for electric bills to avoid client waterfalls
export async function getElectricityBillsForUser(userId: string) {
  try {
    const properties = await db.orm.public.Property.where({ userId }).all();
    if (!properties.length) return [];
    const propertyIds = properties.map((p) => p.id);

    const units = await db.orm.public.Unit.where((u) => u.propertyId.in(propertyIds)).all();
    if (!units.length) return [];
    const unitIds = units.map((u) => u.id);

    const leases = await db.orm.public.Lease.where((l) => l.unitId.in(unitIds)).all();
    if (!leases.length) return [];
    const leaseIds = leases.map((l) => l.id);

    const bills = await db.orm.public.ElectricityReading.where((b) =>
      b.leaseId.in(leaseIds)
    ).all();

    bills.sort(
      (a, b) =>
        b.month.localeCompare(a.month) ||
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() ||
        Number(b.id) - Number(a.id)
    );

    return bills;
  } catch (error) {
    console.error("[getElectricityBillsForUser Error]", error);
    return [];
  }
}