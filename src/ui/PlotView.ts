/**
 * ノート内にインライン表示するグラフ（コードブロック1つにつき1インスタンス）。
 * MarkdownRenderChild としてノートのライフサイクルに従い、ノートを閉じる・切り替える際に
 * Plotly のリソース・イベント・オブザーバーを確実に解放する。
 */
import { MarkdownRenderChild, Menu, Notice, setIcon, TFile, type MarkdownPostProcessorContext } from "obsidian";
import type PlotEnhancedPlugin from "../main";
import { buildFigure, type Figure } from "../core/figure";
import { parseSpec, serializeSpec, cloneSpec } from "../core/spec";
import { changeChartType } from "../core/convert";
import { resolveVariables } from "../core/math";
import type { ParsedTable } from "../core/table";
import type { ParseResult, PlotSpec, VariableDef } from "../core/types";
import { getPlotly, type PlotlyLib } from "../render/plotly";
import { t } from "../i18n";
import { readTheme } from "./theme";
import { loadTable } from "./dataSource";
import { writeBlock, type BlockRef } from "./sync";
import { TypePickerModal } from "./TypePicker";
import { copyImage, copyText, dataAsDelimited, exportToVault, type ExportContext, type ExportFormat } from "./exporter";
import type { EditorTab } from "./EditorModal";

/** エディタ（CodeMirror）へ伝えないマウス・タッチ操作。mouseup/pointerup は高さ変更のドラッグ終了検出に使うため止めない */
const GUARDED_EVENTS = ["mousedown", "click", "pointerdown", "touchstart"] as const;

export class PlotView extends MarkdownRenderChild {
  private embedGuarded = false;
  private parsed: ParseResult | null = null;
  private parseError: string | null = null;
  private table: ParsedTable | null = null;
  private tableFile: TFile | null = null;
  private figure: Figure | null = null;
  private gd: HTMLDivElement | null = null;
  private plotWrap!: HTMLDivElement;
  private toolbarEl!: HTMLDivElement;
  private msgEl!: HTMLDivElement;
  private sliderEl!: HTMLDivElement;
  private ro: ResizeObserver | null = null;
  private io: IntersectionObserver | null = null;
  private plotly: PlotlyLib | null = null;
  private visible = false;
  private overrides: Record<string, number> = {};
  private view: { x?: [number, number]; y?: [number, number] } | undefined;
  private uirev = 0;
  private renderQueued = false;
  private resampleTimer: number | null = null;
  private disposed = false;
  readonly ref: BlockRef;

  constructor(
    private plugin: PlotEnhancedPlugin,
    containerEl: HTMLElement,
    private source: string,
    private ctx: MarkdownPostProcessorContext,
    lang: string,
  ) {
    super(containerEl);
    this.ref = { sourcePath: ctx.sourcePath, lang, source, el: containerEl };
  }

  get spec(): PlotSpec | null {
    return this.parsed?.spec ?? null;
  }

