import express from "express"
import cors from "cors"
import dotenv from "dotenv"
import { connectDB } from "./config/db.js"
import { getMe } from "./controllers/GetMe.js"
import { loginUser } from "./controllers/Login.js"
import { authenticate } from "./middleware/Authenticate.js";
import { registerUser } from "./controllers/Register.js"
import { verifyLoginCode } from "./controllers/VerifyLoginCode.js"
import { getSecurityOverview, logout, revokeSession, revokeTrustedDevice } from "./controllers/Security.js"
import { updateTheme } from "./controllers/Theme.js"
import {
    createComment,
    deleteComment,
    editComment,
    getCommentHistory,
    getPendingCommentReports,
    getVideoComments,
    moderateComment,
    reactToComment,
    reportComment,
    searchMentionUsers,
    translateComment,
    updatePreferredLanguage,
} from "./controllers/Comments.js"
import {
    authorizeDownload,
    completeDownload,
    failDownload,
    getDownloadQuota,
    getUserDownloads,
} from "./controllers/Downloads.js"
import { controlCall, createCall, getCallIceServers, joinCall, leaveCall, pollCall, sendCallChat, sendCallSignal } from "./controllers/Calls.js"
import { expireSubscriptions } from "./utils/SubscriptionPlans.js"
import {
    createSubscriptionOrder,
    getMySubscription,
    getSubscriptionPlans,
    receiveRazorpayWebhook,
    recordCheckoutDismissal,
    recordCheckoutFailure,
    reconcileSubscriptionOrder,
    resendSubscriptionReceipt,
    verifySubscriptionPayment,
} from "./controllers/Subscriptions.js"

dotenv.config()

const app = express()

if (process.env.TRUST_PROXY) {
    const proxyHops = Number(process.env.TRUST_PROXY)
    app.set("trust proxy", Number.isNaN(proxyHops) ? process.env.TRUST_PROXY : proxyHops)
}

app.use(cors())
app.use(express.json({
    verify(request, _response, buffer) {
        if (request.originalUrl.startsWith("/subscriptions/webhook")) {
            request.rawBody = Buffer.from(buffer)
        }
    },
}))

app.get("/", (request, response) => {
    response.send("Everthing's working as intended!")
})

app.get("/auth/me", authenticate, getMe)

app.post("/auth/register", registerUser)
app.post("/auth/login", loginUser)
app.post("/auth/verify-otp", verifyLoginCode)
app.post("/auth/logout", authenticate, logout)
app.get("/auth/security", authenticate, getSecurityOverview)
app.delete("/auth/security/sessions/:sessionId", authenticate, revokeSession)
app.delete("/auth/security/devices/:deviceId", authenticate, revokeTrustedDevice)
app.patch("/auth/theme", authenticate, updateTheme)
app.patch("/auth/language", authenticate, updatePreferredLanguage)

app.get("/subscriptions/plans", getSubscriptionPlans)
app.get("/subscriptions/me", authenticate, getMySubscription)
app.post("/subscriptions/orders", authenticate, createSubscriptionOrder)
app.post("/subscriptions/verify", authenticate, verifySubscriptionPayment)
app.post("/subscriptions/orders/:orderId/dismiss", authenticate, recordCheckoutDismissal)
app.post("/subscriptions/orders/:orderId/fail", authenticate, recordCheckoutFailure)
app.post("/subscriptions/orders/:orderId/reconcile", authenticate, reconcileSubscriptionOrder)
app.post("/subscriptions/:transactionId/receipt", authenticate, resendSubscriptionReceipt)
app.post("/subscriptions/webhook", receiveRazorpayWebhook)

app.get("/comments/users", authenticate, searchMentionUsers)
app.get("/comments/reports", authenticate, getPendingCommentReports)
app.get("/comments/video/:videoId", getVideoComments)
app.post("/comments", authenticate, createComment)
app.patch("/comments/:commentId", authenticate, editComment)
app.delete("/comments/:commentId", authenticate, deleteComment)
app.post("/comments/:commentId/reaction", authenticate, reactToComment)
app.post("/comments/:commentId/report", authenticate, reportComment)
app.post("/comments/:commentId/translate", authenticate, translateComment)
app.get("/comments/:commentId/history", authenticate, getCommentHistory)
app.patch("/comments/:commentId/moderation", authenticate, moderateComment)

app.get("/downloads", authenticate, getUserDownloads)
app.get("/downloads/quota", authenticate, getDownloadQuota)
app.post("/downloads/authorize", authenticate, authorizeDownload)
app.post("/downloads/:downloadId/complete", authenticate, completeDownload)
app.post("/downloads/:downloadId/fail", authenticate, failDownload)

app.post("/calls", authenticate, createCall)
app.get("/calls/ice-servers", authenticate, getCallIceServers)
app.post("/calls/:roomId/join", authenticate, joinCall)
app.post("/calls/:roomId/poll", authenticate, pollCall)
app.post("/calls/:roomId/signals", authenticate, sendCallSignal)
app.post("/calls/:roomId/chat", authenticate, sendCallChat)
app.post("/calls/:roomId/control", authenticate, controlCall)
app.post("/calls/:roomId/leave", authenticate, leaveCall)

const PORT = process.env.PORT || 5000;

connectDB().then(async () => {
    await expireSubscriptions().catch((error) => console.error("Subscription expiry sweep error:", error.message))
    const expiryTimer = setInterval(() => {
        expireSubscriptions().catch((error) => console.error("Subscription expiry sweep error:", error.message))
    }, 60 * 60 * 1000)
    expiryTimer.unref()
    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    }
)
})
