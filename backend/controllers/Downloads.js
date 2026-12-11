import mongoose from "mongoose";
import DownloadQuota from "../models/DownloadQuota.js";
import DownloadRecord from "../models/DownloadRecord.js";
import User from "../models/User.js";
import { getLoginMetadata } from "../utils/AuthHelpers.js";
import { expireUserSubscription } from "../utils/SubscriptionPlans.js";

const dailyLimits = { free: 1, bronze: 3, silver: 5, gold: 10 };
const reservationTimeoutMs = 30 * 60 * 1000;

function getDayKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getNextReset(dayKey) {
  return new Date(Date.parse(`${dayKey}T00:00:00+05:30`) + 24 * 60 * 60 * 1000);
}

async function getActivePlan(user) {
  let plan = user.subscriptionPlan || "free";
  if (!dailyLimits[plan]) plan = "free";
  await expireUserSubscription(user);
  plan = user.subscriptionPlan || "free";
  if (!dailyLimits[plan]) plan = "free";

  return { plan, expiresAt: plan === "free" ? null : user.subscriptionExpiresAt };
}

async function getQuotaDocument(userId, dayKey) {
  const expiresAt = new Date(getNextReset(dayKey).getTime() + 24 * 60 * 60 * 1000);
  try {
    return await DownloadQuota.findOneAndUpdate(
      { userId, dayKey },
      { $setOnInsert: { userId, dayKey, used: 0, expiresAt } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    return DownloadQuota.findOne({ userId, dayKey });
  }
}

async function releaseQuotaUse(userId, dayKey) {
  await DownloadQuota.updateOne(
    { userId, dayKey, used: { $gt: 0 } },
    { $inc: { used: -1 } },
  );
}

async function getQuotaDetails(user, dayKey) {
  const { plan, expiresAt } = await getActivePlan(user);
  const quota = await getQuotaDocument(user._id, dayKey);
  const limit = dailyLimits[plan];
  return {
    plan,
    limit,
    used: quota?.used || 0,
    remaining: Math.max(0, limit - (quota?.used || 0)),
    resetsAt: getNextReset(dayKey),
    subscriptionExpiresAt: expiresAt,
  };
}

async function cleanOldReservations(userId) {
  const timeout = new Date(Date.now() - reservationTimeoutMs);
  const oldReservations = await DownloadRecord.find({
    userId,
    status: "authorized",
    updatedAt: { $lte: timeout },
  }).select("_id").limit(100).lean();

  for (const record of oldReservations) {
    const changed = await DownloadRecord.findOneAndUpdate(
      { _id: record._id, status: "authorized", updatedAt: { $lte: timeout } },
      { $set: { status: "interrupted", failureReason: "Download did not finish." } },
      { new: true },
    );
    if (changed) await releaseQuotaUse(userId, changed.dayKey);
  }
}

function getUserId(req) {
  return req.user.userId;
}

function makeDeviceDetails(request) {
  const metadata = getLoginMetadata(request);
  return {
    ipAddress: metadata.ip,
    browser: metadata.browser,
    browserVersion: metadata.browserVersion,
    operatingSystem: metadata.operatingSystem,
    deviceType: metadata.deviceType,
    deviceModel: metadata.deviceModel,
  };
}

function sendError(res, error) {
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    return res.status(400).json({ message: "The download information is invalid." });
  }
  console.error("Download request error:", error.message);
  return res.status(500).json({ message: "Could not complete the download request." });
}

export const getDownloadQuota = async (req, res) => {
  try {
    const user = await User.findById(getUserId(req));
    if (!user) return res.status(401).json({ message: "Sign in again to view downloads." });
    const dayKey = getDayKey();
    await cleanOldReservations(user._id);
    return res.json(await getQuotaDetails(user, dayKey));
  } catch (error) {
    return sendError(res, error);
  }
};

export const getUserDownloads = async (req, res) => {
  try {
    const user = await User.findById(getUserId(req));
    if (!user) return res.status(401).json({ message: "Sign in again to view downloads." });
    const dayKey = getDayKey();
    await cleanOldReservations(user._id);
    const [records, quota] = await Promise.all([
      DownloadRecord.find({ userId: user._id }).sort({ createdAt: -1 }).limit(200).lean(),
      getQuotaDetails(user, dayKey),
    ]);
    return res.json({ records, quota });
  } catch (error) {
    return sendError(res, error);
  }
};

export const authorizeDownload = async (req, res) => {
  try {
    const videoId = String(req.body.videoId || "").trim();
    const title = String(req.body.title || "").trim();
    const fileName = String(req.body.fileName || "").split(/[\\/]/).pop().trim().slice(0, 255);
    const contentType = String(req.body.contentType || "").trim().toLowerCase();
    const fileSize = Number(req.body.fileSize);
    let thumbnail = String(req.body.thumbnail || "");

    if (!videoId || videoId.length > 200 || !title || title.length > 200 || !fileName
      || !contentType.startsWith("video/") || !Number.isSafeInteger(fileSize) || fileSize < 1) {
      return res.status(400).json({ message: "The local video information is incomplete or invalid." });
    }
    if (thumbnail.length > 65000 || (thumbnail && !/^data:image\/(?:jpeg|png|webp);base64,/i.test(thumbnail))) thumbnail = "";

    const user = await User.findById(getUserId(req));
    if (!user) return res.status(401).json({ message: "Sign in again to download videos." });
    const dayKey = getDayKey();
    await cleanOldReservations(user._id);
    const { plan } = await getActivePlan(user);
    let existing = await DownloadRecord.findOne({ userId: user._id, videoId, dayKey });

    if (existing?.status === "started" || existing?.status === "authorized") {
      const quota = await getQuotaDetails(user, dayKey);
      return res.json({ record: existing, alreadyDownloaded: existing.status === "started", quota });
    }

    const quota = await getQuotaDocument(user._id, dayKey);
    const reservedQuota = await DownloadQuota.findOneAndUpdate(
      { userId: user._id, dayKey, used: { $lt: dailyLimits[plan] } },
      { $inc: { used: 1 } },
      { new: true },
    );
    if (!reservedQuota) {
      const details = await getQuotaDetails(user, dayKey);
      return res.status(429).json({ message: "You have used today's video download limit.", quota: details });
    }

    const recordDetails = {
      title,
      fileName,
      contentType,
      fileSize,
      thumbnail,
      status: "authorized",
      subscriptionPlan: plan,
      dayKey,
      downloadedAt: null,
      failureReason: "",
      ...makeDeviceDetails(req),
    };

    if (existing) {
      const reauthorized = await DownloadRecord.findOneAndUpdate(
        { _id: existing._id, status: { $in: ["failed", "interrupted"] } },
        { $set: recordDetails },
        { new: true },
      );
      if (!reauthorized) {
        await releaseQuotaUse(user._id, dayKey);
        existing = await DownloadRecord.findOne({ userId: user._id, videoId, dayKey });
        const details = await getQuotaDetails(user, dayKey);
        return res.json({ record: existing, alreadyDownloaded: existing?.status === "started", quota: details });
      }
      const details = await getQuotaDetails(user, dayKey);
      return res.json({ record: reauthorized, alreadyDownloaded: false, quota: details });
    }

    try {
      const record = await DownloadRecord.create({
        userId: user._id,
        videoId,
        ...recordDetails,
      });
      const details = await getQuotaDetails(user, dayKey);
      return res.status(201).json({ record, alreadyDownloaded: false, quota: details });
    } catch (error) {
      await releaseQuotaUse(user._id, dayKey);
      if (error.code === 11000) {
        const duplicate = await DownloadRecord.findOne({ userId: user._id, videoId, dayKey });
        if (duplicate) {
          const details = await getQuotaDetails(user, dayKey);
          return res.json({ record: duplicate, alreadyDownloaded: duplicate.status === "started", quota: details });
        }
      }
      throw error;
    }
  } catch (error) {
    return sendError(res, error);
  }
};

export const completeDownload = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.downloadId)) return res.status(404).json({ message: "Download record not found." });
    const record = await DownloadRecord.findOneAndUpdate(
      { _id: req.params.downloadId, userId: getUserId(req), status: "authorized" },
      { $set: { status: "started", downloadedAt: new Date() } },
      { new: true },
    );
    if (record) return res.json({ record, message: "Download recorded." });

    const existing = await DownloadRecord.findOne({ _id: req.params.downloadId, userId: getUserId(req) });
    if (!existing) return res.status(404).json({ message: "Download record not found." });
    if (existing.status === "started") return res.json({ record: existing, message: "Download start is already recorded." });
    return res.status(409).json({ message: "This download authorization expired. Try the download again." });
  } catch (error) {
    return sendError(res, error);
  }
};

export const failDownload = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.downloadId)) return res.status(404).json({ message: "Download record not found." });
    const record = await DownloadRecord.findOneAndUpdate(
      { _id: req.params.downloadId, userId: getUserId(req), status: "authorized" },
      { $set: { status: "failed", failureReason: "The browser could not start the download." } },
      { new: true },
    );
    if (!record) return res.status(409).json({ message: "This download is no longer active." });
    await releaseQuotaUse(record.userId, record.dayKey);
    return res.json({ record, message: "Failed download recorded." });
  } catch (error) {
    return sendError(res, error);
  }
};
