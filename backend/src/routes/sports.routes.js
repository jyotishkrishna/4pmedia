import { Router } from "express";
import { getLiveScores } from "../services/liveScores.service.js";

const router = Router();

router.get("/live", async (_req, res) => {
  try {
    res.set("Cache-Control", "public, max-age=60");
    res.json(await getLiveScores());
  } catch (error) {
    console.error("[4p-backend] Live score request failed:", error);
    res.status(503).json({ error: "Live scores are temporarily unavailable" });
  }
});

export default router;
