// backend/src/routes/files.routes.js
import { Router } from "express";
import multer from "multer";
import { authRequired } from "../middleware/auth.middleware.js";
import { getPermissionsForUser } from "../db/users.repo.js";
import { moduleConfig } from "../services/storage/index.js";
import * as filesController from "../controllers/files.controller.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});
const router = Router();

async function authorizeModuleUpload(req, res, next) {
  let config;
  try {
    config = moduleConfig(req.params.module);
  } catch {
    return res.status(404).json({ error: "Unknown file module" });
  }
  const policy = config.upload || {};
  const accountAllowed = (policy.accountTypes || []).includes(req.user.accountType);
  const permissionKeys = [policy.permission, policy.orPermission].filter(Boolean);
  if (!permissionKeys.length && !policy.accountTypes?.length) return next();
  if (accountAllowed) return next();
  if (req.user.accountType !== "staff" || !permissionKeys.length) {
    return res.status(403).json({ error: "Not allowed to upload to this file module" });
  }
  try {
    const permissions = await getPermissionsForUser(req.user.id);
    if (!permissionKeys.some((permission) => permissions.includes(permission))) {
      return res.status(403).json({ error: "Missing permission to upload to this file module" });
    }
    next();
  } catch (error) {
    next(error);
  }
}

function receiveFile(req, res, next) {
  upload.single("file")(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
    else if (!error.status) error.status = 400;
    next(error);
  });
}

router.post("/:module", authRequired, authorizeModuleUpload, receiveFile, filesController.upload);

export default router;

export const localFileServeRouter = Router();
localFileServeRouter.get("/:module/:filename", filesController.serveLocal);
