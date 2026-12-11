import mongoose from "mongoose";

const trustedDeviceSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  deviceIdHash: { type: String, required: true },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now },
  lastUsedAt: { type: Date, default: Date.now },
  trustUntil: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
});

trustedDeviceSchema.index({ userId: 1, deviceIdHash: 1 }, { unique: true });

export default mongoose.model("TrustedDevice", trustedDeviceSchema);
