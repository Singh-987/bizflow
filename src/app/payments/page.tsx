import AppShell from "@/components/layout/AppShell";
import LeaseHighlight from "@/components/LeaseHighlight";
import PaymentsLedger from "@/components/PaymentsLedger";
import PaymentsPageForm from "@/components/PaymentPageForm";
import { auth } from "@/lib/auth";
import { getPaymentsForUser } from "@/lib/data/payment";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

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

        {/* Payment History List & Filtered Metric Cards */}
        <PaymentsLedger payments={sortedPayments} />
      </main>
    </AppShell>
  );
}