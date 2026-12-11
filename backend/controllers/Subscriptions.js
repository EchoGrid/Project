import crypto from "node:crypto";
import mongoose from "mongoose";
import Subscription from "../models/Subscription.js";
import SubscriptionPayment from "../models/SubscriptionPayment.js";
import User from "../models/User.js";
import { sendSubscriptionReceipt } from "../utils/AuthHelpers.js";
import { addBillingMonths, billingCycles, expireUserSubscription, getPlanCatalog } from "../utils/SubscriptionPlans.js";

function publicPlanList() {
  const catalog = getPlanCatalog();
  return {
    currency: "INR",
    billingCycles,
    samplePrices: true,
    plans: Object.entries(catalog).map(([id, plan]) => ({ id, ...plan })),
  };
}

function getRazorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID || "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET || "";
  if (!keyId.startsWith("rzp_test_") || !keySecret) {
    throw new Error("Configure Razorpay Test Mode credentials on the backend first.");
  }
  return { keyId, keySecret };
}

async function callRazorpay(path, { method = "GET", body } = {}) {
  const { keyId, keySecret } = getRazorpayCredentials();
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const gatewayMessage = data?.error?.description || data?.error?.reason || "Razorpay could not process the request.";
    const error = new Error(gatewayMessage);
    error.status = response.status;
    throw error;
  }
  return data;
}

function safeString(value, maxLength = 300) {
  return String(value || "").replace(/[<>\r\n]/g, " ").trim().slice(0, maxLength);
}

