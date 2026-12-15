import { SITE } from "@/lib/site";

/** Non-empty GA4 id matching G- + alphanumerics. Construct only via parseMeasurementId. */
export type MeasurementId = string & { readonly __brand: "MeasurementId" };

/**
 * Path with leading slash, no query/hash, email-like or token-like segments redacted.
 * Construct only via sanitizePathForAnalytics.
 */
export type SanitizedPath = string & { readonly __brand: "SanitizedPath" };

/** Origin-only URL (scheme + host[+port]). Construct only via sanitizeReferrerOrigin. */
export type OriginOnlyUrl = string & { readonly __brand: "OriginOnlyUrl" };

export type PageViewInput = {
  origin: string;
  pathname: string;
  documentReferrer?: string;
};

export type PageViewPayload = {
  page_title: string;
  page_path: SanitizedPath;
  page_location: string;
  page_referrer?: OriginOnlyUrl;
};

const MEASUREMENT_ID_RE = /^G-[A-Z0-9]+$/i;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_TOKEN_RE = /^[0-9a-f]{16,}$/i;
const JWT_LIKE_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
/** Lowercase kebab slugs (readable), even when long. */
const KEBAB_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;

const CONSENT_DEFAULT = {
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
  analytics_storage: "denied",
} as const;

const GA_CONFIG = {
  send_page_view: false,
  allow_google_signals: false,
  allow_ad_personalization_signals: false,
} as const;

function isEmailLike(value: string): boolean {
  return EMAIL_RE.test(value) || value.includes("@");
}

function isTokenLikeSegment(segment: string): boolean {
  if (!segment) return false;
  if (JWT_LIKE_RE.test(segment)) return true;
  if (UUID_RE.test(segment)) return true;
  if (HEX_TOKEN_RE.test(segment)) return true;
  if (!/^[A-Za-z0-9_-]{16,}$/.test(segment)) return false;
  if (KEBAB_SLUG_RE.test(segment)) return false;

  const hasUpper = /[A-Z]/.test(segment);
  const hasLower = /[a-z]/.test(segment);
  const hasDigit = /\d/.test(segment);

  if (hasUpper && hasLower && hasDigit) return true;
  if (hasUpper && hasLower && segment.length >= 20) return true;
  if (hasDigit && (hasUpper || hasLower) && !segment.includes("-")) return true;
  return false;
}

function containsTokenLikeText(value: string): boolean {
  if (JWT_LIKE_RE.test(value)) return true;
  for (const part of value.split(/[/?#&=]/)) {
    if (isTokenLikeSegment(part)) return true;
  }
  return false;
}

function stripQueryAndHash(raw: string): string {
  const q = raw.indexOf("?");
  const h = raw.indexOf("#");
  let end = raw.length;
  if (q >= 0) end = Math.min(end, q);
  if (h >= 0) end = Math.min(end, h);
  return raw.slice(0, end);
}

export function parseMeasurementId(
  raw: string | undefined,
): MeasurementId | undefined {
  if (raw === undefined) return undefined;
  if (/[\r\n]/.test(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!MEASUREMENT_ID_RE.test(trimmed)) return undefined;
  return trimmed as MeasurementId;
}

/**
 * Strip ?, # if present. Redact email-like and token-like path segments
 * to a placeholder so auth-style routes never leak into analytics.
 */
export function sanitizePathForAnalytics(pathname: string): SanitizedPath {
  const stripped = stripQueryAndHash(pathname.trim() || "/");
  const withSlash = stripped.startsWith("/") ? stripped : `/${stripped}`;
  const segments = withSlash.split("/").map((segment) => {
    if (!segment) return segment;
    if (isEmailLike(segment) || isTokenLikeSegment(segment)) {
      return "_";
    }
    return segment;
  });
  const joined = segments.join("/") || "/";
  return joined as SanitizedPath;
}

/**
 * Origin only, or undefined when missing/invalid/empty.
 * Raw query/hash on document.referrer is stripped via URL.origin — not a throw.
 */
export function sanitizeReferrerOrigin(
  documentReferrer: string | undefined,
): OriginOnlyUrl | undefined {
  const raw = (documentReferrer ?? "").trim();
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return undefined;
    }
    return url.origin as OriginOnlyUrl;
  } catch {
    return undefined;
  }
}

export function buildPageViewPayload(input: PageViewInput): PageViewPayload {
  const path = sanitizePathForAnalytics(input.pathname);
  const origin = input.origin.replace(/\/$/, "");
  const page_location = `${origin}${path}`;
  const page_referrer = sanitizeReferrerOrigin(input.documentReferrer);
  const payload: PageViewPayload = {
    page_title: SITE.name,
    page_path: path,
    page_location,
  };
  if (page_referrer) {
    payload.page_referrer = page_referrer;
  }
  return payload;
}

/** Optional GA4 measurement id. Empty / unset → undefined (layout no-ops). */
export function getGaMeasurementId(): MeasurementId | undefined {
  return parseMeasurementId(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID);
}

/**
 * Full inline gtag bootstrap: dataLayer stub, Consent Mode v2 Advanced default
 * (all denied), then config with send_page_view false and ad signals off.
 */
export function buildGtagInitScript(measurementId: MeasurementId): string {
  const consentJson = JSON.stringify(CONSENT_DEFAULT);
  const configJson = JSON.stringify(GA_CONFIG);
  return (
    `window.dataLayer=window.dataLayer||[];` +
    `function gtag(){dataLayer.push(arguments);}` +
    `gtag('js',new Date());` +
    `gtag('consent','default',${consentJson});` +
    `gtag('config','${measurementId}',${configJson});`
  );
}

/**
 * Test-facing postcondition. Throws if page_location missing or if
 * location/path/referrer contain "?", "#", email-like text, or token-like segments.
 */
export function assertPageViewPayloadSafe(payload: PageViewPayload): void {
  const location = (payload as { page_location?: unknown }).page_location;
  if (typeof location !== "string" || location.length === 0) {
    throw new Error("page_location is required");
  }

  const fields: Array<{ name: string; value: string | undefined }> = [
    { name: "page_location", value: location },
    { name: "page_path", value: payload.page_path },
    { name: "page_referrer", value: payload.page_referrer },
  ];

  for (const { name, value } of fields) {
    if (value === undefined) continue;
    if (value.includes("?")) {
      throw new Error(`${name} must not contain query ("?")`);
    }
    if (value.includes("#")) {
      throw new Error(`${name} must not contain hash ("#")`);
    }
    if (isEmailLike(value)) {
      throw new Error(`${name} must not contain email-like text`);
    }
    if (containsTokenLikeText(value)) {
      throw new Error(`${name} must not contain token-like segments`);
    }
  }
}
