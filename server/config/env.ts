export interface ProductionEnvValidationResult {
  valid: boolean;
  errors: string[];
  warnings?: string[];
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

export function getAllowedCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const origins = new Set<string>(getTrustedOrigins(env));
  const raw = env.CORS_ALLOWED_ORIGINS?.trim();
  if (raw) {
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed || !isSetAndNonPlaceholder(trimmed)) continue;
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          origins.add(parsed.origin);
        }
      } catch {
        // Ignore malformed origin entry
      }
    }
  }
  return Array.from(origins);
}

export function getFrameAncestors(env: NodeJS.ProcessEnv = process.env): string[] {
  const sources = new Set<string>(["'self'"]);
  const raw = env.FRAME_ANCESTORS?.trim();
  if (raw) {
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed || trimmed === "*") continue;
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === "https:" || (env.NODE_ENV !== "production" && parsed.protocol === "http:")) {
          sources.add(parsed.origin);
        }
      } catch {
        // Ignore invalid origin entry
      }
    }
  }
  // Allow Google AI Studio preview framing outside strict production overrides unless explicitly set
  if (env.NODE_ENV !== "production") {
    sources.add("https://aistudio.google.com");
    sources.add("https://*.google.com");
  }
  return Array.from(sources);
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

  const warnings: string[] = [];

  if (isDatabaseConfigured(env)) {
    try {
      const dbUrl = new URL(env.DATABASE_URL!.trim());
      if (/^db\.[^.]+\.supabase\.co$/i.test(dbUrl.hostname)) {
        warnings.push(
          `DATABASE_URL uses Supabase direct host (${dbUrl.hostname}:${dbUrl.port || "5432"}), which is IPv6-only unless the paid IPv4 add-on is enabled. Render requires Supabase's IPv4 Session Pooler (aws-0-<region>.pooler.supabase.com:5432, username postgres.<project-ref>).`
        );
      } else if (dbUrl.hostname.endsWith(".pooler.supabase.com") && dbUrl.port === "6543") {
        warnings.push(
          "DATABASE_URL uses Supabase Transaction Pooler (port 6543). For Better Auth & Kysely compatibility on Render, Supabase Session Pooler on port 5432 is recommended."
        );
      }
    } catch {
      errors.push("DATABASE_URL is not a valid PostgreSQL connection URL.");
    }
  }

  if (isSetAndNonPlaceholder(env.APP_URL) && isSetAndNonPlaceholder(env.BETTER_AUTH_URL)) {
    try {
      const appOrigin = new URL(env.APP_URL!.trim()).origin;
      const authOrigin = new URL(env.BETTER_AUTH_URL!.trim()).origin;
      if (appOrigin !== authOrigin) {
        warnings.push(
          `APP_URL origin (${appOrigin}) differs from BETTER_AUTH_URL origin (${authOrigin}). Ensure both match your canonical production HTTPS URL.`
        );
      }
    } catch {
      // Handled above
    }
  }

  if (env.DB_SSL_STRICT === "false") {
    warnings.push(
      "DB_SSL_STRICT is set to false. Database TLS certificate verification is disabled in production; set DB_SSL_STRICT=true and provide DB_SSL_CA if your provider uses a custom CA."
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function assertProductionConfig(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== "production") return;
  const result = validateProductionConfig(env);
  if (result.warnings && result.warnings.length > 0) {
    for (const warning of result.warnings) {
      console.warn(`[PRODUCTION CONFIG WARNING] ${warning}`);
    }
  }
  if (!result.valid) {
    throw new Error(
      `[SECURITY CONFIGURATION ERROR] Cannot start in production without valid environment configuration:\n - ${result.errors.join(
        "\n - "
      )}`
    );
  }
}
