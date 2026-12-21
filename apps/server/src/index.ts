import "dotenv/config";
import { closeDb, getDb } from "@twiggy/database";
import { createApp } from "./app.js";
import { logger } from "./logger.js";

const PORT = Number.parseInt(process.env.PORT ?? "3001", 10);
const db = getDb();

const app = createApp({
  db,
  getMcpLoopbackUrl: () => process.env.MCP_SERVER_URL ?? `http://127.0.0.1:${PORT}/mcp`,
});

const server = app.listen(PORT, "0.0.0.0", () => {
  logger.info(
    {
      port: PORT,
      mcpUrl: `http://127.0.0.1:${PORT}/mcp`,
      env: process.env.NODE_ENV ?? "development",
    },
    "Twiggy Genie server listening",
  );
});

async function shutdown(signal: string) {
  logger.info({ signal }, "Shutting down gracefully");
  server.close(async () => {
    await closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
