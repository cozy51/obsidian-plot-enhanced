/**
 * UIスモークテストのハーネス。obsidian をモックに差し替えて PlotView と編集画面を実際に動かす。
 * tests/ui/ui-check.mjs から esbuild でバンドルされ、Chromium 上で実行される。
 */
import { App, log } from "./obsidian-mock";
import { PlotView } from "../../src/ui/PlotView";
import { EditorModal } from "../../src/ui/EditorModal";
import { DEFAULT_SETTINGS } from "../../src/settings";
import { registerUiStrings } from "../../src/ui/strings";
import { findCodeBlocks } from "../../src/core/blocks";
import { setLocale } from "../../src/i18n";

setLocale("ja");
registerUiStrings();

const NOTE = [
  "# テストノート",
  "",
  "```plot-enhanced",
  "version: 1",
  "type: scatter",
  "title: 一つ目",
  "series:",
  "  - name: 実測",
  "    x: [1, 2, 3, 4]",
  "    y: [2, 4, 5, 8]",
  "```",
  "",
  "本文",
  "",
  "```plot-enhanced",
  "version: 1",
  "type: function",
  "title: 二つ目",
  "variables:",
  "  a: { value: 1, min: 0, max: 3, step: 0.1, slider: true }",
  "series:",
  "  - name: 正弦",
  "    expression: y = a * sin(x)",
  "```",
  "",
  "```plot-enhanced",
  "version: 1",
  "type: line",
  "title: CSV参照",
  "data:",
  "  source: \"[[data.csv]]\"",
  "series:",
  "  - name: B",
  "    columns: { x: A, y: B }",
  "```",
  "",
].join("\n");

const app = new App();
app.vault.files.set("note.md", NOTE);
app.vault.files.set("data.csv", "A,B\n1,10\n2,20\n3,15\n");

const plugin = {
  app,
  settings: { ...DEFAULT_SETTINGS, toolbarMode: "always" },
  views: new Set<PlotView>(),
  openEditor(opts: ConstructorParameters<typeof EditorModal>[2]) {
    new EditorModal(app as never, plugin as never, opts).open();
  },
  insertNewGraphAfter() {
    log.push("insertNewGraphAfter");
  },
  async saveSettings() {},
};

const views: PlotView[] = [];
function mountAll(): void {
  document.querySelectorAll(".pe-test-embed").forEach((e) => e.remove());
  for (const v of views.splice(0)) v.unload();
  const text = app.vault.files.get("note.md")!;
  for (const b of findCodeBlocks(text, ["plot-enhanced"])) {
    // ライブプレビューの構造を再現: 枠（.cm-embed-block）の中にブロックと「</>」ボタンがある
    const embed = document.body.createDiv({ cls: "cm-preview-code-block cm-embed-block markdown-rendered pe-test-embed" });
    embed.style.cssText = "position:relative;padding:4px 80px 4px 4px;";
    const el = embed.createDiv({ cls: "note-block" });
    const edit = embed.createDiv({ cls: "edit-block-button" });
    edit.style.cssText = "position:absolute;right:4px;top:4px;width:24px;height:24px;";
    const ctx = {
      sourcePath: "note.md",
      getSectionInfo: () => ({ lineStart: b.start, lineEnd: b.end, text }),
      addChild: () => {},
    };
    const v = new PlotView(plugin as never, el, b.content + "\n", ctx as never, "plot-enhanced");
    v.load();
    views.push(v);
  }
}

const errors: string[] = [];
window.addEventListener("error", (e) => errors.push(String(e.message)));
window.addEventListener("unhandledrejection", (e) => errors.push(String(e.reason?.stack ?? e.reason)));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const w = window as unknown as Record<string, unknown>;
w.__app = app;
w.__log = log;
w.__errors = errors;
w.__views = views;
w.__mountAll = mountAll;
w.__sleep = sleep;
mountAll();
w.__ready = true;
