// backend/src/routes/files.routes.js
import { Router } from "express";
import multer from "multer";
import { authRequired } from "../middleware/auth.middleware.js";
import { getPermissionsForUser } from "../db/users.repo.js";
import { maxUploadBytes, moduleConfig } from "../services/storage/index.js";
import * as filesController from "../controllers/files.controller.js";

// One multer instance per module so the hard size limit matches the module's
// configured maxFileSizeMB (e.g. 25MB for media, 2MB for avatars).
const uploaders = new Map();
function uploaderFor(moduleName) {
  if (!uploaders.has(moduleName)) {
    uploaders.set(moduleName, multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: maxUploadBytes(moduleName), files: 1, fields: 5 },
    }));
  }
  return uploaders.get(moduleName);
}
const router = Router();

async function authorizeModuleUpload(req, res, next) {
  let config;
  try {
    config = moduleConfig(req.params.module);
  } catch {
    return res.status(404).json({ error: "Unknown file module" });
  }
  // Private modules (submission attachments/CVs) are only written by their own
  // submission endpoints; a generic upload there would just be an orphaned blob.
  if (config.visibility === "private") {
    return res.status(403).json({ error: "Not allowed to upload to this file module" });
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

/**
 * Wrap a multer middleware so its errors carry an HTTP status
 * (413 for oversize, 400 for other malformed multipart input).
 * Shared by the submissions and media routers.
 */
export function handleUpload(upload) {
  return (req, res, next) => {
    upload(req, res, (error) => {
      if (!error) return next();
      if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
      else if (!error.status) error.status = 400;
      next(error);
    });
  };
}

function receiveFile(req, res, next) {
  handleUpload(uploaderFor(req.params.module).single("file"))(req, res, next);
}

router.post("/:module", authRequired, authorizeModuleUpload, receiveFile, filesController.upload);

export default router;

export const localFileServeRouter = Router();
localFileServeRouter.get("/:module/:filename", filesController.serveLocal);
