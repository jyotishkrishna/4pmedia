import express from "express";
import compression from "compression";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, "..", "..", "frontend");
const port = Number(process.env.PORT || 5500);

const app = express();
app.disable("x-powered-by");
app.use(compression());
app.use(express.static(frontendDir, { index: false }));

const pages = {
  "/": "index.html",
  "/admin": "admin.html",
  "/payment-result": "payment-result.html",
};

for (const [route, file] of Object.entries(pages)) {
  app.get(route, (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(frontendDir, file));
  });
}

app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  if (path.extname(req.path)) return next();
  if (req.path === "/assets" || req.path.startsWith("/assets/")) return next();
  if (req.path === "/api" || req.path.startsWith("/api/")) return next();
  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(path.join(frontendDir, "index.html"));
});

app.use((_req, res) => {
  res.status(404).type("text").send("Not found");
});

app.listen(port, () => {
  console.log(`[4p-frontend] serving ${frontendDir} on http://localhost:${port}`);
});
