import "dotenv/config";
import { closeDatabasePool, getPgPool, PostgresUserAccessStore } from "../db/pool";

/**
 * Server-only Administrator Bootstrap Script.
 * Usage:
 *   ADMIN_BOOTSTRAP_EMAIL="owner@domain.com" npm run admin:bootstrap
 *   or:
 *   tsx server/scripts/bootstrap-admin.ts --email owner@domain.com
 */
async function run() {
  const emailArgIdx = process.argv.indexOf("--email");
  const cliEmail =
    emailArgIdx !== -1 && process.argv[emailArgIdx + 1]
      ? process.argv[emailArgIdx + 1]
      : undefined;

  const targetEmail = (cliEmail || process.env.ADMIN_BOOTSTRAP_EMAIL || "")
    .trim()
    .toLowerCase();

  if (!targetEmail) {
    console.error(
      "Usage: ADMIN_BOOTSTRAP_EMAIL=you@domain.com npm run admin:bootstrap (or pass --email)"
    );
    process.exit(1);
  }

  const pool = getPgPool();
  const accessStore = new PostgresUserAccessStore(() => pool);

  try {
    await accessStore.ensureAccessSchema();

    const { rows } = await pool.query(
      `SELECT id, email, name, "emailVerified" FROM better_auth."user" WHERE LOWER(email) = $1 LIMIT 1`,
      [targetEmail]
    );

    if (!rows[0]) {
      console.error(
        `No Better Auth user found with email "${targetEmail}". Have that user sign in via Google OAuth or sign up first, then re-run this script.`
      );
      process.exit(1);
    }

    const authUser = rows[0];
    const updated = await accessStore.bootstrapAdmin(String(authUser.id));
    console.log(
      `[ADMIN BOOTSTRAP] Promoted ${authUser.email} (auth_user_id=${updated.authUserId}) to role=${updated.role}.`
    );
  } finally {
    await closeDatabasePool();
  }
}

run().catch((err) => {
  console.error("[ADMIN BOOTSTRAP ERROR]", err);
  process.exit(1);
});
