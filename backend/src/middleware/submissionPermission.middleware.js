import { submissionTypes } from "../validators/submission.validators.js";
import { ensureStaff, loadPermissions } from "./requireRole.middleware.js";

export async function requireSubmissionPermission(req, res, next) {
  const submission = submissionTypes[req.params.type];
  if (!submission) return res.status(404).json({ error: "Unknown submission type" });
  if (!ensureStaff(req, res)) return;
  try {
    const permissions = await loadPermissions(req);
    if (!permissions.includes(submission.permission)) {
      return res.status(403).json({ error: "You do not have permission to manage this submission." });
    }
    next();
  } catch (error) {
    next(error);
  }
}
