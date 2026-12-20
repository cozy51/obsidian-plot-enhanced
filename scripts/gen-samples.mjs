// src/core/samples.ts から、グラフ種類ごとのサンプルMarkdownを samples/ に生成する。
// 実行: node scripts/gen-samples.mjs
import esbuild from "esbuild";
import fs from "fs";
import path from "path";
import os from "os";

const entry = `
import { SAMPLES } from "./src/core/samples";
import { CHART_TYPES } from "./src/core/chartTypes";
import { serializeSpec } from "./src/core/spec";
import { t } from "./src/i18n";
export const out = CHART_TYPES.map((c) => ({ id: c.id, category: c.category, name: t("chart." + c.id), catName: t("cat." + c.category), yaml: serializeSpec(SAMPLES[c.id]) }));
`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pe-samples-"));
const outfile = path.join(tmp, "gen.cjs");
await esbuild.build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: "ts" }, bundle: true, platform: "node", format: "cjs", outfile, logLevel: "silent" });
const { createRequire } = await import("module");
const { out } = createRequire(import.meta.url)(outfile);

const dir = path.join(process.cwd(), "samples");
fs.mkdirSync(dir, { recursive: true });
const index = ["# Plot Enhanced サンプル集", "", "Obsidian の Vault にこのフォルダーをコピーすると、すべてのグラフ種類を確認できます。", ""];
let lastCat = "";
out.forEach((s, i) => {
  const file = `${String(i + 1).padStart(2, "0")}-${s.id}.md`;
  const body = `# ${s.name}（${s.id}）\n\nカテゴリ: ${s.catName}\n\n\`\`\`plot-enhanced\n${s.yaml.trimEnd()}\n\`\`\`\n`;
  fs.writeFileSync(path.join(dir, file), body);
  if (s.catName !== lastCat) {
    index.push("", `## ${s.catName}`, "");
    lastCat = s.catName;
  }
  index.push(`- [[${file.replace(/\.md$/, "")}|${s.name}]]（\`${s.id}\`）`);
});
index.push("", "## その他", "", "- [[31-file-reference|外部CSVファイル参照]]", "- [[32-legacy-compat|既存Plotプラグイン形式の互換表示]]", "- [[33-theory-vs-measured|理論値と実測値の重ね描き]]", "");
fs.writeFileSync(path.join(dir, "00-index.md"), index.join("\n").replace(/\n{3,}/g, "\n\n"));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`generated ${out.length} samples in samples/`);
