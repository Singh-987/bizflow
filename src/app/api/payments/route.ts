import { auth } from "@/lib/auth";
import { getPaymentsForUser } from "@/lib/data/payment";
import { db } from "@/prisma/db";
import { headers } from "next/headers";

const VALID_PAYMENT_TYPES = [
    "RENT",
    "ELECTRICITY",
    "EXTRA_CHARGE",
    "SECURITY_DEPOSIT",
    "DEPOSIT_REFUND",
] as const;

function parseOptionalDateString(
    value: unknown,
    fieldName: string
): { value: string | null; error?: string } {
    if (value === undefined || value === null || value === "") {
        return { value: null };
    }
    if (typeof value !== "string") {
        return { value: null, error: `${fieldName} must be a YYYY-MM-DD string.` };
    }
    const trimmed = value.trim().slice(0, 10);
    if (
        !/^\d{4}-\d{2}-\d{2}$/.test(trimmed) ||
        Number.isNaN(Date.parse(`${trimmed}T00:00:00Z`))
    ) {
        return {
            value: null,
            error: `${fieldName} must be a valid YYYY-MM-DD date.`,
        };
    }
    return { value: trimmed };
}


export async function GET(request: Request) {
    const searchParams = new URL(request.url).searchParams;
    const requestedUnitId = Number(searchParams.get("unitId"));

    const session = await auth.api.getSession({
        headers: await headers(),
    });

    if (!session) {
        return Response.json(
            { error: "Unauthorized" },
            { status: 401 }
        );
    }

    const payments = await getPaymentsForUser(
        session.user.id,
        requestedUnitId || undefined
    );

    return Response.json(payments);
}



export async function POST(request: Request){
    const session = await auth.api.getSession({
        headers: await headers(),
    });
    if(!session){
        return Response.json(
            {error: "Unauthorized"},
            {status: 401},
        );
    }
    const body = await request.json();
    const leaseId = Number(body.leaseId);
    const amount = Number(body.amount);
    const type = body.type || body.paymentType || "RENT";

    if (!VALID_PAYMENT_TYPES.includes(type)) {
        return Response.json(
            {
                error:
                    "Payment type must be one of: " +
                    VALID_PAYMENT_TYPES.join(", ") +
                    ".",
            },
            { status: 400 }
        );
    }

    const parsedStart = parseOptionalDateString(
        body.billingPeriodStart,
        "billingPeriodStart"
    );
    if (parsedStart.error) {
        return Response.json({ error: parsedStart.error }, { status: 400 });
    }
    const parsedEnd = parseOptionalDateString(
        body.billingPeriodEnd,
        "billingPeriodEnd"
    );
    if (parsedEnd.error) {
        return Response.json({ error: parsedEnd.error }, { status: 400 });
    }
    if (parsedStart.value && parsedEnd.value && parsedEnd.value < parsedStart.value) {
        return Response.json(
            { error: "Billing period end date cannot be before start date." },
            { status: 400 }
        );
    }

    if(!leaseId){
        return Response.json(
            {error: "leaseId is required"},
            {status: 400},
        );
    }

    if(amount<=0){
        return Response.json(
            {error: "Amount should be greater than 0"},
            {status: 400}
        );
    }

    if(!body.paidOn){
        return Response.json(
            {error: "Payment date is required"},
            {status: 400},
        );
    }

    if(!body.month){
        return Response.json(
            {error: "Payment month is required"},
            {status: 400},
        );
    }

    if(!body.method){
        return Response.json(
            {error: "Payment method is required."},
            {status: 400}
        );
    }

    const lease = await db.orm.public.Lease
    .where({
        id: leaseId,
    })
    .first();

    if(!lease){
        return Response.json(
            {error: "Lease not found"},
            {status: 404}
        )
    }
    const unit = await db.orm.public.Unit
    .where({
        id: lease.unitId,
    })
    .first();

    if(!unit){
        return Response.json(
            {error: "Lease not found"},
            {status: 404}
        )
    }

    const property= await db.orm.public.Property
    .where({
        id: unit.propertyId,
        userId: session.user.id,
    })
    .first();
    if(!property){
        return Response.json(
            {error: "Lease not found"},
            {status: 404}
        )
    }
    const payment = await db.orm.public.Payment.create({
        leaseId,
        amount,
        paidOn: body.paidOn,
        month: body.month,
        method: body.method,
        paymentType:type,
        billingPeriodStart: parsedStart.value,
        billingPeriodEnd: parsedEnd.value,
        note: body.note ||null,
    });

    return Response.json(payment);
}

