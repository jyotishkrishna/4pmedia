import { randomUUID } from "node:crypto";
import { z } from "zod";
import { query, withTransaction } from "../config/db.js";
import { env, premiumDirectoryFee } from "../config/env.js";
import * as commercialRepo from "../db/commercial.repo.js";
import { generateDirectoryReferenceCode } from "../db/content.repo.js";
import { generateReferenceCode } from "../db/submissions.repo.js";
import * as storage from "../services/storage/index.js";
import { notifyStaff, notifySubmitter } from "../services/notifications.service.js";
import { recordActivity } from "../services/activityLog.service.js";
import { hasValidImageSignature } from "./commercial.controller.js";
import {
  directoryEnquirySchema,
  premiumDirectorySchema,
  premiumUpgradeSchema,
  productsServicesSchema,
} from "../validators/directory.validators.js";

const idSchema = z.string().uuid();
const walletQrPaymentMethodSchema = z.enum(["esewa_wallet", "khalti_wallet"]);
const supportedImageFields = new Set(["logo", "cover_image", "gallery_images"]);
const directoryImageMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const walletQrMimeTypes = directoryImageMimeTypes;

// payment_transactions.gateway_reference is UNIQUE: the same wallet transaction
// ID cannot be claimed for two listings. Report that as a conflict, not a 500.
function walletReferenceConflict(error) {
  if (error?.code === "23505" && /gateway_reference/u.test(error.constraint || "")) {
    return Object.assign(new Error("This wallet payment reference has already been submitted"), { status: 409 });
  }
  return error;
}

/** Server-side premium fee; never taken from the client. */
function configuredPremiumAmount() {
  return premiumDirectoryFee();
}

function validationError(res, parsed, message = "Validation failed") {
  return res.status(400).json({
    error: message,
    details: parsed.error.issues.map(({ path, message: issue }) => ({
      field: path.join("."),
      message: issue,
    })),
  });
}

function validateUploads(req, res) {
  const fields = new Map();
  for (const file of req.files || []) {
    if (!supportedImageFields.has(file.fieldname) && !/^product_image_[0-9]$/u.test(file.fieldname)) {
      res.status(400).json({ error: `Unsupported upload field: ${file.fieldname}` });
      return null;
    }
    // multer only saw the client-declared MIME type; confirm the bytes match.
    if (!hasValidImageSignature(file, directoryImageMimeTypes)) {
      res.status(415).json({ error: "Directory images must be JPG, PNG, or WebP" });
      return null;
    }
    const existing = fields.get(file.fieldname) || [];
    existing.push(file);
    fields.set(file.fieldname, existing);
  }
  if ((fields.get("logo") || []).some((file) => file.size > 2 * 1024 * 1024)) {
    res.status(413).json({ error: "Company logo must not exceed 2 MB" });
    return null;
  }
  if ((fields.get("gallery_images") || []).length > 10) {
    res.status(413).json({ error: "Upload up to 10 gallery photos" });
    return null;
  }
  if ([...fields.entries()].some(([name, files]) => name.startsWith("product_image_") && files.length > 1)) {
    res.status(400).json({ error: "Upload only one photo per product or service" });
    return null;
  }
  return fields;
}

async function saveUploads(req, fields) {
  const saved = [];
  const urls = new Map();
  try {
    for (const [field, files] of fields) {
      const fieldUrls = [];
      for (const file of files) {
        const result = await storage.saveFile("directory", file);
        saved.push(result);
        fieldUrls.push(result.publicUrl);
      }
      urls.set(field, fieldUrls);
    }
    return { saved, urls };
  } catch (error) {
    // Do not leave orphaned files behind when a later upload in the same
    // request fails (e.g. one bad image after several valid ones).
    await deleteSavedFiles(saved);
    throw error;
  }
}

async function deleteSavedFiles(files) {
  for (const file of files) {
    try {
      await storage.deleteFile(file.storageKey);
    } catch (error) {
      console.error("[directory] Uploaded file cleanup failed.", error);
    }
  }
}

export async function premiumOptions(_req, res, next) {
  try {
    const qrCodes = await commercialRepo.listPremiumWalletQrCodes();
    res.json({
      amount: configuredPremiumAmount() || null,
      currency: "NPR",
      duration_months: env.premiumDirectoryDurationMonths,
      wallet_number: env.premiumDirectoryWalletNumber,
      esewa_wallet_number: env.esewaWalletNumber,
      payment_methods: ["esewa_wallet", "khalti_wallet"],
      wallet_qr_codes: Object.fromEntries(qrCodes.map((item) => [item.payment_method, item.url])),
    });
  } catch (error) {
    next(error);
  }
}

