import type { IntegrationDefinition, IntegrationTestResult } from "./types";
import { isPublicHttpsUrl } from "../net-guard";

/**
 * Live connection checks.
 *
 * Every check is read-only and time-boxed. No check creates a charge, sends an email, places
 * a supplier order or writes to the vendor — the worst a test can do is spend a rate-limit
 * token. Results are phrased for a shop owner, and never include a secret or a raw response
 * body, because vendor errors can echo credentials back.
 */

const TIMEOUT_MS = 8000;

function nowIso(): string {
  return new Date().toISOString();
}

function friendlyStatus(status: number): string {
  if (status === 401 || status === 403) {
    return `The credentials were rejected (HTTP ${status}). Copy the key again from the vendor dashboard and make sure you are using the secret key, not a publishable one.`;
  }
  if (status === 404) return "The vendor answered but did not recognise the endpoint (HTTP 404). The API may have moved; check the vendor docs.";
  if (status === 429) return "The vendor rate-limited the check (HTTP 429). Wait a minute and test again.";
  if (status >= 500) return `The vendor had a server error (HTTP ${status}). Your key is probably fine — try again shortly.`;
  return `The vendor rejected the check (HTTP ${status}).`;
}

function networkMessage(label: string, error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    return `Could not reach ${label} within ${TIMEOUT_MS / 1000} seconds. Check the URL and your network, then try again.`;
  }
  return `Could not reach ${label}. Check the URL and your network, then try again.`;
}

/** Replace any accidentally-included credential in a message before it is stored. */
function redact(message: string, values: Record<string, string>): string {
  let safe = message;
  for (const value of Object.values(values)) {
    if (typeof value === "string" && value.length >= 8) {
      safe = safe.split(value).join("••••");
    }
  }
  return safe;
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "");
}

function bearerHeader(
  kind: "authorization" | "x-api-key",
  prefix: string | undefined,
  token: string,
): Record<string, string> {
  if (kind === "x-api-key") return { "x-api-key": token };
  return { authorization: `${prefix ?? "Bearer "}${token}`.trim() };
}

export async function verifyIntegration(
  def: IntegrationDefinition,
  values: Record<string, string>,
  missing: string[],
): Promise<IntegrationTestResult> {
  const checkedAt = nowIso();

  if (missing.length > 0) {
    const labels = def.fields.filter((field) => missing.includes(field.key)).map((field) => field.label);
    return {
      ok: false,
      message: `Add ${labels.join(", ")} before testing.`,
      badFields: missing,
      checkedAt,
    };
  }

  if (def.test.kind === "none") {
    return {
      ok: false,
      message: "This integration has no automatic check. Save it, then follow the tutorial's manual test steps.",
      checkedAt,
    };
  }

  const run = async (): Promise<IntegrationTestResult> => {
    let url: string;
    let init: RequestInit = { method: "GET", redirect: "follow" };

    switch (def.test.kind) {
      case "stripe": {
        url = "https://api.stripe.com/v1/balance";
        init = { ...init, headers: { authorization: `Bearer ${values.secretKey ?? ""}` } };
        break;
      }
      case "url": {
        const raw = values[def.test.urlField] ?? "";
        if (!raw.trim()) {
          return { ok: false, message: "Add the URL before testing.", badFields: [def.test.urlField], checkedAt };
        }
        url = raw.trim();
        if (!/^[a-z]+:\/\//i.test(url)) url = `https://${url}`;
        // The server makes this request, so only a public HTTPS endpoint is acceptable.
        if (!isPublicHttpsUrl(url)) {
          return {
            ok: false,
            message: "Use a public https:// URL. Local and private addresses cannot be tested.",
            badFields: [def.test.urlField],
            checkedAt,
          };
        }
        break;
      }
      case "bearer": {
        const token = values.apiKey ?? values.token ?? values.secretKey ?? values.accessToken ?? "";
        url = def.test.url;
        init = { ...init, headers: bearerHeader(def.test.header ?? "authorization", def.test.headerPrefix, token) };
        break;
      }
      case "basic": {
        const user = values[def.test.userField] ?? "";
        const password = values[def.test.passwordField] ?? "";
        url = def.test.url;
        init = {
          ...init,
          headers: { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` },
        };
        break;
      }
      case "json-post": {
        url = def.test.url;
        const body: Record<string, string> = {};
        for (const [key, template] of Object.entries(def.test.body ?? {})) body[key] = fill(template, values);
        init = {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(body),
        };
        break;
      }
      default: {
        return { ok: false, message: "This integration cannot be tested automatically.", checkedAt };
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: { accept: "application/json", ...(init.headers as Record<string, string> | undefined) },
      });
    } catch (error) {
      return {
        ok: false,
        message: redact(networkMessage(def.name, error), values),
        checkedAt,
      };
    } finally {
      clearTimeout(timer);
    }

    if (response.ok) {
      return { ok: true, message: `${def.name} accepted the credentials.`, checkedAt };
    }
    return {
      ok: false,
      message: redact(friendlyStatus(response.status), values),
      checkedAt,
    };
  };

  try {
    return await run();
  } catch (error) {
    return {
      ok: false,
      message: redact(`The check could not run: ${error instanceof Error ? error.message : "unknown error"}.`, values),
      checkedAt,
    };
  }
}
