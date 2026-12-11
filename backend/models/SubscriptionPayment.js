import mongoose from "mongoose";

const paymentAttemptSchema = new mongoose.Schema({
  paymentId: { type: String, default: "" },
  status: { type: String, enum: ["failed", "authorized", "captured"], required: true },
  reason: { type: String, default: "", maxlength: 300 },
  occurredAt: { type: Date, default: Date.now },
}, { _id: false });

const subscriptionPaymentSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  requestId: { type: String, required: true, maxlength: 100 },
  pendingSlot: { type: String, default: undefined },
  plan: { type: String, enum: ["bronze", "silver", "gold"], required: true },
  billingCycle: { type: String, enum: ["monthly", "quarterly", "yearly"], required: true },
  amount: { type: Number, required: true, min: 100 },
  currency: { type: String, default: "INR", required: true },
  status: {
    type: String,
    enum: ["creating", "order_created", "verified", "payment_failed", "cancelled", "expired"],
    default: "creating",
  },
  razorpayOrderId: { type: String, default: undefined },
  razorpayOrderStatus: { type: String, default: "created" },
  razorpayPaymentId: { type: String, default: undefined },
  razorpayPaymentStatus: { type: String, default: "created" },
  receipt: { type: String, required: true, maxlength: 40 },
  invoiceNumber: { type: String, required: true, maxlength: 50 },
  billedToName: { type: String, required: true, maxlength: 100 },
  billedToEmail: { type: String, required: true, maxlength: 254 },
  startedAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  renewalAt: { type: Date, default: null },
  autoRenew: { type: Boolean, default: false },
  receiptEmailStatus: {
    type: String,
    enum: ["pending", "sending", "sent", "failed"],
    default: "pending",
  },
  receiptEmailSentAt: { type: Date, default: null },
  latestFailureReason: { type: String, default: "", maxlength: 300 },
  lastCheckoutState: { type: String, enum: ["awaiting", "dismissed", "failed", "completed"], default: "awaiting" },
  checkoutDismissedAt: { type: Date, default: null },
  paymentAttempts: { type: [paymentAttemptSchema], default: [] },
}, { timestamps: true });

subscriptionPaymentSchema.index({ userId: 1, requestId: 1 }, { unique: true });
subscriptionPaymentSchema.index(
  { userId: 1, pendingSlot: 1 },
  { unique: true, partialFilterExpression: { pendingSlot: "active" } },
);
subscriptionPaymentSchema.index({ razorpayOrderId: 1 }, { unique: true, sparse: true });
subscriptionPaymentSchema.index({ razorpayPaymentId: 1 }, { unique: true, sparse: true });
subscriptionPaymentSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model("SubscriptionPayment", subscriptionPaymentSchema);
