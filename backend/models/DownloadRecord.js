import mongoose from "mongoose";

const downloadRecordSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  videoId: { type: String, required: true, maxlength: 200 },
  title: { type: String, required: true, maxlength: 200 },
  fileName: { type: String, required: true, maxlength: 255 },
  contentType: { type: String, required: true, maxlength: 100 },
  fileSize: { type: Number, required: true, min: 1 },
  thumbnail: { type: String, default: "", maxlength: 65000 },
  status: { type: String, enum: ["authorized", "started", "failed", "interrupted"], default: "authorized" },
  subscriptionPlan: { type: String, enum: ["free", "bronze", "silver", "gold"], required: true },
  dayKey: { type: String, required: true },
  downloadedAt: { type: Date, default: null },
  ipAddress: { type: String, default: "" },
  browser: { type: String, default: "" },
  browserVersion: { type: String, default: "" },
  operatingSystem: { type: String, default: "" },
  deviceType: { type: String, default: "" },
  deviceModel: { type: String, default: "" },
  failureReason: { type: String, default: "", maxlength: 200 },
}, { timestamps: true });

downloadRecordSchema.index({ userId: 1, videoId: 1, dayKey: 1 }, { unique: true });
downloadRecordSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model("DownloadRecord", downloadRecordSchema);
