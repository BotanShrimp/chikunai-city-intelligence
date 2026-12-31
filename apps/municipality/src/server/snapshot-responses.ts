export const missing = () =>
  Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
export const invalid = () => Response.json({ error: "invalid_parameter" }, { status: 400 });
export const unavailable = (health = false) =>
  health
    ? Response.json(
        { status: "degraded" },
        { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "60" } },
      )
    : new Response("統計を取得できません。時間をおいて再試行してください。", {
        status: 503,
        headers: {
          "Retry-After": "60",
          "Cache-Control": "no-store",
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
export const json = (value: unknown, headers: Record<string, string> = {}) =>
  Response.json(value, { headers: { "Cache-Control": "no-store", ...headers } });
