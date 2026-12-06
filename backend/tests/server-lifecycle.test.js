import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const backendDir = fileURLToPath(new URL("..", import.meta.url));

test("an unhandled rejection gracefully shuts down the server with a failure exit code", async () => {
  const portProbe = createServer();
  await new Promise((resolve, reject) => {
    portProbe.once("error", reject);
    portProbe.listen(0, "127.0.0.1", resolve);
  });
  const port = portProbe.address().port;
  await new Promise((resolve, reject) => portProbe.close((error) => error ? reject(error) : resolve()));

  const child = spawn(process.execPath, [
    "--input-type=module",
    "-e",
    'import "./src/server.js"; setTimeout(() => Promise.reject(new Error("synthetic unhandled rejection")), 100);',
  ], {
    cwd: backendDir,
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: "postgresql://test:test@127.0.0.1:1/test",
      NEWS_PIPELINE_ENABLED: "false",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  child.stderr.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  const [code] = await once(child, "exit");

  assert.equal(code, 1, output);
  assert.match(output, /unhandled promise rejection/);
  assert.match(output, /received unhandledRejection, shutting down/);
});
