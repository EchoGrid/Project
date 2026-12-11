import mongoose from "mongoose";

const commentCaptchaSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  question: { type: String, required: true },
  answerHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  usedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
});

commentCaptchaSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("CommentCaptcha", commentCaptchaSchema);
