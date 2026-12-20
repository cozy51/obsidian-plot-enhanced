/**
 * Plot Enhanced — Obsidian で数値データや数式を GUI でグラフ化するプラグイン。
 */
import { Editor, MarkdownView, Menu, Notice, Plugin, editorLivePreviewField, type MarkdownPostProcessorContext } from "obsidian";
import { PlotView } from "./ui/PlotView";
import { EditorModal, type EditorOptions } from "./ui/EditorModal";
import { TypePickerModal } from "./ui/TypePicker";
import { applyLanguage, DEFAULT_SETTINGS, PlotEnhancedSettingTab, type PlotEnhancedSettings } from "./settings";
import { registerUiStrings } from "./ui/strings";
import { CODE_BLOCK_LANG, parseSpec, serializeSpec } from "./core/spec";
import { blockAtLine, makeCodeBlock } from "./core/blocks";
import { templateFor } from "./core/samples";
import { parseMarkdownTables } from "./core/table";
import type { ChartType, PlotSpec, SeriesSpec } from "./core/types";
import { writeBlock, PLOT_LANGS, type BlockRef } from "./ui/sync";
import { t } from "./i18n";
import { livePreviewGuard } from "./ui/livePreviewGuard";

export default class PlotEnhancedPlugin extends Plugin {
  settings: PlotEnhancedSettings = { ...DEFAULT_SETTINGS };
  /** 表示中のグラフ（テーマ変更時の再描画用） */
  readonly views = new Set<PlotView>();
  /** 本プラグインが処理しているコードブロックの言語名 */
  private readonly langs = new Set<string>();
  /** 直前のマウス操作がブロック右上の「</>」ボタンだった時刻 */
  private editButtonPressedAt = 0;
  /** 直前のマウス・タッチ押下の時刻 */
  private pointerPressedAt = 0;

