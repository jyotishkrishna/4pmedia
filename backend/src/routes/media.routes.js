import { Router } from "express";
import multer from "multer";
import { authRequired } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/requireRole.middleware.js";
import * as mediaController from "../controllers/media.controller.js";
import { maxUploadBytes } from "../services/storage/index.js";
import { handleUpload } from "./files.routes.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxUploadBytes("media"), files: 1 },
}).single("file");

const receiveMedia = handleUpload(upload);

const canManageMedia = [authRequired, requirePermission("media.manage")];
router.get("/", ...canManageMedia, mediaController.list);
router.post("/", ...canManageMedia, receiveMedia, mediaController.validateMediaUpload, mediaController.upload);
router.put("/:id", ...canManageMedia, receiveMedia, mediaController.validateMediaUpload, mediaController.replace);
router.delete("/:id", ...canManageMedia, mediaController.remove);

export default router;
