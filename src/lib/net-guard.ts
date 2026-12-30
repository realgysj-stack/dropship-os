/**
 * Whether a URL is safe for the server to fetch on an operator's behalf. Only public HTTPS hosts
 * are allowed: plain HTTP, loopback, link-local metadata endpoints and private address ranges are
 * refused so an integration test cannot be pointed at the platform's own network.
 *
 * This is a syntactic guard; a hostname that resolves to a private address is a separate problem,
 * which is why the fetch also carries a timeout and no credentials by default.
 */
export function isPublicHttpsUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return false;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return false;
  }

  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if ([a, b, Number(v4[3]), Number(v4[4])].some((part) => part > 255)) return false;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a >= 224) return false;
    return true;
  }

  // IPv6 literals arrive bracketed in URL.hostname in some runtimes and bare in others.
  const bare = host.replace(/^\[|\]$/g, "");
  if (bare.includes(":")) {
    if (bare === "::1" || bare === "::") return false;
    if (/^f[cd][0-9a-f]{0,2}:/i.test(bare)) return false; // unique local fc00::/7
    if (/^fe[89ab][0-9a-f]?:/i.test(bare)) return false; // link local fe80::/10
    return true;
  }

  // A bare hostname must look like a public DNS name.
  return host.includes(".") && !host.startsWith(".");
}
