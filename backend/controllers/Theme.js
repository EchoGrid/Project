import User from "../models/User.js";

export const updateTheme = async (req, res) => {
  try {
    const { theme } = req.body;
    if (theme !== "light" && theme !== "dark") {
      return res.status(400).json({ message: "Theme must be light or dark." });
    }

    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ message: "User not found." });

    user.theme = theme;
    user.themeManuallySet = true;
    await user.save();

    return res.json({ theme: user.theme, themeManuallySet: true });
  } catch (error) {
    console.error("Theme update error:", error.message);
    return res.status(500).json({ message: "Could not save theme preference." });
  }
};
