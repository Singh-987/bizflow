import AppShell from "@/components/layout/AppShell";
import LeaseHighlight from "@/components/LeaseHighlight";
import PaymentsLedger from "@/components/PaymentsLedger";
import PaymentsPageForm from "@/components/PaymentPageForm";
import { auth } from "@/lib/auth";
import { getPaymentsForUser } from "@/lib/data/payment";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

const formatCurrency = (amount: number | string | null | undefined) =>
  `₹${Number(amount ?? 0).toLocaleString("en-IN")}`;

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ highlight?: string }>;
}) {
  const params = await searchParams;
  const highlightId = params.highlight ?? null;

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  const rawPayments = await getPaymentsForUser(session.user.id);
  const payments = Array.isArray(rawPayments) ? rawPayments : [];

  const sortedPayments = [...payments].sort(
    (a: any, b: any) =>
      new Date(b.payment?.paidOn ?? 0).getTime() -
      new Date(a.payment?.paidOn ?? 0).getTime()
  );

  const totalReceived = payments.reduce(
    (total: number, item: any) =>
      item.payment?.paymentType === "DEPOSIT_REFUND"
        ? total
        : total + Number(item.payment?.amount ?? 0),
    0
  );

  const rentPaymentsCount = payments.filter(
    (item: any) => item.payment?.paymentType === "RENT"
  ).length;

  const electricityPaymentsCount = payments.filter(
    (item: any) => item.payment?.paymentType === "ELECTRICITY"
  ).length;

  return (
    <AppShell>
      <LeaseHighlight targetId={highlightId} />

      <main className="mx-auto w-full max-w-6xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
            Payments
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Track rent, security deposits, and electricity receipts across your properties.
          </p>
        </div>

        {/* Record Payment Form Component */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <PaymentsPageForm />
        </div>

        {/* Metric Cards */}
        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
              Total Received
            </p>
            <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
              {formatCurrency(totalReceived)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
              Rent Payments
            </p>
            <p className="mt-2 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {rentPaymentsCount}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
              Electricity Payments
            </p>
            <p className="mt-2 text-2xl font-bold text-amber-600 dark:text-amber-400">
              {electricityPaymentsCount}
            </p>
          </div>
        </section>

        {/* Payment History List */}
        <PaymentsLedger payments={sortedPayments} />
      </main>
    </AppShell>
  );
}