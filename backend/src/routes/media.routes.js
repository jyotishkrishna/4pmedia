import { Router } from "express";
import multer from "multer";
import { authRequired } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/requireRole.middleware.js";
import * as mediaController from "../controllers/media.controller.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
}).single("file");

function receiveMedia(req, res, next) {
  upload(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
    else if (!error.status) error.status = 400;
    next(error);
  });
}

const canManageMedia = [authRequired, requirePermission("media.manage")];
router.get("/", ...canManageMedia, mediaController.list);
router.post("/", ...canManageMedia, receiveMedia, mediaController.validateMediaUpload, mediaController.upload);
router.put("/:id", ...canManageMedia, receiveMedia, mediaController.validateMediaUpload, mediaController.replace);
router.delete("/:id", ...canManageMedia, mediaController.remove);

export default router;
