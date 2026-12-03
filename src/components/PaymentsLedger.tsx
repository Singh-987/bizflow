"use client";

import EditPaymentModal from "@/components/EditPayment";
import { formatDate } from "@/lib/utils";
import { useMemo, useState } from "react";

const formatCurrency = (amount: number | string | null | undefined) =>
  `₹${Number(amount ?? 0).toLocaleString("en-IN")}`;

const formatMonthLabel = (monthStr: string | null | undefined) => {
  if (!monthStr) return "-";
  const [year, monthPart] = monthStr.split("-");
  const monthIndex = Number(monthPart) - 1;
  if (!year || Number.isNaN(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    return monthStr;
  }
  return new Date(Number(year), monthIndex, 1).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });
};

const getPaymentTypeBadge = (type: string) => {
  switch (type?.toUpperCase()) {
    case "RENT":
      return "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800";
    case "ELECTRICITY":
      return "bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800";
    case "EXTRA_CHARGE":
      return "bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-950 dark:text-purple-300 dark:border-purple-800";
    case "DEPOSIT_REFUND":
      return "bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-800";
    default:
      return "bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800";
  }
};

export default function PaymentsLedger({
  payments,
}: {
  payments: any[];
}) {
  const [currentMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);

  const availableMonths = useMemo(() => {
    const months = new Set<string>([currentMonth]);
    for (const item of payments) {
      if (item?.payment?.month) {
        months.add(String(item.payment.month));
      }
    }
    return [...months].sort((a, b) => b.localeCompare(a));
  }, [payments, currentMonth]);

  const filteredPayments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return payments.filter((item) => {
      if (selectedMonth !== "ALL" && item?.payment?.month !== selectedMonth) {
        return false;
      }
      if (!query) return true;

      const tenantName = String(item?.tenant?.name ?? "").toLowerCase();
      const propertyName = String(item?.property?.name ?? "").toLowerCase();
      const unitNumber = String(item?.unit?.number ?? "").toLowerCase();
      const method = String(item?.payment?.method ?? "").toLowerCase();
      const paymentType = String(item?.payment?.paymentType ?? "").toLowerCase();
      const note = String(item?.payment?.note ?? "").toLowerCase();

      return (
        tenantName.includes(query) ||
        propertyName.includes(query) ||
        unitNumber.includes(query) ||
        method.includes(query) ||
        paymentType.includes(query) ||
        note.includes(query)
      );
    });
  }, [payments, searchQuery, selectedMonth]);

  const totalReceived = useMemo(
    () =>
      filteredPayments.reduce(
        (total, item) =>
          item?.payment?.paymentType === "DEPOSIT_REFUND"
            ? total
            : total + Number(item?.payment?.amount ?? 0),
        0
      ),
    [filteredPayments]
  );

  const rentPaymentsCount = useMemo(
    () =>
      filteredPayments.filter(
        (item) => item?.payment?.paymentType === "RENT"
      ).length,
    [filteredPayments]
  );

  const electricityPaymentsCount = useMemo(
    () =>
      filteredPayments.filter(
        (item) => item?.payment?.paymentType === "ELECTRICITY"
      ).length,
    [filteredPayments]
  );

  const totalReceivedHeading =
    selectedMonth === "ALL"
      ? "TOTAL RECEIVED (ALL TIME)"
      : `TOTAL RECEIVED (${formatMonthLabel(selectedMonth).toUpperCase()})`;

  return (
    <div className="space-y-6">
      {/* Metric Cards */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
            {totalReceivedHeading}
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

      <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
          Payment Records ({filteredPayments.length})
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="Search tenant, unit, note..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:focus:ring-blue-900 sm:w-56"
          />

          <select
            aria-label="Filter by month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:focus:ring-blue-900 sm:w-44"
          >
            <option value="ALL">All Months</option>
            {availableMonths.map((month) => (
              <option key={month} value={month}>
                {formatMonthLabel(month)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filteredPayments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="font-semibold text-slate-900 dark:text-white">
            {payments.length === 0
              ? "No payments recorded yet"
              : "No matching payments found"}
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {payments.length === 0
              ? "Log tenant payments using the form above to see your receipts here."
              : "Try adjusting your search or month filter."}
          </p>
        </div>
      ) : (
        filteredPayments.map((item: any) => (
          <article
            id={`payment-${item.id}`}
            key={item.id}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  {item.tenant?.name || "Unknown Tenant"}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {item.property?.name ? `${item.property.name} · ` : ""}
                  Unit {item.unit?.number || "-"}
                </p>
              </div>

              <div className="flex flex-row items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-start">
                <p
                  className={`text-lg font-bold ${
                    item.payment?.paymentType === "DEPOSIT_REFUND"
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {formatCurrency(item.payment?.amount)}
                </p>

                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${getPaymentTypeBadge(
                    item.payment?.paymentType
                  )}`}
                >
                  {item.payment?.paymentType || "PAYMENT"}
                </span>
                <div className="mt-1">
                  <EditPaymentModal
                    payment={{
                      ...item.payment,
                      id: item.payment?.id || item.id,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400 sm:grid-cols-3">
              <div>
                <span className="text-slate-400">For Month: </span>
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {formatMonthLabel(item.payment?.month)}
                </span>
              </div>

              <div>
                <span className="text-slate-400">Paid On: </span>
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {formatDate(item.payment?.paidOn)}
                </span>
              </div>

              <div>
                <span className="text-slate-400">Method: </span>
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {item.payment?.method || "Cash"}
                </span>
              </div>

              {(item.payment?.billingPeriodStart ||
                item.payment?.billingPeriodEnd) && (
                <div className="sm:col-span-3">
                  <span className="text-slate-400">Billing Period: </span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {item.payment.billingPeriodStart
                      ? formatDate(item.payment.billingPeriodStart)
                      : "—"}{" "}
                    –{" "}
                    {item.payment.billingPeriodEnd
                      ? formatDate(item.payment.billingPeriodEnd)
                      : "—"}
                  </span>
                </div>
              )}

              {item.payment?.note && (
                <div className="sm:col-span-3">
                  <span className="text-slate-400">Note: </span>
                  <span className="italic text-slate-700 dark:text-slate-300">
                    {item.payment.note}
                  </span>
                </div>
              )}
              {item.payment?.editNotes && (
                <div className="text-amber-700 dark:text-amber-400 sm:col-span-3">
                  <span className="font-medium">Edited: </span>
                  <span className="italic">{item.payment.editNotes}</span>
                </div>
              )}
            </div>
          </article>
        ))
      )}
      </section>
    </div>
  );
}
