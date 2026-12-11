import mongoose from "mongoose";

const commentReportSchema = new mongoose.Schema({
  commentId: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", required: true },
  reporterId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  reason: {
    type: String,
    enum: ["spam", "harassment", "offensive", "misinformation", "other"],
    required: true,
  },
  details: { type: String, maxlength: 500, default: "" },
  status: { type: String, enum: ["pending", "reviewed", "dismissed", "actioned"], default: "pending" },
  createdAt: { type: Date, default: Date.now },
  reviewedAt: { type: Date, default: null },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
});

commentReportSchema.index({ commentId: 1, reporterId: 1 }, { unique: true });

export default mongoose.model("CommentReport", commentReportSchema);
