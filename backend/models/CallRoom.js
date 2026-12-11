import mongoose from "mongoose";

const participantSchema = new mongoose.Schema({
  peerId: { type: String, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  username: { type: String, required: true },
  role: { type: String, enum: ["host", "cohost", "participant"], default: "participant" },
  joinedAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },
  leftAt: { type: Date, default: null },
  removedAt: { type: Date, default: null },
  isMicOn: { type: Boolean, default: true },
  isCameraOn: { type: Boolean, default: true },
  isSharingScreen: { type: Boolean, default: false },
  isHandRaised: { type: Boolean, default: false },
  isMutedByHost: { type: Boolean, default: false },
  canShareScreen: { type: Boolean, default: true },
  canChat: { type: Boolean, default: true },
});

const callRoomSchema = new mongoose.Schema({
  roomId: { type: String, required: true, unique: true },
  hostUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  locked: { type: Boolean, default: false },
  endedAt: { type: Date, default: null },
  participants: { type: [participantSchema], default: [] },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

callRoomSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("CallRoom", callRoomSchema);
