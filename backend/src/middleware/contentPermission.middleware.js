import { getPermissionsForUser } from "../db/users.repo.js";
import { contentTypes } from "../validators/content.validators.js";

export function requireContentPermission() {
  return async function (req, res, next) {
    const content = contentTypes[req.params.type];
    if (!content) return res.status(404).json({ error: "Unknown content type" });
    if (!req.user) return res.status(401).json({ error: "Authentication required" });
    if (req.user.accountType !== "staff") {
      return res.status(403).json({ error: "Staff access required" });
    }

    try {
      const permissions = await getPermissionsForUser(req.user.id);
      if (!permissions.includes(content.permission)) {
        return res.status(403).json({ error: `Missing permission: ${content.permission}` });
      }
      if (req.body?.status && content.discriminator && !permissions.includes("news.publish")) {
        return res.status(403).json({ error: "Missing permission: news.publish" });
      }
      if (["approved", "needs_revision"].includes(req.body?.ai_review_status)
        && content.discriminator
        && !permissions.includes("news.review")) {
        return res.status(403).json({ error: "Missing permission: news.review" });
      }
      req.contentConfig = content;
      next();
    } catch (error) {
      next(error);
    }
  };
}
