import mongoose from "mongoose";
import crypto from "node:crypto";
import LoginChallenge from "../models/LoginChallenge.js";
import LoginEvent from "../models/LoginEvent.js";
import User from "../models/User.js";
import { hashLoginCode, hashValue } from "../utils/AuthHelpers.js";
import { createAuthenticatedSession } from "../utils/CreateAuthenticatedSession.js";

export const verifyLoginCode = async (req, res) => {
  try {
    const { challengeId, code, trustDevice = true } = req.body;
    const deviceId = String(req.get("x-device-id") || "");

    if (!mongoose.isValidObjectId(challengeId) || !/^\d{6}$/.test(String(code || "")) || !deviceId) {
      return res.status(400).json({ message: "Enter the six-digit code from your email." });
    }

    const challenge = await LoginChallenge.findById(challengeId);
    if (!challenge || challenge.expiresAt <= new Date()) {
      return res.status(410).json({ message: "That verification code has expired. Please sign in again." });
    }

    if (challenge.deviceIdHash !== hashValue(deviceId)) {
      return res.status(401).json({ message: "This verification request does not match the device that started sign-in." });
    }

    const providedCodeHash = Buffer.from(hashLoginCode(String(code)), "hex");
    const savedCodeHash = Buffer.from(challenge.codeHash, "hex");
    if (providedCodeHash.length !== savedCodeHash.length || !crypto.timingSafeEqual(providedCodeHash, savedCodeHash)) {
      challenge.attempts += 1;
      await challenge.save();
      await LoginEvent.create({
        userId: challenge.userId,
        email: challenge.email,
        eventType: "otp_failed",
        message: `Incorrect verification code. Attempt ${challenge.attempts} of 5.`,
        metadata: challenge.metadata,
      });

      if (challenge.attempts >= 5) {
        await LoginChallenge.deleteOne({ _id: challenge._id });
        return res.status(429).json({ message: "Too many incorrect codes. Please sign in again." });
      }

      return res.status(401).json({ message: "That code is incorrect. Please try again." });
    }

    const user = await User.findById(challenge.userId);
    if (!user) {
      await LoginChallenge.deleteOne({ _id: challenge._id });
      return res.status(404).json({ message: "Account not found. Please sign in again." });
    }

    await LoginEvent.create({
      userId: user._id,
      email: user.email,
      eventType: "otp_verified",
      message: "Email verification succeeded.",
      metadata: challenge.metadata,
    });

    await LoginChallenge.deleteOne({ _id: challenge._id });
    const session = await createAuthenticatedSession(
      user,
      challenge.metadata,
      challenge.deviceIdHash,
      Boolean(trustDevice),
    );

    return res.json({ message: "Login successful.", ...session });
  } catch (error) {
    console.error("OTP verification error:", error.message);
    return res.status(500).json({ message: "Could not verify the sign-in code." });
  }
};
