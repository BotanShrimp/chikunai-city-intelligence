import { canonicalBase, sites } from "@chikunai/domain";
if (!sites.length) throw Error("Empty registry");
console.log(
  "Registered sites",
  sites.map((s) => canonicalBase(s)),
);
