import Subscription from "../models/Subscription.js";
import User from "../models/User.js";

// Sample INR prices for Razorpay Test Mode. Update this catalog before launch.
const planCatalog = {
  free: {
    name: "Free",
    dailyDownloads: 1,
    prices: {},
    features: ["1 video download per day", "Local video feed", "Video calls"],
  },
  bronze: {
    name: "Bronze",
    dailyDownloads: 3,
    prices: { monthly: 9900, quarterly: 26900, yearly: 99900 },
    features: ["3 video downloads per day", "All Free features"],
  },
  silver: {
    name: "Silver",
    dailyDownloads: 5,
    prices: { monthly: 19900, quarterly: 53900, yearly: 199900 },
    features: ["5 video downloads per day", "All Free features"],
  },
  gold: {
    name: "Gold",
    dailyDownloads: 10,
    prices: { monthly: 39900, quarterly: 107900, yearly: 399900 },
    features: ["10 video downloads per day", "All Free features"],
  },
};

export const billingCycles = [
  { id: "monthly", label: "Monthly", months: 1 },
  { id: "quarterly", label: "Quarterly", months: 3 },
  { id: "yearly", label: "Yearly", months: 12 },
];

export function getPlanCatalog() {
  return planCatalog;
}

export function addBillingMonths(date, months) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const targetMonth = month + months;
  const lastDay = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(
    year,
    targetMonth,
    Math.min(day, lastDay),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  ));
}

export async function expireUserSubscription(user) {
  const now = new Date();
  if (user.subscriptionPlan === "free" || !user.subscriptionExpiresAt
    || new Date(user.subscriptionExpiresAt) > now) {
    return false;
  }

  user.subscriptionPlan = "free";
  user.subscriptionExpiresAt = null;
  user.subscriptionStartedAt = null;
  user.subscriptionBillingCycle = null;
  user.subscriptionAutoRenew = false;
  await user.save();
  await Subscription.updateMany(
    { userId: user._id, status: "active", expiresAt: { $lte: now } },
    { $set: { status: "expired" } },
  );
  return true;
}

export async function expireSubscriptions() {
  const now = new Date();
  const [users, subscriptions] = await Promise.all([
    User.updateMany(
      { subscriptionPlan: { $in: ["bronze", "silver", "gold"] }, subscriptionExpiresAt: { $lte: now } },
      { $set: {
        subscriptionPlan: "free",
        subscriptionExpiresAt: null,
        subscriptionStartedAt: null,
        subscriptionBillingCycle: null,
        subscriptionAutoRenew: false,
      } },
    ),
    Subscription.updateMany(
      { status: "active", expiresAt: { $lte: now } },
      { $set: { status: "expired" } },
    ),
  ]);
  return { users: users.modifiedCount, subscriptions: subscriptions.modifiedCount };
}
