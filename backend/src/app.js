// backend/src/app.js
import express from "express";
import compression from "compression";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import path from "node:path";
import { readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { env } from "./config/env.js";
import { query } from "./config/db.js";
import { notFoundHandler, errorHandler } from "./middleware/errorHandler.js";
import authRoutes from "./routes/auth.routes.js";
import usersRoutes from "./routes/users.routes.js";
import filesRoutes, { localFileServeRouter } from "./routes/files.routes.js";
import searchRoutes from "./routes/search.routes.js";
import contentRoutes from "./routes/content.routes.js";
import submissionsRoutes from "./routes/submissions.routes.js";
import commercialRoutes from "./routes/commercial.routes.js";
import mediaRoutes from "./routes/media.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import directoryRoutes from "./routes/directory.routes.js";
import adsRoutes from "./routes/ads.routes.js";
import notificationsRoutes from "./routes/notifications.routes.js";
import trackRoutes from "./routes/track.routes.js";
import securityRoutes from "./routes/security.routes.js";
import newsPipelineRoutes from "./routes/newsPipeline.routes.js";
import modulesRoutes from "./routes/modules.routes.js";
import callCenterRoutes from "./routes/callCenter.routes.js";
import sportsRoutes from "./routes/sports.routes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, "..", "..", "frontend");

// Cache-busting: HTML always points at the current asset contents. The version
// only changes when one of these files changes, so versioned assets can be
// cached for a year while a deploy still invalidates every browser immediately.
const versionedAssets = [
  "assets/css/styles.css",
  "assets/css/admin.css",
  "assets/js/config.js",
  "assets/js/translations.js",
  "assets/js/main.js",
  "assets/js/admin.js",
  "assets/js/payment-result.js",
];
const pageCache = new Map();
let assetVersionCache = { stamp: "", version: "" };

function assetVersion() {
  const stamp = versionedAssets.map((relativePath) => {
    try {
      const stat = statSync(path.join(frontendDir, relativePath));
      return `${relativePath}:${stat.size}:${stat.mtimeMs}`;
    } catch {
      return `${relativePath}:missing`;
    }
  }).join("|");
  if (stamp !== assetVersionCache.stamp) {
    const hash = createHash("sha256");
    for (const relativePath of versionedAssets) {
      try {
        hash.update(readFileSync(path.join(frontendDir, relativePath)));
      } catch {
        hash.update(relativePath);
      }
    }
    assetVersionCache = { stamp, version: hash.digest("hex").slice(0, 10) };
  }
  return assetVersionCache.version;
}

function renderPage(file) {
  const version = assetVersion();
  const filePath = path.join(frontendDir, file);
  let stamp = "missing";
  try {
    const stat = statSync(filePath);
    stamp = `${stat.size}:${stat.mtimeMs}`;
  } catch {
    // File is read below; the error path there produces the real response.
  }
  const cached = pageCache.get(file);
  if (cached && cached.version === version && cached.stamp === stamp) return cached.html;
  const html = readFileSync(filePath, "utf8")
    .replace(/(\.(?:css|js))\?v=[^"']*/g, `$1?v=${version}`)
    .replace(
      /<html\b([^>]*)>/i,
      (_tag, attributes) => `<html${attributes} data-live-scores-enabled="${env.liveScores.enabled}">`,
    );
  pageCache.set(file, { version, stamp, html });
  return html;
}

function sendPage(res, file) {
  // "no-cache" still lets browsers store the HTML and revalidate with ETags, so
  // repeat visits get a fast 304 while an edit to the page is never stale.
  const html = renderPage(file);
  const etag = `W/"${createHash("sha1").update(html).digest("base64url")}"`;
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("ETag", etag);
  const ifNoneMatch = res.req.headers["if-none-match"];
  if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch.split(/\s*,\s*/).includes(etag))) {
    res.status(304).end();
    return;
  }
  res.type("html").send(html);
}

const contentSecurityPolicy = {
  scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
  styleSrc: ["'self'", "https:", "'unsafe-inline'"],
  fontSrc: ["'self'", "https:", "data:"],
  imgSrc: ["'self'", "data:", "https:", "blob:"],
  mediaSrc: ["'self'", "https:", "blob:"],
  connectSrc: ["'self'", "https:"],
  frameSrc: ["'self'", "https:"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: [
    "'self'",
    "https://epay.esewa.com.np",
    "https://rc-epay.esewa.com.np",
  ],
};
if (!env.isProduction) contentSecurityPolicy.upgradeInsecureRequests = null;

export function createApp({ databaseHealthCheck = () => query("SELECT 1") } = {}) {
  const app = express();

  // Trust the configured proxy hop(s) so req.ip reflects the real client behind
  // nginx/a load balancer; without this, per-IP rate limits collapse to one bucket.
  app.set("trust proxy", env.trustProxy);

  app.use(helmet({ contentSecurityPolicy: { directives: contentSecurityPolicy } }));
  // Gzip/Brotli negotiation for HTML, CSS, JS and JSON. threshold keeps tiny
  // responses uncompressed, which is faster than compressing a few hundred bytes.
  app.use(compression({ threshold: 512 }));
  const allowedOrigins = env.corsOrigins;
  if (!allowedOrigins.length) {
    console.warn("[4p-backend] CORS_ORIGINS is empty — reflecting any origin is unsafe for production.");
  }
  const isLoopbackOrigin = (origin) => {
    try {
      const { hostname, protocol } = new URL(origin);
      return (protocol === "http:" || protocol === "https:") &&
        ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
    } catch {
      return false;
    }
  };
  const corsOrigin = (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    // In development, any loopback origin (any port) is allowed so a local static
    // server on an unexpected port does not break the admin/public UI.
    if (!env.isProduction && isLoopbackOrigin(origin)) return callback(null, true);
    if (!allowedOrigins.length && !env.isProduction) return callback(null, true);
    return callback(null, false);
  };
  app.use(cors({ origin: corsOrigin, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.get("/health", (_req, res) => res.json({ status: "ok", service: "4p-backend" }));
  app.get("/ready", async (_req, res) => {
    try {
      await databaseHealthCheck();
      res.json({ status: "ok", service: "4p-backend" });
    } catch (error) {
      console.error("[4p-backend] Readiness probe failed.", error);
      res.status(503).json({ status: "error", dependency: "database" });
    }
  });

  const api = express.Router();
  // Token-bearing and per-user responses must never be stored by browsers or
  // shared proxies. Public, anonymous API reads keep their default caching.
  api.use((req, res, next) => {
    if (req.headers.authorization || req.path.startsWith("/auth/")) {
      res.setHeader("Cache-Control", "no-store");
    }
    next();
  });
  api.use("/auth", authRoutes);
  api.use("/users", usersRoutes);
  api.use("/files", filesRoutes);
  api.use("/search", searchRoutes);
  api.use("/directory", directoryRoutes);
  api.use("/ads", adsRoutes);
  api.use("/content", contentRoutes);
  api.use("/submissions", submissionsRoutes);
  api.use("/call-center", callCenterRoutes);
  api.use("/notifications", notificationsRoutes);
  api.use("/track", trackRoutes);
  api.use("/", commercialRoutes);
  api.use("/media", mediaRoutes);
  api.use("/analytics", analyticsRoutes);
  api.use("/security", securityRoutes);
  api.use("/news-pipeline", newsPipelineRoutes);
  api.use("/sports", sportsRoutes);
  api.use("/modules", modulesRoutes);
  app.use("/api/v1", api);

  // Serves locally-stored uploads in dev; a no-op 404 responder when STORAGE_DRIVER=s3.
  app.use("/files", localFileServeRouter);

  // Public site. The frontend is served from the API origin so visitors see
  // clean URLs ("/" and "/admin") instead of "/frontend/index.html" or a local
  // file path. Legacy ".html" links redirect to the clean routes.
  const pages = {
    "/": "index.html",
    "/admin": "admin.html",
    "/payment-result": "payment-result.html",
  };
  const legacyRedirects = {
    "/home": "/",
    "/index.html": "/",
    "/admin.html": "/admin",
    "/payment-result.html": "/payment-result",
  };
  for (const [from, to] of Object.entries(legacyRedirects)) {
    app.get(from, (req, res) => {
      const queryIndex = req.originalUrl.indexOf("?");
      const query = queryIndex === -1 ? "" : req.originalUrl.slice(queryIndex);
      res.redirect(301, `${to}${query}`);
    });
  }
  // Keep old "/frontend/..." bookmarks working and rewrite them to clean URLs.
  app.get(/^\/frontend(?:\/(.*))?$/, (req, res) => {
    // Strip leading slashes so "//evil.example" cannot become a protocol-relative
    // (off-site) redirect via the reconstructed target below.
    const rest = (req.params[0] || "").replace(/^[\\/]+/, "");
    const queryIndex = req.originalUrl.indexOf("?");
    const query = queryIndex === -1 ? "" : req.originalUrl.slice(queryIndex);
    let target = rest && rest !== "index.html" ? `/${rest}` : "/";
    if (target === "/admin.html") target = "/admin";
    if (target === "/payment-result.html") target = "/payment-result";
    res.redirect(301, `${target}${query}`);
  });

  // Relative asset links break when a clean page URL has a trailing slash, so
  // normalize "/admin/" -> "/admin", "/payment-result/" -> "/payment-result"
  // and "/news/" -> "/news". Section paths are listed explicitly so API and
  // upload routes keep their own trailing-slash behaviour.
  const sectionSlugs = [
    "news", "business", "directory", "jobs", "marketplace", "track",
    "research", "tv", "about", "contact", "advertise", "services",
    "service-media", "service-research", "service-digital",
    "service-verify", "service-corporate",
  ];
  app.get(/^\/admin\/+$/, (_req, res) => res.redirect(301, "/admin"));
  app.get(/^\/payment-result\/+$/, (_req, res) => res.redirect(301, "/payment-result"));
  app.get(new RegExp(`^/(${sectionSlugs.join("|")})/+$`), (req, res) => res.redirect(301, `/${req.params[0]}`));
  for (const [route, file] of Object.entries(pages)) {
    app.get(route, (_req, res) => sendPage(res, file));
  }

  // Versioned assets are immutable; anything requested without "?v=" must be
  // revalidated so a renamed or replaced logo never stays stale.
  app.use(
    "/assets",
    (req, res, next) => {
      res.setHeader(
        "Cache-Control",
        req.query.v ? "public, max-age=31536000, immutable" : "no-cache",
      );
      next();
    },
    express.static(path.join(frontendDir, "assets"), { cacheControl: false }),
  );
  app.use(express.static(frontendDir, { index: "index.html" }));

  // Section deep links such as "/news" or "/directory" render the homepage;
  // the frontend scrolls to the matching section. API, file and asset paths are
  // excluded so they still return their real responses or 404s.
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (req.path === "/health"
      || req.path === "/api"
      || req.path.startsWith("/api/")
      || req.path === "/files"
      || req.path.startsWith("/files/")
      || req.path === "/assets"
      || req.path.startsWith("/assets/")
      || path.extname(req.path)) {
      return next();
    }
    const section = req.path.replace(/^\/+|\/+$/gu, "");
    if (sectionSlugs.includes(section)) {
      sendPage(res, "index.html");
      return;
    }
    res.status(404);
    sendPage(res, "404.html");
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
