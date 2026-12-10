// backend/src/routes/radio.routes.js
import { Router } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { authRequired } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/requireRole.middleware.js";
import { maxUploadBytes } from "../services/storage/index.js";
import { handleUpload } from "./files.routes.js";
import * as radioController from "../controllers/radio.controller.js";

const router = Router();

// A listener asks once per song (plus on resume), so this is generous.
const nowPlayingLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });

const receiveAudio = handleUpload(multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxUploadBytes("radio"), files: 1, fields: 8 },
}).single("file"));

const staff = [authRequired, requirePermission("radio.manage")];

router.get("/now", nowPlayingLimiter, radioController.nowPlaying);
router.get("/tracks", ...staff, radioController.listTracks);
router.post("/tracks", ...staff, receiveAudio, radioController.createTrack);
router.patch("/tracks/:id", ...staff, radioController.updateTrack);
router.delete("/tracks/:id", ...staff, radioController.deleteTrack);
router.put("/settings", ...staff, radioController.updateSettings);
router.post("/skip", ...staff, radioController.skip);
router.get("/export.csv", ...staff, radioController.exportCsv);
router.get("/export.zip", ...staff, radioController.exportZip);

export default router;
