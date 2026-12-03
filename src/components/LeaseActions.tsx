"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type LeaseMember = {
  id: number;
  name: string;
  relationship: string | null;
  phone: string | null;
  govtId: string | null;
};

type LeaseDuesSummary = {
  rentPending: number;
  electricityPending: number;
  extraChargesPending: number;
  totalPending: number;
  overdueMonths: number;
  depositNetHeld: number;
  effectiveCurrentRent: number;
};

type LeaseActionsProps = {
  leaseId: number;
  status: string;
  currentRent: number;
  tenantName: string;
  propertyName: string;
  unitNumber: number;
  dues: LeaseDuesSummary;
  members: LeaseMember[];
};

const formatCurrency = (amount: number | null | undefined) =>
  `₹${Number(amount ?? 0).toLocaleString("en-IN")}`;

function maskGovtId(value: string | null): string {
  if (!value || !value.trim()) return "";
  const clean = value.trim();
  if (clean.length <= 4) return clean;
  const maskedLength = Math.min(clean.length - 4, 8);
  return `${"•".repeat(maskedLength)} ${clean.slice(-4)}`;
}

export default function LeaseActions({
  leaseId,
  status,
  currentRent,
  tenantName,
  propertyName,
  unitNumber,
  dues,
  members,
}: LeaseActionsProps) {
  const router = useRouter();
  const [activePanel, setActivePanel] = useState<
    "extend" | "rent" | "adjust" | "charge" | "member" | "end" | null
  >(null);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Extend state
  const [newEndDate, setNewEndDate] = useState("");

  // Change rent state
  const [newRent, setNewRent] = useState(String(currentRent));
  const [effectiveMonth, setEffectiveMonth] = useState(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [rentNote, setRentNote] = useState("");

  // Adjustment state
  const [adjustMonth, setAdjustMonth] = useState(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");

  // Add member state
  const [memberName, setMemberName] = useState("");
  const [memberRelationship, setMemberRelationship] = useState("");
  const [memberPhone, setMemberPhone] = useState("");
  const [memberGovtId, setMemberGovtId] = useState("");

  async function copyReminder() {
    const lines = [
      `Hi ${tenantName},`,
      `Balance summary for ${propertyName}, Unit ${unitNumber}:`,
      `- Pending Rent: ${formatCurrency(dues.rentPending)}`,
      `- Pending Electricity: ${formatCurrency(dues.electricityPending)}`,
      `- Extra Charges / Fines: ${formatCurrency(dues.extraChargesPending)}`,
      `- Total Pending: ${formatCurrency(dues.totalPending)}`,
    ];
    if (dues.overdueMonths > 0) {
      lines.push(`- Overdue Months: ${dues.overdueMonths}`);
    }
    lines.push("Please arrange payment at your earliest convenience. Thank you!");

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      alert("Could not copy reminder to clipboard.");
    }
  }

  async function endLease() {
    setLoadingAction("end");

    try {
      const response = await fetch("/api/leases", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaseId,
          action: "END",
        }),
      });

      const text = await response.text();

      if (!response.ok) {
        alert(`Error ${response.status}: ${text || "Failed to end lease"}`);
        return;
      }

      setActivePanel(null);
      router.refresh();
    } catch (error) {
      console.error("END LEASE ERROR:", error);
      alert("Something went wrong while ending the lease.");
    } finally {
      setLoadingAction(null);
    }
  }

  async function extendLease() {
    if (!newEndDate) {
      alert("New end date is required");
      return;
    }

    setLoadingAction("extend");

    try {
      const response = await fetch("/api/leases", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaseId,
          action: "EXTEND",
          agreementEndsOn: newEndDate,
        }),
      });

      const text = await response.text();

      if (!response.ok) {
        alert(`Error ${response.status}: ${text || "Failed to extend lease"}`);
        return;
      }

      setActivePanel(null);
      setNewEndDate("");
      router.refresh();
    } catch (error) {
      console.error("EXTEND LEASE ERROR:", error);
      alert("Something went wrong while extending the lease.");
    } finally {
      setLoadingAction(null);
    }
  }

  async function reviseRent() {
    const parsedRent = Number(newRent);
    if (!Number.isFinite(parsedRent) || parsedRent <= 0) {
      alert("New rent must be greater than 0.");
      return;
    }
    if (!effectiveMonth) {
      alert("Effective month is required.");
      return;
    }

    setLoadingAction("rent");
    try {
      const response = await fetch("/api/leases", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaseId,
          action: "CHANGE_RENT",
          newRent: parsedRent,
          effectiveMonth,
          note: rentNote.trim() || null,
        }),
      });

      const text = await response.text();
      if (!response.ok) {
        alert(`Error ${response.status}: ${text || "Failed to revise rent"}`);
        return;
      }

      setActivePanel(null);
      setRentNote("");
      router.refresh();
    } catch (error) {
      console.error("CHANGE RENT ERROR:", error);
      alert("Something went wrong while revising rent.");
    } finally {
      setLoadingAction(null);
    }
  }

  async function addAdjustment(type: "WAIVER" | "CHARGE") {
    const parsedAmount = Number(adjustAmount);
    if (!adjustMonth) {
      alert("Month is required.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      alert(
        type === "CHARGE"
          ? "Charge / fine amount must be greater than 0."
          : "Waiver amount must be greater than 0."
      );
      return;
    }
    if (!adjustReason.trim()) {
      alert("Reason is required.");
      return;
    }

    setLoadingAction(type === "CHARGE" ? "charge" : "adjust");
    try {
      const response = await fetch("/api/leases", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaseId,
          action: "ADD_ADJUSTMENT",
          type,
          month: adjustMonth,
          amount: parsedAmount,
          reason: adjustReason.trim(),
        }),
      });

      const text = await response.text();
      if (!response.ok) {
        alert(`Error ${response.status}: ${text || "Failed to save adjustment"}`);
        return;
      }

      setActivePanel(null);
      setAdjustAmount("");
      setAdjustReason("");
      router.refresh();
    } catch (error) {
      console.error("ADD ADJUSTMENT ERROR:", error);
      alert("Something went wrong while saving adjustment.");
    } finally {
      setLoadingAction(null);
    }
  }

  async function addMember() {
    if (!memberName.trim()) {
      alert("Member name is required.");
      return;
    }

    setLoadingAction("member");
    try {
      const response = await fetch("/api/leases", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaseId,
          action: "ADD_MEMBER",
          name: memberName.trim(),
          relationship: memberRelationship.trim() || null,
          phone: memberPhone.trim() || null,
          govtId: memberGovtId.trim() || null,
        }),
      });

      const text = await response.text();
      if (!response.ok) {
        alert(`Error ${response.status}: ${text || "Failed to add member"}`);
        return;
      }

      setActivePanel(null);
      setMemberName("");
      setMemberRelationship("");
      setMemberPhone("");
      setMemberGovtId("");
      router.refresh();
    } catch (error) {
      console.error("ADD MEMBER ERROR:", error);
      alert("Something went wrong while adding member.");
    } finally {
      setLoadingAction(null);
    }
  }

  async function removeMember(memberId: number, name: string) {
    if (!window.confirm(`Remove co-occupant "${name}" from this lease?`)) {
      return;
    }

    setLoadingAction(`remove-${memberId}`);
    try {
      const response = await fetch("/api/leases", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaseId,
          action: "REMOVE_MEMBER",
          memberId,
        }),
      });

      const text = await response.text();
      if (!response.ok) {
        alert(`Error ${response.status}: ${text || "Failed to remove member"}`);
        return;
      }

      router.refresh();
    } catch (error) {
      console.error("REMOVE MEMBER ERROR:", error);
      alert("Something went wrong while removing member.");
    } finally {
      setLoadingAction(null);
    }
  }

  const isBusy = loadingAction !== null;
  const isEnded = status === "ENDED";
  const netSettlement =
    dues.rentPending +
    dues.electricityPending +
    dues.extraChargesPending -
    dues.depositNetHeld;

  return (
    <div className="w-full space-y-3">
      {/* Co-Occupants / Members List */}
      {(members.length > 0 || !isEnded) && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Co-Occupants / Members ({members.length})
            </span>
            {!isEnded && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() =>
                  setActivePanel(activePanel === "member" ? null : "member")
                }
                className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 transition hover:bg-blue-50 disabled:opacity-50 dark:border-blue-800 dark:bg-slate-900 dark:text-blue-400 dark:hover:bg-blue-950"
              >
                {activePanel === "member" ? "Close" : "+ Add Member"}
              </button>
            )}
          </div>

          {members.length > 0 && (
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {members.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {member.name}
                      {member.relationship ? (
                        <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                          ({member.relationship})
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                      {member.phone || "No phone"}
                      {member.govtId ? ` · ID: ${maskGovtId(member.govtId)}` : ""}
                    </p>
                  </div>
                  {!isEnded && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void removeMember(member.id, member.name)}
                      className="shrink-0 rounded border border-red-200 px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
                    >
                      {loadingAction === `remove-${member.id}` ? "..." : "Remove"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {activePanel === "member" && !isEnded && (
            <div className="mt-3 grid gap-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-2 lg:grid-cols-4">
              <input
                type="text"
                placeholder="Full Name *"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                disabled={isBusy}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <input
                type="text"
                placeholder="Relationship"
                value={memberRelationship}
                onChange={(e) => setMemberRelationship(e.target.value)}
                disabled={isBusy}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <input
                type="text"
                placeholder="Phone"
                value={memberPhone}
                onChange={(e) => setMemberPhone(e.target.value)}
                disabled={isBusy}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Govt ID"
                  value={memberGovtId}
                  onChange={(e) => setMemberGovtId(e.target.value)}
                  disabled={isBusy}
                  className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void addMember()}
                  disabled={isBusy}
                  className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {loadingAction === "member" ? "Saving..." : "Save"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Action Buttons Row */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void copyReminder()}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-100 active:scale-[0.98] dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {copied ? "✓ Copied Reminder" : "Copy Reminder"}
        </button>

        {!isEnded && (
          <>
            <button
              type="button"
              onClick={() =>
                setActivePanel(activePanel === "extend" ? null : "extend")
              }
              disabled={isBusy}
              className="rounded-lg border border-blue-200 px-3 py-1.5 text-sm font-medium text-blue-700 transition hover:bg-blue-50 active:scale-[0.98] disabled:opacity-50 dark:border-blue-800 dark:text-blue-400 dark:hover:bg-blue-950"
            >
              Extend Lease
            </button>

            <button
              type="button"
              onClick={() =>
                setActivePanel(activePanel === "rent" ? null : "rent")
              }
              disabled={isBusy}
              className="rounded-lg border border-indigo-200 px-3 py-1.5 text-sm font-medium text-indigo-700 transition hover:bg-indigo-50 active:scale-[0.98] disabled:opacity-50 dark:border-indigo-800 dark:text-indigo-400 dark:hover:bg-indigo-950"
            >
              Revise Rent
            </button>

            <button
              type="button"
              onClick={() =>
                setActivePanel(activePanel === "adjust" ? null : "adjust")
              }
              disabled={isBusy}
              className="rounded-lg border border-amber-200 px-3 py-1.5 text-sm font-medium text-amber-700 transition hover:bg-amber-50 active:scale-[0.98] disabled:opacity-50 dark:border-amber-800 dark:text-amber-400 dark:hover:bg-amber-950"
            >
              Waive / Adjust Balance
            </button>

            <button
              type="button"
              onClick={() =>
                setActivePanel(activePanel === "charge" ? null : "charge")
              }
              disabled={isBusy}
              className="rounded-lg border border-rose-200 px-3 py-1.5 text-sm font-medium text-rose-700 transition hover:bg-rose-50 active:scale-[0.98] disabled:opacity-50 dark:border-rose-800 dark:text-rose-400 dark:hover:bg-rose-950"
            >
              + Add Charge / Fine
            </button>

            <button
              type="button"
              onClick={() =>
                setActivePanel(activePanel === "end" ? null : "end")
              }
              disabled={isBusy}
              className="rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 transition hover:bg-red-50 active:scale-[0.98] disabled:opacity-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950"
            >
              End Lease
            </button>
          </>
        )}
      </div>

      {/* Inline Extend Lease Panel */}
      {activePanel === "extend" && !isEnded && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/40 p-3 dark:border-blue-900 dark:bg-blue-950/20">
          <input
            type="date"
            value={newEndDate}
            onChange={(e) => setNewEndDate(e.target.value)}
            disabled={isBusy}
            className="min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-white [color-scheme:light] dark:[color-scheme:dark]"
          />
          <button
            type="button"
            onClick={() => void extendLease()}
            disabled={isBusy}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {loadingAction === "extend" ? "Extending..." : "Save End Date"}
          </button>
          <button
            type="button"
            onClick={() => setActivePanel(null)}
            disabled={isBusy}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Inline Revise Rent Panel */}
      {activePanel === "rent" && !isEnded && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 dark:border-indigo-900 dark:bg-indigo-950/20">
          <p className="mb-2 text-xs font-semibold text-indigo-900 dark:text-indigo-300">
            Revise Monthly Rent (Current: {formatCurrency(currentRent)})
          </p>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <input
              type="number"
              min="1"
              step="1"
              placeholder="New Rent (₹) *"
              value={newRent}
              onChange={(e) => setNewRent(e.target.value)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="month"
              value={effectiveMonth}
              onChange={(e) => setEffectiveMonth(e.target.value)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white [color-scheme:light] dark:[color-scheme:dark]"
            />
            <input
              type="text"
              placeholder="Note (e.g. Annual increment)"
              value={rentNote}
              onChange={(e) => setRentNote(e.target.value)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void reviseRent()}
              disabled={isBusy}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {loadingAction === "rent" ? "Saving..." : "Save Rent Revision"}
            </button>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Inline Waive / Adjust Balance Panel */}
      {activePanel === "adjust" && !isEnded && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 dark:border-amber-900 dark:bg-amber-950/20">
          <p className="mb-2 text-xs font-semibold text-amber-900 dark:text-amber-300">
            Waive / Adjust Rent Balance
          </p>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <input
              type="month"
              value={adjustMonth}
              onChange={(e) => setAdjustMonth(e.target.value)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white [color-scheme:light] dark:[color-scheme:dark]"
            />
            <input
              type="number"
              min="1"
              step="0.01"
              placeholder="Waiver Amount (₹) *"
              value={adjustAmount}
              onChange={(e) => setAdjustAmount(e.target.value)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="text"
              placeholder="Reason * (e.g. Repair credit)"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void addAdjustment("WAIVER")}
              disabled={isBusy}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {loadingAction === "adjust" ? "Saving..." : "Apply Waiver"}
            </button>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Inline Add Charge / Fine Panel */}
      {activePanel === "charge" && !isEnded && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 dark:border-rose-900 dark:bg-rose-950/20">
          <p className="mb-2 text-xs font-semibold text-rose-900 dark:text-rose-300">
            Add Extra Charge / Fine
          </p>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <input
              type="month"
              value={adjustMonth}
              onChange={(e) => setAdjustMonth(e.target.value)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white [color-scheme:light] dark:[color-scheme:dark]"
            />
            <input
              type="number"
              min="1"
              step="0.01"
              placeholder="Charge Amount (₹) *"
              value={adjustAmount}
              onChange={(e) => setAdjustAmount(e.target.value)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="text"
              placeholder="Reason * (e.g. Repair cost, Late fine)"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void addAdjustment("CHARGE")}
              disabled={isBusy}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {loadingAction === "charge" ? "Saving..." : "Add Charge / Fine"}
            </button>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Exit Settlement Summary before confirming End Lease */}
      {activePanel === "end" && !isEnded && (
        <div className="rounded-xl border border-red-200 bg-red-50/50 p-4 dark:border-red-900 dark:bg-red-950/30">
          <h4 className="text-sm font-semibold text-red-900 dark:text-red-200">
            Exit Settlement Summary
          </h4>
          <p className="mt-0.5 text-xs text-red-700 dark:text-red-300">
            Review the final settlement before ending this lease and marking the unit vacant.
          </p>

          <div className="mt-3 grid grid-cols-2 gap-3 rounded-lg border border-red-200/80 bg-white p-3 text-xs dark:border-red-900/60 dark:bg-slate-900 sm:grid-cols-5">
            <div>
              <p className="text-slate-500 dark:text-slate-400">Pending Rent</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {formatCurrency(dues.rentPending)}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Pending Electricity</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {formatCurrency(dues.electricityPending)}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Extra Charges / Fines</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {formatCurrency(dues.extraChargesPending)}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Net Deposit Held</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {formatCurrency(dues.depositNetHeld)}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">
                {netSettlement > 0
                  ? "Net Payable by Tenant"
                  : netSettlement < 0
                    ? "Net Refundable to Tenant"
                    : "Net Settlement"}
              </p>
              <p
                className={`mt-0.5 text-sm font-bold ${
                  netSettlement > 0
                    ? "text-rose-600 dark:text-rose-400"
                    : netSettlement < 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-slate-900 dark:text-white"
                }`}
              >
                {formatCurrency(Math.abs(netSettlement))}
              </p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void endLease()}
              disabled={isBusy}
              className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {loadingAction === "end" ? "Ending Lease..." : "Confirm End Lease"}
            </button>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              disabled={isBusy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}