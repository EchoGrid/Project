import mongoose from "mongoose";

const loginEventSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  email: { type: String, default: "" },
  eventType: {
    type: String,
    enum: [
      "login_failed",
      "otp_required",
      "otp_failed",
      "otp_verified",
      "login_success",
      "logout",
      "session_revoked",
      "trusted_device_revoked",
    ],
    required: true,
  },
  message: { type: String, default: "" },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

loginEventSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model("LoginEvent", loginEventSchema);
