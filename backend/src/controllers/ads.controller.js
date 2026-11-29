import { z } from "zod";
import { query, withTransaction } from "../config/db.js";
import * as adsRepo from "../db/ads.repo.js";
import * as commercialRepo from "../db/commercial.repo.js";
import * as storage from "../services/storage/index.js";
import { recordActivity } from "../services/activityLog.service.js";
import { notifyStaff } from "../services/notifications.service.js";
import { ensureVisitorId } from "../services/adVisitor.service.js";
import { createCheckoutForPayment } from "./commercial.controller.js";
import {
  adSpaceUpdateSchema,
  advertiserCampaignSchema,
  advertiserCampaignStatusSchema,
} from "../validators/commercial.validators.js";

const idSchema = z.string().uuid();
const placementSchema = z.enum([
  "top_header_banner", "homepage_main_banner", "homepage_standard_banner",
  "sidebar_premium_banner", "sidebar_standard_banner", "news_article_banner",
  "in_content_ad", "sticky_floating_ad", "popup_ad",
  "full_screen_interstitial", "native_in_feed",
  "sponsored_business_article", "featured_business_ad", "category_sponsorship",
]);
const pagePathSchema = z.string().max(300).startsWith("/");
const deviceSchema = z.enum(["desktop", "mobile"]).optional();
const categorySchema = z.string().trim().min(1).max(120).optional();

function validationError(res, parsed) {
  return res.status(400).json({
    error: "Validation failed",
    details: parsed.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
  });
}

export async function placements(_req, res, next) {
  try {
    res.json({ items: await adsRepo.listPublicPlacements() });
  } catch (error) {
    next(error);
  }
}

export async function paymentOptions(_req, res, next) {
  try {
    const settings = await commercialRepo.listGatewaySettings();
    res.json({ items: settings.filter((item) => ["esewa", "khalti"].includes(item.provider) && item.is_enabled)
      .map(({ provider }) => ({ provider })) });
  } catch (error) {
    next(error);
  }
}

export async function createAdvertiserCampaign(req, res, next) {
  const parsed = advertiserCampaignSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  const contentOnlyPlacement = ["native_in_feed", "sponsored_business_article", "featured_business_ad"]
    .includes(parsed.data.ad_space) && Boolean(parsed.data.sponsored_content);
  if (parsed.data.creative_type !== "html5" && !parsed.data.banner_url && !req.file && !contentOnlyPlacement) {
    return res.status(400).json({ error: "Upload a JPG, PNG, WebP or GIF creative, or provide its HTTPS URL" });
  }
  if (req.file) {
    const supported = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
    if (!supported.has(req.file.mimetype)) {
      return res.status(415).json({ error: "Creative must be a JPG, PNG, WebP or GIF image" });
    }
    if (req.file.size > 5 * 1024 * 1024) {
      return res.status(413).json({ error: "Creative image must not exceed 5MB" });
    }
  }
  try {
    const owner = await query(
      "SELECT email FROM users WHERE id = $1 AND account_type = 'business' AND is_active = TRUE",
      [req.user.id],
    );
    if (!owner.rows[0]) return res.status(403).json({ error: "An active business account is required" });
    const gateways = await commercialRepo.listGatewaySettings();
    const gateway = gateways.find((item) => item.provider === parsed.data.gateway && item.is_enabled);
    if (!gateway) return res.status(409).json({ error: "The selected online payment method is not available" });
    const result = await adsRepo.createCampaign({
      ...parsed.data,
      advertiser_email: owner.rows[0].email || parsed.data.advertiser_email,
      advertiser_user_id: req.user.id,
    });
    const creative = req.file
      ? await saveAdvertiserBanner(result.campaign.id, req.user.id, req.file)
      : null;
    await notifyStaff({
      type: "advertising",
      title: `New advertising campaign awaiting review: ${result.campaign.title}`,
      body: [
        `Placement: ${result.campaign.ad_space}`,
        `Advertiser: ${result.campaign.advertiser_name} (${result.campaign.advertiser_email || "no email"})`,
        `Dates: ${result.campaign.start_date} → ${result.campaign.end_date}`,
        `Amount: NPR ${result.amount}`,
      ].join("\n"),
      entityType: "ad_campaign",
      entityId: result.campaign.id,
    });
    res.status(201).json({
      item: creative ? { ...result.campaign, ...creative } : result.campaign,
      payment: { id: result.payment_id, amount: result.amount, currency: "NPR", status: "pending" },
    });
  } catch (error) {
    next(error);
  }
}

