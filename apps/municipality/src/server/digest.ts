export async function verifyDigest(bytes: ArrayBuffer, digest: string) {
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  if (hash !== digest) throw Error("Integrity error");
}
