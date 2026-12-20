// 使い方: npm run test:render
// 全グラフ種類を実際のPlotly.jsバンドルでChromium上に描画し、エラーの有無とスクリーンショットを確認する。
import esbuild from "esbuild";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = await import("playwright"));
}
import fs from "fs";
import path from "path";

const out = path.resolve("tests/render/out");
fs.mkdirSync(out, { recursive: true });
await esbuild.build({ entryPoints: ["tests/render/harness.ts"], bundle: true, outfile: path.join(out, "harness.js"), format: "iife", define: { global: "window" }, loader: { ".css": "empty" }, logLevel: "warning" });
fs.writeFileSync(path.join(out, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;display:grid;grid-template-columns:repeat(3,480px);gap:8px;padding:8px;font-family:sans-serif}.cell{width:480px;height:320px}</style></head><body><script src="harness.js"></script></body></html>`);
const browser = await chromium.launch();
let failed = false;
for (const mode of ["light", "dark"]) {
  const page = await browser.newPage({ viewport: { width: 1480, height: 900 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  await page.goto("file://" + path.join(out, "index.html") + "#" + mode);
  await page.waitForFunction(() => window.__done === true, null, { timeout: 60000 });
  const errors = await page.evaluate(() => window.__errors);
  const counts = await page.evaluate(() => [...document.querySelectorAll(".cell")].map((d) => [d.dataset.type, d.querySelectorAll(".trace, .slice, path.surface, .contour, .hm, image").length]));
  const empty = counts.filter(([, n]) => n === 0).map(([t]) => t);
  await page.screenshot({ path: path.join(out, `all-${mode}.png`), fullPage: true });
  console.log(`[${mode}] errors:`, errors.concat(pageErrors));
  console.log(`[${mode}] empty plots:`, empty);
  if (errors.length || pageErrors.length || empty.length) failed = true;
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