export async function advertiserCampaigns(req, res, next) {
  try {
    res.json({ items: await adsRepo.listAdvertiserCampaigns(req.user.id) });
  } catch (error) {
    next(error);
  }
}

export async function advertiserReport(req, res, next) {
  try {
    const rows = await adsRepo.getAdvertiserCampaignReport(req.user.id);
    const fields = ["title", "ad_space", "start_date", "end_date", "status", "approval_status", "payment_status", "impressions", "clicks", "ctr"];
    const csv = [fields.join(","), ...rows.map((row) => fields.map((field) => csvCell(row[field])).join(","))].join("\r\n");
    res.type("text/csv; charset=utf-8");
    res.set("Content-Disposition", 'attachment; filename="4p-my-ad-campaigns.csv"');
    res.send(`\uFEFF${csv}`);
  } catch (error) {
    next(error);
  }
}

export async function updateAdvertiserCampaign(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid campaign ID" });
  const parsed = advertiserCampaignStatusSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    const item = await adsRepo.updateAdvertiserCampaign(id.data, req.user.id, parsed.data.status);
    if (!item) return res.status(404).json({ error: "Campaign not found" });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function checkoutAdvertiserCampaign(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid campaign ID" });
  try {
    const payment = await adsRepo.getOwnedPayment(id.data, req.user.id);
    if (!payment) return res.status(404).json({ error: "Campaign payment not found" });
    res.json(await createCheckoutForPayment(payment));
  } catch (error) {
    next(error);
  }
}

export function advertiserBannerUploadMiddleware(req, res, next) {
  if (!req.file) return next();
  const supported = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
  if (!supported.has(req.file.mimetype) || !hasValidImageSignature(req.file)) {
    return res.status(415).json({ error: "Creative must be a JPG, PNG, WebP or GIF image" });
  }
  if (req.file.size > 5 * 1024 * 1024) {
    return res.status(413).json({ error: "Creative image must not exceed 5MB" });
  }
  next();
}

function hasValidImageSignature(file) {
  const buffer = file.buffer;
  if (!buffer) return false;
  if (file.mimetype === "image/jpeg") return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (file.mimetype === "image/png") return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (file.mimetype === "image/gif") return ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6));
  return file.mimetype === "image/webp"
    && buffer.toString("ascii", 0, 4) === "RIFF"
    && buffer.toString("ascii", 8, 12) === "WEBP";
}

async function saveAdvertiserBanner(id, userId, file) {
  let saved;
  try {
    const campaign = await query(
      "SELECT id FROM ad_campaigns WHERE id = $1 AND advertiser_user_id = $2",
      [id, userId],
    );
    if (!campaign.rows[0]) throw Object.assign(new Error("Campaign not found"), { status: 404 });
    saved = await storage.saveFile("ads", file);
    let replacedStorageKey = null;
    const item = await withTransaction(async (client) => {
      const current = await client.query(
        `SELECT f.storage_key
         FROM ad_campaigns c
         LEFT JOIN files f ON f.id = c.banner_file_id
         WHERE c.id = $1 AND c.advertiser_user_id = $2
         FOR UPDATE OF c`,
        [id, userId],
      );
      if (!current.rows[0]) throw Object.assign(new Error("Campaign not found"), { status: 404 });
      replacedStorageKey = current.rows[0].storage_key || null;
      const uploadedFile = await client.query(
        `INSERT INTO files (uploaded_by, module, driver, storage_key, public_url, mime_type, size_bytes)
         VALUES ($1, 'ads', $2, $3, $4, $5, $6) RETURNING id, public_url`,
        [userId, saved.driver, saved.storageKey, saved.publicUrl, saved.mimeType, saved.sizeBytes],
      );
      const update = await client.query(
        `UPDATE ad_campaigns SET banner_file_id = $2, banner_url = $3,
           status = CASE WHEN status = 'active' THEN 'pending' ELSE status END,
           approval_status = 'pending',
           creative_type = CASE WHEN $4 = 'image/gif' THEN 'gif' ELSE 'image' END
         WHERE id = $1 AND advertiser_user_id = $5 RETURNING id, banner_url, creative_type`,
        [id, uploadedFile.rows[0].id, uploadedFile.rows[0].public_url, saved.mimeType, userId],
      );
      return update.rows[0];
    });
    if (replacedStorageKey) {
      try {
        await storage.deleteFile(replacedStorageKey);
      } catch (cleanupError) {
        console.error("[ad-banner] Old banner cleanup failed.", cleanupError);
      }
    }
    return item;
  } catch (error) {
    if (saved) {
      try {
        await storage.deleteFile(saved.storageKey);
      } catch (cleanupError) {
        console.error("[ad-banner] Uploaded file cleanup failed.", cleanupError);
      }
    }
    throw error;
  }
}

