import mongoose from "mongoose"

const userSchema = new mongoose.Schema({
        username: {
            type: String,
            required: true 
        },

        email: {
            type: String,
            unique: true,
            lowercase: true,
            trim: true,
            required: true 
        },

        password: {
            type: String,
            required: true 
        },
        theme: {
            type: String,
            enum: ["light", "dark"],
            default: "dark"
        },
        themeManuallySet: {
            type: Boolean,
            default: false
        },
        preferredLanguage: {
            type: String,
            default: "en",
            maxlength: 10
        },
        profilePictureUrl: {
            type: String,
            default: ""
        },
        isAdmin: {
            type: Boolean,
            default: false
        },
        subscriptionPlan: {
            type: String,
            enum: ["free", "bronze", "silver", "gold"],
            default: "free"
        },
        subscriptionExpiresAt: {
            type: Date,
            default: null
        },
        subscriptionStartedAt: {
            type: Date,
            default: null
        },
        subscriptionBillingCycle: {
            type: String,
            enum: ["monthly", "quarterly", "yearly", null],
            default: null
        },
        subscriptionAutoRenew: {
            type: Boolean,
            default: false
        }
    }
);

export default mongoose.model("User", userSchema)
