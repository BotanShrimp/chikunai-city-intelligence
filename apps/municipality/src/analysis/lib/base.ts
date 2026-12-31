// Astro supplies the validated path prefix on #city-shell (or legacy #root).
export function basePath() {
  if (typeof document === "undefined") return "";
  return (
    document.getElementById("city-shell")?.dataset.prefix ??
    document.getElementById("root")?.dataset.prefix ??
    ""
  );
}
export function sitePath(path: string) {
  return basePath() + path;
}
export function localPath() {
  return window.location.pathname.slice(basePath().length);
}
