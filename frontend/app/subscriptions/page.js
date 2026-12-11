"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, CircleHelp, CreditCard, LoaderCircle, Mail, Receipt, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
const cycleNames = { monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" };

function formatDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
}

function formatMoney(amount, currency = "INR") {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format((amount || 0) / 100);
}

function titleCase(value) {
  return String(value || "").charAt(0).toUpperCase() + String(value || "").slice(1);
}

async function readResponse(response, fallback) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || fallback);
  return data;
}

function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-razorpay-checkout="true"]');
    if (existing) {
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", () => reject(new Error("Could not load Razorpay Checkout.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.dataset.razorpayCheckout = "true";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Could not load Razorpay Checkout. Check your connection and try again."));
    document.body.appendChild(script);
  });
}

export default function SubscriptionsPage() {
  const [planData, setPlanData] = useState(null);
  const [overview, setOverview] = useState(null);
  const [billingCycle, setBillingCycle] = useState("monthly");
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [busyPlan, setBusyPlan] = useState("");
  const [checkingOrder, setCheckingOrder] = useState("");
  const [busyReceipt, setBusyReceipt] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadOverview = useCallback(async () => {
    const token = localStorage.getItem("token");
    setIsSignedIn(Boolean(token));
    if (!token) {
      setOverview(null);
      return;
    }
    const response = await fetch(`${apiUrl}/subscriptions/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await readResponse(response, "Could not load your subscription.");
    setOverview(data);
  }, []);

  useEffect(() => {
    async function loadPage() {
      setError("");
      try {
        const response = await fetch(`${apiUrl}/subscriptions/plans`);
        setPlanData(await readResponse(response, "Could not load subscription plans."));
        await loadOverview();
      } catch (loadError) {
        setError(loadError.message || "Could not load subscription plans.");
      } finally {
        setIsLoading(false);
      }
    }
    queueMicrotask(loadPage);
  }, [loadOverview]);

  async function handleCheckout(planId, existingRequestId, chosenCycle = billingCycle) {
    const token = localStorage.getItem("token");
    if (!token) {
      setError("Sign in before choosing a subscription.");
      return;
    }
    setBusyPlan(planId);
    setError("");
    setNotice("");

    let order;
    try {
      const orderResponse = await fetch(`${apiUrl}/subscriptions/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          plan: planId,
          billingCycle: chosenCycle,
          requestId: existingRequestId || window.crypto.randomUUID(),
        }),
      });
      order = await readResponse(orderResponse, "Could not start checkout.");
      await loadRazorpayCheckout();

      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: "YouTube",
        description: `${titleCase(order.plan)} plan · ${cycleNames[order.billingCycle]}`,
        order_id: order.orderId,
        prefill: { name: order.billedToName, email: order.billedToEmail },
        theme: { color: "#e62117" },
        handler: async (paymentResult) => {
          setBusyPlan(planId);
          try {
            const verifyResponse = await fetch(`${apiUrl}/subscriptions/verify`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify(paymentResult),
            });
            const result = await readResponse(verifyResponse, "Payment could not be verified.");
            setNotice(result.message || "Payment verified. Your subscription is active.");
            await loadOverview();
          } catch (verifyError) {
            setError(`${verifyError.message} If Razorpay shows a successful payment, use “Check payment status” before trying checkout again.`);
          } finally {
            setBusyPlan("");
          }
        },
        modal: {
          ondismiss: async () => {
            await fetch(`${apiUrl}/subscriptions/orders/${encodeURIComponent(order.orderId)}/dismiss`, {
              method: "POST",
              headers: { Authorization: `Bearer ${token}` },
            }).catch(() => {});
            setNotice("Checkout closed. No subscription was activated. You can resume the same order or pick another plan after it is completed.");
            setBusyPlan("");
            await loadOverview().catch(() => {});
          },
        },
      });

      checkout.on("payment.failed", async (event) => {
        const reason = event?.error?.description || "Payment attempt failed.";
        await fetch(`${apiUrl}/subscriptions/orders/${encodeURIComponent(order.orderId)}/fail`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ reason }),
        }).catch(() => {});
        setError(`${reason} You can retry the same checkout order.`);
        await loadOverview().catch(() => {});
      });

      checkout.open();
    } catch (checkoutError) {
      setError(checkoutError.message || "Could not open payment checkout.");
      setBusyPlan("");
      if (order?.orderId) await loadOverview().catch(() => {});
    }
  }

  async function handleResendReceipt(transactionId) {
    const token = localStorage.getItem("token");
    setBusyReceipt(transactionId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`${apiUrl}/subscriptions/${encodeURIComponent(transactionId)}/receipt`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await readResponse(response, "Could not send the receipt email.");
      setNotice(result.message);
      await loadOverview();
    } catch (receiptError) {
      setError(receiptError.message || "Could not send the receipt email.");
    } finally {
      setBusyReceipt("");
    }
  }

  async function handleReconcile(orderId) {
    const token = localStorage.getItem("token");
    setCheckingOrder(orderId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`${apiUrl}/subscriptions/orders/${encodeURIComponent(orderId)}/reconcile`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await readResponse(response, "Could not check the payment status.");
      if (result.activated) setNotice(result.message);
      else setNotice(`${result.message} If your bank shows a charge, wait a moment and check again.`);
      await loadOverview();
    } catch (reconcileError) {
      setError(reconcileError.message || "Could not check the payment status.");
    } finally {
      setCheckingOrder("");
    }
  }

  const currentPlan = overview?.current?.plan || "free";
  const paidActive = currentPlan !== "free" && overview?.current?.status === "active";
  const plans = planData?.plans || [];

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-white sm:px-8">
      <div className="mx-auto max-w-6xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
          <ArrowLeft size={16} /> Home
        </Link>
        <div className="mt-5 flex items-start gap-3">
          <CreditCard className="mt-1 h-6 w-6 text-red-600" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-semibold">Subscriptions</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Compare plans, check your current access, and review payment receipts.</p>
          </div>
        </div>

        {error && <div role="alert" className="mt-6 rounded-lg bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
        {notice && <div role="status" className="mt-6 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">{notice}</div>}

        {!isLoading && isSignedIn && overview && (
          <section className="mt-7 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900" aria-label="Current subscription">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Current plan</p>
                <h2 className="mt-1 text-xl font-semibold">{titleCase(currentPlan)}</h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{paidActive ? `${titleCase(overview.current.billingCycle)} billing` : "Free access"}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-medium ${paidActive ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"}`}>
                {paidActive ? "Active" : "Free"}
              </span>
            </div>
            <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 text-sm dark:border-slate-800 sm:grid-cols-3">
              <div><p className="text-xs text-slate-500 dark:text-slate-400">Started</p><p className="mt-1 font-medium">{formatDate(overview.current.startedAt)}</p></div>
              <div><p className="text-xs text-slate-500 dark:text-slate-400">Valid until</p><p className="mt-1 font-medium">{formatDate(overview.current.expiresAt)}</p></div>
              <div><p className="text-xs text-slate-500 dark:text-slate-400">Renewal</p><p className="mt-1 font-medium">{paidActive ? "Manual renewal · automatic billing off" : "Choose a plan any time"}</p></div>
            </div>
          </section>
        )}

        {overview?.pendingOrder && (
          <section className="mt-5 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/30 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium">Pending {titleCase(overview.pendingOrder.plan)} checkout</p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{formatMoney(overview.pendingOrder.amount)} · {cycleNames[overview.pendingOrder.billingCycle]} · created {formatDate(overview.pendingOrder.createdAt)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={Boolean(checkingOrder)} onClick={() => handleReconcile(overview.pendingOrder.orderId)}>
                {checkingOrder === overview.pendingOrder.orderId ? <><LoaderCircle className="animate-spin" /> Checking…</> : "Check payment status"}
              </Button>
              <Button disabled={Boolean(busyPlan) || Boolean(checkingOrder)} onClick={() => handleCheckout(overview.pendingOrder.plan, undefined, overview.pendingOrder.billingCycle)}>
                {busyPlan === overview.pendingOrder.plan ? <><LoaderCircle className="animate-spin" /> Opening checkout…</> : "Resume checkout"}
              </Button>
            </div>
          </section>
        )}

        <section className="mt-8" aria-label="Available plans">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold">Choose a plan</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">All subscriptions are one-time test payments with manual renewal.</p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900" role="group" aria-label="Billing period">
              {(planData?.billingCycles || Object.entries(cycleNames).map(([id, label]) => ({ id, label }))).map((cycle) => (
                <button
                  key={cycle.id}
                  type="button"
                  aria-pressed={billingCycle === cycle.id}
                  className={`rounded-md px-3 py-2 text-sm ${billingCycle === cycle.id ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
                  onClick={() => setBillingCycle(cycle.id)}
                >
                  {cycle.label}
                </button>
              ))}
            </div>
          </div>

          {planData?.samplePrices && <p className="mt-4 rounded-lg bg-blue-50 p-3 text-xs text-blue-900 dark:bg-blue-950/40 dark:text-blue-200"><CircleHelp className="mr-1 inline h-4 w-4 align-text-bottom" />These are sample INR prices for Test Mode. Update the backend plan catalog before using real pricing.</p>}
          {paidActive && <p className="mt-3 text-xs text-amber-800 dark:text-amber-200">Choosing a different paid plan replaces the current plan immediately after payment. Unused time is not refunded.</p>}

          {isLoading ? (
            <div className="flex justify-center py-14"><LoaderCircle className="h-6 w-6 animate-spin text-slate-500" aria-label="Loading plans" /></div>
          ) : (
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {plans.map((plan) => {
                const isCurrent = plan.id === currentPlan;
                const price = plan.prices?.[billingCycle];
                return (
                  <article key={plan.id} className={`flex flex-col rounded-xl border bg-white p-5 shadow-sm dark:bg-slate-900 ${isCurrent ? "border-red-300 ring-1 ring-red-200 dark:border-red-900 dark:ring-red-950" : "border-slate-200 dark:border-slate-800"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg font-semibold">{plan.name}</h3>
                      {isCurrent && <span className="rounded-full bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700 dark:bg-red-950 dark:text-red-200">Current</span>}
                    </div>
                    <p className="mt-4 text-2xl font-semibold">{price ? formatMoney(price) : "Free"}</p>
                    <p className="mt-1 min-h-5 text-xs text-slate-500 dark:text-slate-400">{price ? `per ${cycleNames[billingCycle].toLowerCase()} · manual renewal` : "no payment required"}</p>
                    <div className="my-5 h-px bg-slate-100 dark:bg-slate-800" />
                    <ul className="flex-1 space-y-3 text-sm text-slate-700 dark:text-slate-300">
                      {plan.features.map((feature) => <li key={feature} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />{feature}</li>)}
                    </ul>
                    {plan.id === "free" ? (
                      <p className="mt-5 rounded-lg bg-slate-50 px-3 py-2 text-center text-sm text-slate-500 dark:bg-slate-800 dark:text-slate-300">Included</p>
                    ) : !isSignedIn ? (
                      <Link className="mt-5 inline-flex h-9 items-center justify-center rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800" href="/login">Sign in to choose</Link>
                    ) : (
                      <Button className="mt-5" disabled={Boolean(busyPlan) || (isCurrent && !overview?.current?.expiresAt)} onClick={() => handleCheckout(plan.id)}>
                        {busyPlan === plan.id ? <><LoaderCircle className="animate-spin" /> Opening…</> : isCurrent ? "Renew plan" : "Choose plan"}
                      </Button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {!isSignedIn && !isLoading && <p className="mt-5 text-sm text-slate-600 dark:text-slate-300">Already registered? <Link className="font-medium underline underline-offset-4" href="/login">Log in</Link> · New here? <Link className="font-medium underline underline-offset-4" href="/register">Create an account</Link></p>}

        {isSignedIn && overview && (
          <section className="mt-10" aria-label="Billing history">
            <div className="flex items-center gap-2"><Receipt className="h-5 w-5" aria-hidden="true" /><h2 className="text-xl font-semibold">Billing history</h2></div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Payment attempts and verified subscription receipts for your account.</p>
            {overview.payments.length ? (
              <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-300">
                    <tr><th className="px-4 py-3">Receipt</th><th className="px-4 py-3">Plan</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Payment</th><th className="px-4 py-3">Validity</th><th className="px-4 py-3">Receipt email</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {overview.payments.map((payment) => (
                      <tr key={payment.id}>
                        <td className="px-4 py-3"><span className="font-medium">{payment.invoiceNumber}</span><p className="mt-1 text-xs text-slate-500">{formatDate(payment.createdAt)}</p></td>
                        <td className="px-4 py-3">{titleCase(payment.plan)}<p className="mt-1 text-xs text-slate-500">{cycleNames[payment.billingCycle]}</p></td>
                        <td className="px-4 py-3">{formatMoney(payment.amount, payment.currency)}</td>
                        <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs ${payment.status === "verified" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200"}`}>{payment.status === "verified" ? "Paid" : payment.latestFailureReason ? "Attempt failed" : "Pending"}</span>{payment.paymentId && <p className="mt-1 max-w-40 truncate text-xs text-slate-500" title={payment.paymentId}>{payment.paymentId}</p>}{payment.latestFailureReason && <p className="mt-1 max-w-48 text-xs text-red-600 dark:text-red-300">{payment.latestFailureReason}</p>}</td>
                        <td className="px-4 py-3">{payment.startedAt ? <>{formatDate(payment.startedAt)}<p className="mt-1 text-xs text-slate-500">to {formatDate(payment.expiresAt)}</p></> : "Not activated"}</td>
                        <td className="px-4 py-3">
                          {payment.receiptEmailStatus === "sent" ? <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300"><Mail size={14} /> Sent</span> : payment.status === "verified" ? <Button size="sm" variant="outline" disabled={Boolean(busyReceipt)} onClick={() => handleResendReceipt(payment.id)}>{busyReceipt === payment.id ? <LoaderCircle className="animate-spin" /> : <><Mail size={14} /> Retry email</>}</Button> : <span className="text-slate-500">After payment</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-7 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">No payment history yet.</div>
            )}
          </section>
        )}

        <div className="mt-8 flex gap-2 rounded-lg bg-slate-100 p-4 text-xs leading-5 text-slate-600 dark:bg-slate-900 dark:text-slate-300"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><p>Razorpay handles the payment form. The backend checks Razorpay’s signature and captured payment before enabling a paid plan. This project currently uses one-time Test Mode checkouts; renewal is manual and no automatic charge is created.</p></div>
      </div>
    </main>
  );
}
