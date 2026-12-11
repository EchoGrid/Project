import mongoose from "mongoose";
import AuthSession from "../models/AuthSession.js";
import LoginEvent from "../models/LoginEvent.js";
import TrustedDevice from "../models/TrustedDevice.js";

export const getSecurityOverview = async (req, res) => {
  try {
    const userId = req.user.userId;
    const [events, sessions, trustedDevices] = await Promise.all([
      LoginEvent.find({ userId }).sort({ createdAt: -1 }).limit(100).lean(),
      AuthSession.find({ userId }).sort({ createdAt: -1 }).limit(50).lean(),
      TrustedDevice.find({ userId }).sort({ lastUsedAt: -1 }).limit(50).lean(),
    ]);

    return res.json({
      events,
      sessions,
      trustedDevices,
      currentSessionId: req.user.sessionId,
    });
  } catch (error) {
    console.error("Security overview error:", error.message);
    return res.status(500).json({ message: "Could not load account security information." });
  }
};

export const revokeSession = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.sessionId)) {
      return res.status(400).json({ message: "Invalid session." });
    }

    const session = await AuthSession.findOneAndUpdate(
      { _id: req.params.sessionId, userId: req.user.userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      { new: true },
    );

    if (!session) return res.status(404).json({ message: "Active session not found." });

    await LoginEvent.create({
      userId: req.user.userId,
      eventType: "session_revoked",
      message: "A session was revoked from account security settings.",
      metadata: session.metadata,
    });

    return res.json({ message: "Session revoked." });
  } catch (error) {
    console.error("Session revocation error:", error.message);
    return res.status(500).json({ message: "Could not revoke that session." });
  }
};

export const revokeTrustedDevice = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.deviceId)) {
      return res.status(400).json({ message: "Invalid trusted device." });
    }

    const device = await TrustedDevice.findOneAndUpdate(
      { _id: req.params.deviceId, userId: req.user.userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      { new: true },
    );

    if (!device) return res.status(404).json({ message: "Trusted device not found." });

    await LoginEvent.create({
      userId: req.user.userId,
      eventType: "trusted_device_revoked",
      message: "A trusted device was removed.",
      metadata: device.metadata,
    });

    return res.json({ message: "Trusted device removed." });
  } catch (error) {
    console.error("Trusted device revocation error:", error.message);
    return res.status(500).json({ message: "Could not remove that trusted device." });
  }
};

export const logout = async (req, res) => {
  try {
    const session = await AuthSession.findOneAndUpdate(
      { _id: req.user.sessionId, userId: req.user.userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      { new: true },
    );

    if (session) {
      await LoginEvent.create({
        userId: req.user.userId,
        eventType: "logout",
        message: "User signed out.",
        metadata: session.metadata,
      });
    }

    return res.json({ message: "Logged out." });
  } catch (error) {
    console.error("Logout error:", error.message);
    return res.status(500).json({ message: "Could not log out." });
  }
};
