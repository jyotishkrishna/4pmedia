// backend/src/config/env.js
import "dotenv/config";

function required(name, fallback) {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return v;
}

const defaultDatabaseUrl = "postgresql://postgres:postgres@localhost:5432/4p_media";
const defaultJwtAccessSecret = "dev-access-secret-change-me";
const defaultJwtRefreshSecret = "dev-refresh-secret-change-me";
const premiumDirectoryDurationMonths = Number(process.env.PREMIUM_DIRECTORY_DURATION_MONTHS || 12);
const premiumDirectoryAmount = process.env.PREMIUM_DIRECTORY_AMOUNT || "";
if (!Number.isInteger(premiumDirectoryDurationMonths)
  || premiumDirectoryDurationMonths < 1
  || premiumDirectoryDurationMonths > 120) {
  throw new Error("PREMIUM_DIRECTORY_DURATION_MONTHS must be an integer between 1 and 120");
}
if (premiumDirectoryAmount
  && (!Number.isFinite(Number(premiumDirectoryAmount))
    || Number(premiumDirectoryAmount) <= 0
    || Math.round(Number(premiumDirectoryAmount) * 100) !== Number(premiumDirectoryAmount) * 100)) {
  throw new Error("PREMIUM_DIRECTORY_AMOUNT must be a positive NPR amount with at most two decimal places");
}
const esewaEnvironment = process.env.ESEWA_ENVIRONMENT || "test";
const khaltiEnvironment = process.env.KHALTI_ENVIRONMENT || "test";
const emailSmtpUser = process.env.EMAIL_SMTP_USER || "";
const emailSmtpPassword = process.env.EMAIL_SMTP_PASSWORD || "";
const emailSmtpHost = process.env.EMAIL_SMTP_HOST || "";
const emailFrom = process.env.EMAIL_FROM || emailSmtpUser;
const emailSmtpPort = Number(process.env.EMAIL_SMTP_PORT || 587);
const emailSmtpSecure = process.env.EMAIL_SMTP_SECURE === "true";
if (!Number.isInteger(emailSmtpPort) || emailSmtpPort < 1 || emailSmtpPort > 65535) {
  throw new Error("EMAIL_SMTP_PORT must be a valid TCP port");
}
if (emailSmtpSecure && emailSmtpPort !== 465) {
  throw new Error("EMAIL_SMTP_SECURE=true is intended for implicit TLS on EMAIL_SMTP_PORT=465");
}
if (Boolean(emailSmtpUser) !== Boolean(emailSmtpPassword)) {
  throw new Error("EMAIL_SMTP_USER and EMAIL_SMTP_PASSWORD must be configured together");
}
if (!["test", "live"].includes(esewaEnvironment)) {
  throw new Error("ESEWA_ENVIRONMENT must be 'test' or 'live'");
}
if (!["test", "live"].includes(khaltiEnvironment)) {
  throw new Error("KHALTI_ENVIRONMENT must be 'test' or 'live'");
}

// AI News Desk provider. `none` runs the pipeline with a deterministic offline
// analyzer so collection/review works without any external API; set `openai`
// (also OpenRouter/Groq/local OpenAI-compatible), `gemini` or `ollama` to use a
// live model for Nepali summaries, rewrites, categories and tags.
const aiProvider = (process.env.AI_PROVIDER || "none").toLowerCase();
if (!["none", "openai", "gemini", "ollama"].includes(aiProvider)) {
  throw new Error("AI_PROVIDER must be one of: none, openai, gemini, ollama");
}
const aiDefaultBaseUrls = {
  openai: "https://api.openai.com/v1",
  ollama: "http://localhost:11434/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
};
const aiDefaultModels = {
  openai: "gpt-4o-mini",
  gemini: "gemini-1.5-flash",
  ollama: "llama3.1",
};
const aiBaseUrl = (process.env.AI_BASE_URL || aiDefaultBaseUrls[aiProvider] || "").replace(/\/$/, "");
const aiModel = process.env.AI_MODEL || aiDefaultModels[aiProvider] || "";
const aiApiKey = process.env.AI_API_KEY || "";
const aiTimeoutMs = Number(process.env.AI_TIMEOUT_MS || 30000);
if (!Number.isInteger(aiTimeoutMs) || aiTimeoutMs < 1000 || aiTimeoutMs > 180000) {
  throw new Error("AI_TIMEOUT_MS must be an integer between 1000 and 180000");
}
const aiTemperature = Number(process.env.AI_TEMPERATURE || 0.4);
if (!Number.isFinite(aiTemperature) || aiTemperature < 0 || aiTemperature > 2) {
  throw new Error("AI_TEMPERATURE must be a number between 0 and 2");
}
// `openai` requires a key; `ollama` and `gemini` are validated softly so the
// pipeline can start and fall back to the offline analyzer until configured.
const aiIsConfigured = aiProvider === "ollama"
  ? Boolean(aiBaseUrl)
  : Boolean(aiProvider !== "none" && aiApiKey && aiBaseUrl && aiModel);

