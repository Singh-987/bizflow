import { db } from "@/prisma/db";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { isDemoUser } from "@/lib/demoGuard";
import { calculateLeaseDues } from "@/lib/data/dues";
import { compareNatural } from "@/lib/utils";

export async function GET(){
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    if(!session){
        return Response.json(
            {error: "Unauthorized"},
            {status: 401}
        );
    }

    const [tenants, properties] = await Promise.all([
        db.orm.public.Tenant
            .where({ userId: session.user.id })
            .all(),
        db.orm.public.Property
            .where({ userId: session.user.id })
            .all(),
    ]);

    if (tenants.length === 0) {
        return Response.json([]);
    }

    if (properties.length === 0) {
        return Response.json(
            tenants.map((tenant) => ({
                ...tenant,
                activeLease: null,
                dues: null,
            }))
        );
    }

    const propertyIds = properties.map((p) => p.id);
    const propertyMap = new Map(properties.map((p) => [p.id, p]));

    const units = await db.orm.public.Unit
        .where((u) => u.propertyId.in(propertyIds))
        .all();

    if (units.length === 0) {
        return Response.json(
            tenants.map((tenant) => ({
                ...tenant,
                activeLease: null,
                dues: null,
            }))
        );
    }

    const unitIds = units.map((u) => u.id);
    const unitMap = new Map(units.map((u) => [u.id, u]));

    const allLeases = await db.orm.public.Lease
        .where((l) => l.unitId.in(unitIds))
        .all();

    const activeLeases = allLeases.filter((l) => l.status === "ACTIVE");
    const activeLeaseByTenantId = new Map(
        activeLeases.map((l) => [l.tenantId, l])
    );

    const activeLeaseIds = activeLeases.map((l) => l.id);

    const [rentChanges, rentAdjustments, electricityBills, payments] =
        activeLeaseIds.length > 0
            ? await Promise.all([
                  db.orm.public.LeaseRentChange.where((c) =>
                      c.leaseId.in(activeLeaseIds)
                  ).all(),
                  db.orm.public.RentAdjustment.where((a) =>
                      a.leaseId.in(activeLeaseIds)
                  ).all(),
                  db.orm.public.ElectricityReading.where((e) =>
                      e.leaseId.in(activeLeaseIds)
                  ).all(),
                  db.orm.public.Payment.where((p) =>
                      p.leaseId.in(activeLeaseIds)
                  ).all(),
              ])
            : [[], [], [], []];

    const groupByLease = <T extends { leaseId: number }>(rows: T[]) => {
        const map = new Map<number, T[]>();
        for (const row of rows) {
            const list = map.get(row.leaseId) ?? [];
            list.push(row);
            map.set(row.leaseId, list);
        }
        return map;
    };

    const rentChangesByLease = groupByLease(rentChanges);
    const adjustmentsByLease = groupByLease(rentAdjustments);
    const billsByLease = groupByLease(electricityBills);
    const paymentsByLease = groupByLease(payments);

    const enrichedTenants = tenants.map((tenant) => {
        const activeLease = activeLeaseByTenantId.get(tenant.id);
        if (!activeLease) {
            return {
                ...tenant,
                activeLease: null,
                dues: null,
            };
        }

        const unit = unitMap.get(activeLease.unitId);
        const property = unit ? propertyMap.get(unit.propertyId) : undefined;
        if (!unit || !property) {
            return {
                ...tenant,
                activeLease: null,
                dues: null,
            };
        }

        const calculated = calculateLeaseDues({
            agreementStartsOn: activeLease.agreementStartsOn,
            agreementEndsOn: activeLease.agreementEndsOn,
            status: activeLease.status,
            rent: activeLease.rent,
            openingRentDue: activeLease.openingRentDue,
            openingElectricityDue: activeLease.openingElectricityDue,
            rentChanges: rentChangesByLease.get(activeLease.id) ?? [],
            rentAdjustments: adjustmentsByLease.get(activeLease.id) ?? [],
            electricityBills: billsByLease.get(activeLease.id) ?? [],
            payments: paymentsByLease.get(activeLease.id) ?? [],
        });

        return {
            ...tenant,
            activeLease: {
                leaseId: activeLease.id,
                propertyName: property.name,
                unitNumber: unit.number,
            },
            dues: {
                rentPending: calculated.rentPending,
                electricityPending: calculated.electricityPending,
                extraChargesPending: calculated.extraChargesPending,
                totalPending: calculated.totalPending,
                overdueMonths: calculated.overdueMonths,
            },
        };
    });

    enrichedTenants.sort((a, b) => {
        if (a.activeLease && b.activeLease) {
            const propDiff = compareNatural(
                a.activeLease.propertyName,
                b.activeLease.propertyName
            );
            if (propDiff !== 0) return propDiff;

            const unitDiff = compareNatural(
                a.activeLease.unitNumber,
                b.activeLease.unitNumber
            );
            if (unitDiff !== 0) return unitDiff;
        } else if (a.activeLease) {
            return -1;
        } else if (b.activeLease) {
            return 1;
        }

        return compareNatural(a.name, b.name);
    });

    return Response.json(enrichedTenants);
}