function verifySignature(orderId, paymentId, receivedSignature, keySecret) {
  if (!/^[a-f0-9]{64}$/i.test(receivedSignature || "")) return false;
  const expected = crypto.createHmac("sha256", keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const received = Buffer.from(receivedSignature, "hex");
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

function verifyWebhookSignature(rawBody, receivedSignature, secret) {
  if (!rawBody || !/^[a-f0-9]{64}$/i.test(receivedSignature || "")) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
  const received = Buffer.from(receivedSignature, "hex");
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

function formatTransaction(transaction) {
  return {
    id: transaction._id,
    plan: transaction.plan,
    billingCycle: transaction.billingCycle,
    amount: transaction.amount,
    currency: transaction.currency,
    status: transaction.status,
    orderStatus: transaction.razorpayOrderStatus,
    paymentStatus: transaction.razorpayPaymentStatus,
    orderId: transaction.razorpayOrderId || "",
    paymentId: transaction.razorpayPaymentId || "",
    invoiceNumber: transaction.invoiceNumber,
    billedToName: transaction.billedToName,
    billedToEmail: transaction.billedToEmail,
    startedAt: transaction.startedAt,
    expiresAt: transaction.expiresAt,
    renewalAt: transaction.renewalAt,
    autoRenew: transaction.autoRenew,
    receiptEmailStatus: transaction.receiptEmailStatus,
    latestFailureReason: transaction.latestFailureReason,
    lastCheckoutState: transaction.lastCheckoutState,
    paymentAttempts: transaction.paymentAttempts,
    createdAt: transaction.createdAt,
  };
}

async function sendReceipt(paymentId, allowRetry = false) {
  const acceptedStatuses = allowRetry ? ["pending", "failed"] : ["pending"];
  const payment = await SubscriptionPayment.findOneAndUpdate(
    { _id: paymentId, status: "verified", receiptEmailStatus: { $in: acceptedStatuses } },
    { $set: { receiptEmailStatus: "sending" } },
    { new: true },
  );
  if (!payment) return;

  try {
    await sendSubscriptionReceipt(payment.billedToEmail, {
      name: payment.billedToName,
      plan: payment.plan,
      billingCycle: payment.billingCycle,
      amount: payment.amount,
      currency: payment.currency,
      invoiceNumber: payment.invoiceNumber,
      paymentId: payment.razorpayPaymentId,
      orderId: payment.razorpayOrderId,
      startedAt: payment.startedAt,
      expiresAt: payment.expiresAt,
    });
    await SubscriptionPayment.updateOne(
      { _id: payment._id, receiptEmailStatus: "sending" },
      { $set: { receiptEmailStatus: "sent", receiptEmailSentAt: new Date() } },
    );
  } catch (error) {
    console.error("Subscription receipt email error:", error.message);
    await SubscriptionPayment.updateOne(
      { _id: payment._id, receiptEmailStatus: "sending" },
      { $set: { receiptEmailStatus: "failed" } },
    );
  }
}

async function recordPaymentAttempt(transaction, payment, reason = "") {
  if (payment.id && transaction.paymentAttempts.some((attempt) => attempt.paymentId === payment.id)) return;
  transaction.paymentAttempts.push({
    paymentId: safeString(payment.id, 100),
    status: ["failed", "authorized", "captured"].includes(payment.status) ? payment.status : "failed",
    reason: safeString(reason || payment.error_description || payment.error_reason),
    occurredAt: payment.created_at ? new Date(payment.created_at * 1000) : new Date(),
  });
  transaction.razorpayPaymentStatus = safeString(payment.status || "failed", 40);
  transaction.latestFailureReason = safeString(reason || payment.error_description || payment.error_reason);
  if (payment.status === "captured") transaction.lastCheckoutState = "completed";
  else if (payment.status === "failed") transaction.lastCheckoutState = "failed";
  if (transaction.status !== "verified") transaction.razorpayOrderStatus = "attempted";
  await transaction.save();
}

async function activateCapturedPayment(transaction, gatewayPayment) {
  if (gatewayPayment.order_id !== transaction.razorpayOrderId
    || gatewayPayment.amount !== transaction.amount
    || gatewayPayment.currency !== transaction.currency
    || gatewayPayment.status !== "captured") {
    throw new Error("The captured payment does not match this subscription order.");
  }

  if (transaction.status === "verified") {
    const existing = await Subscription.findOne({ paymentId: transaction._id });
    await sendReceipt(transaction._id);
    return existing;
  }

  const user = await User.findById(transaction.userId);
  if (!user) throw new Error("Account not found for this payment.");
  await expireUserSubscription(user);

  const existingSubscription = await Subscription.findOne({ paymentId: transaction._id });
  let subscription = existingSubscription;
  if (!subscription) {
    const now = new Date();
    const startAt = user.subscriptionPlan === transaction.plan
      && user.subscriptionExpiresAt && new Date(user.subscriptionExpiresAt) > now
      ? new Date(user.subscriptionExpiresAt)
      : now;
    const cycle = billingCycles.find((item) => item.id === transaction.billingCycle);
    const endAt = addBillingMonths(startAt, cycle.months);

    if (startAt.getTime() === now.getTime()) {
      await Subscription.updateMany(
        { userId: user._id, status: "active", paymentId: { $ne: transaction._id } },
        { $set: { status: "replaced" } },
      );
    }

    try {
      subscription = await Subscription.create({
        userId: user._id,
        paymentId: transaction._id,
        plan: transaction.plan,
        billingCycle: transaction.billingCycle,
        amount: transaction.amount,
        currency: transaction.currency,
        invoiceNumber: transaction.invoiceNumber,
        status: "active",
        startedAt: startAt,
        expiresAt: endAt,
        renewalAt: endAt,
        autoRenew: false,
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      subscription = await Subscription.findOne({ paymentId: transaction._id });
    }
  }

  if (!subscription) throw new Error("Could not save the subscription period.");
  user.subscriptionPlan = subscription.plan;
  user.subscriptionStartedAt = subscription.startedAt;
  user.subscriptionExpiresAt = subscription.expiresAt;
  user.subscriptionBillingCycle = subscription.billingCycle;
  user.subscriptionAutoRenew = false;
  await user.save();

  transaction.status = "verified";
  transaction.razorpayOrderStatus = "paid";
  transaction.razorpayPaymentId = gatewayPayment.id;
  transaction.razorpayPaymentStatus = "captured";
  transaction.startedAt = subscription.startedAt;
  transaction.expiresAt = subscription.expiresAt;
  transaction.renewalAt = subscription.renewalAt;
  transaction.autoRenew = false;
  transaction.pendingSlot = undefined;
  transaction.lastCheckoutState = "completed";
  transaction.latestFailureReason = "";
  if (!transaction.paymentAttempts.some((attempt) => attempt.paymentId === gatewayPayment.id)) {
    transaction.paymentAttempts.push({ paymentId: gatewayPayment.id, status: "captured", occurredAt: new Date() });
  }
  await transaction.save();
  await sendReceipt(transaction._id);
  return subscription;
}

async function reconcileOrderPayment(transaction) {
  const result = await callRazorpay(`/orders/${encodeURIComponent(transaction.razorpayOrderId)}/payments?count=100`);
  const payments = Array.isArray(result.items) ? result.items : [];
  const matches = payments.filter((payment) => payment.order_id === transaction.razorpayOrderId
    && payment.amount === transaction.amount && payment.currency === transaction.currency);
  const capturedPayment = matches.find((payment) => payment.status === "captured");
  if (capturedPayment) {
    const subscription = await activateCapturedPayment(transaction, capturedPayment);
    return { activated: true, subscription };
  }

  const authorizedPayment = matches.find((payment) => payment.status === "authorized");
  if (authorizedPayment) {
    try {
      const captured = await callRazorpay(`/payments/${encodeURIComponent(authorizedPayment.id)}/capture`, {
        method: "POST",
        body: { amount: transaction.amount, currency: transaction.currency },
      });
      if (captured.status === "captured") {
        const subscription = await activateCapturedPayment(transaction, captured);
        return { activated: true, subscription };
      }
    } catch (error) {
      const current = await callRazorpay(`/payments/${encodeURIComponent(authorizedPayment.id)}`);
      if (current.status === "captured") {
        const subscription = await activateCapturedPayment(transaction, current);
        return { activated: true, subscription };
      }
      if (current.status === "authorized") await recordPaymentAttempt(transaction, current, error.message);
    }
  }

  const failedPayment = matches.find((payment) => payment.status === "failed");
  if (failedPayment) await recordPaymentAttempt(transaction, failedPayment, failedPayment.error_description || "Payment attempt failed.");
  return { activated: false };
}

function serializeOrder(transaction, keyId) {
  return {
    transactionId: transaction._id,
    keyId,
    orderId: transaction.razorpayOrderId,
    amount: transaction.amount,
    currency: transaction.currency,
    plan: transaction.plan,
    billingCycle: transaction.billingCycle,
    billedToName: transaction.billedToName,
    billedToEmail: transaction.billedToEmail,
  };
}

export const getSubscriptionPlans = (_req, res) => res.json(publicPlanList());

export const getMySubscription = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select("username email subscriptionPlan subscriptionStartedAt subscriptionExpiresAt subscriptionBillingCycle subscriptionAutoRenew");
    if (!user) return res.status(401).json({ message: "Sign in again to view your subscription." });
    await expireUserSubscription(user);

    const [subscriptions, payments] = await Promise.all([
      Subscription.find({ userId: user._id }).sort({ createdAt: -1 }).limit(50).lean(),
      SubscriptionPayment.find({ userId: user._id }).sort({ createdAt: -1 }).limit(50).lean(),
    ]);
    const pending = payments.find((payment) => payment.status === "order_created");
    return res.json({
      user: { username: user.username, email: user.email },
      current: {
        plan: user.subscriptionPlan || "free",
        status: user.subscriptionPlan === "free" ? "free" : "active",
        startedAt: user.subscriptionStartedAt,
        expiresAt: user.subscriptionExpiresAt,
        billingCycle: user.subscriptionBillingCycle,
        renewalAt: user.subscriptionExpiresAt,
        autoRenew: Boolean(user.subscriptionAutoRenew),
        renewalStatus: "manual",
      },
      subscriptions,
      payments: payments.map(formatTransaction),
      pendingOrder: pending ? {
        orderId: pending.razorpayOrderId,
        plan: pending.plan,
        billingCycle: pending.billingCycle,
        amount: pending.amount,
        currency: pending.currency,
        createdAt: pending.createdAt,
        lastCheckoutState: pending.lastCheckoutState,
      } : null,
    });
  } catch (error) {
    console.error("Subscription overview error:", error.message);
    return res.status(500).json({ message: "Could not load your subscription information." });
  }
};

export const reconcileSubscriptionOrder = async (req, res) => {
  try {
    const transaction = await SubscriptionPayment.findOne({
      userId: req.user.userId,
      razorpayOrderId: req.params.orderId,
    });
    if (!transaction) return res.status(404).json({ message: "Subscription order not found." });
    if (transaction.status === "verified") {
      const subscription = await Subscription.findOne({ paymentId: transaction._id });
      await sendReceipt(transaction._id);
      return res.json({ activated: true, subscription, message: "Your subscription is active." });
    }
    if (transaction.status !== "order_created") {
      return res.status(409).json({ activated: false, message: "This order is no longer awaiting payment." });
    }

    const result = await reconcileOrderPayment(transaction);
    if (result.activated) {
      return res.json({ activated: true, subscription: result.subscription, message: "Payment confirmed. Your subscription is active." });
    }
    return res.json({ activated: false, message: "No captured payment was found. You can resume the same checkout." });
  } catch (error) {
    console.error("Subscription reconciliation error:", error.message);
    if (error.message.includes("Razorpay Test Mode credentials")) {
      return res.status(503).json({ message: error.message });
    }
    return res.status(502).json({ message: "Could not check payment status. Your order is saved; try again shortly." });
  }
};

export const createSubscriptionOrder = async (req, res) => {
  let transaction;
  try {
    const planId = String(req.body.plan || "").toLowerCase();
    const billingCycle = String(req.body.billingCycle || "").toLowerCase();
    const requestId = String(req.body.requestId || "").trim();
    const catalog = getPlanCatalog();
    const plan = catalog[planId];
    const cycle = billingCycles.find((item) => item.id === billingCycle);

    if (!plan || planId === "free" || !cycle || !/^[a-z0-9_.:-]{8,100}$/i.test(requestId)) {
      return res.status(400).json({ message: "Choose a paid plan and billing period, then try again." });
    }

    const user = await User.findById(req.user.userId);
    if (!user) return res.status(401).json({ message: "Sign in again before subscribing." });
    await expireUserSubscription(user);
    const { keyId } = getRazorpayCredentials();

    const sameRequest = await SubscriptionPayment.findOne({ userId: user._id, requestId });
    if (sameRequest?.status === "order_created" && sameRequest.razorpayOrderId) {
      return res.json(serializeOrder(sameRequest, keyId));
    }
    if (sameRequest?.status === "verified") {
      return res.status(409).json({ message: "This checkout request has already been completed. Refresh your subscription page." });
    }
    if (sameRequest) {
      return res.status(409).json({ message: "This checkout request has ended. Start a new checkout." });
    }

    let pending = await SubscriptionPayment.findOne({ userId: user._id, pendingSlot: "active" });
    if (pending) {
      if (pending.plan === planId && pending.billingCycle === billingCycle && pending.razorpayOrderId) {
        return res.json(serializeOrder(pending, keyId));
      }
      return res.status(409).json({ message: "Finish or retry your pending checkout before selecting another plan." });
    }

    const transactionId = new mongoose.Types.ObjectId();
    const now = new Date();
    const datePart = now.toISOString().slice(0, 10).replaceAll("-", "");
    const invoiceNumber = `YT-${datePart}-${transactionId.toString().slice(-8).toUpperCase()}`;
    const receipt = `sub-${transactionId.toString()}`;
    try {
      transaction = await SubscriptionPayment.create({
        _id: transactionId,
        userId: user._id,
        requestId,
        pendingSlot: "active",
        plan: planId,
        billingCycle,
        amount: plan.prices[billingCycle],
        currency: "INR",
        status: "creating",
        receipt,
        invoiceNumber,
        billedToName: user.username,
        billedToEmail: user.email,
      });
    } catch (error) {
      if (error.code === 11000) {
        const existing = await SubscriptionPayment.findOne({ userId: user._id, pendingSlot: "active" });
        if (existing?.razorpayOrderId && existing.plan === planId && existing.billingCycle === billingCycle) {
          return res.json(serializeOrder(existing, keyId));
        }
        return res.status(409).json({ message: "Another checkout is already being prepared for your account." });
      }
      throw error;
    }

    const gatewayOrder = await callRazorpay("/orders", {
      method: "POST",
      body: {
        amount: transaction.amount,
        currency: transaction.currency,
        receipt: transaction.receipt,
        notes: { subscription_payment_id: transaction._id.toString(), user_id: user._id.toString() },
      },
    });

    transaction.razorpayOrderId = gatewayOrder.id;
    transaction.razorpayOrderStatus = gatewayOrder.status || "created";
    transaction.status = "order_created";
    await transaction.save();
    return res.status(201).json(serializeOrder(transaction, keyId));
  } catch (error) {
    if (transaction?._id) {
      transaction.status = "payment_failed";
      transaction.pendingSlot = undefined;
      transaction.latestFailureReason = "The payment provider could not create an order. No payment was started.";
      await transaction.save().catch(() => {});
    }
    console.error("Create subscription order error:", error.message);
    if (error.message.includes("Razorpay Test Mode credentials")) {
      return res.status(503).json({ message: error.message });
    }
    return res.status(502).json({ message: "Could not start checkout. No payment was taken; please try again." });
  }
};

export const verifySubscriptionPayment = async (req, res) => {
  try {
    const orderId = String(req.body.razorpay_order_id || "");
    const paymentId = String(req.body.razorpay_payment_id || "");
    const signature = String(req.body.razorpay_signature || "");
    if (!orderId || !paymentId || !signature) {
      return res.status(400).json({ message: "The payment confirmation is incomplete." });
    }

    const transaction = await SubscriptionPayment.findOne({ userId: req.user.userId, razorpayOrderId: orderId });
    if (!transaction) return res.status(404).json({ message: "Subscription order not found for this account." });
    const { keySecret } = getRazorpayCredentials();
    if (!verifySignature(transaction.razorpayOrderId, paymentId, signature, keySecret)) {
      return res.status(400).json({ message: "Payment verification failed. Your plan was not changed." });
    }
    if (transaction.status === "verified") {
      const subscription = await Subscription.findOne({ paymentId: transaction._id });
      await sendReceipt(transaction._id);
      return res.json({ message: "Your subscription is active.", subscription, payment: formatTransaction(transaction) });
    }

    let gatewayPayment = await callRazorpay(`/payments/${encodeURIComponent(paymentId)}`);
    if (gatewayPayment.id !== paymentId || gatewayPayment.order_id !== transaction.razorpayOrderId
      || gatewayPayment.amount !== transaction.amount || gatewayPayment.currency !== transaction.currency) {
      return res.status(400).json({ message: "The payment details do not match this order. Your plan was not changed." });
    }

    if (gatewayPayment.status === "authorized") {
      try {
        gatewayPayment = await callRazorpay(`/payments/${encodeURIComponent(paymentId)}/capture`, {
          method: "POST",
          body: { amount: transaction.amount, currency: transaction.currency },
        });
      } catch (captureError) {
        gatewayPayment = await callRazorpay(`/payments/${encodeURIComponent(paymentId)}`);
        if (gatewayPayment.status !== "captured") throw captureError;
      }
    }

    if (gatewayPayment.status !== "captured") {
      await recordPaymentAttempt(transaction, gatewayPayment, gatewayPayment.error_description || "Payment has not been captured yet.");
      return res.status(gatewayPayment.status === "failed" ? 402 : 409).json({
        message: gatewayPayment.status === "failed"
          ? "Payment failed. You can retry this checkout without losing your plan selection."
          : "Payment confirmation is still processing. Refresh this page in a moment.",
      });
    }

    const subscription = await activateCapturedPayment(transaction, gatewayPayment);
    await transaction.populate("userId", "username email");
    return res.json({ message: "Payment verified and subscription activated.", subscription, payment: formatTransaction(transaction) });
  } catch (error) {
    console.error("Subscription verification error:", error.message);
    if (error.message.includes("Razorpay Test Mode credentials")) {
      return res.status(503).json({ message: error.message });
    }
    return res.status(502).json({ message: "Payment verification is temporarily unavailable. Your order is saved; refresh to check the result." });
  }
};

export const recordCheckoutDismissal = async (req, res) => {
  try {
    const transaction = await SubscriptionPayment.findOne({
      userId: req.user.userId,
      razorpayOrderId: req.params.orderId,
      status: "order_created",
    });
    if (!transaction) return res.status(404).json({ message: "Pending checkout not found." });
    transaction.lastCheckoutState = "dismissed";
    transaction.checkoutDismissedAt = new Date();
    await transaction.save();
    return res.json({ message: "Checkout closed. You can resume the same order later." });
  } catch (error) {
    console.error("Checkout dismissal error:", error.message);
    return res.status(500).json({ message: "Could not save the checkout status." });
  }
};

export const recordCheckoutFailure = async (req, res) => {
  try {
    const transaction = await SubscriptionPayment.findOne({
      userId: req.user.userId,
      razorpayOrderId: req.params.orderId,
      status: "order_created",
    });
    if (!transaction) return res.status(404).json({ message: "Pending checkout not found." });
    const reason = safeString(req.body.reason || "Payment attempt failed.");
    await recordPaymentAttempt(transaction, { status: "failed", id: "", error_description: reason }, reason);
    return res.json({ message: "The failed payment attempt was saved. You can retry this order." });
  } catch (error) {
    console.error("Checkout failure record error:", error.message);
    return res.status(500).json({ message: "Could not save the failed payment attempt." });
  }
};

export const resendSubscriptionReceipt = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.transactionId)) return res.status(404).json({ message: "Receipt not found." });
    const transaction = await SubscriptionPayment.findOne({ _id: req.params.transactionId, userId: req.user.userId });
    if (!transaction || transaction.status !== "verified") return res.status(404).json({ message: "Receipt not found." });
    if (transaction.receiptEmailStatus === "sending") return res.status(409).json({ message: "The receipt email is already being sent." });
    if (transaction.receiptEmailStatus === "sent") return res.json({ message: "The receipt was already sent to your account email." });
    await sendReceipt(transaction._id, true);
    const updated = await SubscriptionPayment.findById(transaction._id);
    if (updated.receiptEmailStatus !== "sent") return res.status(502).json({ message: "Email delivery failed. Check the SMTP settings and retry." });
    return res.json({ message: "Receipt email sent." });
  } catch (error) {
    console.error("Resend subscription receipt error:", error.message);
    return res.status(500).json({ message: "Could not resend the receipt email." });
  }
};

