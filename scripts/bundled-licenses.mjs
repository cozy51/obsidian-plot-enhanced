// main.js に同梱されるnpmパッケージとライセンスを一覧表示する（THIRD_PARTY_NOTICES.md の作成補助）。
import esbuild from "esbuild";
import fs from "fs";
import path from "path";
import builtins from "builtin-modules";

const result = await esbuild.build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  write: false,
  metafile: true,
  format: "cjs",
  platform: "browser",
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", ...builtins],
  loader: { ".css": "empty" },
  define: { global: "window" },
  logLevel: "silent",
});
const pkgs = new Map();
for (const file of Object.keys(result.metafile.inputs)) {
  if (file.endsWith(".css")) continue; // CSS は空ローダーで同梱されない
  const m = file.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/g);
  if (!m) continue;
  const dir = file.slice(0, file.lastIndexOf(m[m.length - 1]) + m[m.length - 1].length);
  const pj = path.join(dir, "package.json");
  if (!fs.existsSync(pj)) continue;
  const p = JSON.parse(fs.readFileSync(pj, "utf8"));
  const lic = typeof p.license === "string" ? p.license : p.license?.type ?? (p.licenses ?? []).map((l) => l.type).join("/");
  pkgs.set(p.name, { version: p.version, license: lic || "UNKNOWN" });
}
const rows = [...pkgs.entries()].sort(([a], [b]) => a.localeCompare(b));
for (const [name, { version, license }] of rows) console.log(`| ${name} | ${version} | ${license} |`);
