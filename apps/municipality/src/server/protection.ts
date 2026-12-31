export interface Edge {
  cache: Pick<Cache, "match" | "put">;
  waitUntil(task: Promise<unknown>): void;
}
type Limit = { limit(options: { key: string }): Promise<{ success: boolean }> };
export function report(event: string, geography: string, path: string, error: unknown) {
  // Storage errors can contain URLs, credentials and SQL. Only expose known diagnostics.
  const reason =
    error instanceof Error &&
    /^(Integrity error|File index mismatch|Wrong dataset|No published snapshot|Missing object|Invalid snapshot|Wrong snapshot|Invalid dataset|Incomplete manifest|Missing region)$/.test(
      error.message,
    )
      ? error.message
      : error instanceof TypeError
        ? "TypeError"
        : error instanceof SyntaxError
          ? "SyntaxError"
          : "Storage or runtime failure";
  console.error(
    JSON.stringify({
      level: "error",
      event,
      geography,
      path,
      error: reason,
      timestamp: new Date().toISOString(),
    }),
  );
}
export async function protectedRead<T>(
  request: Request,
  geography: string,
  limit: Limit | undefined,
  read: () => Promise<T>,
  edge?: Edge,
  key?: URL,
): Promise<T | Response> {
  const path = new URL(request.url).pathname;
  const cacheable = edge && key && request.method === "GET" && key.protocol === "https:";
  if (cacheable) {
    const headers = new Headers();
    const tag = request.headers.get("If-None-Match");
    if (tag && path.includes("/data/v1/")) headers.set("If-None-Match", tag);
    const hit = await edge.cache.match(new Request(key.href, { headers })).catch((error) => {
      report("cache_read_failed", geography, path, error);
    });
    if (hit) {
      if (tag && tag === hit.headers.get("ETag"))
        return new Response(null, { status: 304, headers: hit.headers });
      return hit;
    }
  }
  if (
    limit &&
    !(
      await limit.limit({
        key: geography + ":" + (request.headers.get("CF-Connecting-IP") || "unknown"),
      })
    ).success
  )
    return Response.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  const response = await read();
  if (
    cacheable &&
    response instanceof Response &&
    response.status === 200 &&
    response.headers.get("Cache-Control")?.startsWith("public,") &&
    !response.headers.get("Content-Type")?.startsWith("text/html")
  ) {
    edge.waitUntil(
      edge.cache
        .put(key.href, response.clone())
        .catch((error) => report("cache_write_failed", geography, path, error)),
    );
  }
  return response;
}