export const receiveRazorpayWebhook = async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || "";
  const signature = req.get("x-razorpay-signature") || "";
  if (!secret) return res.status(503).send("Webhook secret is not configured.");
  if (!verifyWebhookSignature(req.rawBody, signature, secret)) {
    return res.status(400).send("Invalid webhook signature.");
  }

  try {
    const event = req.body?.event;
    const gatewayPayment = req.body?.payload?.payment?.entity;
    if (!["payment.captured", "payment.failed", "payment.authorized"].includes(event) || !gatewayPayment?.order_id) {
      return res.json({ received: true, ignored: true });
    }

    const transaction = await SubscriptionPayment.findOne({ razorpayOrderId: gatewayPayment.order_id });
    if (!transaction || gatewayPayment.amount !== transaction.amount || gatewayPayment.currency !== transaction.currency) {
      return res.json({ received: true, ignored: true });
    }

    if (event === "payment.captured" && gatewayPayment.status === "captured") {
      await activateCapturedPayment(transaction, gatewayPayment);
    } else if (event === "payment.failed" || event === "payment.authorized") {
      const reason = gatewayPayment.error_description || gatewayPayment.error_reason || "";
      await recordPaymentAttempt(transaction, gatewayPayment, reason);
    }
    return res.json({ received: true });
  } catch (error) {
    console.error("Razorpay webhook error:", error.message);
    return res.status(500).send("Webhook processing failed.");
  }
};
