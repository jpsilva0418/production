// Static site: no build step needed. This copies the folder so the JP Silva demos host
// (jp-silva-demos/build.mjs) can treat it like any other client: --out <dir> [--base /slug] [--site-url ...]
// All links are relative, so --base and --site-url are accepted and ignored.
import { cpSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const args = process.argv.slice(2), i = args.indexOf("--out");
const out = resolve(i > -1 ? args[i + 1] : "dist"), here = dirname(fileURLToPath(import.meta.url));
mkdirSync(out, { recursive: true });
for (const f of ["index.html", "a", "b", "c", "dashboard", "shared", "img", "fonts"]) cpSync(resolve(here, f), resolve(out, f), { recursive: true });
console.log("bruder-demo copied to", out);
