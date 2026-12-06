import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "../config/env.js";
import { query, withTransaction } from "../config/db.js";
import * as commercialRepo from "../db/commercial.repo.js";
import * as premiumExpiryRepo from "../db/premiumExpiry.repo.js";
import * as storage from "../services/storage/index.js";
import { isEmailConfigured } from "../services/email.service.js";
import { notifyStaff, notifySubmitter } from "../services/notifications.service.js";
import { recordActivity } from "../services/activityLog.service.js";
import {
  adCreateSchema,
  adListSchema,
  adUpdateSchema,
  gatewayUpdateSchema,
  parseCommercialPayload,
  paymentCreateSchema,
  paymentListSchema,
  paymentUpdateSchema,
  refundSchema,
  renewalSchema,
  subscriptionCreateSchema,
  subscriptionListSchema,
  subscriptionUpdateSchema,
} from "../validators/commercial.validators.js";

const idSchema = z.string().uuid();
const providerSchema = z.enum(["esewa", "khalti", "stripe"]);
const allowedBannerMimeTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/** Shared by every image upload in the commercial area (ad banners, creatives, wallet QR codes). */
export function hasValidImageSignature(file, allowedMimeTypes = allowedBannerMimeTypes) {
  const buffer = file?.buffer;
  if (!buffer || !allowedMimeTypes.has(file.mimetype)) return false;
  if (file.mimetype === "image/jpeg") return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (file.mimetype === "image/png") return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (file.mimetype === "image/gif") return ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6));
  return file.mimetype === "image/webp"
    && buffer.toString("ascii", 0, 4) === "RIFF"
    && buffer.toString("ascii", 8, 12) === "WEBP";
}

function respondValidationError(res, parsed) {
  return res.status(400).json({
    error: "Validation failed",
    details: parsed.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
  });
}

function validateId(value, res) {
  const parsed = idSchema.safeParse(value);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid record ID" });
    return null;
  }
  return parsed.data;
}

function parseOrRespond(res, schema, payload) {
  const parsed = parseCommercialPayload(schema, payload);
  if (!parsed.success) {
    respondValidationError(res, parsed);
    return null;
  }
  return parsed.data;
}

function hasAtMostTwoDecimals(amount) {
  // Tolerate binary float noise (e.g. 1.15 * 100 = 114.99999999999999).
  return Math.abs(Math.round(amount * 100) - amount * 100) < 1e-6;
}

function paymentRef(prefix = "4P") {
  return `${prefix}-${randomUUID()}`;
}

function callbackRedirect(reference, state) {
  const resultUrl = new URL("/payment-result", env.frontendBaseUrl);
  resultUrl.searchParams.set("ref", reference);
  resultUrl.searchParams.set("state", state);
  return resultUrl.toString();
}

