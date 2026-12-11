import crypto from "node:crypto";
import geoip from "geoip-lite";
import nodemailer from "nodemailer";

export function hashValue(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function hashLoginCode(code) {
  return crypto.createHmac("sha256", process.env.OTP_SECRET || process.env.JWT_KEY)
    .update(String(code))
    .digest("hex");
}

function getBrowser(userAgent) {
  const browserPatterns = [
    ["Edge", /Edg\/([\d.]+)/],
    ["Opera", /(?:OPR|Opera)\/([\d.]+)/],
    ["Firefox", /Firefox\/([\d.]+)/],
    ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/],
    ["Safari", /Version\/([\d.]+).*Safari/],
  ];

  for (const [name, pattern] of browserPatterns) {
    const match = userAgent.match(pattern);
    if (match) {
      return { name, version: match[1] };
    }
  }

  return { name: "Unknown", version: "" };
}

function getOperatingSystem(userAgent) {
  if (/Windows NT/i.test(userAgent)) return "Windows";
  if (/Android/i.test(userAgent)) return "Android";
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "iOS";
  if (/Mac OS X|Macintosh/i.test(userAgent)) return "macOS";
  if (/Linux/i.test(userAgent)) return "Linux";
  return "Unknown";
}

export function getLoginMetadata(request) {
  const userAgent = request.get("user-agent") || "";
  const ip = (request.ip || request.socket.remoteAddress || "Unknown").replace(/^::ffff:/, "");
  const browser = getBrowser(userAgent);
  const os = getOperatingSystem(userAgent);
  let deviceType = "Desktop";
  let deviceModel = "";

  if (/iPad|Tablet/i.test(userAgent) || (/Android/i.test(userAgent) && !/Mobile/i.test(userAgent))) {
    deviceType = "Tablet";
  } else if (/Mobile|iPhone|iPod|Android/i.test(userAgent)) {
    deviceType = "Mobile";
  }

  if (/iPhone/i.test(userAgent)) deviceModel = "iPhone";
  else if (/iPad/i.test(userAgent)) deviceModel = "iPad";
  else if (/Android/i.test(userAgent)) {
    const modelMatch = userAgent.match(/Android[^;]*;\s*([^;)]+?)(?:\s+Build\/[^;)]+)?[;)]/i);
    if (modelMatch) deviceModel = modelMatch[1].trim();
  }

  const location = geoip.lookup(ip);
  const city = location?.city || "";
  const state = location?.region || "";
  const country = location?.country || "";

  return {
    ip,
    browser: browser.name,
    browserVersion: browser.version,
    operatingSystem: os,
    deviceType,
    deviceModel,
    city,
    state,
    country,
    approximateLocation: location?.ll ? `${location.ll[0]}, ${location.ll[1]}` : "",
  };
}

export function isSameLoginContext(previous, current) {
  return previous.ip === current.ip
    && previous.browser === current.browser
    && previous.browserVersion === current.browserVersion
    && previous.operatingSystem === current.operatingSystem
    && previous.deviceType === current.deviceType
    && previous.deviceModel === current.deviceModel
    && previous.city === current.city
    && previous.state === current.state;
}

export function getAutomaticTheme(date = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(date));

  return hour >= 5 && hour < 12 ? "light" : "dark";
}

export async function sendLoginCode(email, code) {
  if (!process.env.SMTP_HOST) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Email delivery is not configured. Set the SMTP environment variables.");
    }

    console.log(`Development login code for ${email}: ${code}`);
    return;
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASSWORD,
    },
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: "Your sign-in verification code",
    text: `Your sign-in code is ${code}. It expires in 10 minutes.`,
  });
}

export async function sendSubscriptionReceipt(email, receipt) {
  const amount = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: receipt.currency || "INR",
  }).format((receipt.amount || 0) / 100);
  const text = [
    `Hello ${receipt.name || ""},`,
    "",
    "Your subscription payment has been verified.",
    `Plan: ${receipt.plan} (${receipt.billingCycle})`,
    `Amount paid: ${amount}`,
    `Receipt number: ${receipt.invoiceNumber}`,
    `Razorpay payment ID: ${receipt.paymentId}`,
    `Valid from: ${new Date(receipt.startedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
    `Valid until: ${new Date(receipt.expiresAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
    "",
    "Automatic renewal is off. You can renew manually from your subscription page.",
  ].join("\n");

  if (!process.env.SMTP_HOST) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Email delivery is not configured. Set the SMTP environment variables.");
    }
    console.log(`Development subscription receipt prepared for ${email}: ${receipt.invoiceNumber}`);
    return;
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASSWORD,
    },
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: `Your ${receipt.plan} subscription receipt`,
    text,
  });
}