  async onload(): Promise<void> {
    await this.loadSettings();
    registerUiStrings();
    applyLanguage(this.settings);
    this.addSettingTab(new PlotEnhancedSettingTab(this.app, this));

    this.registerMarkdownCodeBlockProcessor(CODE_BLOCK_LANG, (src, el, ctx) => this.process(src, el, ctx, CODE_BLOCK_LANG));
    this.langs.add(CODE_BLOCK_LANG);
    // 既存プラグインの形式（他プラグインと競合しないよう既定は無効）
    if (this.settings.compatPlotly) this.tryRegister("plotly");
    if (this.settings.compatFunctionPlot) this.tryRegister("functionplot");

    // ライブプレビューでクリックしてもソース表示に切り替えない
    for (const type of ["mousedown", "touchstart"] as const) {
      this.registerDomEvent(
        document,
        type,
        (e) => {
          this.pointerPressedAt = Date.now();
          if ((e.target as HTMLElement | null)?.closest?.(".edit-block-button")) this.editButtonPressedAt = Date.now();
        },
        { capture: true },
      );
    }
    this.registerEditorExtension(
      livePreviewGuard({
        langs: () => (this.settings.guardLivePreview ? [...this.langs] : []),
        isLivePreview: (state) => state.field(editorLivePreviewField, false) ?? false,
        pointerAllowed: () => Date.now() - this.editButtonPressedAt < 1500,
        recentPointer: () => Date.now() - this.pointerPressedAt < 600,
      }),
    );

    this.addCommand({ id: "insert-graph", name: t("cmd.insert"), editorCallback: (editor, view) => this.insertGraph(editor, view) });
    this.addCommand({
      id: "edit-graph-at-cursor",
      name: t("cmd.edit"),
      editorCheckCallback: (checking, editor, view) => {
        const ref = this.blockRefAtCursor(editor, view);
        if (checking) return !!ref;
        if (ref) this.openEditor({ spec: null, rawSource: ref.source, ref, importedFrom: ref.lang !== CODE_BLOCK_LANG ? (ref.lang as "plotly") : undefined });
        return true;
      },
    });
    this.addCommand({
      id: "graph-from-table",
      name: t("cmd.fromTable"),
      editorCheckCallback: (checking, editor, view) => {
        const ok = parseMarkdownTables(editor.getSelection()).length > 0;
        if (checking) return ok;
        if (ok) this.graphFromSelection(editor, view);
        return true;
      },
    });
    this.addCommand({
      id: "convert-legacy-block",
      name: t("cmd.convert"),
      editorCheckCallback: (checking, editor, view) => {
        const ref = this.blockRefAtCursor(editor, view, ["plotly", "functionplot"]);
        if (checking) return !!ref;
        if (ref) void this.convertLegacy(ref);
        return true;
      },
    });
    this.addCommand({
      id: "toggle-toolbar",
      name: t("cmd.toggleToolbar"),
      callback: async () => {
        this.settings.toolbarMode = this.settings.toolbarMode === "never" ? "hover" : "never";
        await this.saveSettings();
        this.refreshAll();
        new Notice(this.settings.toolbarMode === "never" ? t("msg.toolbarHidden") : t("msg.toolbarShown"));
      },
    });
    this.addCommand({ id: "refresh-all", name: t("cmd.refresh"), callback: () => this.refreshAll() });

    // 右クリックメニュー
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor, view) => {
        if (!(view instanceof MarkdownView)) return;
        menu.addItem((i) => i.setTitle(t("cmd.insert")).setIcon("bar-chart-3").setSection("insert").onClick(() => this.insertGraph(editor, view)));
        const ref = this.blockRefAtCursor(editor, view);
        if (ref) {
          menu.addItem((i) => i.setTitle(t("cmd.edit")).setIcon("pencil").setSection("insert").onClick(() => this.openEditor({ spec: null, rawSource: ref.source, ref, importedFrom: ref.lang !== CODE_BLOCK_LANG ? (ref.lang as "plotly") : undefined })));
          if (ref.lang !== CODE_BLOCK_LANG) menu.addItem((i) => i.setTitle(t("cmd.convert")).setIcon("refresh-cw").setSection("insert").onClick(() => void this.convertLegacy(ref)));
        }
        if (parseMarkdownTables(editor.getSelection()).length > 0) {
          menu.addItem((i) => i.setTitle(t("cmd.fromTable")).setIcon("table").setSection("insert").onClick(() => this.graphFromSelection(editor, view)));
        }
      }),
    );
    // テーマ（ライト/ダーク/Minimal等）の切り替えに追従
    this.registerEvent(this.app.workspace.on("css-change", () => this.refreshAll()));
  }

  onunload(): void {
    this.views.clear();
  }

  private tryRegister(lang: string): void {
    try {
      this.registerMarkdownCodeBlockProcessor(lang, (src, el, ctx) => this.process(src, el, ctx, lang));
      this.langs.add(lang);
    } catch (e) {
      console.warn(`[Plot Enhanced] ${lang} ブロックは他のプラグインが処理しています`, e);
    }
  }

  private process(source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext, lang: string): void {
    const view = new PlotView(this, el, source, ctx, lang);
    ctx.addChild(view);
  }

  refreshAll(): void {
    for (const v of this.views) v.refresh();
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  openEditor(opts: EditorOptions): void {
    new EditorModal(this.app, this, opts).open();
  }

  // ------------------------------------------------------------ 挿入・変換
  private blockRefAtCursor(editor: Editor, view: MarkdownView | { file?: { path: string } | null } | null, langs?: string[]): BlockRef | null {
    const path = (view as MarkdownView | null)?.file?.path;
    if (!path) return null;
    const enabled = langs ?? [CODE_BLOCK_LANG, ...(this.settings.compatPlotly ? ["plotly"] : []), ...(this.settings.compatFunctionPlot ? ["functionplot"] : [])];
    const loc = blockAtLine(editor.getValue(), editor.getCursor().line, enabled);
    if (!loc) return null;
    return { sourcePath: path, lang: loc.lang, source: loc.content, lineStart: loc.start, lineEnd: loc.end };
  }

  /** カーソル位置に新しいグラフを挿入し、編集画面を開く */
  insertGraph(editor: Editor, view: MarkdownView | { file?: { path: string } | null } | null): void {
    const path = (view as MarkdownView | null)?.file?.path;
    if (!path) return;
    new TypePickerModal(this.app, null, (type) => {
      const spec = this.newSpec(type);
      const content = serializeSpec(spec);
      const cur = editor.getCursor();
      const lineText = editor.getLine(cur.line);
      const prefix = lineText.trim() === "" ? "" : "\n";
      const insertLine = lineText.trim() === "" ? cur.line : cur.line + 1;
      const text = prefix + makeCodeBlock(CODE_BLOCK_LANG, content);
      if (lineText.trim() === "") editor.replaceRange(text, { line: cur.line, ch: 0 }, { line: cur.line, ch: lineText.length });
      else editor.replaceRange(text, { line: cur.line, ch: lineText.length });
      const ref: BlockRef = { sourcePath: path, lang: CODE_BLOCK_LANG, source: content.replace(/\s+$/, ""), lineStart: insertLine };
      this.openEditor({ spec, rawSource: content, ref, tab: "data" });
    }, t("ui.newGraph")).open();
  }

  /** 既存グラフの直後に新しいグラフを挿入 */
  insertNewGraphAfter(ref: BlockRef): void {
    new TypePickerModal(this.app, null, async (type) => {
      const spec = this.newSpec(type);
      const content = serializeSpec(spec);
      const file = this.app.vault.getFileByPath(ref.sourcePath);
      if (!file) return;
      let insertedAt = -1;
      const block = "\n" + makeCodeBlock(CODE_BLOCK_LANG, content);
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (view && view.file?.path === ref.sourcePath && view.getMode() === "source") {
        const ed = view.editor;
        const end = ref.lineEnd ?? blockAtLine(ed.getValue(), ref.lineStart ?? 0)?.end ?? ed.lastLine();
        const line = Math.min(end, ed.lastLine());
        ed.replaceRange(block, { line, ch: ed.getLine(line).length });
        insertedAt = line + 2;
      } else {
        await this.app.vault.process(file, (data) => {
          const lines = data.split("\n");
          const end = Math.min(ref.lineEnd ?? lines.length - 1, lines.length - 1);
          lines.splice(end + 1, 0, ...block.replace(/\n$/, "").split("\n"));
          insertedAt = end + 2;
          return lines.join("\n");
        });
      }
      this.openEditor({ spec, rawSource: content, ref: { sourcePath: ref.sourcePath, lang: CODE_BLOCK_LANG, source: content.replace(/\s+$/, ""), lineStart: insertedAt }, tab: "data" });
    }, t("ui.newGraph")).open();
  }

  private newSpec(type: ChartType): PlotSpec {
    const spec = templateFor(type);
    if (this.settings.defaultPalette !== "default") spec.layout = { ...(spec.layout ?? {}), palette: this.settings.defaultPalette };
    return spec;
  }

  /** 選択したMarkdownテーブルからグラフを作成（表の直後に挿入） */
  private graphFromSelection(editor: Editor, view: MarkdownView | { file?: { path: string } | null } | null): void {
    const tbl = parseMarkdownTables(editor.getSelection())[0];
    const path = (view as MarkdownView | null)?.file?.path;
    if (!tbl || !path) return;
    new TypePickerModal(this.app, null, (type) => {
      const numeric = tbl.columns.filter((_, ci) => tbl.rows.some((r) => typeof r[ci] === "number"));
      const first = tbl.columns[0];
      const ys = numeric.filter((c) => c !== first);
      const labelValue = ["pie", "donut", "funnel", "treemap", "radar", "waterfall", "pareto"].includes(type);
      const valuesOnly = ["histogram", "box", "violin"].includes(type);
      const series: SeriesSpec[] = (ys.length ? ys : numeric).map((c) => ({
        name: c,
        columns: labelValue ? { labels: first, values: c } : valuesOnly ? { values: c } : { x: first, y: c },
      }));
      const spec: PlotSpec = { version: 1, type, data: { columns: tbl.columns, rows: tbl.rows }, series };
      const content = serializeSpec(spec);
      const to = editor.getCursor("to");
      const line = to.line;
      editor.replaceRange("\n\n" + makeCodeBlock(CODE_BLOCK_LANG, content), { line, ch: editor.getLine(line).length });
      this.openEditor({ spec, rawSource: content, ref: { sourcePath: path, lang: CODE_BLOCK_LANG, source: content.replace(/\s+$/, ""), lineStart: line + 2 }, tab: "series" });
    }, t("ui.newGraph")).open();
  }

  /** plotly / functionplot ブロックを plot-enhanced 形式に変換 */
  private async convertLegacy(ref: BlockRef): Promise<void> {
    try {
      const r = parseSpec(ref.source);
      const ok = await writeBlock(this.app, ref, serializeSpec(r.spec), CODE_BLOCK_LANG);
      if (ok) new Notice(t("msg.converted"));
      if (r.warnings.length) new Notice(r.warnings.join("\n"));
    } catch (e) {
      new Notice(`${t("msg.parseError")}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
