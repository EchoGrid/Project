import jwt from "jsonwebtoken";
import AuthSession from "../models/AuthSession.js";
import LoginEvent from "../models/LoginEvent.js";
import TrustedDevice from "../models/TrustedDevice.js";
import { getAutomaticTheme } from "./AuthHelpers.js";

export async function createAuthenticatedSession(user, metadata, deviceIdHash, trustDevice) {
  if (!user.themeManuallySet) {
    user.theme = getAutomaticTheme();
    await user.save();
  }

  if (trustDevice) {
    const trustedDays = Number(process.env.TRUSTED_DEVICE_DAYS || 30);
    const trustUntil = new Date(Date.now() + trustedDays * 24 * 60 * 60 * 1000);

    await TrustedDevice.findOneAndUpdate(
      { userId: user._id, deviceIdHash },
      {
        $set: {
          metadata,
          lastUsedAt: new Date(),
          trustUntil,
          revokedAt: null,
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  } else {
    await TrustedDevice.updateOne(
      { userId: user._id, deviceIdHash, revokedAt: null },
      { $set: { lastUsedAt: new Date() } },
    );
  }

  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const session = await AuthSession.create({
    userId: user._id,
    deviceIdHash,
    metadata,
    expiresAt,
  });

  const token = jwt.sign(
    { userId: user._id, sessionId: session._id },
    process.env.JWT_KEY,
    { expiresIn: "1h" },
  );

  await LoginEvent.create({
    userId: user._id,
    email: user.email,
    eventType: "login_success",
    message: "Login completed successfully.",
    metadata,
  });

  return { token, theme: user.theme, expiresAt };
}
