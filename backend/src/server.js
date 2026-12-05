// backend/src/server.js
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./config/db.js";
import { publishScheduledArticles, deleteExpiredNews } from "./services/scheduledPublishing.service.js";
import { updateAdCampaignStatuses } from "./services/adCampaigns.service.js";
import { updatePremiumDirectoryLifecycle } from "./services/premiumExpiry.service.js";
import { runDueCollections, processQueuedIngestions } from "./services/newsCollection.service.js";

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`[4p-backend] listening on port ${env.port} (${env.nodeEnv})`);
});

const publishingInterval = setInterval(() => {
  publishScheduledArticles().catch((error) => {
    console.error("[4p-backend] Scheduled article publishing failed.", error);
  });
}, 30_000);
publishingInterval.unref();

// Published news is permanently removed after NEWS_RETENTION_DAYS (default 7).
function runNewsRetention() {
  deleteExpiredNews(env.newsPipeline.retentionDays).catch((error) => {
    console.error("[4p-backend] Expired news cleanup failed.", error);
  });
}
const newsRetentionInterval = setInterval(runNewsRetention, 60 * 60 * 1000);
newsRetentionInterval.unref();

const adCampaignInterval = setInterval(() => {
  updateAdCampaignStatuses().catch((error) => {
    console.error("[4p-backend] Scheduled ad campaign updates failed.", error);
  });
}, 30_000);
adCampaignInterval.unref();

const premiumExpiryInterval = setInterval(() => {
  updatePremiumDirectoryLifecycle().catch((error) => {
    console.error("[4p-backend] Premium directory expiry processing failed.", error);
  });
}, 60_000);
premiumExpiryInterval.unref();

// AI News Desk collector: poll due RSS/API sources and analyze queued items.
let newsPipelineRunning = false;
async function runNewsPipeline() {
  if (newsPipelineRunning) return;
  newsPipelineRunning = true;
  try {
    await runDueCollections(5);
    await processQueuedIngestions(40);
  } catch (error) {
    console.error("[4p-backend] AI news pipeline run failed.", error);
  } finally {
    newsPipelineRunning = false;
  }
}

let newsPipelineInterval = null;
if (env.newsPipeline.enabled) {
  newsPipelineInterval = setInterval(() => {
    runNewsPipeline().catch((error) => {
      console.error("[4p-backend] AI news pipeline run failed.", error);
    });
  }, env.newsPipeline.intervalMs);
  newsPipelineInterval.unref();
}

publishScheduledArticles().catch((error) => {
  console.error("[4p-backend] Initial scheduled article publishing failed.", error);
});
runNewsRetention();
updateAdCampaignStatuses().catch((error) => {
  console.error("[4p-backend] Initial ad campaign update failed.", error);
});
updatePremiumDirectoryLifecycle().catch((error) => {
  console.error("[4p-backend] Initial premium directory expiry processing failed.", error);
});
if (env.newsPipeline.enabled) {
  runNewsPipeline().catch((error) => {
    console.error("[4p-backend] Initial AI news pipeline run failed.", error);
  });
}

server.on("error", (error) => {
  // e.g. EADDRINUSE: report clearly and exit instead of an unhandled 'error' event.
  console.error(`[4p-backend] HTTP server error: ${error.message}`);
  process.exit(1);
});

const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;

function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[4p-backend] received ${signal}, shutting down...`);
  clearInterval(publishingInterval);
  clearInterval(newsRetentionInterval);
  clearInterval(adCampaignInterval);
  clearInterval(premiumExpiryInterval);
  if (newsPipelineInterval) clearInterval(newsPipelineInterval);
  // Keep-alive sockets would otherwise hold server.close() open indefinitely.
  const forceExit = setTimeout(() => {
    console.error("[4p-backend] graceful shutdown timed out; forcing exit.");
    process.exit(exitCode || 1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();
  server.close(async () => {
    try {
      await pool.end();
    } catch (error) {
      console.error("[4p-backend] error closing database pool.", error);
    }
    process.exit(exitCode);
  });
  server.closeIdleConnections?.();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  // Log loudly but keep serving; every request path already reports its own errors.
  console.error("[4p-backend] unhandled promise rejection.", reason);
});
process.on("uncaughtException", (error) => {
  // Process state is unknown after an uncaught exception; drain and restart.
  console.error("[4p-backend] uncaught exception.", error);
  shutdown("uncaughtException", 1);
});
