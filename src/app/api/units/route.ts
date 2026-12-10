import { db } from "@/prisma/db";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { calculateLeaseDues } from "@/lib/data/dues";
import { compareNatural } from "@/lib/utils";

type UnitDuesSummary = {
    rentPending: number;
    electricityPending: number;
    extraChargesPending: number;
    totalPending: number;
    overdueMonths: number;
} | null;

async function attachDuesToUnits<T extends { id: number; status: string }>(
    units: T[]
): Promise<(T & { dues: UnitDuesSummary })[]> {
    const occupiedUnitIds = units
        .filter((u) => u.status === "OCCUPIED")
        .map((u) => u.id);

    if (occupiedUnitIds.length === 0) {
        return units.map((u) => ({ ...u, dues: null }));
    }

    const unitLeases = await db.orm.public.Lease.where((l) =>
        l.unitId.in(occupiedUnitIds)
    ).all();

    const activeLeases = unitLeases.filter((l) => l.status === "ACTIVE");
    if (activeLeases.length === 0) {
        return units.map((u) => ({ ...u, dues: null }));
    }

    const activeLeaseIds = activeLeases.map((l) => l.id);
    const activeLeaseByUnitId = new Map(activeLeases.map((l) => [l.unitId, l]));

    const [rentChanges, rentAdjustments, electricityBills, payments] =
        await Promise.all([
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
        ]);

    const groupByLease = <R extends { leaseId: number }>(rows: R[]) => {
        const map = new Map<number, R[]>();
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

    return units.map((unit) => {
        if (unit.status !== "OCCUPIED") {
            return { ...unit, dues: null };
        }
        const activeLease = activeLeaseByUnitId.get(unit.id);
        if (!activeLease) {
            return { ...unit, dues: null };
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
            ...unit,
            dues: {
                rentPending: calculated.rentPending,
                electricityPending: calculated.electricityPending,
                extraChargesPending: calculated.extraChargesPending,
                totalPending: calculated.totalPending,
                overdueMonths: calculated.overdueMonths,
            },
        };
    });
}

export async function GET(request: Request){
    const session= await auth.api.getSession({
        headers: await headers(),
    });

    if(!session){
        return Response.json(
            {error: "Unauthorized"},
            {status: 401}
        );
    }

    const {searchParams}= new URL(request.url);
    const unitId = searchParams.get("unitId");
    const propertyId = Number(searchParams.get("propertyId"));
    if(unitId){
        const unit = await db.orm.public.Unit
            .where({
                id: Number(unitId),
            })
            .first();
        if(!unit){
            return Response.json(
                {error: "Unit not found."},
                {status: 404}
            );
        }
        const property = await db.orm.public.Property
            .where({
                id: unit.propertyId,
                userId: session.user.id,
            })
            .first();
        if(!property){
            return Response.json(
                {error: "Unit not found."},
                {status: 404}
            );
        }
        const [unitWithDues] = await attachDuesToUnits([unit]);
        return Response.json(unitWithDues);
    }
    if(!propertyId){
        return Response.json(
            {error: "PropertyId is required"},
            {status: 400}
        );
    }

    const property= await db.orm.public.Property
    .where({
        id:propertyId,
        userId:session.user.id,
    })
    .first();

    if(!property){
        return Response.json(
            {error:"Property not found"},
            {status: 404}
        );
    }
    const units= await db.orm.public.Unit
    .where({
        propertyId,
    })
    .all();

    units.sort((a, b) => compareNatural(a.number, b.number));

    const unitsWithDues = await attachDuesToUnits(units);
    return Response.json(unitsWithDues);
}

export async function POST(request: Request){
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    if(!session){
        return Response.json(
            {error: "Unauthorized"},
            {status: 401}
        );
    }

    const body = await request.json();
    const propertyId= Number(body.propertyId);

    if(!propertyId){
        return Response.json(
            {error: "propertyId is required"},
            {status: 400}
        );
    }

    const property= await db.orm.public.Property
    .where({
        id: propertyId,
        userId: session.user.id,
    })
    .first();

    if(!property){
        return Response.json(
            {error: "Property not found"},
            {status: 404}
        );
    }
    const unitNumber = Number(body.number);
    if (!Number.isInteger(unitNumber) || unitNumber <= 0) {
        return Response.json(
            { error: "Unit number must be a positive integer." },
            { status: 400 }
        );
    }
    if (typeof body.type !== "string" || !body.type.trim()) {
        return Response.json(
            { error: "Unit type is required." },
            { status: 400 }
        );
    }
    const unitRent = Number(body.rent);
    if (!Number.isFinite(unitRent) || unitRent <= 0) {
        return Response.json(
            { error: "Rent must be a positive number." },
            { status: 400 }
        );
    }
    const VALID_UNIT_STATUSES = ["VACANT", "OCCUPIED", "MAINTENANCE"];
    if (!body.status || !VALID_UNIT_STATUSES.includes(body.status)) {
        return Response.json(
            { error: "Unit status must be one of: " + VALID_UNIT_STATUSES.join(", ") + "." },
            { status: 400 }
        );
    }

    const initialMeterReading =
        body.initialMeterReading === undefined ||
        body.initialMeterReading === null ||
        body.initialMeterReading === ""
            ? 0
            : Number(body.initialMeterReading);
    if (!Number.isFinite(initialMeterReading) || initialMeterReading < 0) {
        return Response.json(
            { error: "Initial meter reading must be a non-negative number." },
            { status: 400 }
        );
    }

    const existingUnit = await db.orm.public.Unit
        .where({
            propertyId,
            number: unitNumber,
        })
        .first();
    if (existingUnit) {
        return Response.json(
            { error: "Unit " + unitNumber + " already exists in this property." },
            { status: 400 }
        );
    }
    const unit = await db.orm.public.Unit.create({
        number: unitNumber,
        _type: body.type.trim(),
        rent: unitRent,
        status: body.status,
        initialMeterReading,
        propertyId,
    });

    return Response.json(unit);

}
export async function PATCH(request:Request){
    const session = await auth.api.getSession({
        headers: await headers(),
    });
    if(!session){
        return Response.json(
            {error: "Unauthorized"},
            {status: 401},
        );
    }

    const body= await request.json();
    const unitId= Number(body.unitId);
    if(!unitId){
        return Response.json(
            {error: "unitId is required"},
            {status: 400},
        );
    }
    const unit= await db.orm.public.Unit
    .where({
        id: unitId,
    })
    .first();
    if(!unit){
        return Response.json(
            {error: "Unit not found"},
            {status: 404},
        );
    }
    const property = await db.orm.public.Property
    .where({
        id: unit.propertyId,
        userId: session.user.id,
    })
    .first();
    if(!property){
        return Response.json(
            {error: "Unit not found"},
            {status: 404},
        );
    }
    if(!body.number || !body.type || !body.rent || !body.status){
        return Response.json(
            {error: "Unit number, its type, rent and its status are required"},
            {status: 400}
        )
    }
    const initialMeterReading =
        body.initialMeterReading === undefined
            ? (unit.initialMeterReading ?? 0)
            : body.initialMeterReading === null || body.initialMeterReading === ""
                ? 0
                : Number(body.initialMeterReading);
    if (!Number.isFinite(initialMeterReading) || initialMeterReading < 0) {
        return Response.json(
            { error: "Initial meter reading must be a non-negative number." },
            { status: 400 }
        );
    }
    const existingUnit = await db.orm.public.Unit
    .where({
        propertyId: unit.propertyId,
        number: body.number,
    })
    .all();
    const duplicateUnit = existingUnit.find((existing)=> existing.id !== unitId);
    if(duplicateUnit){
        return Response.json(
            {error: `Unit ${body.number} already exists in this property.`},
            {status: 400}
        )
    }
    await db.orm.public.Unit
    .where({
        id: unitId
    })
    .update({
        number: body.number,
        _type: body.type,
        rent: body.rent,
        status: body.status,
        initialMeterReading,
    });
    return Response.json({
        updated: true,
        unitId,
        number: body.number,
        type: body.type,
        rent: body.rent,
        status: body.status,
        initialMeterReading,
    });
}

export async function DELETE(request: Request){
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
    const unitId= Number(body.unitId);
    if(!unitId){
        return Response.json(
            {error: "unitId is required"},
            {status: 400}
        );
    }
    const unit= await db.orm.public.Unit
    .where({
        id: unitId,
    })
    .first();
    if(!unit){
        return Response.json(
            {error: "Unit not found"},
            {status: 404}
        );
    }
    const property= await db.orm.public.Property
    .where({
        id: unit.propertyId,
        userId: session.user.id,
    })
    .first();
    if(!property){
        return Response.json(
            {error:"Unit not found"},
            {status: 404}
        )
    }
    await db.orm.public.Unit
    .where({
        id: unitId,
    })
    .delete()
    return Response.json({
        deleted: true,
        unitId
    })
}