import crypto from "node:crypto";
import mongoose from "mongoose";
import CallEvent from "../models/CallEvent.js";
import CallRoom from "../models/CallRoom.js";
import User from "../models/User.js";

const onlineWindowMs = 20 * 1000;
const eventLifetimeMs = 12 * 60 * 60 * 1000;

function getParticipantLimit() {
  return Math.max(2, Math.min(8, Number(process.env.CALL_MAX_PARTICIPANTS) || 4));
}

export const getCallIceServers = (req, res) => {
  const stunUrls = (process.env.CALL_STUN_URL || "stun:stun.l.google.com:19302")
    .split(",").map((url) => url.trim()).filter(Boolean);
  const iceServers = stunUrls.length ? [{ urls: stunUrls }] : [];

  if (process.env.CALL_TURN_URL && process.env.CALL_TURN_SECRET) {
    const expiry = Math.floor(Date.now() / 1000) + 60 * 60;
    const prefix = process.env.CALL_TURN_USERNAME_PREFIX || "call";
    const username = `${expiry}:${prefix}:${req.user.userId}`;
    const credential = crypto.createHmac("sha1", process.env.CALL_TURN_SECRET).update(username).digest("base64");
    iceServers.push({
      urls: process.env.CALL_TURN_URL.split(",").map((url) => url.trim()).filter(Boolean),
      username,
      credential,
    });
  }

  return res.json({ iceServers });
};

function getUserId(req) {
  return req.user.userId;
}

function getPeerId(req) {
  const peerId = String(req.body.peerId || "");
  return /^[a-zA-Z0-9-]{12,80}$/.test(peerId) ? peerId : "";
}

function getRoomId(req) {
  return String(req.params.roomId || "");
}

function getRoomError(res, error) {
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    return res.status(400).json({ message: "The call request is invalid." });
  }
  console.error("Call request error:", error.message);
  return res.status(500).json({ message: "Could not complete the call request." });
}

function isOnline(participant, now = Date.now()) {
  return !participant.leftAt && !participant.removedAt
    && now - new Date(participant.lastSeenAt).getTime() <= onlineWindowMs;
}

function activeParticipantCountExpression(cutoff) {
  return {
    $size: {
      $filter: {
        input: { $ifNull: ["$participants", []] },
        as: "participant",
        cond: {
          $and: [
            { $eq: ["$$participant.leftAt", null] },
            { $eq: ["$$participant.removedAt", null] },
            { $gte: ["$$participant.lastSeenAt", cutoff] },
          ],
        },
      },
    },
  };
}

function participantResponse(participant, now) {
  const data = participant.toObject ? participant.toObject() : participant;
  return { ...data, connected: isOnline(data, now) };
}

async function getRoomForParticipant(roomId, userId, peerId) {
  const room = await CallRoom.findOne({ roomId });
  if (!room) return { error: "Call not found.", status: 404 };
  const participant = room.participants.find((item) => item.peerId === peerId && String(item.userId) === String(userId));
  if (!participant || participant.leftAt || participant.removedAt) return { error: "You are no longer in this call.", status: 403 };
  return { room, participant };
}

async function saveCallEvent({ roomId, senderPeerId, senderUserId, senderName, recipientPeerId = null, type, payload }) {
  return CallEvent.create({
    roomId,
    senderPeerId,
    senderUserId,
    senderName,
    recipientPeerId,
    type,
    payload,
    expiresAt: new Date(Date.now() + eventLifetimeMs),
  });
}

