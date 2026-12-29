import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// The middleware verifies the API's session cookie. In local development, take the session
// settings (and nothing else, never a provider key) from the env file the API reads: the
// repository's .env, or KHETRAAH_ENV_FILE, which turns this off when empty. Set variables win.
const SESSION_SETTINGS = ["SESSION_SIGNING_SECRET", "SESSION_COOKIE_SECURE"];

function readText(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

// Same rules as khetraah_api.localenv: quotes without escapes, "#" comments after whitespace.
function envValue(raw: string): string | undefined {
  const text = raw.trim();
  const quote = text[0];
  if (quote === '"' || quote === "'") {
    for (let end = text.indexOf(quote, 1); end !== -1; end = text.indexOf(quote, end + 1)) {
      const rest = text.slice(end + 1);
      if (rest === "" || /^\s+#/.test(rest)) {
        return text.slice(1, end);
      }
    }
    return undefined;
  }
  return raw.split(/\s#/, 1)[0].trim();
}

function loadLocalSessionSettings(): void {
  const appEnv = (process.env.APP_ENV ?? "").trim().toLowerCase();
  const envFile = process.env.KHETRAAH_ENV_FILE;
  if (!["", "development", "local"].includes(appEnv) || envFile?.trim() === "") {
    return;
  }
  // Relative paths start at the repository root, where the API runs (two levels up).
  const text = readText(resolve(__dirname, "../..", envFile ?? ".env"));
  const found: Record<string, string> = {};
  for (const line of text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=(.*)$/.exec(line);
    const value = match ? envValue(match[2]) : undefined;
    if (match && value !== undefined && SESSION_SETTINGS.includes(match[1])) {
      found[match[1]] = value;
    }
  }
  for (const name of SESSION_SETTINGS) {
    if (name in found && process.env[name] === undefined) {
      process.env[name] = found[name];
    }
  }
}

loadLocalSessionSettings();

const apiTarget =
  process.env.API_INTERNAL_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://127.0.0.1:8080";

const nextConfig: NextConfig = {
  output: process.env.KHETRAAH_STANDALONE === "1" ? "standalone" : undefined,
  reactStrictMode: true,
  // The development badge would cover the Chat tab in the phone's bottom navigation.
  devIndicators: false,
  experimental: {
    // The API proxy otherwise drops a request after 30 s of silence. Photo questions and a
    // local model may take up to 65 s; the API's own timeouts must answer first.
    proxyTimeout: 70_000,
  },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${apiTarget.replace(/\/+$/, "")}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