export async function listPremiumWalletQrCodes(_req, res, next) {
  try {
    res.json({ items: await commercialRepo.listPremiumWalletQrCodes() });
  } catch (error) {
    next(error);
  }
}

export async function uploadPremiumWalletQrCode(req, res, next) {
  const paymentMethod = walletQrPaymentMethodSchema.safeParse(req.params.paymentMethod);
  if (!paymentMethod.success) return res.status(404).json({ error: "Unknown wallet payment method" });
  if (!req.file) return res.status(400).json({ error: "Choose a QR image to upload" });
  // The QR image is served publicly; never store arbitrary (e.g. SVG/HTML) uploads.
  if (!hasValidImageSignature(req.file, walletQrMimeTypes)) {
    return res.status(415).json({ error: "Payment QR must be a valid JPG, PNG or WebP image" });
  }

  let savedFile;
  let item;
  try {
    savedFile = await storage.saveFile("media", req.file);
    item = await commercialRepo.savePremiumWalletQrCode({
      paymentMethod: paymentMethod.data,
      file: savedFile,
      uploadedBy: req.user.id,
    });
  } catch (error) {
    if (savedFile) {
      try {
        await storage.deleteFile(savedFile.storageKey);
      } catch (cleanupError) {
        console.error("[directory] Uploaded wallet QR cleanup failed.", cleanupError);
      }
    }
    return next(error);
  }

  try {
    await recordActivity(req, {
      action: "premium_wallet_qr.upload",
      entityType: "premium_wallet_qr",
      summary: `Uploaded ${paymentMethod.data} payment QR code`,
    });
    res.status(201).json({ item });
  } catch (error) {
    next(error);
  }
}

export async function deletePremiumWalletQrCode(req, res, next) {
  const paymentMethod = walletQrPaymentMethodSchema.safeParse(req.params.paymentMethod);
  if (!paymentMethod.success) return res.status(404).json({ error: "Unknown wallet payment method" });
  try {
    const deleted = await commercialRepo.deletePremiumWalletQrCode(paymentMethod.data);
    if (!deleted) return res.status(404).json({ error: "Payment QR code not found" });
    await recordActivity(req, {
      action: "premium_wallet_qr.delete",
      entityType: "premium_wallet_qr",
      summary: `Removed ${paymentMethod.data} payment QR code`,
    });
    res.json({ item: deleted });
  } catch (error) {
    next(error);
  }
}

