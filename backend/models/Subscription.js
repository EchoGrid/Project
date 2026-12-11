import mongoose from "mongoose";

const subscriptionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: "SubscriptionPayment", required: true },
  plan: { type: String, enum: ["bronze", "silver", "gold"], required: true },
  billingCycle: { type: String, enum: ["monthly", "quarterly", "yearly"], required: true },
  amount: { type: Number, required: true, min: 100 },
  currency: { type: String, default: "INR", required: true },
  invoiceNumber: { type: String, required: true },
  status: { type: String, enum: ["active", "replaced", "expired"], default: "active" },
  startedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  renewalAt: { type: Date, required: true },
  autoRenew: { type: Boolean, default: false },
}, { timestamps: true });

subscriptionSchema.index({ paymentId: 1 }, { unique: true });
subscriptionSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model("Subscription", subscriptionSchema);
