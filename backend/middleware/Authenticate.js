import jwt from "jsonwebtoken";
import AuthSession from "../models/AuthSession.js";

export const authenticate = async (req, res, next) => {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Sign in to continue." });
    }

    const token = header.slice("Bearer ".length);
    const decoded = jwt.verify(token, process.env.JWT_KEY);

    if (!decoded.sessionId) {
      return res.status(401).json({ message: "This session is no longer valid. Please sign in again." });
    }

    const session = await AuthSession.findOne({
      _id: decoded.sessionId,
      userId: decoded.userId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    });

    if (!session) {
      return res.status(401).json({ message: "This session has expired or was revoked. Please sign in again." });
    }

    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ message: "Your session is invalid. Please sign in again." });
  }
};
