export type SessionRole = "FARMER" | "OPS";

export interface SessionIdentity {
  actor_id: string;
  display_name: string;
  location: string;
  role: SessionRole;
  expires_at: string;
}

export interface SessionResponse {
  authenticated: boolean;
  session?: SessionIdentity;
}

export const SESSION_COOKIE_NAME = "khetraah_session";
const DEV_FALLBACK_SECRET = "khetraah-pilot-dev-session-secret-change-me";

interface RawTokenPayload {
  actor_id?: unknown;
  display_name?: unknown;
  location?: unknown;
  role?: unknown;
  exp?: unknown;
}

function getSigningSecret(): string {
  const envSecret = process.env.SESSION_SIGNING_SECRET;
  return envSecret && envSecret.trim().length > 0
    ? envSecret
    : DEV_FALLBACK_SECRET;
}

function base64UrlToUint8Array(b64url: string): Uint8Array | null {
  try {
    const normalized = b64url.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + "=".repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export async function verifySessionCookieValue(
  token: string | undefined | null
): Promise<SessionIdentity | null> {
  if (!token) {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  const [payloadB64, sigB64] = parts;

  const sigBytes = base64UrlToUint8Array(sigB64);
  if (!sigBytes) {
    return null;
  }

  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(getSigningSecret()),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sigBuffer = new Uint8Array(sigBytes).buffer;
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBuffer,
      encoder.encode(payloadB64)
    );
    if (!valid) {
      return null;
    }

    const payloadBytes = base64UrlToUint8Array(payloadB64);
    if (!payloadBytes) {
      return null;
    }
    const decoded = JSON.parse(
      new TextDecoder().decode(payloadBytes)
    ) as RawTokenPayload;

    if (
      typeof decoded.actor_id !== "string" ||
      typeof decoded.display_name !== "string" ||
      typeof decoded.location !== "string" ||
      (decoded.role !== "FARMER" && decoded.role !== "OPS") ||
      typeof decoded.exp !== "number"
    ) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (decoded.exp <= nowSec) {
      return null;
    }

    return {
      actor_id: decoded.actor_id,
      display_name: decoded.display_name,
      location: decoded.location,
      role: decoded.role,
      expires_at: new Date(decoded.exp * 1000).toISOString(),
    };
  } catch {
    return null;
  }
}
