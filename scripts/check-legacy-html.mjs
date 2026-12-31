import assert from "node:assert/strict";

// The Worker only serves canonical routes. Validate the external rule without following it.
export async function checkRedirect(res, canonical, path) {
  assert(
    [301, 302, 307, 308].includes(res.status),
    "Unexpected redirect status " + res.status + " " + path,
  );
  assert.equal(res.headers.get("location"), canonical + path);
  await res.body?.cancel();
}

// Retired machine-readable URLs may be redirected at the edge or return not found.
// Never accept legacy content, unrelated redirects, or server failures.
export async function checkRetiredRoute(res, canonical, path) {
  if ([404, 410].includes(res.status)) {
    await res.body?.cancel();
    return;
  }
  await checkRedirect(res, canonical, path);
}

export async function checkLegacyHtml(res, canonical, path) {
  if (res.status !== 200) return checkRedirect(res, canonical, path);
  const html = await res.text();
  assert(html.includes('rel="canonical" href="' + canonical + path.split("?")[0] + '"'), path);
}
