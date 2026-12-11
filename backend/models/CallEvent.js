import mongoose from "mongoose";

const callEventSchema = new mongoose.Schema({
  roomId: { type: String, required: true, index: true },
  senderPeerId: { type: String, required: true },
  senderUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  senderName: { type: String, required: true },
  recipientPeerId: { type: String, default: null },
  type: { type: String, enum: ["offer", "answer", "candidate", "chat", "control"], required: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

callEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
callEventSchema.index({ roomId: 1, createdAt: 1 });

export default mongoose.model("CallEvent", callEventSchema);
