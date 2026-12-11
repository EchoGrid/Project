import crypto from "node:crypto";
import mongoose from "mongoose";
import Comment from "../models/Comment.js";
import CommentCaptcha from "../models/CommentCaptcha.js";
import CommentHistory from "../models/CommentHistory.js";
import CommentReport from "../models/CommentReport.js";
import User from "../models/User.js";
import { getLoginMetadata, hashValue } from "../utils/AuthHelpers.js";

const editWindowMs = 15 * 60 * 1000;
const allowedReportReasons = ["spam", "harassment", "offensive", "misinformation", "other"];

function normalizeText(text) {
  return text.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function getContentProblem(text) {
  const blockedWords = [
    "fuck", "shit", "bitch", "asshole", "bastard", "slut", "whore",
    ...(process.env.COMMENT_BLOCKED_WORDS || "").split(",").map((word) => word.trim().toLocaleLowerCase()).filter(Boolean),
  ];
  const normalized = normalizeText(text);

  if (blockedWords.some((word) => new RegExp(`(^| )${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`, "i").test(normalized))) {
    return "abusive_language";
  }

  if (/(?:javascript|data|vbscript):/i.test(text)
    || /(?:https?:\/\/)?(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?/i.test(text)
    || /(?:bit\.ly|tinyurl\.com|t\.co|is\.gd)\//i.test(text)) {
    return "suspicious_link";
  }

  const compactText = text.replace(/\s/gu, "");
  const symbols = (compactText.match(/[\p{P}\p{S}]/gu) || []).length;
  if (compactText.length >= 12 && symbols / compactText.length > 0.65) {
    return "excessive_symbols";
  }

  if (/(.)\1{11,}/us.test(text)) {
    return "repeated_characters";
  }

  return "";
}

function getMentions(text) {
  const matches = [...text.matchAll(/(?:^|\s)@([\p{L}\p{N}_.-]{1,30})/gu)];
  return [...new Set(matches.map((match) => match[1].toLocaleLowerCase()))];
}

function captchaAnswerHash(answer) {
  return hashValue(`${String(answer).trim()}:${process.env.JWT_KEY}`);
}

async function recordBlockedAttempt(userId, reason, videoId = "") {
  await CommentHistory.create({
    actorId: userId,
    action: "blocked",
    details: { reason, videoId },
  });
}

async function makeCaptcha(userId) {
  const firstNumber = crypto.randomInt(2, 10);
  const secondNumber = crypto.randomInt(2, 10);
  const answer = firstNumber + secondNumber;
  const captcha = await CommentCaptcha.create({
    userId,
    question: `What is ${firstNumber} + ${secondNumber}?`,
    answerHash: captchaAnswerHash(answer),
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
  });
  return { id: captcha._id, question: captcha.question };
}

async function validateCaptcha(userId, captchaId, answer) {
  if (!mongoose.isValidObjectId(captchaId) || answer === undefined) return false;
  const captcha = await CommentCaptcha.findOne({
    _id: captchaId,
    userId,
    usedAt: null,
    expiresAt: { $gt: new Date() },
  });
  if (!captcha || captcha.attempts >= 3) return false;

  if (captcha.answerHash !== captchaAnswerHash(answer)) {
    captcha.attempts += 1;
    await captcha.save();
    return false;
  }

  captcha.usedAt = new Date();
  await captcha.save();
  return true;
}

function getSortComparator(sort) {
  if (sort === "oldest") return (first, second) => new Date(first.createdAt) - new Date(second.createdAt);
  if (sort === "liked") return (first, second) => second.likes.length - first.likes.length || new Date(second.createdAt) - new Date(first.createdAt);
  if (sort === "relevant") {
    return (first, second) => {
      const firstScore = first.likes.length - first.dislikes.length;
      const secondScore = second.likes.length - second.dislikes.length;
      return secondScore - firstScore || new Date(second.createdAt) - new Date(first.createdAt);
    };
  }
  return (first, second) => new Date(second.createdAt) - new Date(first.createdAt);
}

function returnCommentError(res, error) {
  if (error instanceof mongoose.Error.VersionError) {
    return res.status(409).json({ message: "This comment changed at the same time. Reload it and try again." });
  }
  console.error("Comment request error:", error.message);
  return res.status(500).json({ message: "Could not complete the comment request." });
}

export const getVideoComments = async (req, res) => {
  try {
    const videoId = String(req.params.videoId || "");
    if (!videoId || videoId.length > 200) return res.status(400).json({ message: "Invalid video ID." });

    const comments = await Comment.find({ videoId, moderationStatus: "visible" })
      .populate("authorId", "username profilePictureUrl")
      .limit(500)
      .lean();

    const responseComments = comments.map((comment) => ({
      ...comment,
      authorId: comment.authorId?._id || comment.authorId,
      authorName: comment.authorId?.username || comment.authorName,
      authorProfilePicture: comment.authorId?.profilePictureUrl || comment.authorProfilePicture,
      likes: comment.likes.map(String),
      dislikes: comment.dislikes.map(String),
    }));

    responseComments.sort(getSortComparator(req.query.sort));
    return res.json({ comments: responseComments });
  } catch (error) {
    return returnCommentError(res, error);
  }
};

export const createComment = async (req, res) => {
  try {
    const { videoId, text, parentCommentId = null, language = "en" } = req.body;
    const commentText = String(text || "").trim();
    if (!videoId || String(videoId).length > 200 || commentText.length < 1 || commentText.length > 2000) {
      return res.status(400).json({ message: "Enter a comment of 1 to 2,000 characters." });
    }

    const userId = req.user.userId;
    const contentProblem = getContentProblem(commentText);
    if (contentProblem) {
      await recordBlockedAttempt(userId, contentProblem, String(videoId));
      return res.status(422).json({ message: "This comment was blocked by the community safety filter." });
    }

    if (parentCommentId) {
      const parent = await Comment.findOne({ _id: parentCommentId, videoId, isDeleted: false, moderationStatus: "visible" });
      if (!parent) return res.status(404).json({ message: "The comment you are replying to is no longer available." });
    }

    const now = new Date();
    const lastFiveSeconds = await Comment.countDocuments({ authorId: userId, createdAt: { $gte: new Date(now.getTime() - 5000) } });
    const lastTenMinutes = await Comment.countDocuments({ authorId: userId, createdAt: { $gte: new Date(now.getTime() - 10 * 60 * 1000) } });
    if (lastFiveSeconds >= 1 || lastTenMinutes >= 12) {
      await recordBlockedAttempt(userId, "rate_limit", String(videoId));
      return res.status(429).json({ message: "You are posting comments too quickly. Please wait and try again." });
    }

    const recentComments = await Comment.find({
      authorId: userId,
      createdAt: { $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
      isDeleted: false,
    }).select("text").limit(200).lean();
    if (recentComments.some((comment) => normalizeText(comment.text) === normalizeText(commentText))) {
      await recordBlockedAttempt(userId, "duplicate_comment", String(videoId));
      return res.status(409).json({ message: "You recently posted the same comment." });
    }

    if (lastTenMinutes >= 3) {
      const captchaValid = await validateCaptcha(userId, req.body.captchaId, req.body.captchaAnswer);
      if (!captchaValid) {
        await CommentHistory.create({ actorId: userId, action: "captcha_failed", details: { videoId: String(videoId) } });
        const challenge = await makeCaptcha(userId);
        return res.status(428).json({
          message: "Please solve this quick check before posting another comment.",
          captcha: challenge,
        });
      }
    }

    const user = await User.findById(userId);
    if (!user) return res.status(401).json({ message: "Sign in again to post a comment." });
    const metadata = getLoginMetadata(req);
    const location = [metadata.city, metadata.state, metadata.country].filter(Boolean).join(", ");
    const comment = await Comment.create({
      videoId: String(videoId),
      authorId: user._id,
      authorName: user.username,
      authorProfilePicture: user.profilePictureUrl || "",
      location,
      text: commentText,
      language: /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(language) ? language : "en",
      parentCommentId: parentCommentId || null,
      mentions: getMentions(commentText),
    });

    await CommentHistory.create({
      commentId: comment._id,
      actorId: user._id,
      action: "created",
      newText: commentText,
    });

    return res.status(201).json({ message: "Comment posted.", comment });
  } catch (error) {
    return returnCommentError(res, error);
  }
};

export const editComment = async (req, res) => {
  try {
    const comment = await Comment.findOne({ _id: req.params.commentId, authorId: req.user.userId });
    if (!comment) return res.status(404).json({ message: "Comment not found." });
    if (comment.isDeleted) return res.status(400).json({ message: "Deleted comments cannot be edited." });
    if (Date.now() - comment.createdAt.getTime() > editWindowMs) {
      return res.status(403).json({ message: "Comments can only be edited for 15 minutes after posting." });
    }
    if (req.body.expectedUpdatedAt && new Date(req.body.expectedUpdatedAt).getTime() !== comment.updatedAt.getTime()) {
      return res.status(409).json({ message: "This comment changed at the same time. Reload it before editing." });
    }

    const newText = String(req.body.text || "").trim();
    if (!newText || newText.length > 2000) return res.status(400).json({ message: "Enter a comment of 1 to 2,000 characters." });
    const contentProblem = getContentProblem(newText);
    if (contentProblem) return res.status(422).json({ message: "This comment was blocked by the community safety filter." });

    const oldText = comment.text;
    comment.text = newText;
    comment.mentions = getMentions(newText);
    comment.isEdited = true;
    comment.translations = [];
    await comment.save();
    await CommentHistory.create({ commentId: comment._id, actorId: req.user.userId, action: "edited", oldText, newText });

    return res.json({ message: "Comment updated.", comment });
  } catch (error) {
    return returnCommentError(res, error);
  }
};

export const deleteComment = async (req, res) => {
  try {
    const comment = await Comment.findOne({ _id: req.params.commentId, authorId: req.user.userId });
    if (!comment) return res.status(404).json({ message: "Comment not found." });
    if (Date.now() - comment.createdAt.getTime() > editWindowMs) {
      return res.status(403).json({ message: "Comments can only be deleted for 15 minutes after posting." });
    }

    const oldText = comment.text;
    comment.text = "[deleted comment]";
    comment.isDeleted = true;
    comment.translations = [];
    await comment.save();
    await CommentHistory.create({ commentId: comment._id, actorId: req.user.userId, action: "deleted", oldText });
    return res.json({ message: "Comment deleted." });
  } catch (error) {
    return returnCommentError(res, error);
  }
};

export const reactToComment = async (req, res) => {
  try {
    const { reaction } = req.body;
    if (reaction !== "like" && reaction !== "dislike") {
      return res.status(400).json({ message: "Choose like or dislike." });
    }

    const comment = await Comment.findById(req.params.commentId);
    if (!comment || comment.isDeleted || comment.moderationStatus !== "visible") {
      return res.status(404).json({ message: "Comment not found." });
    }

    const userId = req.user.userId;
    const ownReactions = reaction === "like" ? comment.likes : comment.dislikes;
    const alreadyReacted = ownReactions.some((id) => String(id) === String(userId));
    comment.likes = comment.likes.filter((id) => String(id) !== String(userId));
    comment.dislikes = comment.dislikes.filter((id) => String(id) !== String(userId));
    if (!alreadyReacted) {
      if (reaction === "like") comment.likes.push(userId);
      else comment.dislikes.push(userId);
    }
    await comment.save();
    return res.json({ likes: comment.likes.length, dislikes: comment.dislikes.length });
  } catch (error) {
    return returnCommentError(res, error);
  }
};

export const reportComment = async (req, res) => {
  try {
    const { reason, details = "" } = req.body;
    if (!allowedReportReasons.includes(reason)) return res.status(400).json({ message: "Choose a valid report reason." });
    if (String(details).length > 500) return res.status(400).json({ message: "Report details must be 500 characters or fewer." });

    const comment = await Comment.findById(req.params.commentId);
    if (!comment || comment.isDeleted) return res.status(404).json({ message: "Comment not found." });
    if (String(comment.authorId) === String(req.user.userId)) return res.status(400).json({ message: "You cannot report your own comment." });

    await CommentReport.create({ commentId: comment._id, reporterId: req.user.userId, reason, details: String(details) });
    comment.flaggedForReview = true;
    await comment.save();
    await CommentHistory.create({
      commentId: comment._id,
      actorId: req.user.userId,
      action: "reported",
      details: { reason },
    });
    return res.status(201).json({ message: "Report sent for moderator review." });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "You already reported this comment." });
    return returnCommentError(res, error);
  }
};

export const translateComment = async (req, res) => {
  try {
    const [comment, user] = await Promise.all([
      Comment.findOne({ _id: req.params.commentId, isDeleted: false, moderationStatus: "visible" }),
      User.findById(req.user.userId).select("preferredLanguage"),
    ]);
    if (!comment) return res.status(404).json({ message: "Comment not found." });
    const targetLanguage = user?.preferredLanguage || "en";
    if (comment.language.toLowerCase().startsWith(targetLanguage.toLowerCase())) {
      return res.json({ language: targetLanguage, text: comment.text, isOriginal: true });
    }

    const existingTranslation = comment.translations.find((translation) => (
      translation.language === targetLanguage
      && translation.sourceUpdatedAt.getTime() === comment.updatedAt.getTime()
    ));
    if (existingTranslation) return res.json({ language: targetLanguage, text: existingTranslation.text });
    if (!process.env.GOOGLE_TRANSLATE_API_KEY) {
      return res.status(503).json({ message: "Comment translation is not configured. Set GOOGLE_TRANSLATE_API_KEY on the backend." });
    }

    const response = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(process.env.GOOGLE_TRANSLATE_API_KEY)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: comment.text, target: targetLanguage, source: comment.language, format: "text" }),
    });
    const result = await response.json();
    const translatedText = result.data?.translations?.[0]?.translatedText;
    if (!response.ok || !translatedText) {
      return res.status(502).json({ message: "The translation service could not translate this comment." });
    }

    comment.translations = comment.translations.filter((translation) => translation.language !== targetLanguage);
    comment.translations.push({ language: targetLanguage, text: translatedText, sourceUpdatedAt: comment.updatedAt });
    await comment.save();
    return res.json({ language: targetLanguage, text: translatedText });
  } catch (error) {
    return returnCommentError(res, error);
  }
};

