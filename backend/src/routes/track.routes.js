import { Router } from "express";
import rateLimit from "express-rate-limit";
import * as trackController from "../controllers/track.controller.js";

const router = Router();
const trackLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20 });

router.post("/", trackLimiter, trackController.track);

export default router;
