// backend/src/server.js
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./config/db.js";
import { publishScheduledArticles } from "./services/scheduledPublishing.service.js";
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

async function shutdown(signal) {
  console.log(`[4p-backend] received ${signal}, shutting down...`);
  clearInterval(publishingInterval);
  clearInterval(adCampaignInterval);
  clearInterval(premiumExpiryInterval);
  if (newsPipelineInterval) clearInterval(newsPipelineInterval);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