export async function submitPremiumListing(req, res, next) {
  const parsed = premiumDirectorySchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);

  let products;
  try {
    products = productsServicesSchema.parse(JSON.parse(parsed.data.products_services_json));
  } catch (error) {
    const issues = error instanceof z.ZodError
      ? error.issues
      : [{ path: ["products_services_json"], message: "Products and services must be valid JSON" }];
    return res.status(400).json({
      error: "Validation failed",
      details: issues.map(({ path, message }) => ({ field: path.join("."), message })),
    });
  }

  const fields = validateUploads(req, res);
  if (!fields) return;
  let savedFiles = [];
  let listing;
  const amount = configuredPremiumAmount();
  try {
    const uploaded = await saveUploads(req, fields);
    savedFiles = uploaded.saved;
    const { urls } = uploaded;
    const galleryImages = urls.get("gallery_images") || [];
    const socialLinks = Object.fromEntries(
      Object.entries({
        facebook: parsed.data.facebook_url,
        instagram: parsed.data.instagram_url,
        linkedin: parsed.data.linkedin_url,
        tiktok: parsed.data.tiktok_url,
        whatsapp: parsed.data.whatsapp,
      }).filter(([, value]) => value),
    );
    const productsServices = products.map((product, index) => ({
      ...product,
      image_url: urls.get(`product_image_${index}`)?.[0] || null,
    }));

    const created = await withTransaction(async (client) => {
      for (const file of savedFiles) {
        await client.query(
          `INSERT INTO files (module, driver, storage_key, public_url, mime_type, size_bytes)
           VALUES ('directory', $1, $2, $3, $4, $5)`,
          [file.driver, file.storageKey, file.publicUrl, file.mimeType, file.sizeBytes],
        );
      }

      const listingResult = await client.query(
        `INSERT INTO directory_listings
           (reference_code, business_name, tagline, registration_number, established_year, category,
            description, city, province, phone, secondary_phone, email, website,
            physical_address, working_hours, highlights, logo_url, cover_image_url,
            gallery_images, promotional_video_url, products_services, social_links,
            submission_consent, status, is_premium_listing, wallet_payment_method,
            wallet_payment_reference)
         VALUES
           ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
            $15, $16::jsonb, $17, $18, $19::jsonb, $20, $21::jsonb, $22::jsonb,
            TRUE, 'pending', TRUE, $23, $24)
         RETURNING id, reference_code, business_name, status`,
        [
          generateDirectoryReferenceCode(),
          parsed.data.business_name,
          parsed.data.tagline || null,
          parsed.data.registration_number || null,
          parsed.data.established_year || null,
          parsed.data.category,
          parsed.data.description,
          parsed.data.city || null,
          parsed.data.province || null,
          parsed.data.phone,
          parsed.data.secondary_phone || null,
          parsed.data.email,
          parsed.data.website || null,
          parsed.data.physical_address,
          parsed.data.working_hours || null,
          JSON.stringify(parsed.data.highlights.split(/\r?\n/u).map((item) => item.trim()).filter(Boolean)),
          urls.get("logo")?.[0] || null,
          urls.get("cover_image")?.[0] || null,
          JSON.stringify(galleryImages),
          parsed.data.promotional_video_url || null,
          JSON.stringify(productsServices),
          JSON.stringify(socialLinks),
          parsed.data.gateway,
          parsed.data.payment_reference || null,
        ],
      );
      const newListing = listingResult.rows[0];

      const subscriptionResult = await client.query(
        `INSERT INTO premium_subscriptions
           (customer_type, customer_name, customer_email, plan_name, status,
            duration_months, renewal_period)
         VALUES ('listing', $1, $2, 'Premium Directory Listing', 'pending',
                 $3, 'custom')
         RETURNING id`,
        [parsed.data.contact_person, parsed.data.email, env.premiumDirectoryDurationMonths],
      );
      const paymentResult = await client.query(
        `INSERT INTO payment_transactions
           (payment_ref, customer_name, customer_email, purpose, subscription_id,
            directory_listing_id, amount, currency, gateway, gateway_reference,
            status, notes)
         VALUES ($1, $2, $3, 'premium', $4, $5, $6, 'NPR', $7, $8, 'pending', $9)
         RETURNING *`,
        [
          `DIR-${randomUUID()}`,
          parsed.data.contact_person,
          parsed.data.email,
          subscriptionResult.rows[0].id,
          newListing.id,
          amount,
          parsed.data.gateway,
          parsed.data.payment_reference || null,
          amount > 0
            ? `Premium directory wallet transfer submitted; fee NPR ${amount}; method ${parsed.data.gateway}; reference ${parsed.data.payment_reference || "not provided"}`
            : `Premium directory application submitted; fee not configured; method ${parsed.data.gateway}; reference ${parsed.data.payment_reference || "not provided"}`,
        ],
      );
      return { listing: newListing, payment: paymentResult.rows[0] };
    });
    listing = created.listing;
    await notifyStaff({
      type: "listing",
      title: `नयाँ Premium Directory Listing: ${listing.business_name}`,
      body: `Wallet method: ${parsed.data.gateway}${parsed.data.payment_reference ? ` · Ref: ${parsed.data.payment_reference}` : ""} · Fee: NPR ${amount}`,
      entityType: "directory_listing",
      entityId: listing.id,
      referenceCode: created.payment.payment_ref,
    });
    await recordActivity(req, {
      action: "listing.create",
      entityType: "directory_listing",
      entityId: listing.id,
      summary: `Premium listing submitted: ${listing.business_name} (payment ${created.payment.payment_ref})`,
    });
    res.status(201).json({
      item: listing,
      payment: {
        reference: created.payment.payment_ref,
        amount: amount > 0 ? amount : null,
        currency: "NPR",
        method: parsed.data.gateway,
      },
      reference_code: listing.reference_code,
      message: "फारम कार्यालयमा पेश भयो। भुक्तानी र व्यवसाय विवरण जाँचेर कार्यालयले approve गरेपछि मात्र listing प्रकाशित हुनेछ।",
    });
  } catch (error) {
    if (!listing && savedFiles.length) await deleteSavedFiles(savedFiles);
    next(walletReferenceConflict(error));
  }
}

/**
 * Free → Premium upgrade (and renewal) for an existing listing.
 * Ownership is proven by the listing's LST- reference plus the submission email.
 * The listing's premium flags are deliberately NOT set here — they flip only
 * after the office verifies the wallet payment (activateSubscription), so an
 * unverified upgrade can never surface premium content for free.
 */
