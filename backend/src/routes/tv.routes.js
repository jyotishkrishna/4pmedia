// backend/src/routes/tv.routes.js
// 4P TV: public list of the latest videos on the 4P TV YouTube channel.
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { getChannelVideos } from "../services/youtube.service.js";

const router = Router();

const videosLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });

router.get("/videos", videosLimiter, async (req, res) => {
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 12, 1), 30);
  try {
    const { channelId, videos, stale } = await getChannelVideos();
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json({
      channel_id: channelId,
      channel_url: `https://www.youtube.com/channel/${channelId}`,
      stale,
      videos: videos.slice(0, limit),
    });
  } catch (error) {
    console.warn("[4p-backend] 4P TV feed unavailable:", error.message);
    res.setHeader("Cache-Control", "no-store");
    res.status(502).json({ error: "YouTube feed unavailable", videos: [] });
  }
});

export default router;