export async function PATCH(request: Request){
    const session=await auth.api.getSession({
        headers: await headers(),
    });
    if(!session){
        return Response.json(
            {error: "Unauthorized"},
            {status: 401}
        );
    }
    const body = await request.json();
    const paymentId = Number(body.id);
    const amount = Number(body.amount);

    if(!paymentId){
        return Response.json(
            {error: " Payment Id is required"},
            {status: 400}
        );
    }
    if(amount<=0){
        return Response.json(
            {error:"Amount should be greater than 0"},
            {status: 400},
        );
    }
    const existingPayment = await db.orm.public.Payment
        .where({id:paymentId})
        .first();

    if(!existingPayment){
        return Response.json(
            {error: "Payment not found"},
            {status: 404}
        );
    }
    const lease = await db.orm.public.Lease
        .where({
            id: existingPayment.leaseId
        })
        .first();
    if(!lease){
        return Response.json(
            {error: "Associated lease not found."},
            {status: 404}
        )
    }
    const unit = await db.orm.public.Unit
        .where({
            id: lease.unitId
        })
        .first();
    if(!unit){
        return Response.json(
            {error: "Associated unit not found"},
            {status: 404}
        );
    }
    const property = await db.orm.public.Property
        .where({
            id: unit.propertyId,
            userId: session.user.id
        })
        .first();
    if(!property){
        return Response.json(
            {error: "Unauthorized to edit this payment"},
            {status: 403}
        );
    }
    const nextPaymentType =
        body.paymentType || body.type || existingPayment.paymentType;
    if (!VALID_PAYMENT_TYPES.includes(nextPaymentType)) {
        return Response.json(
            {
                error:
                    "Payment type must be one of: " +
                    VALID_PAYMENT_TYPES.join(", ") +
                    ".",
            },
            { status: 400 }
        );
    }

    let nextBillingPeriodStart = existingPayment.billingPeriodStart ?? null;
    if (body.billingPeriodStart !== undefined) {
        const parsedStart = parseOptionalDateString(
            body.billingPeriodStart,
            "billingPeriodStart"
        );
        if (parsedStart.error) {
            return Response.json({ error: parsedStart.error }, { status: 400 });
        }
        nextBillingPeriodStart = parsedStart.value;
    }

    let nextBillingPeriodEnd = existingPayment.billingPeriodEnd ?? null;
    if (body.billingPeriodEnd !== undefined) {
        const parsedEnd = parseOptionalDateString(
            body.billingPeriodEnd,
            "billingPeriodEnd"
        );
        if (parsedEnd.error) {
            return Response.json({ error: parsedEnd.error }, { status: 400 });
        }
        nextBillingPeriodEnd = parsedEnd.value;
    }

    if (
        nextBillingPeriodStart &&
        nextBillingPeriodEnd &&
        nextBillingPeriodEnd < nextBillingPeriodStart
    ) {
        return Response.json(
            { error: "Billing period end date cannot be before start date." },
            { status: 400 }
        );
    }

    const updatepayment = await db.orm.public.Payment
        .where({
            id: paymentId
        })
        .update({
            amount,
            paidOn: body.paidOn || existingPayment.paidOn,
            month: body.month || existingPayment.month,
            method: body.method || existingPayment.method,
            paymentType: nextPaymentType,
            billingPeriodStart: nextBillingPeriodStart,
            billingPeriodEnd: nextBillingPeriodEnd,
            note: body.note!== undefined? body.note :existingPayment.note,
            editNotes: body.editNotes || null, 
        });
    return Response.json(updatepayment);
}