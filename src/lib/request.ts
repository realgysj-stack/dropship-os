/**
 * A stable key for the client behind a request. The proxy's first forwarding entry is used when
 * present; without one every caller shares a bucket, which is stricter rather than looser.
 */
export function callerFromHeaders(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get("x-forwarded-for");
  const first = forwarded ? forwarded.split(",")[0]?.trim() : "";
  return first || headers.get("x-real-ip")?.trim() || "unknown";
}
