import mongoose from "mongoose";

const commentHistorySchema = new mongoose.Schema({
  commentId: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", default: null },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  action: {
    type: String,
    enum: ["created", "edited", "deleted", "reported", "moderated", "blocked", "captcha_failed"],
    required: true,
  },
  oldText: { type: String, default: "" },
  newText: { type: String, default: "" },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now },
});

commentHistorySchema.index({ commentId: 1, createdAt: -1 });

export default mongoose.model("CommentHistory", commentHistorySchema);
