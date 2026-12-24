import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { closeDatabasePool, getPgPool } from "../db/pool";

async function run() {
  const migrationPath = path.resolve(
    process.cwd(),
    "server/db/migrations/001_gm_user_access.sql"
  );
  const sql = fs.readFileSync(migrationPath, "utf8");
  const pool = getPgPool();
  try {
    console.log("[MIGRATION] Applying public.gm_user_access & better_auth schema...");
    await pool.query(sql);
    console.log("[MIGRATION] Applied 001_gm_user_access.sql successfully.");
  } finally {
    await closeDatabasePool();
  }
}

run().catch((err) => {
  console.error("[MIGRATION ERROR]", err);
  process.exit(1);
});
