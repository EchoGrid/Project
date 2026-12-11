import mongoose from "mongoose";

const downloadQuotaSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  dayKey: { type: String, required: true },
  used: { type: Number, default: 0, min: 0 },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

downloadQuotaSchema.index({ userId: 1, dayKey: 1 }, { unique: true });
downloadQuotaSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("DownloadQuota", downloadQuotaSchema);
