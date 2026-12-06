import { contentTypes } from "../validators/content.validators.js";
import { ensureStaff, loadPermissions } from "./requireRole.middleware.js";

export function requireContentPermission() {
  return async function (req, res, next) {
    const content = contentTypes[req.params.type];
    if (!content) return res.status(404).json({ error: "Unknown content type" });
    if (!ensureStaff(req, res)) return;

    try {
      const permissions = await loadPermissions(req);
      if (!permissions.includes(content.permission)) {
        return res.status(403).json({ error: "You do not have permission to manage this content." });
      }
      // Editors may save drafts and submit for review; any status that puts an
      // article live (or decides its fate) needs news.publish.
      const editorStatuses = ["draft", "pending"];
      if (req.body?.status
        && !editorStatuses.includes(req.body.status)
        && content.discriminator
        && !permissions.includes("news.publish")) {
        return res.status(403).json({ error: "You do not have permission to publish news." });
      }
      if (["approved", "needs_revision"].includes(req.body?.ai_review_status)
        && content.discriminator
        && !permissions.includes("news.review")) {
        return res.status(403).json({ error: "You do not have permission to review AI news." });
      }
      req.contentConfig = content;
      next();
    } catch (error) {
      next(error);
    }
  };
}
