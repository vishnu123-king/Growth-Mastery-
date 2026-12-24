export interface ProductionEnvValidationResult {
  valid: boolean;
  errors: string[];
}

const PLACEHOLDER_PATTERNS = [
  /^MY_/i,
  /^YOUR_/i,
  /^REPLACE_/i,
  /^CHANGEME/i,
  /^example/i,
];

function isSetAndNonPlaceholder(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed));
}

export function isDatabaseConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  const url = env.DATABASE_URL?.trim();
  if (!isSetAndNonPlaceholder(url)) return false;
  return /^postgres(ql)?:\/\//i.test(url!);
}

export function getAuthBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const candidates = [env.BETTER_AUTH_URL, env.APP_URL];
  for (const candidate of candidates) {
    if (isSetAndNonPlaceholder(candidate)) {
      try {
        const parsed = new URL(candidate!.trim());
        return parsed.origin;
      } catch {
        // Ignore malformed fallback candidate
      }
    }
  }
  return "http://localhost:3000";
}

export function getTrustedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const origins = new Set<string>();
  const addOrigin = (raw: string | undefined) => {
    if (!isSetAndNonPlaceholder(raw)) return;
    try {
      const parsed = new URL(raw!.trim());
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin entry
    }
  };

  addOrigin(env.BETTER_AUTH_URL);
  addOrigin(env.APP_URL);

  if (env.TRUSTED_ORIGINS) {
    for (const part of env.TRUSTED_ORIGINS.split(",")) {
      addOrigin(part);
    }
  }

  if (env.NODE_ENV !== "production") {
    origins.add("http://localhost:3000");
    origins.add("http://127.0.0.1:3000");
    origins.add("http://localhost:5173");
  }

  if (origins.size === 0) {
    origins.add("http://localhost:3000");
  }

  return Array.from(origins);
}

export function validateProductionConfig(
  env: NodeJS.ProcessEnv = process.env
): ProductionEnvValidationResult {
  const errors: string[] = [];

  if (!isDatabaseConfigured(env)) {
    errors.push(
      "DATABASE_URL must be configured with a valid Supabase PostgreSQL connection string (postgresql://...)."
    );
  }

  const secret = env.BETTER_AUTH_SECRET?.trim() || "";
  if (!isSetAndNonPlaceholder(secret) || secret.length < 32) {
    errors.push(
      "BETTER_AUTH_SECRET must be set and at least 32 characters long in production."
    );
  }

  const authUrl = env.BETTER_AUTH_URL?.trim() || "";
  if (!isSetAndNonPlaceholder(authUrl)) {
    errors.push("BETTER_AUTH_URL must be set to your exact public HTTPS origin (e.g. https://growth-mastery.onrender.com).");
  } else {
    try {
      const parsed = new URL(authUrl);
      const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      if (!isLocal && parsed.protocol !== "https:") {
        errors.push("BETTER_AUTH_URL must use HTTPS in production.");
      }
    } catch {
      errors.push("BETTER_AUTH_URL is not a valid URL.");
    }
  }

  if (!isSetAndNonPlaceholder(env.GOOGLE_CLIENT_ID)) {
    errors.push("GOOGLE_CLIENT_ID must be configured for Google OAuth.");
  }

  if (!isSetAndNonPlaceholder(env.GOOGLE_CLIENT_SECRET)) {
    errors.push("GOOGLE_CLIENT_SECRET must be configured for Google OAuth.");
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function assertProductionConfig(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== "production") return;
  const result = validateProductionConfig(env);
  if (!result.valid) {
    throw new Error(
      `[SECURITY CONFIGURATION ERROR] Cannot start in production without valid environment configuration:\n - ${result.errors.join(
        "\n - "
      )}`
    );
  }
}