const newsPipelineEnabled = process.env.NEWS_PIPELINE_ENABLED !== "false";
const newsPipelineIntervalMs = Number(process.env.NEWS_PIPELINE_INTERVAL_MS || 60000);
if (!Number.isInteger(newsPipelineIntervalMs) || newsPipelineIntervalMs < 10000) {
  throw new Error("NEWS_PIPELINE_INTERVAL_MS must be an integer of at least 10000");
}
const newsFetchTimeoutMs = Number(process.env.NEWS_FETCH_TIMEOUT_MS || 15000);
if (!Number.isInteger(newsFetchTimeoutMs) || newsFetchTimeoutMs < 1000 || newsFetchTimeoutMs > 60000) {
  throw new Error("NEWS_FETCH_TIMEOUT_MS must be an integer between 1000 and 60000");
}
const newsMaxItemsPerFetch = Number(process.env.NEWS_MAX_ITEMS_PER_FETCH || 40);
if (!Number.isInteger(newsMaxItemsPerFetch) || newsMaxItemsPerFetch < 1 || newsMaxItemsPerFetch > 200) {
  throw new Error("NEWS_MAX_ITEMS_PER_FETCH must be an integer between 1 and 200");
}
// Timezone used for "today" in database date logic (ad schedules, job closing
// dates, expiry). Must be a valid IANA name.
const dbTimezone = process.env.DB_TIMEZONE || "Asia/Kathmandu";
if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(dbTimezone)) {
  throw new Error("DB_TIMEZONE must be an IANA timezone name such as Asia/Kathmandu");
}
// Published news is permanently deleted this many days after publication.
// 0 turns automatic deletion off.
const newsRetentionDays = Number(process.env.NEWS_RETENTION_DAYS ?? 0);
if (!Number.isInteger(newsRetentionDays) || newsRetentionDays < 0 || newsRetentionDays > 3650) {
  throw new Error("NEWS_RETENTION_DAYS must be an integer between 0 and 3650 (0 disables auto-delete)");
}

const nodeEnv = process.env.NODE_ENV || "development";
const isProduction = nodeEnv === "production";
const frontendBaseUrl = process.env.FRONTEND_BASE_URL || "http://localhost:5500";

if (isProduction) {
  // Never boot production on the bundled development fallbacks — a forgotten
  // env var would otherwise let anyone forge access/refresh tokens.
  const insecureSecrets = [
    ["JWT_ACCESS_SECRET", process.env.JWT_ACCESS_SECRET, defaultJwtAccessSecret],
    ["JWT_REFRESH_SECRET", process.env.JWT_REFRESH_SECRET, defaultJwtRefreshSecret],
  ].filter(([, value, fallback]) => !value || value === fallback || value.length < 32);
  if (insecureSecrets.length) {
    throw new Error(
      `Refusing to start in production: set a unique ${insecureSecrets.map(([name]) => name).join(" and ")} of at least 32 characters`,
    );
  }
  if (process.env.JWT_ACCESS_SECRET === process.env.JWT_REFRESH_SECRET) {
    throw new Error("Refusing to start in production: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("Refusing to start in production: DATABASE_URL must be set explicitly");
  }
  if (!(process.env.CORS_ORIGINS || "").trim()) {
    throw new Error("Refusing to start in production: CORS_ORIGINS must list the allowed frontend origin(s)");
  }
  if (!emailSmtpHost || !emailFrom) {
    throw new Error("Refusing to start in production: EMAIL_SMTP_HOST and EMAIL_FROM are required for password recovery");
  }
  let productionFrontendUrl;
  try {
    productionFrontendUrl = new URL(frontendBaseUrl);
  } catch {
    throw new Error("Refusing to start in production: FRONTEND_BASE_URL must be a valid HTTPS URL");
  }
  if (productionFrontendUrl.protocol !== "https:" || !process.env.FRONTEND_BASE_URL) {
    throw new Error("Refusing to start in production: FRONTEND_BASE_URL must be set to the HTTPS site origin");
  }
  // Payments still on a sandbox gateway take no real money. Warn loudly rather
  // than refuse, so a deliberate soft launch on test mode stays possible.
  const sandboxGateways = [
    ["eSewa", "ESEWA_ENVIRONMENT", esewaEnvironment, process.env.ESEWA_SECRET_KEY],
    ["Khalti", "KHALTI_ENVIRONMENT", khaltiEnvironment, process.env.KHALTI_SECRET_KEY],
  ].filter(([, , mode, secret]) => secret && mode !== "live");
  sandboxGateways.forEach(([name, variable]) => {
    console.warn(`[4p-backend] WARNING: ${name} is configured but ${variable} is not "live" — payments use the TEST gateway.`);
  });
}

// Behind a reverse proxy/load balancer this makes req.ip the real client IP so
// per-IP rate limits work. Set TRUST_PROXY=false to disable on a bare origin.
function parseTrustProxy(raw) {
  if (raw === undefined || raw === "") return isProduction ? 1 : false;
  if (raw === "false") return false;
  if (raw === "true") return true;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw.split(",").map((value) => value.trim()).filter(Boolean);
}
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);

