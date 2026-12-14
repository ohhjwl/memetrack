// Packs extension/ into extension/memetrack-safety-extension.zip for the Chrome Web Store.
import { execFileSync } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";

const dir = resolve(process.argv[2] ?? "extension");
const out = resolve(dir, "memetrack-safety-extension.zip");
if (existsSync(out)) unlinkSync(out);
execFileSync("zip", ["-r", "-X", out, "manifest.json", "popup.html", "src", "icons", "README.md"], { cwd: dir, stdio: "inherit" });
console.log(`Wrote ${out}`);
