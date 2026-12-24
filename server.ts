import "dotenv/config";
import { assertProductionConfig } from "./server/config/env";
import { closeDatabasePool } from "./server/db/pool";
import { createServerApp } from "./server/app";

async function startServer() {
  // Enforce required production credentials and HTTPS origins before binding port
  assertProductionConfig();

  let PORT = Number(process.env.PORT || 3000);
  const portArgIdx = process.argv.indexOf("--port");
  if (portArgIdx !== -1 && process.argv[portArgIdx + 1]) {
    const parsed = parseInt(process.argv[portArgIdx + 1], 10);
    if (!isNaN(parsed) && parsed > 0) {
      PORT = parsed;
    }
  }

  const app = await createServerApp({ serveFrontend: true });

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`[FULL-STACK PORTAL] Server running on http://0.0.0.0:${PORT}`);
  });

  server.on("error", (err: any) => {
    console.error(`[FULL-STACK PORTAL ERROR] Failed to bind to port ${PORT}:`, err);
  });

  const shutdown = async (signal: string) => {
    console.log(`[FULL-STACK PORTAL] Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await closeDatabasePool();
      process.exit(0);
    });
    // Force exit guard if keep-alive sockets linger
    setTimeout(async () => {
      await closeDatabasePool();
      process.exit(0);
    }, 5000).unref();
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

process.on("unhandledRejection", (reason) => {
  console.error("[FULL-STACK PORTAL] Unhandled Rejection:", reason);
});

startServer().catch((err) => {
  console.error("[FULL-STACK PORTAL] Fatal startup error:", err);
  process.exit(1);
});
