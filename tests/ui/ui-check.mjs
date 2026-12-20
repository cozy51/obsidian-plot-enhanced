// 使い方: npm run test:ui
// obsidian をモックに置き換えた環境で PlotView・編集画面を Chromium 上で操作し、例外や書き戻しの不具合がないか確認する。
import esbuild from "esbuild";
import fs from "fs";
import path from "path";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = await import("playwright"));
}

const out = path.resolve("tests/ui/out");
fs.mkdirSync(out, { recursive: true });
await esbuild.build({
  entryPoints: ["tests/ui/harness.ts"],
  bundle: true,
  outfile: path.join(out, "harness.js"),
  format: "iife",
  define: { global: "window" },
  loader: { ".css": "empty" },
  alias: { obsidian: path.resolve("tests/ui/obsidian-mock.ts") },
  logLevel: "warning",
});
const css = fs.readFileSync("styles.css", "utf8");
fs.writeFileSync(
  path.join(out, "index.html"),
  `<!doctype html><html><head><meta charset="utf-8"><style>
:root{--background-primary:#fff;--background-secondary:#f5f5f5;--background-modifier-border:#ddd;--background-modifier-hover:rgba(0,0,0,.06);--text-normal:#222;--text-muted:#666;--text-faint:#999;--text-accent:#7b6cd9;--interactive-accent:#7b6cd9;--text-error:#e03131;--font-text:sans-serif;--font-monospace:monospace;--font-ui-small:13px;--font-ui-smaller:12px}
body{font-family:sans-serif;margin:8px;width:900px;color:var(--text-normal);background:var(--background-primary)}
.modal-container{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.3)}
.modal{background:var(--background-primary);padding:12px;border-radius:8px;display:flex;flex-direction:column}
.modal-header{display:flex;font-weight:bold;margin-bottom:8px}
${css}</style></head><body><script src="harness.js"></script></body></html>`,
);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e.stack ?? e)));
page.on("console", (m) => {
  if (m.type() === "error") pageErrors.push("console: " + m.text());
});
await page.goto("file://" + path.join(out, "index.html"));
await page.waitForFunction(() => window.__ready === true);
const failures = [];
const check = (cond, msg) => {
  if (!cond) failures.push(msg);
  console.log(`${cond ? "✓" : "✗"} ${msg}`);
};

// 1. 3つのグラフがそれぞれ描画される
await page.waitForFunction(() => document.querySelectorAll(".note-block .main-svg").length >= 3, null, { timeout: 30000 });
const traces = await page.evaluate(() => [...document.querySelectorAll(".note-block")].map((b) => b.querySelectorAll(".trace").length));
check(traces.every((n) => n > 0), `3つのグラフが描画される (traces=${traces})`);
check(await page.evaluate(() => document.querySelectorAll(".note-block")[0].querySelectorAll(".pe-tb-btn").length >= 10), "ツールバーのボタンが表示される");
check(await page.evaluate(() => document.querySelectorAll(".note-block")[1].querySelectorAll(".pe-sliders input[type=range]").length === 1), "変数スライダーが表示される");
await page.screenshot({ path: path.join(out, "note.png"), fullPage: true });

// 右クリックメニュー
const menuItems = await page.evaluate(() => {
  document.querySelectorAll(".note-block")[0].querySelector(".pe-plot-wrap").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  return window.__lastMenu?.items.map((i) => i.title) ?? [];
});
check(menuItems.length >= 6 && menuItems.includes("グラフの編集") === true, `右クリックメニューが表示される (${menuItems.length}項目)`);

// ライブプレビュー対策: グラフ上のマウス操作がエディタ（親要素）に伝わらず、グラフ自体の操作は効く
await page.evaluate(() => {
  window.__leaked = [];
  for (const t of ["mousedown", "click", "pointerdown"]) document.body.addEventListener(t, (e) => {
    if (e.target.closest?.(".cm-embed-block")) window.__leaked.push(`${t}@${e.target.className}`);
  });
});
const box = await page.locator(".note-block").first().locator(".nsewdrag").first().boundingBox();
const xBefore = await page.evaluate(() => document.querySelectorAll(".note-block")[0].querySelector(".pe-plot")._fullLayout.xaxis.range.slice());
await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6, { steps: 5 });
await page.mouse.up();
await page.waitForTimeout(300);
const xAfter = await page.evaluate(() => document.querySelectorAll(".note-block")[0].querySelector(".pe-plot")._fullLayout.xaxis.range.slice());
const leaked = await page.evaluate(() => window.__leaked);
check(leaked.length === 0, `グラフ上のクリック・ドラッグがエディタへ伝わらない (${leaked.join(",") || "なし"})`);
check(xAfter[0] > xBefore[0] && xAfter[1] < xBefore[1], `ドラッグで範囲を拡大できる (${xBefore.map((v) => v.toFixed(2))} → ${xAfter.map((v) => v.toFixed(2))})`);
// グラフの右側（Obsidian の枠の余白）をクリックしてもエディタへ伝わらない
const embedBox = await page.locator(".cm-embed-block").first().boundingBox();
await page.evaluate(() => (window.__leaked = []));
await page.mouse.click(embedBox.x + embedBox.width - 40, embedBox.y + embedBox.height / 2);
const leakedRight = await page.evaluate(() => window.__leaked);
check(leakedRight.length === 0, `グラフの右側（枠の余白）のクリックがエディタへ伝わらない (${leakedRight.join(",") || "なし"})`);
// 「</>」ボタンのクリックはエディタへ伝わる（ソース編集の入口として残す）
await page.locator(".edit-block-button").first().click();
const leakedEdit = await page.evaluate(() => window.__leaked);
check(leakedEdit.some((x) => x.startsWith("click@edit-block-button")), `「</>」ボタンのクリックは通常どおり伝わる (${leakedEdit.join(",")})`);
await page.evaluate(() => (window.__leaked = []));

