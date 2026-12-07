// Builds dist/ for the hosted demo (bruder.jpsilvadigital.com): the multi-page site at the root,
// the owner admin at /admin/. Run by Vercel as the build command; no dependencies.
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url)), out = join(here, "dist");
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const fix = (h) => h.replace(/data-base="[^"]*"/, 'data-base="/"').replace(/(?:\.\.\/)+(shared|img|fonts|site|admin)\//g, "/$1/");
(function walk(d, rel) {
  for (const f of readdirSync(d)) {
    const p = join(d, f), r = join(rel, f);
    if (statSync(p).isDirectory()) walk(p, r);
    else if (f === "index.html") { mkdirSync(join(out, rel), { recursive: true }); writeFileSync(join(out, r), fix(readFileSync(p, "utf8"))); }
  }
})(join(here, "site"), "");
mkdirSync(join(out, "site"));
for (const f of ["site.css", "site.js", "i18n.js"]) cpSync(join(here, "site", f), join(out, "site", f));
for (const f of ["shared", "img", "fonts", "admin"]) cpSync(join(here, f), join(out, f), { recursive: true });
writeFileSync(join(out, "robots.txt"), "User-agent: *\nDisallow: /\n");
console.log("hosted demo built in", out);
