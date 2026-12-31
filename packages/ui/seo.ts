export interface PageMeta {
  origin: string;
  path: string;
  title: string;
  description: string;
  image: string;
  collection: boolean;
  crumbs: { name: string; path: string }[];
}
// All values come from registered routes and editorial copy, never raw URL parameters.
export function renderHead(page: PageMeta, site: string, extra: object[] = [], markdown = false) {
  const { origin, path, title, description, crumbs } = page;
  const url = origin + path;

  const image =
    (page.image === "portal" ? "https://www.chikunai.jp" : new URL(origin).origin) +
    "/og/" +
    page.image +
    ".png";
  const website = { "@id": origin + "/#website" };
  const graph: object[] = [
    { "@type": "WebSite", ...website, name: site, url: origin + "/", inLanguage: "ja" },
    {
      "@type": page.collection ? "CollectionPage" : "WebPage",
      url,
      name: title,
      description,
      inLanguage: "ja",
      isPartOf: website,
      ...(crumbs.length > 1 && { breadcrumb: { "@id": url + "#breadcrumb" } }),
    },
  ];
  if (crumbs.length > 1)
    graph.push({
      "@type": "BreadcrumbList",
      "@id": url + "#breadcrumb",
      itemListElement: crumbs.map(({ name, path }, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name,
        item: origin + path,
      })),
    });
  graph.push(...extra);
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replaceAll(
    "<",
    "\\u003c",
  );
  const tags = {
    description,
    "og:site_name": site,
    "og:type": "website",
    "og:locale": "ja_JP",
    "og:title": title,
    "og:description": description,
    "og:url": url,
    "og:image": image,
    "og:image:width": "1200",
    "og:image:height": "630",
    "og:image:type": "image/png",
    "twitter:card": "summary_large_image",
    "twitter:title": title,
    "twitter:description": description,
    "twitter:image": image,
  };
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  return [
    "<title data-seo>" + escape(title) + "</title>",
    '<link data-seo rel="canonical" href="' + url + '">',
    ...(markdown
      ? [`<link data-seo rel="alternate" type="text/markdown" href="${url}index.md">`]
      : []),
    ...Object.entries(tags).map(
      ([key, value]) =>
        "<meta data-seo " +
        (key.startsWith("og:") ? "property" : "name") +
        '="' +
        key +
        '" content="' +
        escape(value) +
        '">',
    ),
    '<script data-seo type="application/ld+json">' + json + "</script>",
  ].join("\n");
}

export function discovery(path: string, origin: string, paths: string[]) {
  if (path === "/robots.txt")
    return new Response("User-agent: *\nAllow: /\nSitemap: " + origin + "/sitemap.xml\n");
  if (path !== "/sitemap.xml") return;
  return new Response(
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      paths.map((p) => "<url><loc>" + origin + p + "</loc></url>").join("\n") +
      "\n</urlset>",
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
}