export async function upgradeListingToPremium(req, res, next) {
  const parsed = premiumUpgradeSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed, "Invalid upgrade request");

  const amount = configuredPremiumAmount();
  try {
    const result = await withTransaction(async (client) => {
      const listingResult = await client.query(
        `SELECT id, reference_code, business_name, email, status,
                is_premium_listing, premium_expires_at
         FROM directory_listings
         WHERE reference_code = $1 AND email = $2 AND status <> 'rejected'
         FOR UPDATE`,
        [parsed.data.listing_reference, parsed.data.email],
      );
      const listing = listingResult.rows[0];
      if (!listing) {
        throw Object.assign(new Error("त्यो reference र इमेलमिल्ने व्यवसाय लिस्टिङ भेटिएन।"), { status: 404 });
      }
      if (listing.is_premium_listing && listing.premium_expires_at
        && listing.premium_expires_at > new Date()) {
        throw Object.assign(
          new Error("यो लिस्टिङ पहिले नै Premium हुनुहुन्छ। म्याद नाघेपछि मात्र नवीकरण गर्नसकिन्छ।"),
          { status: 409 },
        );
      }
      // Idempotency: an open upgrade payment is returned instead of duplicated.
      const openPayment = await client.query(
        `SELECT id, payment_ref, amount, currency, gateway, gateway_reference, status
         FROM payment_transactions
        WHERE directory_listing_id = $1 AND purpose = 'premium'
          AND status = 'pending'
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [listing.id],
      );
      if (openPayment.rows[0]) {
        const payment = openPayment.rows[0];
        if (payment.gateway !== parsed.data.gateway
          || (parsed.data.payment_reference || null) !== (payment.gateway_reference || null)) {
          throw Object.assign(
            new Error("A premium payment is already pending with different payment details"),
            { status: 409 },
          );
        }
        return { listing, payment, reused: true };
      }
      const priorPremium = await client.query(
        `SELECT 1 FROM payment_transactions
         WHERE directory_listing_id = $1 AND purpose = 'premium' AND status = 'success'
         LIMIT 1`,
        [listing.id],
      );
      const transactionType = priorPremium.rows[0] ? "renewal" : "payment";
      const subscriptionResult = await client.query(
        `INSERT INTO premium_subscriptions
           (customer_type, customer_name, customer_email, plan_name, status,
            duration_months, renewal_period)
         VALUES ('listing', $1, $2, 'Premium Directory Listing', 'pending', $3, 'custom')
         RETURNING id`,
        [listing.business_name, listing.email, env.premiumDirectoryDurationMonths],
      );
      const paymentResult = await client.query(
        `INSERT INTO payment_transactions
           (payment_ref, customer_name, customer_email, purpose, transaction_type,
            subscription_id, directory_listing_id, amount, currency, gateway,
            gateway_reference, status, notes)
         VALUES ($1, $2, $3, 'premium', $4, $5, $6, $7, 'NPR', $8, $9, 'pending', $10)
         RETURNING *`,
        [
          `DIR-${randomUUID()}`,
          listing.business_name,
          listing.email,
          transactionType,
          subscriptionResult.rows[0].id,
          listing.id,
          amount,
          parsed.data.gateway,
          parsed.data.payment_reference || null,
          `${transactionType === "renewal" ? "Premium renewal" : "Premium upgrade"} for ${listing.reference_code}; `
            + `fee ${amount > 0 ? `NPR ${amount}` : "not configured"}; method ${parsed.data.gateway}; `
            + `reference ${parsed.data.payment_reference || "not provided"}`,
        ],
      );
      return { listing, payment: paymentResult.rows[0], reused: false };
    });

    await notifyStaff({
      type: "listing",
      title: `${result.reused ? "दोहोरिएको" : "नयाँ"} Premium upgrade: ${result.listing.business_name}`,
      body: `Listing: ${result.listing.reference_code} · Wallet method: ${result.payment.gateway}`
        + `${result.payment.gateway_reference ? ` · Ref: ${result.payment.gateway_reference}` : ""}`
        + ` · Fee: ${amount > 0 ? `NPR ${amount}` : "कार्यालयले तोक्ने"}`,
      entityType: "directory_listing",
      entityId: result.listing.id,
      referenceCode: result.payment.payment_ref,
    });
    await recordActivity(req, {
      action: "listing.premium_upgrade",
      entityType: "directory_listing",
      entityId: result.listing.id,
      summary: `Premium upgrade ${result.reused ? "resent" : "requested"} for ${result.listing.reference_code} (payment ${result.payment.payment_ref})`,
    });
    res.status(result.reused ? 200 : 201).json({
      item: {
        id: result.listing.id,
        reference_code: result.listing.reference_code,
        business_name: result.listing.business_name,
      },
      payment: {
        reference: result.payment.payment_ref,
        amount: Number(result.payment.amount) > 0 ? Number(result.payment.amount) : null,
        currency: "NPR",
        method: result.payment.gateway,
      },
      message: result.reused
        ? "यस लिस्टिङको Premium upgrade भुक्तानी पहिले नै पेश भइसकेको छ। त्यही payment reference प्रयोग गरी कार्यालयमा भुक्तानी पठाउनुहोस्।"
        : "Premium upgrade दर्ता भयो। भुक्तानी र विवरण कार्यालयले जाँचेपछि लिस्टिङ Premium हुनेछ।",
    });
  } catch (error) {
    next(walletReferenceConflict(error));
  }
}

export async function createEnquiry(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid directory listing ID" });
  const parsed = directoryEnquirySchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed, "Invalid enquiry");

  try {
    let businessName = "";
    const result = await withTransaction(async (client) => {
      const listing = await client.query(
        `SELECT id, business_name FROM directory_listings
         WHERE id = $1 AND status = 'published'
         FOR UPDATE`,
        [id.data],
      );
      if (!listing.rows[0]) return null;
      businessName = listing.rows[0].business_name || "";
      const referenceCode = generateReferenceCode("business_enquiry");
      const enquiry = await client.query(
        `INSERT INTO directory_enquiries (listing_id, name, email, phone, message, consent, reference_code)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, reference_code, status, created_at`,
        [id.data, parsed.data.name, parsed.data.email, parsed.data.phone, parsed.data.message, parsed.data.consent, referenceCode],
      );
      await client.query(
        "UPDATE directory_listings SET enquiry_count = enquiry_count + 1 WHERE id = $1",
        [id.data],
      );
      return enquiry.rows[0];
    });
    if (!result) return res.status(404).json({ error: "Directory listing not found" });
    await notifyStaff({
      type: "business_enquiry",
      title: `नयाँ व्यवसाय सोधपुछ: ${businessName}`,
      body: `${parsed.data.name} — ${parsed.data.message.slice(0, 120)}`,
      entityType: "directory_enquiry",
      entityId: result.id,
      referenceCode: result.reference_code,
    });
    await notifySubmitter({
      to: parsed.data.email,
      subject: `4P: तपाईंको सोधपुछ प्राप्त भयो (${result.reference_code})`,
      text: [
        `Namaste ${parsed.data.name},`,
        "",
        `तपाईंको सोधपुछ ${businessName} मा पठाइयो।`,
        `Reference: ${result.reference_code} — वेबसाइटको "आवेदन / सोधपुछ ट्र्याक" मा यो reference र इमेल पठाएर स्थिति हेर्न सक्नुहुन्छ।`,
        "",
        "4P Media & Research Center",
      ].join("\n"),
    });
    res.status(201).json({
      item: result,
      message: `तपाईंको सोधपुछ व्यवसायमा पठाइयो। Reference: ${result.reference_code}`,
    });
  } catch (error) {
    next(error);
  }
}

export async function listingAnalytics(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid directory listing ID" });
  try {
    const result = await query(
      `SELECT listings.id, listings.business_name, listings.profile_views,
              listings.enquiry_count, listings.premium_expires_at,
              COALESCE(
                jsonb_agg(
                  jsonb_build_object(
                    'id', enquiries.id,
                    'reference_code', enquiries.reference_code,
                    'name', enquiries.name,
                    'email', enquiries.email,
                    'phone', enquiries.phone,
                    'message', enquiries.message,
                    'status', enquiries.status,
                    'created_at', enquiries.created_at
                  ) ORDER BY enquiries.created_at DESC
                ) FILTER (WHERE enquiries.id IS NOT NULL),
                '[]'::jsonb
              ) AS enquiries
       FROM directory_listings listings
       LEFT JOIN LATERAL (
         SELECT * FROM directory_enquiries
         WHERE listing_id = listings.id
         ORDER BY created_at DESC
         LIMIT 100
       ) enquiries ON TRUE
       WHERE listings.id = $1
       GROUP BY listings.id`,
      [id.data],
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Directory listing not found" });
    res.json({ item: result.rows[0] });
  } catch (error) {
    next(error);
  }
}