export const getCommentHistory = async (req, res) => {
  try {
    const comment = await Comment.findById(req.params.commentId).select("authorId");
    if (!comment) return res.status(404).json({ message: "Comment not found." });
    const user = await User.findById(req.user.userId).select("isAdmin");
    if (String(comment.authorId) !== String(req.user.userId) && !user?.isAdmin) {
      return res.status(403).json({ message: "Only the comment author or a moderator can view this history." });
    }
    const history = await CommentHistory.find({ commentId: comment._id }).sort({ createdAt: 1 }).lean();
    return res.json({ history });
  } catch (error) {
    return returnCommentError(res, error);
  }
};

export const getPendingCommentReports = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select("isAdmin");
    if (!user?.isAdmin) return res.status(403).json({ message: "Moderator access required." });
    const reports = await CommentReport.find({ status: "pending" })
      .populate("reporterId", "username")
      .populate("commentId")
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    return res.json({ reports });
  } catch (error) {
    return returnCommentError(res, error);
  }
};

export const moderateComment = async (req, res) => {
  try {
    const moderator = await User.findById(req.user.userId).select("isAdmin");
    if (!moderator?.isAdmin) return res.status(403).json({ message: "Moderator access required." });
    const { moderationStatus, reportStatus = "reviewed" } = req.body;
    if (!["visible", "hidden"].includes(moderationStatus)) return res.status(400).json({ message: "Choose visible or hidden." });
    if (!["reviewed", "dismissed", "actioned"].includes(reportStatus)) return res.status(400).json({ message: "Choose a valid report status." });

    const comment = await Comment.findById(req.params.commentId);
    if (!comment) return res.status(404).json({ message: "Comment not found." });
    const oldStatus = comment.moderationStatus;
    comment.moderationStatus = moderationStatus;
    comment.flaggedForReview = moderationStatus === "visible" ? false : comment.flaggedForReview;
    await comment.save();
    await CommentReport.updateMany({ commentId: comment._id, status: "pending" }, {
      $set: { status: reportStatus, reviewedAt: new Date(), reviewedBy: req.user.userId },
    });
    await CommentHistory.create({
      commentId: comment._id,
      actorId: req.user.userId,
      action: "moderated",
      details: { oldStatus, moderationStatus },
    });
    return res.json({ message: "Comment moderation decision saved." });
  } catch (error) {
    return returnCommentError(res, error);
  }
};

export const updatePreferredLanguage = async (req, res) => {
  try {
    const language = String(req.body.language || "");
    if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/i.test(language)) {
      return res.status(400).json({ message: "Enter a valid language code." });
    }
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ message: "User not found." });
    user.preferredLanguage = language.toLowerCase();
    await user.save();
    return res.json({ preferredLanguage: user.preferredLanguage });
  } catch (error) {
    return returnCommentError(res, error);
  }
};

export const searchMentionUsers = async (req, res) => {
  try {
    const query = String(req.query.q || "").trim().replace(/^@/, "");
    if (query.length < 2) return res.json({ users: [] });
    const users = await User.find({ username: { $regex: `^${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, $options: "i" } })
      .select("username profilePictureUrl")
      .limit(8)
      .lean();
    return res.json({ users });
  } catch (error) {
    return returnCommentError(res, error);
  }
};
