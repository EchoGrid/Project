import bcrypt from "bcrypt";
import crypto from "node:crypto";
import User from "../models/User.js";
import LoginEvent from "../models/LoginEvent.js";
import LoginChallenge from "../models/LoginChallenge.js";
import TrustedDevice from "../models/TrustedDevice.js";
import {
  getLoginMetadata,
  hashLoginCode,
  hashValue,
  isSameLoginContext,
  sendLoginCode,
} from "../utils/AuthHelpers.js";
import { createAuthenticatedSession } from "../utils/CreateAuthenticatedSession.js";

export const loginUser = async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const deviceId = String(req.get("x-device-id") || "");

    if (!email || !password || !deviceId || deviceId.length > 200) {
      return res.status(400).json({ message: "Email, password, and device information are required." });
    }

    const metadata = getLoginMetadata(req);
    const user = await User.findOne({ email });

    if (!user || !(await bcrypt.compare(password, user.password))) {
      await LoginEvent.create({
        userId: user?._id || null,
        email,
        eventType: "login_failed",
        message: "Invalid email or password.",
        metadata,
      });
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const deviceIdHash = hashValue(deviceId);
    const trustedDevice = await TrustedDevice.findOne({
      userId: user._id,
      deviceIdHash,
      revokedAt: null,
      trustUntil: { $gt: new Date() },
    });

    if (trustedDevice && isSameLoginContext(trustedDevice.metadata, metadata)) {
      const session = await createAuthenticatedSession(user, metadata, deviceIdHash, false);
      return res.json({ message: "Login successful.", ...session });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const challenge = await LoginChallenge.create({
      userId: user._id,
      email: user.email,
      codeHash: hashLoginCode(code),
      deviceIdHash,
      metadata,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    try {
      await sendLoginCode(user.email, code);
    } catch (emailError) {
      await LoginChallenge.deleteOne({ _id: challenge._id });
      throw emailError;
    }

    await LoginEvent.create({
      userId: user._id,
      email: user.email,
      eventType: "otp_required",
      message: "A new or changed login context requires email verification.",
      metadata,
    });

    return res.status(202).json({
      message: `A verification code was sent to ${user.email}.`,
      challengeId: challenge._id,
    });
  } catch (error) {
    console.error("Login error:", error.message);
    return res.status(500).json({ message: "Could not complete login. Check the server email configuration and try again." });
  }
};