  onload(): void {
    this.plugin.views.add(this);
    const root = this.containerEl;
    root.addClass("pe-root");
    root.toggleClass("pe-toolbar-always", this.plugin.settings.toolbarMode === "always");
    root.toggleClass("pe-toolbar-never", this.plugin.settings.toolbarMode === "never");
    this.parse();
    if (this.spec?.layout?.toolbar === false) root.addClass("pe-toolbar-hidden");
    this.toolbarEl = root.createDiv({ cls: "pe-toolbar" });
    this.buildToolbar();
    this.msgEl = root.createDiv({ cls: "pe-messages" });
    this.plotWrap = root.createDiv({ cls: "pe-plot-wrap" });
    const h = this.spec?.layout?.height ?? this.plugin.settings.defaultHeight;
    this.plotWrap.style.height = `${h}px`;
    if (typeof this.spec?.layout?.width === "number") this.plotWrap.style.width = `${this.spec.layout.width}px`;
    else if (typeof this.spec?.layout?.width === "string" && /^\d+(\.\d+)?%$/.test(this.spec.layout.width)) this.plotWrap.style.width = this.spec.layout.width;
    if (this.spec?.layout?.aspectRatio && this.spec.layout.aspectRatio > 0) {
      this.plotWrap.style.height = "auto";
      this.plotWrap.style.aspectRatio = String(this.spec.layout.aspectRatio);
    }
    this.gd = this.plotWrap.createDiv({ cls: "pe-plot" });
    this.sliderEl = root.createDiv({ cls: "pe-sliders" });
    this.buildResizeHandle(root);

    // ライブプレビューでグラフをクリック・ドラッグしても、エディタのカーソルがブロック内に移動して
    // ソース表示に切り替わらないよう、マウス・タッチ操作をエディタ（CodeMirror）へ伝えない。
    // ソースを編集するときは、ツールバーの「ソース」・Obsidian の「</>」ボタン・矢印キーでの移動を使う。
    for (const type of GUARDED_EVENTS) {
      this.registerDomEvent(root, type, (e) => e.stopPropagation());
    }
    // ライブプレビューではブロックが Obsidian の枠（.cm-embed-block）に入っており、グラフの右側などの
    // 枠の余白をクリックしてもソース表示に切り替わるため、DOMに挿入された後で枠にも同じ対策をする。
    window.requestAnimationFrame(() => this.guardEmbedBlock());

    // ダブルクリックで編集画面
    this.registerDomEvent(this.plotWrap, "dblclick", (e) => {
      e.preventDefault();
      this.openEditor();
    });
    // 右クリックメニュー（編集・種類変更・出力・表示のリセット）
    this.registerDomEvent(this.plotWrap, "contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.contextMenu(e);
    });
    // 表示されたときに初めて描画（多数のグラフがあるノートでの負荷軽減）
    this.io = new IntersectionObserver((entries) => {
      if (entries.some((en) => en.isIntersecting)) {
        this.guardEmbedBlock();
        this.visible = true;
        this.scheduleRender();
      }
    }, { rootMargin: "200px" });
    this.io.observe(root);
    this.ro = new ResizeObserver(() => {
      if (this.gd && this.plotly && this.figure) this.plotly.Plots.resize(this.gd);
    });
    this.ro.observe(this.plotWrap);
    this.registerDomEvent(document, "fullscreenchange", () => {
      root.toggleClass("pe-fullscreen", document.fullscreenElement === root);
      if (this.gd && this.plotly) window.setTimeout(() => this.plotly.Plots.resize(this.gd), 50);
    });
    // 参照ファイルの変更を監視
    this.registerEvent(
      this.plugin.app.vault.on("modify", (file) => {
        if (this.tableFile && file.path === this.tableFile.path) this.reloadData();
      }),
    );
    this.loadData().then(() => this.scheduleRender());
  }

  onunload(): void {
    this.disposed = true;
    this.plugin.views.delete(this);
    this.io?.disconnect();
    this.ro?.disconnect();
    if (this.resampleTimer !== null) window.clearTimeout(this.resampleTimer);
    if (this.gd && this.plotly) {
      try {
        this.plotly.purge(this.gd);
      } catch {
        /* noop */
      }
    }
    this.gd = null;
    this.figure = null;
    this.table = null;
  }

  private parse(): void {
    try {
      this.parsed = parseSpec(this.source);
      this.parseError = null;
      if (!this.parsed.spec.layout?.palette && this.plugin.settings.defaultPalette !== "default") {
        this.parsed.spec = { ...this.parsed.spec, layout: { ...(this.parsed.spec.layout ?? {}), palette: this.plugin.settings.defaultPalette } };
      }
    } catch (e) {
      this.parsed = null;
      this.parseError = e instanceof Error ? e.message : String(e);
    }
  }

  private async loadData(): Promise<void> {
    const spec = this.spec;
    if (!spec?.data) return;
    const r = await loadTable(this.plugin.app, spec.data, this.ctx.sourcePath);
    this.table = r.table;
    this.tableFile = r.file;
    if (r.error) this.dataError = r.error;
  }

  private dataError: string | null = null;

  private async reloadData(): Promise<void> {
    await this.loadData();
    this.scheduleRender();
  }

  /** テーマ変更・設定変更時に再描画 */
  refresh(): void {
    this.containerEl.toggleClass("pe-toolbar-always", this.plugin.settings.toolbarMode === "always");
    this.containerEl.toggleClass("pe-toolbar-never", this.plugin.settings.toolbarMode === "never");
    this.toolbarEl.empty();
    this.buildToolbar();
    this.scheduleRender();
  }

  scheduleRender(): void {
    if (this.renderQueued || this.disposed) return;
    this.renderQueued = true;
    window.requestAnimationFrame(() => {
      this.renderQueued = false;
      void this.render();
    });
  }

  private showMessages(list: string[], cls = "pe-warning"): void {
    this.msgEl.empty();
    for (const m of list) this.msgEl.createDiv({ cls, text: m });
  }

  async render(): Promise<void> {
    if (this.disposed || !this.visible || !this.gd) return;
    if (this.parseError || !this.parsed) {
      this.showMessages([`${t("msg.parseError")}: ${this.parseError}`], "pe-error");
      this.gd.empty();
      const b = this.gd.createEl("button", { text: t("tb.source") });
      b.addEventListener("click", () => this.openEditor("source"));
      return;
    }
    if (!this.plotly) this.plotly = await getPlotly();
    if (this.disposed || !this.gd) return;
    const spec = this.parsed.spec;
    const theme = readTheme(this.containerEl);
    let fig: Figure = buildFigure(spec, {
      theme,
      table: this.table,
      view: this.view,
      variableOverrides: this.overrides,
      locale: t("plotly.locale"),
      scrollZoom: this.plugin.settings.scrollZoom,
      decimateThreshold: this.plugin.settings.decimateThreshold,
      defaultHeight: this.plugin.settings.defaultHeight,
      defaultSamples: this.plugin.settings.defaultSamples,
    });
    if (this.parsed.rawPlotly) {
      // obsidian-plotly 互換: 元の data / layout をそのまま描画（配色のみテーマに合わせる）
      const raw = this.parsed.rawPlotly;
      fig = {
        ...fig,
        data: raw.data as Figure["data"],
        layout: { ...fig.layout, ...(raw.layout ?? {}), font: { ...(fig.layout.font as object), ...((raw.layout?.font as object) ?? {}) } },
        config: { ...fig.config, ...(raw.config ?? {}) },
      };
    }
    this.figure = fig;
    const msgs = [...(this.parsed.warnings ?? []), ...fig.warnings];
    if (this.dataError) msgs.unshift(this.dataError);
    this.showMessages(msgs);
    const layout = { ...fig.layout, uirevision: `pe-${this.uirev}`, height: undefined, autosize: true };
    if (this.spec?.layout?.aspectRatio) delete (layout as Record<string, unknown>).height;
    try {
      await this.plotly.react(this.gd, fig.data, layout, fig.config);
    } catch (e) {
      this.showMessages([`${t("msg.renderError")}: ${e instanceof Error ? e.message : String(e)}`], "pe-error");
      return;
    }
    this.attachPlotEvents();
    this.renderSliders();
  }

  private eventsAttached = false;
  private attachPlotEvents(): void {
    if (this.eventsAttached || !this.gd) return;
    this.eventsAttached = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gd = this.gd as any;
    gd.on("plotly_relayout", (ev: Record<string, unknown>) => {
      if (!this.spec || !this.hasMath()) return;
      const xr = ev["xaxis.range[0]"] !== undefined ? [Number(ev["xaxis.range[0]"]), Number(ev["xaxis.range[1]"])] : Array.isArray(ev["xaxis.range"]) ? (ev["xaxis.range"] as number[]) : null;
      const yr = ev["yaxis.range[0]"] !== undefined ? [Number(ev["yaxis.range[0]"]), Number(ev["yaxis.range[1]"])] : Array.isArray(ev["yaxis.range"]) ? (ev["yaxis.range"] as number[]) : null;
      if (ev["xaxis.autorange"] || ev["yaxis.autorange"]) {
        this.view = undefined;
      } else if (xr || yr) {
        const isLog = this.spec.xAxis?.scale === "log";
        this.view = {
          x: xr && !isLog ? [Math.min(xr[0], xr[1]), Math.max(xr[0], xr[1])] : this.view?.x,
          y: yr ? [Math.min(yr[0], yr[1]), Math.max(yr[0], yr[1])] : this.view?.y,
        };
      } else return;
      // 表示範囲に合わせて数式を再サンプリング
      if (this.resampleTimer !== null) window.clearTimeout(this.resampleTimer);
      this.resampleTimer = window.setTimeout(() => {
        this.resampleTimer = null;
        this.scheduleRender();
      }, 120);
    });
  }

  private hasMath(): boolean {
    return !!this.spec?.series.some((s) => s.expression || s.xExpression || s.pieces || s.uExpression);
  }

  /** 表示範囲のリセット */
  resetView(): void {
    this.view = undefined;
    this.uirev++;
    this.scheduleRender();
  }

  // ---------------- スライダー ----------------
  private renderSliders(): void {
    this.sliderEl.empty();
    const vars = this.spec?.variables;
    if (!vars) return;
    const defs = Object.entries(vars).filter(([, v]) => typeof v === "object" && v !== null && (v as VariableDef).slider !== false && (v as VariableDef).min !== undefined && (v as VariableDef).max !== undefined) as [string, VariableDef][];
    if (defs.length === 0) return;
    const values = resolveVariables(vars);
    for (const [name, def] of defs) {
      const row = this.sliderEl.createDiv({ cls: "pe-slider" });
      row.createSpan({ cls: "pe-slider-name", text: name });
      const input = row.createEl("input", { type: "range" });
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = String(def.step ?? ((def.max! - def.min!) / 100 || 0.01));
      const cur = this.overrides[name] ?? values[name] ?? def.value;
      input.value = String(cur);
      const out = row.createSpan({ cls: "pe-slider-value", text: formatNum(cur) });
      input.addEventListener("input", () => {
        const v = Number(input.value);
        this.overrides[name] = v;
        out.setText(formatNum(v));
        this.scheduleRender();
      });
    }
    const save = this.sliderEl.createEl("button", { cls: "pe-icon-btn", attr: { "aria-label": t("tb.saveSliders") } });
    setIcon(save, "save");
    save.addEventListener("click", () => this.saveSliderValues());
  }

  private async saveSliderValues(): Promise<void> {
    if (!this.spec || Object.keys(this.overrides).length === 0) return;
    const spec = cloneSpec(this.spec);
    for (const [k, v] of Object.entries(this.overrides)) {
      const cur = spec.variables?.[k];
      if (cur && typeof cur === "object") cur.value = v;
      else if (spec.variables) spec.variables[k] = v;
    }
    await this.save(spec);
  }

  // ---------------- ツールバー ----------------
  private buildToolbar(): void {
    const tb = this.toolbarEl;
    const btn = (icon: string, label: string, fn: (e: MouseEvent) => void, cls = "") => {
      const b = tb.createEl("button", { cls: `pe-tb-btn ${cls}`, attr: { "aria-label": label, title: label } });
      setIcon(b, icon);
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn(e);
      });
      return b;
    };
    btn("file-plus-2", t("tb.new"), () => this.plugin.insertNewGraphAfter(this.ref));
    btn("bar-chart-3", t("tb.type"), () => this.pickType());
    btn("list-plus", t("tb.addSeries"), () => this.openEditor("series", "addSeries"));
    btn("sigma", t("tb.addFormula"), () => this.openEditor("formula", "addFormula"));
    btn("table", t("tb.data"), () => this.openEditor("data"));
    btn("settings-2", t("tb.settings"), () => this.openEditor("series"));
    btn("ruler", t("tb.axes"), () => this.openEditor("axes"));
    btn("palette", t("tb.appearance"), () => this.openEditor("appearance"));
    btn("code-2", t("tb.source"), () => this.openEditor("source"));
    btn("download", t("tb.export"), (e) => this.exportMenu(e));
    tb.createDiv({ cls: "pe-tb-sep" });
    btn("rotate-ccw", t("tb.resetView"), () => this.resetView());
    btn("maximize", t("tb.fullscreen"), () => this.toggleFullscreen());
    btn("eye-off", t("tb.hideToolbar"), () => this.toggleToolbar(), "pe-tb-hide");
    const show = this.containerEl.querySelector(".pe-toolbar-show") ?? this.containerEl.createEl("button", { cls: "pe-toolbar-show", attr: { "aria-label": t("tb.showToolbar") } });
    (show as HTMLElement).empty();
    setIcon(show as HTMLElement, "more-horizontal");
    (show as HTMLElement).onclick = (e) => {
      e.stopPropagation();
      this.toggleToolbar();
    };
  }

  /**
   * ライブプレビューの枠（.cm-embed-block）の余白でのクリックをエディタへ伝えない。
   * 枠右上の「</>」ボタン（.edit-block-button）はソース編集の入口なので対象外にする。
   */
  private guardEmbedBlock(): void {
    if (this.embedGuarded || this.disposed) return;
    const embed = this.containerEl.closest<HTMLElement>(".cm-embed-block");
    if (!embed) return;
    this.embedGuarded = true;
    for (const type of GUARDED_EVENTS) {
      this.registerDomEvent(embed, type, (e) => {
        if ((e.target as HTMLElement | null)?.closest?.(".edit-block-button")) return;
        e.stopPropagation();
      });
    }
  }

  private contextMenu(e: MouseEvent): void {
    const menu = new Menu();
    menu.addItem((i) => i.setTitle(t("ed.title")).setIcon("pencil").onClick(() => this.openEditor()));
    menu.addItem((i) => i.setTitle(t("tb.type")).setIcon("bar-chart-3").onClick(() => this.pickType()));
    menu.addItem((i) => i.setTitle(t("tb.data")).setIcon("table").onClick(() => this.openEditor("data")));
    menu.addItem((i) => i.setTitle(t("tb.source")).setIcon("code-2").onClick(() => this.openEditor("source")));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(t("tb.export")).setIcon("download").onClick(() => this.exportMenu(e)));
    menu.addItem((i) => i.setTitle(t("tb.resetView")).setIcon("rotate-ccw").onClick(() => this.resetView()));
    menu.addItem((i) => i.setTitle(t("tb.fullscreen")).setIcon("maximize").onClick(() => this.toggleFullscreen()));
    menu.addItem((i) => i.setTitle(t("tb.hideToolbar")).setIcon("eye-off").onClick(() => this.toggleToolbar()));
    menu.showAtMouseEvent(e);
  }

  private toggleToolbar(): void {
    this.containerEl.toggleClass("pe-toolbar-hidden", !this.containerEl.hasClass("pe-toolbar-hidden"));
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void this.containerEl.requestFullscreen?.().catch(() => new Notice(t("msg.fullscreenFailed")));
  }

  private pickType(): void {
    if (!this.spec) return;
    new TypePickerModal(this.plugin.app, this.spec.type, (type) => {
      if (!this.spec) return;
      void this.save(changeChartType(this.spec, type));
    }).open();
  }

  exportContext(): ExportContext | null {
    if (!this.spec) return null;
    return {
      app: this.plugin.app,
      notePath: this.ctx.sourcePath,
      folder: this.plugin.settings.exportFolder,
      scale: this.plugin.settings.exportScale,
      spec: this.spec,
      gd: this.gd,
      traces: this.figure?.data ?? [],
      table: this.table,
      background: readTheme(this.containerEl, true).background,
    };
  }

  private exportMenu(e: MouseEvent): void {
    const ctx = this.exportContext();
    if (!ctx) return;
    const menu = new Menu();
    const fmt = (f: ExportFormat, label: string, icon: string) => menu.addItem((i) => i.setTitle(label).setIcon(icon).onClick(() => exportToVault(ctx, f)));
    fmt("png", t("exp.png"), "image");
    fmt("svg", t("exp.svg"), "image");
    fmt("csv", t("exp.csv"), "sheet");
    fmt("yaml", t("exp.yaml"), "file-code");
    fmt("json", t("exp.json"), "braces");
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(t("exp.copyImage")).setIcon("copy").onClick(() => copyImage(ctx)));
    menu.addItem((i) => i.setTitle(t("exp.copyData")).setIcon("copy").onClick(() => copyText(dataAsDelimited(ctx, "\t"))));
    menu.addItem((i) => i.setTitle(t("exp.copyYaml")).setIcon("copy").onClick(() => copyText(serializeSpec(ctx.spec))));
    menu.showAtMouseEvent(e);
  }

  // ---------------- リサイズ ----------------
  private buildResizeHandle(root: HTMLElement): void {
    const handle = root.createDiv({ cls: "pe-resize-handle", attr: { "aria-label": t("tb.resize") } });
    let startY = 0;
    let startH = 0;
    const onMove = (e: PointerEvent) => {
      const h = Math.max(150, Math.round(startH + e.clientY - startY));
      this.plotWrap.style.height = `${h}px`;
      this.plotWrap.style.aspectRatio = "";
    };
    const onUp = async () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      root.removeClass("is-resizing");
      const h = Math.round(this.plotWrap.getBoundingClientRect().height);
      if (this.spec && h !== startH) {
        const spec = cloneSpec(this.spec);
        spec.layout = { ...(spec.layout ?? {}), height: h };
        delete spec.layout.aspectRatio;
        await this.save(spec);
      }
    };
    this.registerDomEvent(handle, "pointerdown", (e: PointerEvent) => {
      e.preventDefault();
      startY = e.clientY;
      startH = this.plotWrap.getBoundingClientRect().height;
      root.addClass("is-resizing");
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  }

  // ---------------- 保存・編集 ----------------
  /** spec をコードブロックへ書き戻す */
  async save(spec: PlotSpec): Promise<boolean> {
    const sec = this.ctx.getSectionInfo(this.containerEl);
    if (sec) {
      this.ref.lineStart = sec.lineStart;
      this.ref.lineEnd = sec.lineEnd;
    }
    const convert = this.parsed?.importedFrom ? "plot-enhanced" : undefined;
    return writeBlock(this.plugin.app, this.ref, serializeSpec(spec), convert);
  }

  openEditor(tab?: EditorTab, action?: "addSeries" | "addFormula"): void {
    const sec = this.ctx.getSectionInfo(this.containerEl);
    if (sec) {
      this.ref.lineStart = sec.lineStart;
      this.ref.lineEnd = sec.lineEnd;
    }
    const base = this.spec ? cloneSpec(this.spec) : null;
    this.plugin.openEditor({
      spec: base,
      rawSource: this.source,
      ref: { ...this.ref },
      tab,
      action,
      importedFrom: this.parsed?.importedFrom,
    });
  }
}

function formatNum(v: number): string {
  return Number.isInteger(v) ? String(v) : Number(v.toPrecision(6)).toString();
}