const handle = await page.locator(".note-block").first().locator(".pe-resize-handle").boundingBox();
const hBefore = await page.evaluate(() => document.querySelectorAll(".note-block")[0].querySelector(".pe-plot-wrap").getBoundingClientRect().height);
await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
await page.mouse.down();
await page.mouse.move(handle.x + handle.width / 2, handle.y + 60, { steps: 4 });
await page.mouse.up();
await page.waitForTimeout(400);
const resized = await page.evaluate(() => ({
  h: document.querySelectorAll(".note-block")[0].querySelector(".pe-plot-wrap").getBoundingClientRect().height,
  resizing: document.querySelectorAll(".note-block")[0].classList.contains("is-resizing"),
}));
check(resized.h > hBefore + 30 && !resized.resizing, `高さの変更が完了する (${hBefore} → ${resized.h})`);
await page.evaluate(() => window.__mountAll());
await page.waitForFunction(() => document.querySelectorAll(".note-block .main-svg").length >= 3, null, { timeout: 30000 });

// 2. スライダー操作で再描画（例外なし）
await page.evaluate(() => {
  const r = document.querySelectorAll(".note-block")[1].querySelector(".pe-sliders input[type=range]");
  r.value = "2.5";
  r.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.waitForTimeout(300);

// 3. 編集画面: すべてのタブを開く
await page.evaluate(() => document.querySelectorAll(".note-block")[0].querySelector(".pe-plot-wrap").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
await page.waitForSelector(".pe-editor-modal");
const navCount = await page.locator(".pe-nav-btn").count();
check(navCount === 9, `編集画面のタブが9つある (${navCount})`);
for (let i = 0; i < navCount; i++) {
  await page.locator(".pe-nav-btn").nth(i).click();
  await page.waitForTimeout(150);
  const name = (await page.locator(".pe-nav-btn").nth(i).innerText()).trim();
  const filled = await page.evaluate(() => document.querySelector(".pe-editor-panel").children.length > 0);
  check(filled, `タブ「${name}」が表示される`);
  await page.screenshot({ path: path.join(out, `editor-${i}-${name}.png`) });
}
await page.waitForFunction(() => document.querySelector(".pe-editor-plot .trace") !== null, null, { timeout: 10000 }).catch(() => {});
check(await page.evaluate(() => document.querySelector(".pe-editor-plot .trace") !== null), "編集画面のプレビューが描画される");

// 4. データタブ: 表のセルを編集
await page.locator(".pe-nav-btn").nth(1).click();
await page.waitForTimeout(150);
const gridCells = await page.locator(".pe-editor-panel .pe-grid-table td").count();
check(gridCells > 0, `データ表のセルがある (${gridCells})`);
if (gridCells > 0) {
  // 最初の系列表の y 列 1行目（2列目）をダブルクリックして編集
  const cell = page.locator(".pe-editor-panel .pe-grid-table tbody tr").first().locator("td").nth(1);
  await cell.dblclick();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("9.5");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
}

// 5. Undo/Redo ボタン
const undoEnabled = await page.evaluate(() => {
  const b = [...document.querySelectorAll(".pe-editor-actions button")].find((x) => x.getAttribute("aria-label")?.includes("元に戻す"));
  return b ? !b.disabled : null;
});
check(undoEnabled === true, `編集後に「元に戻す」が有効 (${undoEnabled})`);

// 6. 種類タブで縦棒に変更
await page.locator(".pe-nav-btn").nth(0).click();
await page.waitForTimeout(100);
await page.locator(".pe-type-card[data-type=column]").click().catch(() => failures.push("縦棒カードが見つからない"));
await page.waitForTimeout(300);

// 7. 系列タブ: 系列を開いて名前を変更
await page.locator(".pe-nav-btn").nth(2).click();
await page.waitForTimeout(100);
await page.locator(".pe-series-head").first().click();
await page.waitForTimeout(100);
const nameInput = page.locator(".pe-series-body input[type=text]").first();
await nameInput.fill("実測（編集後）");
await nameInput.dispatchEvent("change");
await page.waitForTimeout(200);

// 8. 解析タブ: 平均を表示
await page.locator(".pe-nav-btn").nth(6).click();
await page.waitForTimeout(100);
const statBox = page.locator(".pe-editor-panel input[type=checkbox]").first();
if ((await statBox.count()) > 0) await statBox.check();
await page.waitForTimeout(200);

// 9. 保存して閉じる
const saveBtn = await page.evaluate(() => {
  const b = [...document.querySelectorAll(".pe-editor-actions button")].find((x) => /保存して閉じる/.test(x.getAttribute("aria-label") ?? x.textContent));
  b?.click();
  return !!b;
});
check(saveBtn, "「保存して閉じる」ボタンがある");
await page.waitForTimeout(500);
const note = await page.evaluate(() => window.__app.vault.files.get("note.md"));
fs.writeFileSync(path.join(out, "note-after.md"), note);
check(/title: 一つ目[\s\S]*type: column|type: column[\s\S]*title: 一つ目/.test(note.split("本文")[0]), "1つ目のブロックが縦棒に変更されて保存される");
check(note.split("本文")[0].includes("実測（編集後）"), "系列名の変更が保存される");
check(note.split("本文")[0].includes("y: [9.5, 4, 5, 8]"), "セルの編集（Y列）が保存される");
check(!note.includes("__pe"), "編集画面の内部IDが保存されない");
check(note.includes("expression: y = a * sin(x)") && note.includes("title: 二つ目"), "2つ目のブロックは変更されない");
check(note.includes('source: "[[data.csv]]"'), "3つ目のブロックは変更されない");
check(await page.evaluate(() => document.querySelector(".pe-editor-modal") === null), "編集画面が閉じる");

// 10. 再マウント（ソース変更後の再描画）
await page.evaluate(() => window.__mountAll());
await page.waitForFunction(() => document.querySelectorAll(".note-block .main-svg").length >= 3, null, { timeout: 30000 });
check(await page.evaluate(() => document.querySelectorAll(".note-block")[0].querySelectorAll(".bars .point").length > 0), "保存後のソースから縦棒として再描画される");

// 11. ソースタブで不正なYAMLを入力してもエラー表示のみ
await page.evaluate(() => document.querySelectorAll(".note-block")[1].querySelector(".pe-plot-wrap").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
await page.waitForSelector(".pe-editor-modal");
await page.locator(".pe-nav-btn").nth(7).click();
await page.locator(".pe-source").fill("type: [unclosed");
await page.locator(".pe-source").dispatchEvent("input");
await page.waitForTimeout(400);
const srcErr = await page.evaluate(() => document.querySelector(".pe-source-error")?.textContent ?? "");
check(/YAML/.test(srcErr), `不正なYAMLでエラーが表示される (${srcErr.slice(0, 40)})`);
// キャンセル（破棄）
await page.evaluate(() => {
  const b = [...document.querySelectorAll(".pe-editor-actions button")].find((x) => /キャンセル|破棄/.test(x.getAttribute("aria-label") ?? x.textContent));
  b?.click();
});
await page.waitForTimeout(300);
const note2 = await page.evaluate(() => window.__app.vault.files.get("note.md"));
check(note2 === note, "キャンセル時はノートが変更されない");

// 12. 数式タブ: 数式を追加
await page.evaluate(() => document.querySelectorAll(".note-block")[1].querySelector(".pe-plot-wrap").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
await page.waitForSelector(".pe-editor-modal");
await page.locator(".pe-nav-btn").nth(3).click();
await page.waitForTimeout(150);
const formulaCount = await page.locator(".pe-formula-item").count();
const mathInput = page.locator(".pe-math-text").first();
await mathInput.fill("y = a * cos(x)");
await mathInput.dispatchEvent("input");
await page.waitForTimeout(400);
check(formulaCount >= 1, `数式項目が表示される (${formulaCount})`);
await page.screenshot({ path: path.join(out, "formula.png") });
await page.evaluate(() => {
  const b = [...document.querySelectorAll(".pe-editor-actions button")].find((x) => /保存して閉じる/.test(x.getAttribute("aria-label") ?? x.textContent));
  b?.click();
});
await page.waitForTimeout(400);
const note3 = await page.evaluate(() => window.__app.vault.files.get("note.md"));
check(note3.includes("y = a * cos(x)"), "数式の変更が保存される");

// 13. アンロードでリソースが解放される
const purged = await page.evaluate(() => {
  for (const v of window.__views) v.unload();
  return [...document.querySelectorAll(".note-block .main-svg")].length;
});
check(purged === 0, `アンロード後に Plotly のDOMが解放される (${purged})`);

const errs = (await page.evaluate(() => window.__errors)).concat(pageErrors);
check(errs.length === 0, `実行時エラーなし ${errs.length ? JSON.stringify(errs.slice(0, 5)) : ""}`);
await browser.close();
if (failures.length) {
  console.log("\nFAILED:", failures);
  process.exit(1);
}
console.log("\nUI smoke test passed");
