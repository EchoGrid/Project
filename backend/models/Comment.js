import mongoose from "mongoose";

const translationSchema = new mongoose.Schema({
  language: { type: String, required: true },
  text: { type: String, required: true },
  sourceUpdatedAt: { type: Date, required: true },
  translatedAt: { type: Date, default: Date.now },
}, { _id: false });

const commentSchema = new mongoose.Schema({
  videoId: { type: String, required: true, index: true },
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  authorName: { type: String, required: true },
  authorProfilePicture: { type: String, default: "" },
  location: { type: String, default: "" },
  text: { type: String, required: true, maxlength: 2000 },
  language: { type: String, default: "en", maxlength: 10 },
  parentCommentId: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", default: null, index: true },
  mentions: { type: [String], default: [] },
  likes: { type: [mongoose.Schema.Types.ObjectId], ref: "User", default: [] },
  dislikes: { type: [mongoose.Schema.Types.ObjectId], ref: "User", default: [] },
  isEdited: { type: Boolean, default: false },
  isDeleted: { type: Boolean, default: false },
  flaggedForReview: { type: Boolean, default: false },
  moderationStatus: { type: String, enum: ["visible", "hidden"], default: "visible" },
  translations: { type: [translationSchema], default: [] },
}, {
  timestamps: true,
  optimisticConcurrency: true,
});

commentSchema.index({ videoId: 1, createdAt: -1 });
commentSchema.index({ videoId: 1, parentCommentId: 1, createdAt: 1 });

export default mongoose.model("Comment", commentSchema);
