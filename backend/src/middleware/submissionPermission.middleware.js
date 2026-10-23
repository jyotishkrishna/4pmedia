import { getPermissionsForUser } from "../db/users.repo.js";
import { submissionTypes } from "../validators/submission.validators.js";

export async function requireSubmissionPermission(req, res, next) {
  const submission = submissionTypes[req.params.type];
  if (!submission) return res.status(404).json({ error: "Unknown submission type" });
  if (!req.user) return res.status(401).json({ error: "Authentication required" });
  if (req.user.accountType !== "staff") {
    return res.status(403).json({ error: "Staff access required" });
  }
  try {
    const permissions = await getPermissionsForUser(req.user.id);
    if (!permissions.includes(submission.permission)) {
      return res.status(403).json({ error: `Missing permission: ${submission.permission}` });
    }
    next();
  } catch (error) {
    next(error);
  }
}