export async function uploadAdvertiserBanner(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid campaign ID" });
  try {
    const item = await saveAdvertiserBanner(id.data, req.user.id, req.file);
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function serve(req, res, next) {
  const placement = placementSchema.safeParse(req.query.placement);
  if (!placement.success) return res.status(400).json({ error: "A valid placement is required" });
  const pagePath = pagePathSchema.safeParse(req.query.path || "/");
  if (!pagePath.success) return validationError(res, pagePath);
  const device = deviceSchema.safeParse(req.query.device);
  if (!device.success) return validationError(res, device);
  const category = categorySchema.safeParse(req.query.category);
  if (!category.success) return validationError(res, category);
  try {
    const visitorKey = ensureVisitorId(req, res);
    const ad = await adsRepo.serveAd(placement.data, pagePath.data, device.data, category.data, visitorKey);
    res.set("Cache-Control", "no-store");
    res.json({ item: ad });
  } catch (error) {
    next(error);
  }
}

export async function click(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "Advertisement is unavailable" });
  const pagePath = pagePathSchema.safeParse(req.query.path || "/");
  if (!pagePath.success) return validationError(res, pagePath);
  try {
    const destination = await adsRepo.recordClick(id.data, pagePath.data);
    if (!destination) return res.status(404).json({ error: "Advertisement is unavailable" });
    res.redirect(302, destination);
  } catch (error) {
    next(error);
  }
}

export async function adminPlacements(_req, res, next) {
  try {
    res.json({ items: await adsRepo.listPlacementSettings() });
  } catch (error) {
    next(error);
  }
}

export async function updatePlacement(req, res, next) {
  const placement = placementSchema.safeParse(req.params.placement);
  const parsed = adSpaceUpdateSchema.safeParse(req.body);
  if (!placement.success) return res.status(404).json({ error: "Unknown placement" });
  if (!parsed.success) return validationError(res, parsed);
  if (["popup_ad", "full_screen_interstitial"].includes(placement.data) && parsed.data.cooldown_hours < 24) {
    return res.status(400).json({ error: "Popup and interstitial cooldown must be at least 24 hours" });
  }
  try {
    const item = await adsRepo.updatePlacement(placement.data, parsed.data);
    if (!item) return res.status(404).json({ error: "Unknown placement" });
    await recordActivity(req, {
      action: "ad_placement.update",
      entityType: "ad_space",
      summary: `Updated placement ${placement.data} (active=${parsed.data.is_active}, price=${parsed.data.daily_price})`,
    });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function adminAdvertisers(_req, res, next) {
  try {
    res.json({ items: await adsRepo.listAdvertisers() });
  } catch (error) {
    next(error);
  }
}

export async function updateAdvertiserStatus(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid advertiser ID" });
  const parsed = z.object({ is_active: z.boolean() }).strict().safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    const item = await adsRepo.updateAdvertiserStatus(id.data, parsed.data.is_active);
    if (!item) return res.status(404).json({ error: "Advertiser account not found" });
    await recordActivity(req, {
      action: parsed.data.is_active ? "advertiser.activate" : "advertiser.deactivate",
      entityType: "user",
      entityId: id.data,
      summary: `${parsed.data.is_active ? "Activated" : "Deactivated"} advertiser account`,
    });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function report(_req, res, next) {
  try {
    const rows = await adsRepo.getCampaignReport();
    const fields = ["title", "advertiser_name", "ad_space", "start_date", "end_date", "status", "impressions", "clicks", "ctr"];
    const csv = [fields.join(","), ...rows.map((row) => fields.map((field) => csvCell(row[field])).join(","))].join("\r\n");
    res.type("text/csv; charset=utf-8");
    res.set("Content-Disposition", 'attachment; filename="4p-advertising-report.csv"');
    res.send(`\uFEFF${csv}`);
  } catch (error) {
    next(error);
  }
}