export async function POST(request: Request){
    const session= await auth.api.getSession({
        headers: await headers(),
    });

    if(!session){
        return Response.json(
            {error: "Unauthorized"},
            {status: 401}
        );
    }

    const body = await request.json();

    if (typeof body.name !== "string" || !body.name.trim()) {
        return Response.json(
            { error: "Name is required." },
            { status: 400 },
        );
    }
    if (typeof body.phone !== "string" || !body.phone.trim()) {
        return Response.json(
            { error: "Phone number is required." },
            { status: 400 },
        );
    }

    const tenant = await db.orm.public.Tenant.create({
        name: body.name.trim(),
        phone: body.phone.trim(),
        alternatePhone: typeof body.alternatePhone === "string" ? body.alternatePhone.trim() : "",
        email: body.email || null,
        govtId: body.govtId || null,
        govtIdFile: body.govtIdFile || null,
        userId: session.user.id,
    });

   return Response.json(tenant);
}

export async function PATCH(request: Request){
    const session= await auth.api.getSession({
        headers: await headers(),
    });
    if(!session){
        return Response.json(
            {error: "Unauthorized"},
            {status: 401},
        );
    }

    const body= await request.json();
    const tenantId= Number(body.tenantId);
    if(!tenantId){
        return Response.json(
            {error: "tenantId is required."},
            {status: 400},
        );
    }
    const tenant= await db.orm.public.Tenant
    .where({
        userId: session.user.id,
        id: tenantId,
    })
    .first();
    if(!tenant){
        return Response.json(
            {error: "No tenant found"},
            {status: 404},
        );
    }
    if(!body.name || !body.phone){
        return Response.json(
            {error: "Name and Phone number are required"},
            {status: 400},
        );
    }
    await db.orm.public.Tenant
    .where({
        id: tenantId,
    })
    .update({
        name: body.name,
        phone: body.phone,
        alternatePhone: body.alternatePhone,
        email: body.email || null,
        govtId: body.govtId || null,
        govtIdFile: body.govtIdFile ||null,
    })
    return Response.json({
        updated: true,
        name: body.name,
        phone: body.phone,
        alternatePhone: body.alternatePhone,
        email: body.email,
        govtId: body.govtId,
        govtIdFile: body.govtIdFile,
        tenantId,
    });
}

export async function DELETE(request: Request) {
    const session= await auth.api.getSession({
        headers: await headers(),
    });
    if(!session){
        return Response.json(
            {error: "Unauthorized"},
            {status: 401},
        );
    }
    if (isDemoUser(session.user.email)) {
        return Response.json(
            {
                error: "Deleting records is disabled in the live demo.",
                code: "DEMO_MODE_RESTRICTED",
            },
            { status: 403 },
        );
    }
    const body= await request.json();
    const tenantId= Number(body.tenantId);
    if(!tenantId){
        return Response.json(
            {error: "tenantId is required"},
            {status: 400},
        );
    }
    const tenant= await db.orm.public.Tenant
    .where({
        id: tenantId,
        userId: session.user.id,
    })
    .first();
    if(!tenant){
        return Response.json(
            {error: "NO tenant found"},
            {status: 404},
        );
    }
    await db.orm.public.Tenant
    .where({
        id: tenantId,
    })
    .delete();
    return Response.json({
        deleted: true,
        tenantId,
    });
}