const port = Number(process.env.PORT || 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port");
}

export const env = {
  nodeEnv,
  isProduction,
  trustProxy,
  port,
  databaseUrl: required("DATABASE_URL", defaultDatabaseUrl),
  jwtAccessSecret: required("JWT_ACCESS_SECRET", defaultJwtAccessSecret),
  jwtRefreshSecret: required("JWT_REFRESH_SECRET", defaultJwtRefreshSecret),
  corsOrigins: (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
  frontendBaseUrl,
  publicApiBaseUrl: process.env.PUBLIC_API_BASE_URL || `http://localhost:${process.env.PORT || 4000}/api/v1`,
  premiumDirectoryAmount,
  premiumDirectoryDurationMonths,
  premiumDirectoryWalletNumber: process.env.PREMIUM_DIRECTORY_WALLET_NUMBER || "9851001890",
  esewaWalletNumber: process.env.ESEWA_WALLET_NUMBER || "9851001890",
  payments: {
    esewaProductCode: process.env.ESEWA_PRODUCT_CODE || "",
    esewaSecretKey: process.env.ESEWA_SECRET_KEY || "",
    esewaEnvironment,
    khaltiSecretKey: process.env.KHALTI_SECRET_KEY || "",
    khaltiEnvironment,
  },
  email: {
    smtpHost: emailSmtpHost,
    smtpPort: emailSmtpPort,
    smtpSecure: emailSmtpSecure,
    smtpUser: emailSmtpUser,
    smtpPassword: emailSmtpPassword,
    from: emailFrom,
    isConfigured: Boolean(emailSmtpHost && emailFrom),
  },
  notifyEmail: process.env.NOTIFY_EMAIL || "",
  ai: {
    provider: aiProvider,
    apiKey: aiApiKey,
    baseUrl: aiBaseUrl,
    model: aiModel,
    timeoutMs: aiTimeoutMs,
    temperature: aiTemperature,
    isConfigured: aiIsConfigured,
  },
  newsPipeline: {
    enabled: newsPipelineEnabled,
    intervalMs: newsPipelineIntervalMs,
    fetchTimeoutMs: newsFetchTimeoutMs,
    maxItemsPerFetch: newsMaxItemsPerFetch,
    retentionDays: newsRetentionDays,
  },
  dbTimezone,
  storageDriver: process.env.STORAGE_DRIVER || "local",
  storageLocalRoot: process.env.STORAGE_LOCAL_ROOT || "storage/uploads",
  storagePublicBaseUrl: process.env.STORAGE_PUBLIC_BASE_URL || "http://localhost:4000/files",
  s3: {
    bucket: process.env.S3_BUCKET,
    region: process.env.S3_REGION,
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    publicBaseUrl: process.env.S3_PUBLIC_BASE_URL,
    // S3-compatible stores (R2, Spaces, MinIO …): custom endpoint + path-style URLs.
    endpoint: process.env.S3_ENDPOINT || "",
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  },
};

/** Today's calendar date (YYYY-MM-DD) in the business timezone (DB_TIMEZONE). */
export function businessToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: env.dbTimezone }).format(now);
}

/** Configured premium directory fee in NPR (0 when not configured). Never taken from the client. */
export function premiumDirectoryFee() {
  const amount = Number(env.premiumDirectoryAmount);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}
