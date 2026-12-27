/**
 * Validates an external link for safe use in anchor href attributes.
 * Permits only http: and https: protocols to block javascript:, data:, and vbscript: URLs.
 */
export function toSafeExternalUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}