export const createCall = async (req, res) => {
  try {
    const user = await User.findById(getUserId(req)).select("username");
    if (!user) return res.status(401).json({ message: "Sign in again to start a call." });
    const roomId = crypto.randomUUID();
    await CallRoom.create({
      roomId,
      hostUserId: user._id,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    return res.status(201).json({ roomId, link: `/call/${roomId}`, maxParticipants: getParticipantLimit() });
  } catch (error) {
    return getRoomError(res, error);
  }
};

export const joinCall = async (req, res) => {
  try {
    const peerId = getPeerId(req);
    if (!peerId) return res.status(400).json({ message: "This browser could not create a call connection ID." });
    const user = await User.findById(getUserId(req)).select("username");
    if (!user) return res.status(401).json({ message: "Sign in again to join this call." });
    let room = await CallRoom.findOne({ roomId: getRoomId(req) });
    if (!room) return res.status(404).json({ message: "Call not found or its link has expired." });
    if (room.endedAt) return res.status(410).json({ message: "The host ended this call." });

    let participant = room.participants.find((item) => item.peerId === peerId);
    if (participant && String(participant.userId) !== String(user._id)) {
      return res.status(403).json({ message: "That browser connection ID belongs to another account." });
    }
    if (participant?.removedAt) return res.status(403).json({ message: "The host removed you from this call." });
    if (room.locked && !participant && String(room.hostUserId) !== String(user._id)) {
      return res.status(403).json({ message: "The host locked this call." });
    }

    const now = Date.now();
    const role = String(room.hostUserId) === String(user._id) ? "host" : "participant";
    if (participant && isOnline(participant, now)) {
      participant.username = user.username;
      participant.lastSeenAt = new Date();
      if (role === "host") participant.role = "host";
      await room.save();
    } else {
      const cutoff = new Date(now - onlineWindowMs);
      const limit = getParticipantLimit();
      const roomFilter = {
        roomId: room.roomId,
        endedAt: null,
        $expr: { $lt: [activeParticipantCountExpression(cutoff), limit] },
      };
      if (room.locked && role !== "host") {
        return res.status(403).json({ message: "The host locked this call." });
      }
      if (participant) {
        roomFilter.participants = { $elemMatch: { peerId, userId: user._id, removedAt: null } };
        const resumedRoom = await CallRoom.findOneAndUpdate(roomFilter, {
          $set: {
            "participants.$.username": user.username,
            "participants.$.leftAt": null,
            "participants.$.lastSeenAt": new Date(),
            ...(role === "host" ? { "participants.$.role": "host" } : {}),
          },
        }, { new: true });
        if (resumedRoom) room = resumedRoom;
      } else {
        roomFilter["participants.peerId"] = { $ne: peerId };
        if (role !== "host") roomFilter.locked = false;
        const updatedRoom = await CallRoom.findOneAndUpdate(roomFilter, {
          $push: { participants: { peerId, userId: user._id, username: user.username, role, lastSeenAt: new Date() } },
        }, { new: true, runValidators: true });
        if (updatedRoom) room = updatedRoom;
      }

      participant = room.participants.find((item) => item.peerId === peerId);
      if (!participant || !isOnline(participant)) {
        const latestRoom = await CallRoom.findOne({ roomId: getRoomId(req) });
        const latestParticipant = latestRoom?.participants.find((item) => item.peerId === peerId);
        if (latestRoom?.locked && role !== "host") return res.status(403).json({ message: "The host locked this call." });
        if (latestParticipant && String(latestParticipant.userId) === String(user._id) && isOnline(latestParticipant)) {
          room = latestRoom;
          participant = latestParticipant;
        } else {
          return res.status(409).json({ message: `This call is full. It allows up to ${limit} participants.` });
        }
      }
    }
    return res.json({
      roomId: room.roomId,
      peerId,
      role: participant?.role || role,
      participants: room.participants.map((item) => participantResponse(item, Date.now())),
      locked: room.locked,
      maxParticipants: getParticipantLimit(),
      startedAt: room.createdAt,
    });
  } catch (error) {
    return getRoomError(res, error);
  }
};

export const pollCall = async (req, res) => {
  try {
    const peerId = getPeerId(req);
    if (!peerId) return res.status(400).json({ message: "The call connection ID is invalid." });
    const membership = await getRoomForParticipant(getRoomId(req), getUserId(req), peerId);
    if (membership.error) return res.status(membership.status).json({ message: membership.error });
    const { room, participant } = membership;
    if (room.endedAt) return res.status(410).json({ message: "The host ended this call." });
    const body = req.body;
    participant.lastSeenAt = new Date();
    participant.isMicOn = participant.isMutedByHost ? false : Boolean(body.isMicOn);
    participant.isCameraOn = Boolean(body.isCameraOn);
    participant.isSharingScreen = Boolean(body.isSharingScreen && participant.canShareScreen);
    participant.isHandRaised = Boolean(body.isHandRaised);
    await room.save();

    const cursor = String(body.cursor || "");
    const eventQuery = {
      roomId: room.roomId,
      $or: [{ recipientPeerId: null }, { recipientPeerId: peerId }],
    };
    if (mongoose.isValidObjectId(cursor)) eventQuery._id = { $gt: cursor };
    const events = await CallEvent.find(eventQuery).sort({ _id: cursor ? 1 : -1 }).limit(100).lean();
    if (!cursor) events.reverse();
    const nextCursor = events.length ? String(events[events.length - 1]._id) : cursor;

    return res.json({
      events,
      cursor: nextCursor,
      participants: room.participants.map((item) => participantResponse(item, Date.now())),
      room: { locked: room.locked, endedAt: room.endedAt, hostUserId: room.hostUserId },
      currentParticipant: participantResponse(participant, Date.now()),
    });
  } catch (error) {
    return getRoomError(res, error);
  }
};

export const sendCallSignal = async (req, res) => {
  try {
    const peerId = getPeerId(req);
    const recipientPeerId = String(req.body.toPeerId || "");
    const { type, payload } = req.body;
    if (!peerId || !recipientPeerId || !["offer", "answer", "candidate"].includes(type) || !payload) {
      return res.status(400).json({ message: "The call signal is invalid." });
    }
    if (JSON.stringify(payload).length > 100000) return res.status(413).json({ message: "The call signal is too large." });
    const membership = await getRoomForParticipant(getRoomId(req), getUserId(req), peerId);
    if (membership.error) return res.status(membership.status).json({ message: membership.error });
    if (membership.room.endedAt) return res.status(410).json({ message: "The host ended this call." });
    const targetExists = membership.room.participants.some((item) => item.peerId === recipientPeerId && isOnline(item));
    if (!targetExists) return res.status(404).json({ message: "The other participant is no longer in this call." });

    await saveCallEvent({
      roomId: membership.room.roomId,
      senderPeerId: peerId,
      senderUserId: getUserId(req),
      senderName: membership.participant.username,
      recipientPeerId,
      type,
      payload,
    });
    return res.status(202).json({ message: "Signal sent." });
  } catch (error) {
    return getRoomError(res, error);
  }
};

export const sendCallChat = async (req, res) => {
  try {
    const peerId = getPeerId(req);
    const text = String(req.body.text || "").trim();
    if (!peerId || !text || text.length > 1000) return res.status(400).json({ message: "Enter a message of up to 1,000 characters." });
    const membership = await getRoomForParticipant(getRoomId(req), getUserId(req), peerId);
    if (membership.error) return res.status(membership.status).json({ message: membership.error });
    if (membership.room.endedAt) return res.status(410).json({ message: "The host ended this call." });
    if (!membership.participant.canChat) return res.status(403).json({ message: "The host disabled chat for you." });
    const event = await saveCallEvent({
      roomId: membership.room.roomId,
      senderPeerId: peerId,
      senderUserId: getUserId(req),
      senderName: membership.participant.username,
      type: "chat",
      payload: { text },
    });
    return res.status(201).json({ event });
  } catch (error) {
    return getRoomError(res, error);
  }
};

export const controlCall = async (req, res) => {
  try {
    const peerId = getPeerId(req);
    const { action, targetPeerId, value } = req.body;
    const membership = await getRoomForParticipant(getRoomId(req), getUserId(req), peerId);
    if (membership.error) return res.status(membership.status).json({ message: membership.error });
    const { room, participant } = membership;
    if (room.endedAt) return res.status(410).json({ message: "The host ended this call." });
    const canModerate = participant.role === "host" || participant.role === "cohost";
    if (!canModerate) return res.status(403).json({ message: "Only the host or a co-host can manage the call." });

    if (action === "lock" || action === "end") {
      if (participant.role !== "host") return res.status(403).json({ message: "Only the host can change this room setting." });
      if (action === "lock") room.locked = Boolean(value);
      else room.endedAt = new Date();
      await room.save();
      return res.json({ locked: room.locked, endedAt: room.endedAt });
    }

    const target = room.participants.find((item) => item.peerId === targetPeerId);
    if (!target) return res.status(404).json({ message: "Participant not found." });
    if (target.role === "host") return res.status(400).json({ message: "The host cannot be changed by another participant." });

    const allowedActions = ["mute", "remove", "cohost", "sharePermission", "chatPermission"];
    if (!allowedActions.includes(action)) return res.status(400).json({ message: "Call action is invalid." });
    if (action === "remove") {
      target.removedAt = new Date();
      target.leftAt = new Date();
    } else if (action === "mute") {
      target.isMutedByHost = Boolean(value);
      if (target.isMutedByHost) target.isMicOn = false;
    } else if (action === "cohost") {
      if (participant.role !== "host") return res.status(403).json({ message: "Only the host can assign a co-host." });
      target.role = value ? "cohost" : "participant";
    } else if (action === "sharePermission") {
      target.canShareScreen = Boolean(value);
    } else if (action === "chatPermission") {
      target.canChat = Boolean(value);
    }
    await room.save();
    await saveCallEvent({
      roomId: room.roomId,
      senderPeerId: peerId,
      senderUserId: getUserId(req),
      senderName: participant.username,
      recipientPeerId: target.peerId,
      type: "control",
      payload: { action, value: Boolean(value) },
    });
    return res.json({ message: "Call setting updated." });
  } catch (error) {
    return getRoomError(res, error);
  }
};

export const leaveCall = async (req, res) => {
  try {
    const peerId = getPeerId(req);
    const membership = await getRoomForParticipant(getRoomId(req), getUserId(req), peerId);
    if (membership.error) return res.status(membership.status).json({ message: membership.error });
    membership.participant.leftAt = new Date();
    membership.participant.lastSeenAt = new Date();
    membership.participant.isSharingScreen = false;
    await membership.room.save();
    return res.json({ message: "You left the call." });
  } catch (error) {
    return getRoomError(res, error);
  }
};
