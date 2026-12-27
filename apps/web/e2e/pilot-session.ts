import { createHmac } from "node:crypto";
import type { Page } from "@playwright/test";

const SESSION_COOKIE_NAME = "khetraah_session";
const DEV_SESSION_SECRET =
  process.env.SESSION_SIGNING_SECRET ??
  "khetraah-pilot-dev-session-secret-change-me";

function createSignedSessionCookie(role: "FARMER" | "OPS") {
  const payload =
    role === "FARMER"
      ? {
          actor_id: "farmer_pilot_001",
          display_name: "Ramesh Patil",
          location: "Khed",
          role: "FARMER",
          exp: Math.floor(Date.now() / 1000) + 3600,
        }
      : {
          actor_id: "ops_dpo_khed",
          display_name: "Anita Kulkarni (DPO)",
          location: "Khed FPO Ops",
          role: "OPS",
          exp: Math.floor(Date.now() / 1000) + 3600,
        };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sigB64 = createHmac("sha256", DEV_SESSION_SECRET)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

export async function setSessionCookie(page: Page, role: "FARMER" | "OPS") {
  const baseURL = new URL(
    process.env.PLAYWRIGHT_BASE_URL ??
      `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? 3100}`
  );
  await page.context().addCookies([
    {
      name: SESSION_COOKIE_NAME,
      value: createSignedSessionCookie(role),
      domain: baseURL.hostname,
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}