function esewaSignature(fields, secret) {
  try {
    const signedNames = fields.signed_field_names;
    if (typeof signedNames !== "string" || !signedNames) return false;
    const message = signedNames.split(",").map((name) => {
      if (!Object.hasOwn(fields, name)) return null;
      return `${name}=${fields[name]}`;
    });
    if (message.some((part) => part === null)) return false;
    const expected = createHmac("sha256", secret).update(message.join(",")).digest();
    const actual = Buffer.from(String(fields.signature || ""), "base64");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function configuredGateway(provider) {
  const setting = await commercialRepo.getGatewaySetting(provider);
  if (!setting?.is_enabled) {
    throw Object.assign(new Error(`${provider} payments are disabled in gateway settings`), { status: 409 });
  }
  if (provider === "esewa" && (!env.payments.esewaProductCode || !env.payments.esewaSecretKey)) {
    throw Object.assign(new Error("Configure ESEWA_PRODUCT_CODE and ESEWA_SECRET_KEY on the server first"), { status: 503 });
  }
  if (provider === "khalti" && !env.payments.khaltiSecretKey) {
    throw Object.assign(new Error("Configure KHALTI_SECRET_KEY on the server first"), { status: 503 });
  }
  return setting;
}

function khaltiEndpoint(environment) {
  return environment === "live"
    ? "https://khalti.com/api/v2/epayment"
    : "https://a.khalti.com/api/v2/epayment";
}

async function initiateKhalti(payload) {
  const endpoint = await khaltiEndpoint(env.payments.khaltiEnvironment);
  const response = await fetch(`${endpoint}/initiate/`, {
    method: "POST",
    headers: {
      Authorization: `Key ${env.payments.khaltiSecretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.pidx || !body.payment_url) {
    const details = body.detail || body.error_key || body.non_field_errors?.join(", ");
    throw Object.assign(new Error(details || `Khalti initiation failed (${response.status})`), { status: 502 });
  }
  return body;
}

async function verifyKhalti(pidx, setting) {
  const endpoint = await khaltiEndpoint(setting.environment);
  const response = await fetch(`${endpoint}/lookup/`, {
    method: "POST",
    headers: {
      Authorization: `Key ${env.payments.khaltiSecretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ pidx }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(body.detail || "Khalti payment lookup failed"), { status: 502 });
  return body;
}

export async function listPayments(req, res, next) {
  const parsed = paymentListSchema.safeParse(req.query);
  if (!parsed.success) return respondValidationError(res, parsed);
  try {
    res.json(await commercialRepo.listRecords("payments", parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function createPayment(req, res, next) {
  const data = parseOrRespond(res, paymentCreateSchema, {
    ...req.body,
    payment_ref: req.body?.payment_ref || paymentRef("PAY"),
    invoice_number: req.body?.invoice_number || `INV-${randomUUID()}`,
  });
  if (!data) return;
  if (!hasAtMostTwoDecimals(data.amount)) {
    return res.status(400).json({ error: "Payment amount supports a maximum of two decimal places" });
  }
  if (data.currency !== "NPR" && ["esewa", "khalti"].includes(data.gateway)) {
    return res.status(400).json({ error: "eSewa and Khalti checkout only support NPR payments" });
  }
  try {
    const item = await commercialRepo.createPayment(data);
    await notifyStaff({
      type: "payment",
      title: `नयाँ भुक्तानी रेकर्ड: ${item.payment_ref}`,
      body: `${item.customer_name} · ${item.currency} ${item.amount} · ${item.gateway} · ${item.status} · ${item.purpose}`,
      entityType: "payment",
      entityId: item.id,
      referenceCode: item.invoice_number,
    });
    await recordActivity(req, {
      action: "payment.create",
      entityType: "payment",
      entityId: item.id,
      summary: `Created payment ${item.payment_ref} (${item.currency} ${item.amount}, ${item.gateway})`,
    });
    res.status(201).json({ item });
  } catch (error) {
    next(error);
  }
}

export async function updatePayment(req, res, next) {
  const id = validateId(req.params.id, res);
  if (!id) return;
  const patch = parseOrRespond(res, paymentUpdateSchema, req.body);
  if (!patch) return;
  if (patch.amount !== undefined && !hasAtMostTwoDecimals(patch.amount)) {
    return res.status(400).json({ error: "Payment amount supports a maximum of two decimal places" });
  }
  try {
    const item = await commercialRepo.updatePayment(id, patch);
    if (!item) return res.status(404).json({ error: "Payment not found" });
    if (item.status === "success" && patch.status === "success") {
      await notifyStaff({
        type: "payment",
        title: `भुक्तानी पुष्टि भयो: ${item.payment_ref}`,
        body: `${item.customer_name} · ${item.currency} ${item.amount} · ${item.gateway} · ${item.purpose}`,
        entityType: "payment",
        entityId: item.id,
        referenceCode: item.invoice_number,
      });
    }
    await recordActivity(req, {
      action: "payment.update",
      entityType: "payment",
      entityId: item.id,
      summary: `Updated payment ${item.payment_ref}${patch.status ? ` → status ${patch.status}` : ""}`,
      details: patch,
    });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function refundPayment(req, res, next) {
  const id = validateId(req.params.id, res);
  if (!id) return;
  const data = parseOrRespond(res, refundSchema, {
    ...req.body,
    payment_ref: req.body?.payment_ref || paymentRef("REF"),
  });
  if (!data) return;
  if (!hasAtMostTwoDecimals(data.amount)) {
    return res.status(400).json({ error: "Refund amount supports a maximum of two decimal places" });
  }
  try {
    const item = await commercialRepo.createRefund(id, data);
    if (!item) return res.status(404).json({ error: "Payment not found" });
    await notifyStaff({
      type: "payment",
      title: `रिफन्ड रेकर्ड: ${item.payment_ref}`,
      body: `${item.customer_name} · ${item.currency} ${item.amount} · Refund of original payment`,
      entityType: "payment",
      entityId: item.id,
    });
    await recordActivity(req, {
      action: "payment.refund",
      entityType: "payment",
      entityId: item.id,
      summary: `Recorded refund ${item.payment_ref} (${item.currency} ${item.amount})`,
    });
    res.status(201).json({ item, message: "Refund transaction recorded; provider refund must be made separately in its merchant portal." });
  } catch (error) {
    next(error);
  }
}

export async function createCheckoutForPayment(payment) {
  if (payment.status !== "pending") {
    throw Object.assign(new Error("Only pending payments can start checkout"), { status: 409 });
  }
  if (!["esewa", "khalti"].includes(payment.gateway)) {
    throw Object.assign(new Error("Select eSewa or Khalti to start online checkout"), { status: 400 });
  }
  if (!Number.isFinite(Number(payment.amount)) || Number(payment.amount) <= 0) {
    throw Object.assign(new Error("Online checkout requires an amount greater than zero"), { status: 400 });
  }
  const setting = await configuredGateway(payment.gateway);
  if (setting.environment !== env.payments[`${payment.gateway}Environment`]) {
    throw Object.assign(new Error("Gateway environment in settings does not match the server credentials environment"), { status: 409 });
  }
  if (payment.gateway === "esewa") {
    const total = Number(payment.amount).toFixed(2);
    const productCode = env.payments.esewaProductCode;
    const signedNames = "total_amount,transaction_uuid,product_code";
    const signature = createHmac("sha256", env.payments.esewaSecretKey)
      .update(`total_amount=${total},transaction_uuid=${payment.payment_ref},product_code=${productCode}`)
      .digest("base64");
    const callback = new URL(`${env.publicApiBaseUrl}/payments/callback/esewa`);
    callback.searchParams.set("ref", payment.payment_ref);
    const failed = new URL(callback);
    failed.searchParams.set("result", "failed");
    const { rows } = await query(
      `UPDATE payment_transactions SET gateway_reference = $2
       WHERE id = $1 AND status = 'pending' RETURNING id`,
      [payment.id, payment.payment_ref],
    );
    if (!rows[0]) throw Object.assign(new Error("Payment is no longer pending"), { status: 409 });
    return {
      provider: "esewa",
      action: setting.environment === "live"
        ? "https://epay.esewa.com.np/api/epay/main/v2/form"
        : "https://rc-epay.esewa.com.np/api/epay/main/v2/form",
      method: "POST",
      fields: {
        amount: total,
        tax_amount: "0",
        total_amount: total,
        transaction_uuid: payment.payment_ref,
        product_code: productCode,
        product_service_charge: "0",
        product_delivery_charge: "0",
        success_url: callback.toString(),
        failure_url: failed.toString(),
        signed_field_names: signedNames,
        signature,
      },
    };
  }

  const callback = new URL(`${env.publicApiBaseUrl}/payments/callback/khalti`);
  const order = await initiateKhalti({
    return_url: callback.toString(),
    website_url: env.frontendBaseUrl,
    amount: Math.round(Number(payment.amount) * 100),
    purchase_order_id: payment.payment_ref,
    purchase_order_name: payment.purpose,
    customer_info: {
      name: payment.customer_name,
      ...(payment.customer_email ? { email: payment.customer_email } : {}),
    },
  });
  const updated = await commercialRepo.setGatewayCheckout(payment.id, order.pidx);
  if (!updated) throw Object.assign(new Error("Payment is no longer pending"), { status: 409 });
  return { provider: "khalti", payment_url: order.payment_url, pidx: order.pidx };
}

export async function startCheckout(req, res, next) {
  const id = validateId(req.params.id, res);
  if (!id) return;
  try {
    const payment = await commercialRepo.findPayment(id);
    if (!payment) return res.status(404).json({ error: "Payment not found" });
    res.json(await createCheckoutForPayment(payment));
  } catch (error) {
    next(error);
  }
}

const PAYMENT_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/;

/** Map a stored payment status to the payment-result page's `state` hint. */
function stateForStatus(status) {
  return status === "success" || status === "failed" || status === "refunded" ? status : "pending";
}

/**
 * Read eSewa's callback query. Our success/failure URLs already carry
 * "?ref=…[&result=failed]", and eSewa appends its own "?data=…", which can
 * end up glued onto the last parameter ("ref=4P-x?data=…"). Split that back
 * apart so the ref and the signed payload are both recovered.
 */
export function parseEsewaCallbackQuery(rawQuery = {}) {
  const pick = (value) => (typeof value === "string" ? value : Array.isArray(value) ? String(value[0] ?? "") : "");
  let ref = pick(rawQuery.ref);
  let result = pick(rawQuery.result);
  let data = pick(rawQuery.data);
  const unglue = (value) => {
    const index = value.indexOf("?");
    if (index === -1) return value;
    const tail = new URLSearchParams(value.slice(index + 1));
    if (!data && tail.get("data")) data = tail.get("data");
    return value.slice(0, index);
  };
  ref = unglue(ref);
  result = unglue(result);
  return {
    ref: PAYMENT_REF_PATTERN.test(ref) ? ref : "",
    failed: result === "failed",
    data,
  };
}

/** Ask eSewa's status API for the authoritative result; null when the answer does not match the payment. */
async function checkEsewaStatus(payment, setting) {
  const statusEndpoint = setting.environment === "live"
    ? "https://esewa.com.np/api/epay/transaction/status/"
    : "https://rc.esewa.com.np/api/epay/transaction/status/";
  const statusUrl = new URL(statusEndpoint);
  statusUrl.searchParams.set("product_code", env.payments.esewaProductCode);
  statusUrl.searchParams.set("total_amount", Number(payment.amount).toFixed(2));
  statusUrl.searchParams.set("transaction_uuid", payment.payment_ref);
  const verification = await fetch(statusUrl, { signal: AbortSignal.timeout(15_000) });
  if (!verification.ok) throw Object.assign(new Error("eSewa transaction verification failed"), { status: 502 });
  const result = await verification.json();
  if (result.product_code !== env.payments.esewaProductCode
    || result.transaction_uuid !== payment.payment_ref
    || Math.abs(Number(result.total_amount) - Number(payment.amount)) > 0.009) {
    return null;
  }
  const status = result.status === "COMPLETE" ? "success"
    : ["NOT_FOUND", "CANCELED"].includes(result.status) ? "failed"
      : "pending";
  return { status, result };
}

/**
 * eSewa success AND failure callbacks. Neither URL is trusted on its own: the
 * payment is only settled from eSewa's server-side status API. If that check
 * cannot be completed the payment is left unchanged. Always redirects to
 * /payment-result?ref=<payment_ref>&state=<hint>; the page then reads the
 * authoritative status from GET /payments/status/:ref.
 */
export async function esewaCallback(req, res) {
  const { ref, failed, data: encodedData } = parseEsewaCallbackQuery(req.query);
  try {
    if (!ref) return res.redirect(callbackRedirect("", "verification_failed"));
    if (!failed) {
      // The signed success payload must be intact before we even ask eSewa.
      let data;
      try {
        data = JSON.parse(Buffer.from(encodedData, "base64").toString("utf8"));
      } catch {
        data = null;
      }
      if (!encodedData || !data || typeof data !== "object"
        || !esewaSignature(data, env.payments.esewaSecretKey)
        || data.product_code !== env.payments.esewaProductCode
        || data.transaction_uuid !== ref) {
        return res.redirect(callbackRedirect(ref, "verification_failed"));
      }
    }
    const payment = await commercialRepo.findPaymentByGatewayReference(ref);
    if (!payment || payment.gateway !== "esewa" || payment.payment_ref !== ref) {
      // Already settled (gateway_reference became eSewa's ref_id) or unknown.
      const existing = await commercialRepo.findPaymentByRef(ref);
      return res.redirect(callbackRedirect(ref, existing ? stateForStatus(existing.status) : "verification_failed"));
    }
    if (payment.status !== "pending") {
      return res.redirect(callbackRedirect(ref, stateForStatus(payment.status)));
    }
    const setting = await commercialRepo.getGatewaySetting("esewa");
    if (!setting?.is_enabled || setting.environment !== env.payments.esewaEnvironment) {
      return res.redirect(callbackRedirect(ref, failed ? "pending" : "verification_failed"));
    }
    let checked;
    try {
      checked = await checkEsewaStatus(payment, setting);
    } catch (error) {
      // Could not verify: leave the payment exactly as it is.
      console.error("[payments] eSewa status check failed.", error);
      return res.redirect(callbackRedirect(ref, "pending"));
    }
    if (!checked) return res.redirect(callbackRedirect(ref, "verification_failed"));
    const { status, result } = checked;
    const settled = status === "pending"
      ? payment
      : await commercialRepo.settleGatewayPayment(payment.id, status, result.ref_id, result);
    if (settled?.status === "success" && status === "success") {
      await notifyStaff({
        type: "payment",
        title: `eSewa भुक्तानी सफल: ${settled.payment_ref}`,
        body: `${settled.customer_name} · ${settled.currency} ${settled.amount}`,
        entityType: "payment",
        entityId: settled.id,
        referenceCode: settled.invoice_number,
      });
    }
    res.redirect(callbackRedirect(ref, stateForStatus(settled?.status || status)));
  } catch (error) {
    console.error("[payments] eSewa callback failed.", error);
    res.redirect(callbackRedirect(ref, "pending"));
  }
}

export async function khaltiCallback(req, res) {
  const pidx = typeof req.query.pidx === "string" ? req.query.pidx : "";
  const orderId = typeof req.query.purchase_order_id === "string" && PAYMENT_REF_PATTERN.test(req.query.purchase_order_id)
    ? req.query.purchase_order_id
    : "";
  let ref = "";
  try {
    const payment = pidx ? await commercialRepo.findPaymentByGatewayReference(pidx) : null;
    if (!payment) {
      // Unknown pidx (or already re-keyed): fall back to Khalti's echoed order id.
      const existing = orderId ? await commercialRepo.findPaymentByRef(orderId) : null;
      return res.redirect(callbackRedirect(existing?.payment_ref || "", existing ? stateForStatus(existing.status) : "verification_failed"));
    }
    ref = payment.payment_ref;
    if (payment.status !== "pending") {
      return res.redirect(callbackRedirect(ref, stateForStatus(payment.status)));
    }
    const setting = await commercialRepo.getGatewaySetting("khalti");
    if (!setting?.is_enabled || setting.environment !== env.payments.khaltiEnvironment) {
      return res.redirect(callbackRedirect(ref, "verification_failed"));
    }
    const result = await verifyKhalti(pidx, setting);
    if (result.pidx !== pidx
      || Math.round(Number(result.total_amount)) !== Math.round(Number(payment.amount) * 100)) {
      return res.redirect(callbackRedirect(ref, "verification_failed"));
    }
    const status = result.status === "Completed" ? "success"
      : result.status === "Refunded" ? "refunded"
        : ["Expired", "User canceled"].includes(result.status) ? "failed"
          : "pending";
    const settled = await commercialRepo.settleGatewayPayment(payment.id, status, result.transaction_id, result);
    if (settled?.status === "success" && status === "success") {
      await notifyStaff({
        type: "payment",
        title: `Khalti भुक्तानी सफल: ${settled.payment_ref}`,
        body: `${settled.customer_name} · ${settled.currency} ${settled.amount}`,
        entityType: "payment",
        entityId: settled.id,
        referenceCode: settled.invoice_number,
      });
    }
    res.redirect(callbackRedirect(ref, stateForStatus(settled?.status || status)));
  } catch (error) {
    // Verification could not complete; the payment is unchanged.
    console.error("[payments] Khalti callback failed.", error);
    res.redirect(callbackRedirect(ref || orderId, "pending"));
  }
}

/** GET /payments/status/:ref — public, rate-limited, non-personal payment status. */
export async function paymentStatus(req, res, next) {
  const ref = typeof req.params.ref === "string" ? req.params.ref : "";
  if (!PAYMENT_REF_PATTERN.test(ref)) return res.status(404).json({ error: "Payment not found" });
  try {
    const payment = await commercialRepo.findPublicPaymentStatus(ref);
    if (!payment) return res.status(404).json({ error: "Payment not found" });
    res.setHeader("Cache-Control", "no-store");
    res.json(payment);
  } catch (error) {
    next(error);
  }
}

export async function listSubscriptions(req, res, next) {
  const parsed = subscriptionListSchema.safeParse(req.query);
  if (!parsed.success) return respondValidationError(res, parsed);
  try {
    res.json(await commercialRepo.listRecords("subscriptions", parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function listPremiumExpiryNotifications(_req, res, next) {
  try {
    res.json({
      items: await premiumExpiryRepo.listPremiumExpiryNotifications(),
      emailDeliveryConfigured: isEmailConfigured(),
    });
  } catch (error) {
    next(error);
  }
}

export async function createSubscription(req, res, next) {
  const data = parseOrRespond(res, subscriptionCreateSchema, req.body);
  if (!data) return;
  try {
    res.status(201).json({ item: await commercialRepo.createSubscription(data) });
  } catch (error) {
    next(error);
  }
}

export async function updateSubscription(req, res, next) {
  const id = validateId(req.params.id, res);
  if (!id) return;
  const patch = parseOrRespond(res, subscriptionUpdateSchema, req.body);
  if (!patch) return;
  try {
    const item = await commercialRepo.updateSubscription(id, patch);
    if (!item) return res.status(404).json({ error: "Subscription not found" });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function renewSubscription(req, res, next) {
  const id = validateId(req.params.id, res);
  if (!id) return;
  const data = parseOrRespond(res, renewalSchema, {
    ...req.body,
    payment_ref: req.body?.payment_ref || paymentRef("REN"),
    invoice_number: req.body?.invoice_number || `INV-${randomUUID()}`,
  });
  if (!data) return;
  try {
    const result = await commercialRepo.renewSubscription(id, data);
    if (!result) return res.status(404).json({ error: "Subscription not found" });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listGatewaySettings(_req, res, next) {
  try {
    const settings = await commercialRepo.listGatewaySettings();
    res.json({
      items: settings.map((setting) => ({
        ...setting,
        configured: setting.provider === "esewa"
          ? Boolean(env.payments.esewaProductCode && env.payments.esewaSecretKey)
          : setting.provider === "khalti"
            ? Boolean(env.payments.khaltiSecretKey)
            : false,
        collection_supported: ["esewa", "khalti"].includes(setting.provider),
      })),
    });
  } catch (error) {
    next(error);
  }
}

export async function updateGatewaySetting(req, res, next) {
  const provider = providerSchema.safeParse(req.params.provider);
  if (!provider.success) return res.status(404).json({ error: "Unknown payment provider" });
  const data = parseOrRespond(res, gatewayUpdateSchema, req.body);
  if (!data) return;
  if (data.is_enabled && !["esewa", "khalti"].includes(provider.data)) {
    return res.status(400).json({ error: "Online collection is only available for eSewa and Khalti" });
  }
  const configured = provider.data === "esewa"
    ? Boolean(env.payments.esewaProductCode && env.payments.esewaSecretKey)
    : provider.data === "khalti" && Boolean(env.payments.khaltiSecretKey);
  if (data.is_enabled && !configured) {
    return res.status(409).json({ error: "Add this provider's server credentials before enabling collection" });
  }
  const environmentMatch = provider.data === "esewa"
    ? env.payments.esewaEnvironment === data.environment
    : provider.data === "khalti" && env.payments.khaltiEnvironment === data.environment;
  if (data.is_enabled && !environmentMatch) {
    return res.status(409).json({ error: `Server credentials are configured for ${provider.data === "esewa" ? env.payments.esewaEnvironment : env.payments.khaltiEnvironment} environment` });
  }
  try {
    const item = await commercialRepo.updateGatewaySetting(provider.data, data);
    if (!item) return res.status(404).json({ error: "Gateway configuration not found" });
    await recordActivity(req, {
      action: "gateway.update",
      entityType: "gateway",
      summary: `Updated ${provider.data} gateway (${data.environment}, enabled=${data.is_enabled})`,
    });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function listAds(req, res, next) {
  const parsed = adListSchema.safeParse(req.query);
  if (!parsed.success) return respondValidationError(res, parsed);
  try {
    res.json(await commercialRepo.listRecords("ads", parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function createAd(req, res, next) {
  const data = parseOrRespond(res, adCreateSchema, req.body);
  if (!data) return;
  try {
    const item = await commercialRepo.createAd(data);
    await recordActivity(req, {
      action: "ad.create",
      entityType: "ad_campaign",
      entityId: item.id,
      summary: `Created ad campaign "${item.title}" (${item.ad_space})`,
    });
    res.status(201).json({ item });
  } catch (error) {
    next(error);
  }
}

export async function updateAd(req, res, next) {
  const id = validateId(req.params.id, res);
  if (!id) return;
  const patch = parseOrRespond(res, adUpdateSchema, req.body);
  if (!patch) return;
  try {
    const before = await query(
      `SELECT approval_status, advertiser_email, advertiser_name, title
       FROM ad_campaigns WHERE id = $1`,
      [id],
    );
    const item = await commercialRepo.updateAd(id, patch);
    if (!item) return res.status(404).json({ error: "Ad campaign not found" });
    await recordActivity(req, {
      action: "ad.update",
      entityType: "ad_campaign",
      entityId: item.id,
      summary: `Updated ad campaign "${item.title}"${patch.status ? ` → status ${patch.status}` : ""}`,
      details: patch,
    });
    const previous = before.rows[0];
    const effectiveApproval = patch.approval_status
      || (patch.status === "active" ? "approved"
        : patch.status === "rejected" ? "rejected"
          : previous?.approval_status);
    if (previous?.advertiser_email && effectiveApproval && effectiveApproval !== previous.approval_status) {
      await notifySubmitter({
        to: previous.advertiser_email,
        subject: effectiveApproval === "approved"
          ? `4P advertising: "${previous.title}" has been approved`
          : `4P advertising: "${previous.title}" was not approved`,
        text: effectiveApproval === "approved"
          ? `Namaste ${previous.advertiser_name || ""},\n\nYour advertising campaign "${previous.title}" has been reviewed and approved. It will run automatically during its scheduled dates once payment is confirmed.\n\n— 4P Media & Research Center`
          : `Namaste ${previous.advertiser_name || ""},\n\nYour advertising campaign "${previous.title}" was not approved. Please review the campaign details in the Advertising section of the 4P website, adjust the creative or destination, and resubmit — or contact our advertising desk for help.\n\n— 4P Media & Research Center`,
      });
    }
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function deleteAd(req, res, next) {
  const id = validateId(req.params.id, res);
  if (!id) return;
  try {
    const result = await query("DELETE FROM ad_campaigns WHERE id = $1 RETURNING id, title", [id]);
    if (!result.rows[0]) return res.status(404).json({ error: "Ad campaign not found" });
    await recordActivity(req, {
      action: "ad.delete",
      entityType: "ad_campaign",
      entityId: id,
      summary: `Deleted ad campaign "${result.rows[0].title}"`,
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export function bannerUploadMiddleware(req, res, next) {
  if (!req.file) return res.status(400).json({ error: "Choose a banner image to upload" });
  if (!hasValidImageSignature(req.file)) {
    return res.status(415).json({ error: "Banner must be a valid JPG, PNG, WebP or GIF image" });
  }
  if (req.file.size > 5 * 1024 * 1024) {
    return res.status(413).json({ error: "Banner image must not exceed 5MB" });
  }
  next();
}

export async function uploadAdBanner(req, res, next) {
  const id = validateId(req.params.id, res);
  if (!id) return;
  let saved;
  try {
    const exists = await query("SELECT id FROM ad_campaigns WHERE id = $1", [id]);
    if (!exists.rows[0]) return res.status(404).json({ error: "Ad campaign not found" });
    saved = await storage.saveFile("ads", req.file);
    const item = await withTransaction(async (client) => {
      const fileResult = await client.query(
        `INSERT INTO files (uploaded_by, module, driver, storage_key, public_url, mime_type, size_bytes)
         VALUES ($1, 'ads', $2, $3, $4, $5, $6) RETURNING id, public_url`,
        [req.user.id, saved.driver, saved.storageKey, saved.publicUrl, saved.mimeType, saved.sizeBytes],
      );
      const updated = await client.query(
        `UPDATE ad_campaigns
         SET banner_file_id = $2, banner_url = $3,
             creative_type = CASE
               WHEN $4 = 'image/gif' THEN 'gif'
               WHEN creative_type = 'html5' THEN creative_type
               ELSE 'image'
             END
         WHERE id = $1 RETURNING *`,
        [id, fileResult.rows[0].id, fileResult.rows[0].public_url, req.file.mimetype],
      );
      return updated.rows[0];
    });
    res.json({ item });
  } catch (error) {
    if (saved) {
      try {
        await storage.deleteFile(saved.storageKey);
      } catch (cleanupError) {
        console.error("[ad-banner] Uploaded file cleanup failed.", cleanupError);
      }
    }
    next(error);
  }
}
