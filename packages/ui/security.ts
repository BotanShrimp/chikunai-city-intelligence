// Preserve immutable asset/redirect headers while applying policy to errors too.
export function secureResponse(
  request: Request,
  response: Response,
  site: "city" | "portal" = "city",
): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  const https = request.url.startsWith("https:");
  const html = headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() === "text/html";
  if (https) headers.set("Strict-Transport-Security", "max-age=2592000");
  if ((https || site === "portal") && !headers.has("Content-Security-Policy")) {
    const portal = site === "portal";
    const directives = [
      portal ? "default-src 'none'" : "default-src 'self'",
      portal ? "style-src 'unsafe-inline'" : "style-src 'self' 'unsafe-inline'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "form-action 'none'",
    ];
    directives.push(portal ? "img-src 'self'" : "img-src 'self' data: blob:");
    if (https && html && response.status === 200) {
      // Cloudflare reads this nonce from the header before injecting JavaScript Detections.
      const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
      directives.push(
        `script-src 'self' 'nonce-${nonce}' https://static.cloudflareinsights.com`,
        "connect-src 'self' https://cloudflareinsights.com",
      );
      // Never reuse a document with a previous response's nonce.
      headers.set("Cache-Control", "private, no-store");
      headers.delete("ETag");
      headers.delete("Last-Modified");
    } else if (!portal) {
      directives.push("script-src 'self'", "connect-src 'self'");
    }
    headers.set("Content-Security-Policy", directives.join("; "));
  }
  if (response.status >= 400) headers.set("Cache-Control", "no-store");
  if (response.status === 405) headers.set("Allow", "GET, HEAD");
  return new Response(request.method === "HEAD" ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
