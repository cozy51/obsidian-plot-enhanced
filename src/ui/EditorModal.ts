/**
 * グラフ編集画面（GUI）。左にタブ付きの設定パネル、右にリアルタイムプレビューを表示する。
 * 変更内容は「適用」「保存して閉じる」（または閉じる操作）で元のコードブロックへ書き戻す。
 */
import { FuzzySuggestModal, Menu, Modal, Notice, TFile, debounce, setIcon, type App } from "obsidian";
import type PlotEnhancedPlugin from "../main";
import { buildFigure, effectiveSeriesType, type Figure } from "../core/figure";
import { chartInfo, isMathSeries, rolesFor, ALL_SERIES_TYPES, seriesDomain } from "../core/chartTypes";
import { changeChartType } from "../core/convert";
import { GridModel } from "../core/gridModel";
import { COLORSCALES, PALETTES, PALETTE_NAMES, resolvePalette } from "../core/palette";
import { cloneSpec, newSeriesId, parseSpec, serializeSpec, serializeSpecJson, defaultSpec } from "../core/spec";
import { parseCsv, parseMarkdownTables, toNumbers, type ParsedTable } from "../core/table";
import type { AxisSpec, Cell, ChartType, PlotSpec, Role, SeriesSpec, SeriesType, StatKind, TrendType, VariableDef } from "../core/types";
import { getPlotly, type PlotlyLib } from "../render/plotly";
import { t } from "../i18n";
import { DataGrid } from "./DataGrid";
import { MathInput } from "./MathInput";
import { renderTypeGrid } from "./TypePicker";
import { readTheme } from "./theme";
import { loadTable } from "./dataSource";
import { writeBlock, type BlockRef } from "./sync";
import { colorField, colorInput, iconButton, numField, numInput, rangeField, section, selectField, selectInput, textButton, textField, toggleField, row } from "./form";
import { copyImage, copyText, dataAsDelimited, exportToVault, type ExportContext, type ExportFormat } from "./exporter";

export type EditorTab = "type" | "data" | "series" | "formula" | "axes" | "appearance" | "analysis" | "source" | "export";

const TABS: { id: EditorTab; icon: string }[] = [
  { id: "type", icon: "bar-chart-3" },
  { id: "data", icon: "table" },
  { id: "series", icon: "list" },
  { id: "formula", icon: "sigma" },
  { id: "axes", icon: "ruler" },
  { id: "appearance", icon: "palette" },
  { id: "analysis", icon: "trending-up" },
  { id: "source", icon: "code-2" },
  { id: "export", icon: "download" },
];

export interface EditorOptions {
  spec: PlotSpec | null;
  rawSource: string;
  ref: BlockRef;
  tab?: EditorTab;
  action?: "addSeries" | "addFormula";
  importedFrom?: "plotly" | "functionplot";
}

const MARKERS = ["circle", "square", "diamond", "triangle-up", "triangle-down", "cross", "x", "star", "circle-open", "square-open", "diamond-open"];
const DASHES: SeriesSpec["dash"][] = ["solid", "dot", "dash", "longdash", "dashdot", "longdashdot"];

function isMath(s: SeriesSpec): boolean {
  return !!(s.expression || s.xExpression || s.yExpression || s.pieces || s.uExpression || s.vExpression || (s.type && isMathSeries(s.type)));
}

export class EditorModal extends Modal {
  private spec: PlotSpec;
  private tab: EditorTab;
  private history: string[] = [];
  private future: string[] = [];
  private lastKey = "";
  private lastTime = 0;
  private dirty = false;
  private discard = false;
  private table: ParsedTable | null = null;
  private tableError: string | null = null;
  private gridModel: GridModel | null = null;
  private grids: DataGrid[] = [];
  private panelEl!: HTMLDivElement;
  private navEl!: HTMLDivElement;
  private previewEl!: HTMLDivElement;
  private previewMsg!: HTMLDivElement;
  private infoEl!: HTMLDivElement;
  private gd: HTMLDivElement | null = null;
  private plotly: PlotlyLib | null = null;
  private figure: Figure | null = null;
  private dataSeriesIdx = -1;
  private expanded = new Set<string>();
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private ro: ResizeObserver | null = null;
  private refreshPreview: () => void;

  constructor(app: App, private plugin: PlotEnhancedPlugin, private opts: EditorOptions) {
    super(app);
    let spec = opts.spec;
    if (!spec) {
      try {
        spec = parseSpec(opts.rawSource).spec;
      } catch {
        spec = defaultSpec("scatter");
      }
    }
    this.spec = cloneSpec(spec);
    for (const s of this.spec.series) if (!s.id) s.id = newSeriesId();
    this.tab = opts.tab ?? "series";
    this.refreshPreview = debounce(() => void this.renderPreview(), 120, true);
  }

  // ======================================================== 基本
  onOpen(): void {
    this.modalEl.addClass("pe-editor-modal");
    this.titleEl.setText(t("ed.title"));
    const head = this.titleEl.parentElement?.createDiv({ cls: "pe-editor-actions" }) ?? this.contentEl.createDiv();
    this.undoBtn = iconButton(head, "undo-2", t("ed.undo"), () => this.undo());
    this.redoBtn = iconButton(head, "redo-2", t("ed.redo"), () => this.redo());
    textButton(head, "x", t("ed.cancel"), () => {
      this.discard = true;
      this.close();
    });
    textButton(head, "check", t("ed.apply"), () => void this.apply());
    textButton(head, "save", t("ed.saveClose"), async () => {
      if (await this.apply()) {
        this.discard = true;
        this.close();
      }
    }, "mod-cta");

    const body = this.contentEl.createDiv({ cls: "pe-editor" });
    this.navEl = body.createDiv({ cls: "pe-editor-nav" });
    const main = body.createDiv({ cls: "pe-editor-main" });
    this.panelEl = main.createDiv({ cls: "pe-editor-panel" });
    const preview = body.createDiv({ cls: "pe-editor-preview" });
    this.previewMsg = preview.createDiv({ cls: "pe-messages" });
    this.previewEl = preview.createDiv({ cls: "pe-editor-plot" });
    this.gd = this.previewEl.createDiv({ cls: "pe-plot" });
    this.infoEl = preview.createDiv({ cls: "pe-editor-info" });
    this.ro = new ResizeObserver(() => {
      if (this.gd && this.plotly && this.figure) this.plotly.Plots.resize(this.gd);
    });
    this.ro.observe(this.previewEl);

    for (const tb of TABS) {
      const b = this.navEl.createEl("button", { cls: "pe-nav-btn", attr: { "data-tab": tb.id } });
      setIcon(b.createSpan({ cls: "pe-nav-icon" }), tb.icon);
      b.createSpan({ cls: "pe-nav-label", text: t(`tab.${tb.id}`) });
      b.addEventListener("click", () => this.showTab(tb.id));
    }
    if (this.opts.importedFrom) new Notice(t("ed.importedNotice", { fmt: this.opts.importedFrom }));

    this.scope.register(["Mod"], "z", (e) => {
      if (this.isTextTarget(e)) return true;
      this.undo();
      return false;
    });
    this.scope.register(["Mod", "Shift"], "z", (e) => {
      if (this.isTextTarget(e)) return true;
      this.redo();
      return false;
    });
    this.scope.register(["Mod"], "y", (e) => {
      if (this.isTextTarget(e)) return true;
      this.redo();
      return false;
    });
    this.scope.register(["Mod"], "s", () => {
      void this.apply();
      return false;
    });

    void this.loadTableData().then(() => {
      if (this.opts.action === "addSeries") this.addDataSeries();
      else if (this.opts.action === "addFormula") this.addFormula("function");
      this.showTab(this.tab);
      void this.renderPreview();
    });
    this.updateUndoButtons();
  }

  private isTextTarget(e: KeyboardEvent): boolean {
    const el = e.target as HTMLElement | null;
    if (!el) return false;
    return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.closest(".pe-grid") !== null || el.tagName === "MATH-FIELD";
  }

  onClose(): void {
    if (!this.discard && this.dirty) void this.apply();
    for (const g of this.grids) g.destroy();
    this.grids = [];
    this.ro?.disconnect();
    if (this.gd && this.plotly) this.plotly.purge(this.gd);
    this.gd = null;
    this.contentEl.empty();
  }

  /** 書き戻し */
  private async apply(): Promise<boolean> {
    const yaml = serializeSpec(this.spec);
    const ok = await writeBlock(this.app, this.opts.ref, yaml, this.opts.importedFrom ? "plot-enhanced" : undefined);
    if (ok) {
      this.dirty = false;
      this.opts.importedFrom = undefined;
      new Notice(t("msg.saved"));
    }
    return ok;
  }

  // ======================================================== 履歴
  /**
   * spec を変更する。key が同じ連続した変更（文字入力など）は1つの履歴にまとめる。
   */
  private change(mutate: (s: PlotSpec) => void, opts: { key?: string; rerender?: boolean } = {}): void {
    const now = Date.now();
    const snapshot = JSON.stringify(this.spec);
    if (!(opts.key && opts.key === this.lastKey && now - this.lastTime < 1000)) {
      this.history.push(snapshot);
      if (this.history.length > 200) this.history.shift();
      this.future = [];
    }
    this.lastKey = opts.key ?? "";
    this.lastTime = now;
    mutate(this.spec);
    this.dirty = true;
    this.updateUndoButtons();
    if (opts.rerender) this.renderPanel();
    this.refreshPreview();
  }

  private undo(): void {
    const prev = this.history.pop();
    if (!prev) return;
    this.future.push(JSON.stringify(this.spec));
    this.spec = JSON.parse(prev);
    this.lastKey = "";
    this.dirty = true;
    this.afterHistory();
  }

  private redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.history.push(JSON.stringify(this.spec));
    this.spec = JSON.parse(next);
    this.lastKey = "";
    this.dirty = true;
    this.afterHistory();
  }

  private afterHistory(): void {
    this.updateUndoButtons();
    this.syncGridFromSpec();
    void this.loadTableData().then(() => {
      this.renderPanel();
      void this.renderPreview();
    });
  }

  private updateUndoButtons(): void {
    if (!this.undoBtn) return;
    this.undoBtn.disabled = this.history.length === 0;
    this.redoBtn.disabled = this.future.length === 0;
  }

  // ======================================================== データ
  private async loadTableData(): Promise<void> {
    const d = this.spec.data;
    if (d?.source) {
      const r = await loadTable(this.app, d, this.opts.ref.sourcePath);
      this.table = r.table;
      this.tableError = r.error ?? null;
    } else if (d?.rows || d?.columns) {
      this.table = { columns: d.columns ?? [], rows: d.rows ?? [] };
      this.tableError = null;
    } else {
      this.table = null;
      this.tableError = null;
    }
  }

  private syncGridFromSpec(): void {
    this.gridModel = null;
  }

  private columnNames(): string[] {
    return this.table?.columns ?? [];
  }

  // ======================================================== プレビュー
  private async renderPreview(): Promise<void> {
    if (!this.gd) return;
    if (!this.plotly) this.plotly = await getPlotly();
    if (!this.gd) return;
    const theme = readTheme(this.modalEl);
    const fig = buildFigure(this.spec, {
      theme,
      table: this.table,
      locale: t("plotly.locale"),
      scrollZoom: this.plugin.settings.scrollZoom,
      decimateThreshold: this.plugin.settings.decimateThreshold,
      defaultSamples: this.plugin.settings.defaultSamples,
      defaultHeight: 380,
    });
    this.figure = fig;
    this.previewMsg.empty();
    const msgs = [...(this.tableError ? [this.tableError] : []), ...fig.warnings];
    for (const m of msgs) this.previewMsg.createDiv({ cls: "pe-warning", text: m });
    const layout = { ...fig.layout, height: undefined, autosize: true, uirevision: "editor" };
    if (typeof this.spec.layout?.width === "number") delete (layout as Record<string, unknown>).width;
    try {
      await this.plotly.react(this.gd, fig.data, layout, { ...fig.config, displayModeBar: "hover" });
    } catch (e) {
      this.previewMsg.createDiv({ cls: "pe-error", text: String(e) });
    }
    this.infoEl.empty();
    for (const line of fig.info) this.infoEl.createDiv({ text: line });
    if (this.tab === "source") this.updateSourceText();
  }

  // ======================================================== タブ
  private showTab(tab: EditorTab): void {
    this.tab = tab;
    this.navEl.querySelectorAll(".pe-nav-btn").forEach((b) => b.toggleClass("is-active", (b as HTMLElement).dataset.tab === tab));
    this.renderPanel();
  }

  private renderPanel(): void {
    const scroll = this.panelEl.scrollTop;
    for (const g of this.grids) g.destroy();
    this.grids = [];
    this.panelEl.empty();
    this.sourceArea = null;
    switch (this.tab) {
      case "type":
        this.panelType();
        break;
      case "data":
        this.panelData();
        break;
      case "series":
        this.panelSeries();
        break;
      case "formula":
        this.panelFormula();
        break;
      case "axes":
        this.panelAxes();
        break;
      case "appearance":
        this.panelAppearance();
        break;
      case "analysis":
        this.panelAnalysis();
        break;
      case "source":
        this.panelSource();
        break;
      case "export":
        this.panelExport();
        break;
    }
    this.panelEl.scrollTop = scroll;
  }

  // ---------------------------------------------------- 種類
  private panelType(): void {
    const p = this.panelEl;
    p.createDiv({ cls: "pe-panel-desc", text: t("ed.typeDesc") });
    renderTypeGrid(p, this.spec.type, (type) => {
      if (type === this.spec.type) return;
      const next = changeChartType(this.spec, type);
      this.change((s) => {
        Object.keys(s).forEach((k) => delete (s as unknown as Record<string, unknown>)[k]);
        Object.assign(s, next);
      }, { rerender: true });
    });
  }

  // ---------------------------------------------------- データ
  private panelData(): void {
    const p = this.panelEl;
    type Mode = "table" | "file" | "series";
    const mode: Mode = this.spec.data?.source ? "file" : this.dataSeriesIdx >= 0 ? "series" : this.spec.data?.rows || this.spec.data?.columns ? "table" : this.spec.series.some((s) => !isMath(s)) ? "series" : "table";
    const head = p.createDiv({ cls: "pe-data-head" });
    selectField<Mode>(head, t("data.mode"), [["table", t("data.mode.table")], ["file", t("data.mode.file")], ["series", t("data.mode.series")]], mode, (m) => {
      if (m === "table") {
        this.dataSeriesIdx = -1;
        if (!this.spec.data?.rows) {
          this.change((s) => {
            s.data = { ...(s.data ?? {}), columns: ["X", "Y"], rows: [] };
            delete s.data.source;
          });
          void this.loadTableData().then(() => this.renderPanel());
          return;
        }
      } else if (m === "file") {
        this.dataSeriesIdx = -1;
        this.change((s) => {
          s.data = { ...(s.data ?? {}), source: s.data?.source ?? "" };
          delete s.data.rows;
          delete s.data.columns;
        });
        void this.loadTableData().then(() => this.renderPanel());
        return;
      } else {
        this.dataSeriesIdx = Math.max(0, this.spec.series.findIndex((s) => !isMath(s)));
      }
      this.renderPanel();
    });
    selectField(head, t("data.missing"), [["gap", t("data.missing.gap")], ["zero", t("data.missing.zero")], ["interpolate", t("data.missing.interpolate")], ["skip", t("data.missing.skip")]], this.spec.data?.missing ?? "gap", (v) => {
      this.change((s) => {
        s.data = { ...(s.data ?? {}), missing: v === "gap" ? undefined : v };
      });
    });

    if (mode === "file") return this.panelDataFile(p);
    if (mode === "series") return this.panelDataSeries(p);
    this.panelDataTable(p);
  }

  private panelDataTable(p: HTMLElement): void {
    const d = this.spec.data ?? {};
    if (!this.gridModel) {
      this.gridModel = new GridModel(d.columns ?? ["X", "Y"], d.rows ?? []);
      this.gridModel.onChange(() => {
        const gm = this.gridModel!;
        this.change((s) => {
          s.data = { ...(s.data ?? {}), columns: [...gm.columns], rows: gm.trimmedRows() };
        }, { key: "grid" });
        this.table = { columns: [...gm.columns], rows: gm.trimmedRows() };
      });
    }
    const gm = this.gridModel;
    const bar = p.createDiv({ cls: "pe-grid-toolbar" });
    let grid: DataGrid;
    iconButton(bar, "between-horizontal-end", t("grid.addRow"), () => gm.insertRow(Math.max(gm.height, grid.selection.r1 + 1)));
    iconButton(bar, "between-vertical-end", t("grid.addCol"), () => gm.insertColumn(grid.selection.c1 + 1));
    iconButton(bar, "trash-2", t("grid.deleteRows"), () => gm.deleteRows(grid.selection.r0, grid.selection.r1));
    iconButton(bar, "columns-3", t("grid.deleteCols"), () => gm.deleteColumns(grid.selection.c0, grid.selection.c1));
    iconButton(bar, "undo", t("grid.undo"), () => gm.undo());
    iconButton(bar, "redo", t("grid.redo"), () => gm.redo());
    iconButton(bar, "clipboard-paste", t("grid.pasteClipboard"), () => grid.pasteFromClipboard().catch(() => new Notice(t("msg.clipboardDenied"))));
    iconButton(bar, "file-input", t("data.importFile"), () => this.importFileIntoTable());
    iconButton(bar, "upload", t("data.importLocal"), () => this.importLocalFile());
    textButton(bar, "wand-2", t("data.autoSeries"), () => this.autoSeriesFromTable());
    p.createDiv({ cls: "pe-panel-desc", text: t("data.tableHint") });
    grid = new DataGrid(p, gm, { editableHeader: true, minRows: 12 });
    this.grids.push(grid);
    grid.el.focus();
  }

  private panelDataFile(p: HTMLElement): void {
    const d = this.spec.data ?? {};
    const c = row(p, t("data.source"));
    const input = c.createEl("input", { type: "text" });
    input.value = d.source ?? "";
    input.placeholder = "data/sample.csv";
    const reload = debounce(() => void this.loadTableData().then(() => {
      this.renderFilePreview(previewHost);
      this.refreshPreview();
    }), 400, true);
    input.addEventListener("input", () => {
      this.change((s) => {
        s.data = { ...(s.data ?? {}), source: input.value };
      }, { key: "source" });
      reload();
    });
    iconButton(c, "folder-open", t("data.browse"), () => {
      new FileSuggest(this.app, (f) => {
        input.value = f.path;
        this.change((s) => {
          s.data = { ...(s.data ?? {}), source: f.path };
        });
        reload();
      }).open();
    });
    numField(p, t("data.tableIndex"), d.table, (v) => {
      this.change((s) => {
        s.data = { ...(s.data ?? {}), table: v };
      }, { key: "tableIndex" });
      reload();
    }, { min: 1, step: 1, placeholder: "1" });
    selectField(p, t("data.delimiter"), [["", t("ui.auto")], [",", ", (CSV)"], ["\t", "Tab (TSV)"], [";", ";"]], d.delimiter ?? "", (v) => {
      this.change((s) => {
        s.data = { ...(s.data ?? {}), delimiter: v || undefined };
      });
      reload();
    });
    toggleField(p, t("data.header"), d.header !== false, (v) => {
      this.change((s) => {
        s.data = { ...(s.data ?? {}), header: v ? undefined : false };
      });
      reload();
    });
    p.createDiv({ cls: "pe-panel-desc", text: t("data.fileHint") });
    const btns = p.createDiv({ cls: "pe-btn-row" });
    textButton(btns, "wand-2", t("data.autoSeries"), () => this.autoSeriesFromTable());
    textButton(btns, "download", t("data.embed"), () => {
      if (!this.table) return;
      const tbl = this.table;
      this.change((s) => {
        s.data = { columns: [...tbl.columns], rows: tbl.rows.map((r) => [...r]), missing: s.data?.missing };
      });
      this.gridModel = null;
      void this.loadTableData().then(() => this.renderPanel());
    });
    const previewHost = p.createDiv({ cls: "pe-file-preview" });
    this.renderFilePreview(previewHost);
  }

  private renderFilePreview(host: HTMLElement): void {
    host.empty();
    if (this.tableError) {
      host.createDiv({ cls: "pe-warning", text: this.tableError });
      return;
    }
    if (!this.table) return;
    const tbl = host.createEl("table", { cls: "pe-grid-table is-readonly" });
    const hr = tbl.createEl("thead").createEl("tr");
    for (const c of this.table.columns) hr.createEl("th", { text: c });
    const tb = tbl.createEl("tbody");
    for (const r of this.table.rows.slice(0, 50)) {
      const tr = tb.createEl("tr");
      for (let i = 0; i < this.table.columns.length; i++) tr.createEl("td", { text: r[i] === null || r[i] === undefined ? "" : String(r[i]) });
    }
    if (this.table.rows.length > 50) host.createDiv({ cls: "pe-grid-more", text: t("grid.truncated", { n: 50, total: this.table.rows.length }) });
  }

  private panelDataSeries(p: HTMLElement): void {
    const dataSeries = this.spec.series.map((s, i) => [s, i] as const).filter(([s]) => !isMath(s));
    if (dataSeries.length === 0) {
      p.createDiv({ cls: "pe-panel-desc", text: t("data.noSeries") });
      textButton(p, "plus", t("series.add"), () => {
        this.addDataSeries();
        this.dataSeriesIdx = this.spec.series.length - 1;
        this.renderPanel();
      });
      return;
    }
    if (this.dataSeriesIdx < 0 || isMath(this.spec.series[this.dataSeriesIdx] ?? {})) this.dataSeriesIdx = dataSeries[0][1];
    const idx = this.dataSeriesIdx;
    const s = this.spec.series[idx];
    selectField(p, t("data.targetSeries"), dataSeries.map(([x, i]) => [String(i), x.name ?? `${t("fig.series")} ${i + 1}`]), String(idx), (v) => {
      this.dataSeriesIdx = Number(v);
      this.renderPanel();
    });
    const type = effectiveSeriesType(this.spec, s);
    const roles = rolesFor(type);
    const all: Role[] = [...roles.required, ...roles.optional].filter((r) => r !== "color" && r !== "z");
    const used = all.filter((r) => roles.required.includes(r) || this.roleArray(s, r) !== undefined);
    if (used.length === 0) used.push("x", "y");
    // 表の列はX（項目）→ Y（値）→ その他の順に並べる
    const ROLE_ORDER: Role[] = ["labels", "x", "theta", "parents", "y", "values", "r", "size", "error", "errorMinus", "measure", "color", "z"];
    used.sort((a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b));
    const add = p.createDiv({ cls: "pe-btn-row" });
    for (const r of all.filter((r) => !used.includes(r))) {
      textButton(add, "plus", t(`role.${r}`), () => {
        this.change((sp) => {
          const target = sp.series[idx] as Record<string, unknown>;
          target[r] = [];
        }, { rerender: true });
      });
    }
    const cols = used;
    const n = Math.max(0, ...cols.map((r) => this.roleArray(s, r)?.length ?? 0));
    const rows: Cell[][] = Array.from({ length: n }, (_, i) => cols.map((r) => this.roleArray(s, r)?.[i] ?? null));
    const gm = new GridModel(cols.map((r) => t(`role.${r}`)), rows);
    gm.onChange(() => {
      const data = gm.trimmedRows();
      this.change((sp) => {
        const target = sp.series[idx] as Record<string, unknown>;
        cols.forEach((r, ci) => {
          const key = r === "color" ? "color_by" : r;
          target[key] = data.map((row) => (row[ci] === undefined ? null : row[ci]));
        });
      }, { key: `series-grid-${idx}` });
    });
    if (s.columns && Object.keys(s.columns).length) p.createDiv({ cls: "pe-warning", text: t("data.columnsOverride") });
    const grid = new DataGrid(p, gm, { editableHeader: false, allowColumnEdit: false, minRows: 12 });
    this.grids.push(grid);
  }

  private roleArray(s: SeriesSpec, r: Role): Cell[] | undefined {
    const key = (r === "color" ? "color_by" : r) as keyof SeriesSpec;
    const v = s[key];
    return Array.isArray(v) ? (v as Cell[]) : undefined;
  }

  /** Vault内のファイルを表に取り込む */
  private importFileIntoTable(): void {
    new FileSuggest(this.app, async (f) => {
      const text = await this.app.vault.cachedRead(f);
      let tbl: ParsedTable | undefined;
      if (f.extension === "md") tbl = parseMarkdownTables(text)[0];
      else tbl = parseCsv(text, f.extension === "tsv" ? "\t" : undefined);
      if (!tbl) {
        new Notice(t("msg.noTable"));
        return;
      }
      this.gridModel?.replaceAll(tbl.columns, tbl.rows);
      this.renderPanel();
    }).open();
  }

  /** PC上のCSV/TSVファイルを読み込む */
  private importLocalFile(): void {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".csv,.tsv,.txt,.md";
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      if (!f) return;
      const text = await f.text();
      const tbl = f.name.endsWith(".md") ? parseMarkdownTables(text)[0] : parseCsv(text, f.name.endsWith(".tsv") ? "\t" : undefined);
      if (!tbl) {
        new Notice(t("msg.noTable"));
        return;
      }
      this.gridModel?.replaceAll(tbl.columns, tbl.rows);
      this.renderPanel();
    });
    input.click();
  }

  /** 表の列からデータ系列を自動作成（1列目をX/カテゴリ、数値列をY） */
  private autoSeriesFromTable(): void {
    const tbl = this.table;
    if (!tbl || tbl.columns.length === 0) {
      new Notice(t("msg.noTable"));
      return;
    }
    const numericCols = tbl.columns.filter((_, ci) => {
      const vals = tbl.rows.map((r) => r[ci]).filter((v) => v !== null && v !== undefined);
      return vals.length > 0 && vals.every((v) => typeof v === "number");
    });
    const first = tbl.columns[0];
    const ys = tbl.columns.length > 1 ? numericCols.filter((c) => c !== first) : numericCols;
    const lv = ["labelValue"].length && ["pie", "donut", "funnel", "treemap", "radar", "waterfall", "pareto"].includes(this.spec.type);
    const vals = ["histogram", "box", "violin"].includes(this.spec.type);
    this.change((s) => {
      const kept = s.series.filter((x) => isMath(x));
      const created: SeriesSpec[] = (ys.length ? ys : [first]).map((col) => {
        const se: SeriesSpec = { id: newSeriesId(), name: col };
        if (lv) se.columns = { labels: first, values: col };
        else if (vals) se.columns = { values: col };
        else se.columns = tbl.columns.length > 1 ? { x: first, y: col } : { y: col };
        return se;
      });
      s.series = [...created, ...kept];
    }, { rerender: true });
    new Notice(t("msg.autoSeries", { n: ys.length || 1 }));
  }

  // ---------------------------------------------------- 系列
  private addDataSeries(): void {
    const cols = this.columnNames();
    const type = chartInfo(this.spec.type).seriesType;
    const se: SeriesSpec = { id: newSeriesId(), name: `${t("fig.series")} ${this.spec.series.length + 1}` };
    if (cols.length >= 2) {
      const lv = ["pie", "donut", "funnel", "treemap", "radar", "waterfall", "pareto"].includes(this.spec.type);
      se.columns = lv ? { labels: cols[0], values: cols[Math.min(this.spec.series.length + 1, cols.length - 1)] } : { x: cols[0], y: cols[Math.min(this.spec.series.length + 1, cols.length - 1)] };
    } else if (isMathSeries(type)) {
      se.type = "scatter";
      se.x = [0, 1, 2];
      se.y = [0, 1, 4];
    } else {
      const roles = rolesFor(type);
      if (roles.required.includes("labels")) {
        se.labels = ["A", "B", "C"];
        se.values = [1, 2, 3];
      } else if (roles.required.includes("values")) se.values = [1, 2, 2, 3];
      else {
        se.x = [1, 2, 3];
        se.y = [1, 2, 3];
      }
    }
    this.expanded.add(se.id!);
    this.change((s) => s.series.push(se), { rerender: true });
  }

  private panelSeries(): void {
    const p = this.panelEl;
    const bar = p.createDiv({ cls: "pe-btn-row" });
    textButton(bar, "plus", t("series.add"), () => this.addDataSeries());
    textButton(bar, "sigma", t("tb.addFormula"), () => {
      this.addFormula("function");
      this.showTab("formula");
    });
    if (this.spec.series.length === 0) p.createDiv({ cls: "pe-panel-desc", text: t("series.empty") });
    const list = p.createDiv({ cls: "pe-series-list" });
    let dragIdx = -1;
    this.spec.series.forEach((s, i) => {
      const id = s.id ?? (s.id = newSeriesId());
      const item = list.createDiv({ cls: "pe-series-item", attr: { draggable: "true" } });
      const type = effectiveSeriesType(this.spec, s);
      const color = s.color ?? resolvePalette(this.spec.layout?.palette)[i % resolvePalette(this.spec.layout?.palette).length];
      const head = item.createDiv({ cls: "pe-series-head" });
      const handle = head.createSpan({ cls: "pe-drag-handle", attr: { "aria-label": t("series.drag") } });
      setIcon(handle, "grip-vertical");
      head.createSpan({ cls: "pe-swatch" }).style.background = color;
      head.createSpan({ cls: "pe-series-name", text: s.name ?? s.expression ?? `${t("fig.series")} ${i + 1}` });
      head.createSpan({ cls: "pe-series-type", text: t(`stype.${type}`) });
      iconButton(head, s.visible === false ? "eye-off" : "eye", t("series.visible"), () => this.change((sp) => {
        sp.series[i].visible = sp.series[i].visible === false ? undefined : false;
      }, { rerender: true }));
      iconButton(head, "arrow-up", t("series.up"), () => this.moveSeries(i, i - 1));
      iconButton(head, "arrow-down", t("series.down"), () => this.moveSeries(i, i + 1));
      iconButton(head, "copy-plus", t("series.duplicate"), () => this.change((sp) => {
        const c = cloneSpec(sp.series[i]);
        c.id = newSeriesId();
        c.name = `${c.name ?? t("fig.series")} (2)`;
        sp.series.splice(i + 1, 0, c);
      }, { rerender: true }));
      iconButton(head, "trash-2", t("series.delete"), () => this.change((sp) => sp.series.splice(i, 1), { rerender: true }));
      const body = item.createDiv({ cls: "pe-series-body" });
      if (this.expanded.has(id)) item.addClass("is-open");
      head.addEventListener("click", (e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        if (this.expanded.has(id)) this.expanded.delete(id);
        else this.expanded.add(id);
        item.toggleClass("is-open", this.expanded.has(id));
        if (this.expanded.has(id) && body.childElementCount === 0) this.seriesBody(body, i);
      });
      if (this.expanded.has(id)) this.seriesBody(body, i);
      // ドラッグ＆ドロップで並べ替え
      item.addEventListener("dragstart", (e) => {
        dragIdx = i;
        item.addClass("is-dragging");
        e.dataTransfer?.setData("text/plain", String(i));
      });
      item.addEventListener("dragend", () => item.removeClass("is-dragging"));
      item.addEventListener("dragover", (e) => {
        e.preventDefault();
        item.addClass("is-dragover");
      });
      item.addEventListener("dragleave", () => item.removeClass("is-dragover"));
      item.addEventListener("drop", (e) => {
        e.preventDefault();
        item.removeClass("is-dragover");
        if (dragIdx >= 0 && dragIdx !== i) this.moveSeries(dragIdx, i);
        dragIdx = -1;
      });
    });
  }

  private moveSeries(from: number, to: number): void {
    if (to < 0 || to >= this.spec.series.length) return;
    this.change((s) => {
      const [it] = s.series.splice(from, 1);
      s.series.splice(to, 0, it);
    }, { rerender: true });
  }

  private seriesBody(body: HTMLElement, i: number): void {
    const s = this.spec.series[i];
    const key = (k: string) => `s${i}-${k}`;
    const set = <K extends keyof SeriesSpec>(k: K, v: SeriesSpec[K], rerender = false) => {
      this.change((sp) => {
        if (v === undefined) delete sp.series[i][k];
        else sp.series[i][k] = v;
      }, { key: key(String(k)), rerender });
    };
    textField(body, t("series.name"), s.name, (v) => set("name", v), { placeholder: s.expression });
    const domain = chartInfo(this.spec.type).domain;
    const allowed = ALL_SERIES_TYPES.filter((st) => seriesDomain(st) === domain || (domain === "cartesian" && seriesDomain(st) === "cartesian"));
    selectField(body, t("series.type"), [["", t("stype.auto")], ...allowed.map((st) => [st, t(`stype.${st}`)] as [string, string])], s.type ?? "", (v) => set("type", (v || undefined) as SeriesType | undefined, true));
    const type = effectiveSeriesType(this.spec, s);
    if (seriesDomain(type) === "cartesian") {
      selectField(body, t("series.axis"), [["y", t("series.axis.y")], ["y2", t("series.axis.y2")]], s.axis ?? "y", (v) => set("axis", v === "y2" ? "y2" : undefined));
    }
    // 列の割り当て
    if (!isMath(s)) {
      const cols = this.columnNames();
      const roles = rolesFor(type);
      const allRoles = [...roles.required, ...roles.optional];
      if (cols.length) {
        const sec = section(body, t("series.columns"));
        for (const r of allRoles) {
          const cur = s.columns?.[r];
          selectField(sec, t(`role.${r}`) + (roles.required.includes(r) ? " *" : ""), [["", t("series.inline")], ...cols.map((c) => [c, c] as [string, string])], cur === undefined ? "" : String(typeof cur === "number" ? cols[cur] ?? "" : cur), (v) => {
            this.change((sp) => {
              const se = sp.series[i];
              se.columns = { ...(se.columns ?? {}) };
              if (v) se.columns[r] = v;
              else delete se.columns[r];
              if (Object.keys(se.columns).length === 0) delete se.columns;
            });
          });
        }
      } else {
        body.createDiv({ cls: "pe-panel-desc", text: t("series.inlineHint") });
        textButton(body, "table", t("tab.data"), () => {
          this.dataSeriesIdx = i;
          this.showTab("data");
        });
      }
    }
    const st = section(body, t("series.style"));
    colorField(st, t("series.color"), s.color, (v) => set("color", v));
    rangeField(st, t("series.opacity"), s.opacity ?? 1, 0, 1, 0.05, (v) => set("opacity", v === 1 ? undefined : v));
    if (!["pie", "donut", "treemap", "funnel", "heatmap", "contour", "histogram"].includes(type)) {
      numField(st, t("series.lineWidth"), s.lineWidth, (v) => set("lineWidth", v), { min: 0, max: 20, placeholder: "2" });
      selectField(st, t("series.dash"), DASHES.map((d) => [d!, t(`dash.${d}`)] as [string, string]), s.dash ?? "solid", (v) => set("dash", v === "solid" ? undefined : (v as SeriesSpec["dash"])));
      selectField(st, t("series.marker"), [["", t("series.marker.none")], ...MARKERS.map((m) => [m, t(`marker.${m}`)] as [string, string])], s.marker?.symbol ?? "", (v) => set("marker", v ? { ...(s.marker ?? {}), symbol: v } : undefined));
      numField(st, t("series.markerSize"), s.marker?.size, (v) => set("marker", { symbol: s.marker?.symbol ?? "circle", ...(s.marker ?? {}), size: v }), { min: 1, max: 60, placeholder: "7" });
      toggleField(st, t("series.fill"), !!s.fill, (v) => set("fill", v || undefined));
    }
    toggleField(st, t("series.dataLabels"), !!s.dataLabels, (v) => set("dataLabels", v || undefined));
    if (type === "histogram") numField(st, t("series.bins"), s.bins, (v) => set("bins", v), { min: 1, max: 1000 });
    if (type === "heatmap" || type === "contour" || s.color_by || s.columns?.color) {
      selectField(st, t("series.colorscale"), COLORSCALES.map((c) => [c, c] as [string, string]), s.colorscale ?? "Viridis", (v) => set("colorscale", v));
    }
    if (type === "vector" || type === "vectorField") numField(st, t("series.scale"), s.scale, (v) => set("scale", v), { min: 0, placeholder: "1" });
  }

  // ---------------------------------------------------- 数式
  private addFormula(kind: SeriesType): void {
    const se: SeriesSpec = { id: newSeriesId(), name: undefined };
    switch (kind) {
      case "implicit":
        se.type = "implicit";
        se.expression = "x^2 + y^2 = 1";
        break;
      case "parametric":
        se.type = "parametric";
        se.xExpression = "cos(t)";
        se.yExpression = "sin(t)";
        se.domain = [0, 6.2832];
        break;
      case "piecewise":
        se.type = "piecewise";
        se.pieces = [{ expression: "-x", domain: [null, 0] }, { expression: "x^2", domain: [0, null] }];
        break;
      case "polar":
        se.type = "polar";
        se.expression = "r = 1 + cos(theta)";
        break;
      case "vectorField":
        se.type = "vectorField";
        se.uExpression = "-y";
        se.vExpression = "x";
        break;
      case "contour":
      case "heatmap":
        se.type = kind;
        se.expression = "z = sin(x)*cos(y)";
        break;
      default:
        se.type = "function";
        se.expression = "y = x^2";
    }
    this.expanded.add(se.id!);
    this.change((s) => s.series.push(se), { rerender: true });
  }

  private panelFormula(): void {
    const p = this.panelEl;
    const bar = p.createDiv({ cls: "pe-btn-row" });
    textButton(bar, "plus", t("formula.add"), (e) => {
      const m = new Menu();
      const kinds: SeriesType[] = ["function", "implicit", "parametric", "piecewise", "polar", "vectorField", "contour", "heatmap"];
      for (const k of kinds) m.addItem((it) => it.setTitle(t(`stype.${k}`)).onClick(() => this.addFormula(k)));
      m.showAtMouseEvent(e);
    });
    const ms = section(p, t("formula.settings"));
    selectField(ms, t("formula.angle"), [["rad", t("formula.rad")], ["deg", t("formula.deg")]], this.spec.math?.angle ?? "rad", (v) => this.change((s) => {
      s.math = { ...(s.math ?? {}), angle: v === "rad" ? undefined : v };
    }));
    numField(ms, t("formula.samples"), this.spec.math?.samples, (v) => this.change((s) => {
      s.math = { ...(s.math ?? {}), samples: v };
    }, { key: "msamples" }), { min: 10, max: 100000, placeholder: String(this.plugin.settings.defaultSamples) });
    ms.createDiv({ cls: "pe-panel-desc", text: t("formula.rangeHint") });

    // 変数・定数
    const vs = section(p, t("formula.variables"));
    vs.createDiv({ cls: "pe-panel-desc", text: t("formula.variablesHint") });
    const vars = this.spec.variables ?? {};
    const vt = vs.createDiv({ cls: "pe-var-table" });
    const hdr = vt.createDiv({ cls: "pe-var-row is-header" });
    for (const h of ["formula.varName", "formula.varValue", "formula.varMin", "formula.varMax", "formula.varStep", "formula.varSlider", ""]) hdr.createSpan({ text: h ? t(h) : "" });
    for (const [name, def] of Object.entries(vars)) {
      const r = vt.createDiv({ cls: "pe-var-row" });
      const d: VariableDef = typeof def === "object" && def !== null ? def : { value: typeof def === "number" ? def : Number(def) || 0 };
      const isExpr = typeof def === "string";
      const nameIn = r.createEl("input", { type: "text", cls: "pe-var-name" });
      nameIn.value = name;
      nameIn.addEventListener("change", () => {
        const nn = nameIn.value.trim();
        if (!/^[A-Za-z_]\w*$/.test(nn) || nn === name) {
          nameIn.value = name;
          return;
        }
        this.change((s) => {
          const out: Record<string, number | VariableDef> = {};
          for (const [k, v] of Object.entries(s.variables ?? {})) out[k === name ? nn : k] = v as VariableDef;
          s.variables = out;
        }, { rerender: true });
      });
      if (isExpr) {
        const ex = r.createEl("input", { type: "text" });
        ex.value = String(def);
        ex.addEventListener("input", () => this.change((s) => {
          s.variables![name] = ex.value as unknown as number;
        }, { key: `var-${name}` }));
        for (let k = 0; k < 4; k++) r.createSpan();
      } else {
        const upd = (patch: Partial<VariableDef>) => this.change((s) => {
          const cur = s.variables![name];
          const base: VariableDef = typeof cur === "object" && cur !== null ? { ...cur } : { value: typeof cur === "number" ? cur : 0 };
          const next = { ...base, ...patch };
          for (const k of Object.keys(next) as (keyof VariableDef)[]) if (next[k] === undefined) delete next[k];
          s.variables![name] = next.min === undefined && next.max === undefined && next.step === undefined && next.slider === undefined ? next.value : next;
        }, { key: `var-${name}-${Object.keys(patch)[0]}` });
        numInput(r, d.value, (v) => upd({ value: v ?? 0 }), { placeholder: "0" });
        numInput(r, d.min, (v) => upd({ min: v }), { placeholder: "-" });
        numInput(r, d.max, (v) => upd({ max: v }), { placeholder: "-" });
        numInput(r, d.step, (v) => upd({ step: v }), { placeholder: "-" });
        const cb = r.createEl("input", { type: "checkbox" });
        cb.checked = d.min !== undefined && d.max !== undefined && d.slider !== false;
        cb.addEventListener("change", () => {
          if (cb.checked) upd({ slider: undefined, min: d.min ?? Math.min(0, d.value), max: d.max ?? Math.max(10, d.value * 2 || 10) });
          else upd({ slider: false });
          this.renderPanel();
        });
      }
      iconButton(r, "trash-2", t("ui.delete"), () => this.change((s) => {
        delete s.variables![name];
        if (Object.keys(s.variables!).length === 0) delete s.variables;
      }, { rerender: true }));
    }
    textButton(vs, "plus", t("formula.addVar"), () => this.change((s) => {
      s.variables = { ...(s.variables ?? {}) };
      let n = "a";
      const used = new Set(Object.keys(s.variables));
      for (const c of "abcdkmnpqsuvw") if (!used.has(c)) {
        n = c;
        break;
      }
      s.variables[n] = { value: 1, min: 0, max: 10, step: 0.1 };
    }, { rerender: true }));

    // 数式一覧
    const list = p.createDiv({ cls: "pe-formula-list" });
    const maths = this.spec.series.map((s, i) => [s, i] as const).filter(([s]) => isMath(s));
    if (maths.length === 0) list.createDiv({ cls: "pe-panel-desc", text: t("formula.empty") });
    for (const [s, i] of maths) this.formulaItem(list, s, i);
    p.createDiv({ cls: "pe-panel-desc", text: t("formula.syntaxHint") });
  }

  private formulaItem(parent: HTMLElement, s: SeriesSpec, i: number): void {
    const item = parent.createDiv({ cls: "pe-formula-item" });
    const type = effectiveSeriesType(this.spec, s);
    const head = item.createDiv({ cls: "pe-series-head" });
    const color = s.color ?? resolvePalette(this.spec.layout?.palette)[i % resolvePalette(this.spec.layout?.palette).length];
    head.createSpan({ cls: "pe-swatch" }).style.background = color;
    selectInput(head, (["function", "implicit", "parametric", "piecewise", "polar", "vectorField", "contour", "heatmap"] as SeriesType[]).map((k) => [k, t(`stype.${k}`)] as [string, string]), type, (v) => this.change((sp) => {
      const se = sp.series[i];
      se.type = v as SeriesType;
      if (v === "parametric" && !se.xExpression) {
        se.xExpression = "cos(t)";
        se.yExpression = "sin(t)";
      }
      if (v === "vectorField" && !se.uExpression) {
        se.uExpression = "-y";
        se.vExpression = "x";
      }
      if (v === "piecewise" && !se.pieces) se.pieces = [{ expression: se.expression?.replace(/^\s*y\s*=/, "") ?? "x", domain: [null, 0] }, { expression: "x", domain: [0, null] }];
      if (["function", "implicit", "polar", "contour", "heatmap"].includes(v) && !se.expression) se.expression = v === "polar" ? "r = 1" : v === "implicit" ? "x^2 + y^2 = 1" : v === "function" ? "y = x" : "z = x*y";
    }, { rerender: true }));
    const nameIn = head.createEl("input", { type: "text", cls: "pe-formula-name" });
    nameIn.placeholder = t("series.name");
    nameIn.value = s.name ?? "";
    nameIn.addEventListener("input", () => this.change((sp) => {
      sp.series[i].name = nameIn.value || undefined;
    }, { key: `fname-${i}` }));
    colorInput(head, s.color, (v) => this.change((sp) => {
      sp.series[i].color = v;
    }, { key: `fcolor-${i}` }), color.startsWith("#") ? color : "#007C83");
    iconButton(head, s.visible === false ? "eye-off" : "eye", t("series.visible"), () => this.change((sp) => {
      sp.series[i].visible = sp.series[i].visible === false ? undefined : false;
    }, { rerender: true }));
    iconButton(head, "trash-2", t("series.delete"), () => this.change((sp) => sp.series.splice(i, 1), { rerender: true }));
    const body = item.createDiv({ cls: "pe-formula-body" });
    const exprInput = (label: string, field: "expression" | "xExpression" | "yExpression" | "uExpression" | "vExpression", ph: string) => {
      const c = row(body, label);
      new MathInput(c, (s[field] as string) ?? "", (v) => this.change((sp) => {
        sp.series[i][field] = v;
      }, { key: `${field}-${i}` }), { placeholder: ph, validate: field === "expression" });
    };
    switch (type) {
      case "parametric":
        exprInput("x(t) =", "xExpression", "cos(t)");
        exprInput("y(t) =", "yExpression", "sin(t)");
        break;
      case "vectorField":
        exprInput("u(x, y) =", "uExpression", "-y");
        exprInput("v(x, y) =", "vExpression", "x");
        break;
      case "piecewise":
        (s.pieces ?? []).forEach((pc, k) => {
          const pr = body.createDiv({ cls: "pe-piece" });
          const c = pr.createDiv({ cls: "pe-piece-expr" });
          new MathInput(c, pc.expression, (v) => this.change((sp) => {
            sp.series[i].pieces![k].expression = v;
          }, { key: `piece-${i}-${k}` }), { placeholder: "x^2" });
          const dom = pr.createDiv({ cls: "pe-piece-domain" });
          dom.createSpan({ text: t("formula.from") });
          numInput(dom, pc.domain?.[0], (v) => this.change((sp) => {
            const d = sp.series[i].pieces![k].domain ?? [null, null];
            sp.series[i].pieces![k].domain = [v ?? null, d[1]];
          }, { key: `pdom0-${i}-${k}` }), { placeholder: "-∞" });
          dom.createSpan({ text: t("formula.to") });
          numInput(dom, pc.domain?.[1], (v) => this.change((sp) => {
            const d = sp.series[i].pieces![k].domain ?? [null, null];
            sp.series[i].pieces![k].domain = [d[0], v ?? null];
          }, { key: `pdom1-${i}-${k}` }), { placeholder: "∞" });
          const when = dom.createEl("input", { type: "text", cls: "pe-piece-when" });
          when.placeholder = t("formula.when");
          when.value = pc.when ?? "";
          when.addEventListener("input", () => this.change((sp) => {
            sp.series[i].pieces![k].when = when.value || undefined;
          }, { key: `pwhen-${i}-${k}` }));
          iconButton(dom, "trash-2", t("ui.delete"), () => this.change((sp) => sp.series[i].pieces!.splice(k, 1), { rerender: true }));
        });
        textButton(body, "plus", t("formula.addPiece"), () => this.change((sp) => {
          sp.series[i].pieces = [...(sp.series[i].pieces ?? []), { expression: "x", domain: [null, null] }];
        }, { rerender: true }));
        break;
      case "polar":
        exprInput("r(θ) =", "expression", "r = 1 + cos(theta)");
        break;
      case "implicit":
        exprInput("F(x, y) = 0", "expression", "x^2 + y^2 = 1");
        break;
      case "contour":
      case "heatmap":
        exprInput("z(x, y) =", "expression", "z = sin(x)*cos(y)");
        break;
      default:
        exprInput("y = f(x)", "expression", "y = sin(x)");
    }
    const opt = body.createDiv({ cls: "pe-formula-opts" });
    const paramLabel = type === "parametric" ? "t" : type === "polar" ? "θ" : "x";
    if (["function", "parametric", "piecewise", "polar"].includes(type)) {
      const dr = row(opt, t("formula.domain", { v: paramLabel }));
      numInput(dr, s.domain?.[0], (v) => this.change((sp) => {
        const d = sp.series[i].domain ?? [null, null];
        sp.series[i].domain = [v ?? null, d[1]];
        if (sp.series[i].domain!.every((x) => x === null)) delete sp.series[i].domain;
      }, { key: `dom0-${i}` }), { placeholder: t("ui.auto") });
      dr.createSpan({ text: "〜" });
      numInput(dr, s.domain?.[1], (v) => this.change((sp) => {
        const d = sp.series[i].domain ?? [null, null];
        sp.series[i].domain = [d[0], v ?? null];
        if (sp.series[i].domain!.every((x) => x === null)) delete sp.series[i].domain;
      }, { key: `dom1-${i}` }), { placeholder: t("ui.auto") });
      numField(opt, t("formula.samplesSeries"), s.samples, (v) => this.change((sp) => {
        sp.series[i].samples = v;
      }, { key: `samp-${i}` }), { min: 2, max: 100000 });
      numField(opt, t("formula.step"), s.step, (v) => this.change((sp) => {
        sp.series[i].step = v;
      }, { key: `step-${i}` }), { min: 0 });
    } else {
      numField(opt, t("formula.grid"), s.grid, (v) => this.change((sp) => {
        sp.series[i].grid = v;
      }, { key: `grid-${i}` }), { min: 3, max: 400 });
    }
    numField(opt, t("series.lineWidth"), s.lineWidth, (v) => this.change((sp) => {
      sp.series[i].lineWidth = v;
    }, { key: `lw-${i}` }), { min: 0, max: 20, placeholder: "2" });
    selectField(opt, t("series.dash"), DASHES.map((d) => [d!, t(`dash.${d}`)] as [string, string]), s.dash ?? "solid", (v) => this.change((sp) => {
      sp.series[i].dash = v === "solid" ? undefined : (v as SeriesSpec["dash"]);
    }));
    if (seriesDomain(type) === "cartesian" && !["contour", "heatmap"].includes(type)) {
      selectField(opt, t("series.axis"), [["y", t("series.axis.y")], ["y2", t("series.axis.y2")]], s.axis ?? "y", (v) => this.change((sp) => {
        sp.series[i].axis = v === "y2" ? "y2" : undefined;
      }));
    }
    if (type === "contour" || type === "heatmap") selectField(opt, t("series.colorscale"), COLORSCALES.map((c) => [c, c] as [string, string]), s.colorscale ?? "Viridis", (v) => this.change((sp) => {
      sp.series[i].colorscale = v;
    }));
    if (type === "vectorField") numField(opt, t("series.scale"), s.scale, (v) => this.change((sp) => {
      sp.series[i].scale = v;
    }, { key: `scale-${i}` }), { min: 0, placeholder: "1" });
  }

  // ---------------------------------------------------- 軸
  private panelAxes(): void {
    const p = this.panelEl;
    if (this.spec.type === "bar") p.createDiv({ cls: "pe-panel-desc", text: t("axes.barHint") });
    const axis = (key: "xAxis" | "yAxis" | "y2Axis", title: string, collapsed = false) => {
      const body = section(p, title, { collapsed });
      const a: AxisSpec = this.spec[key] ?? {};
      const set = <K extends keyof AxisSpec>(k: K, v: AxisSpec[K], rerender = false) => this.change((s) => {
        const cur: AxisSpec = { ...(s[key] ?? {}) };
        if (v === undefined || v === "") delete cur[k];
        else cur[k] = v;
        if (Object.keys(cur).length) s[key] = cur;
        else delete s[key];
      }, { key: `${key}-${String(k)}`, rerender });
      textField(body, t("axes.title"), a.title, (v) => set("title", v));
      textField(body, t("axes.unit"), a.unit, (v) => set("unit", v), { placeholder: "mm, N, ℃ …" });
      selectField(body, t("axes.scale"), [["linear", t("axes.linear")], ["log", t("axes.log")], ["date", t("axes.date")], ["category", t("axes.category")]], a.scale ?? "linear", (v) => set("scale", v === "linear" ? undefined : v, true));
      const isDate = a.scale === "date";
      const rr = row(body, t("axes.range"), t("axes.rangeHint"));
      if (isDate) {
        const mi = rr.createEl("input", { type: "text", attr: { placeholder: "2024-01-01" } });
        mi.value = a.min === undefined || a.min === null ? "" : String(a.min);
        mi.addEventListener("input", () => set("min", mi.value || undefined));
        rr.createSpan({ text: "〜" });
        const ma = rr.createEl("input", { type: "text", attr: { placeholder: "2024-12-31" } });
        ma.value = a.max === undefined || a.max === null ? "" : String(a.max);
        ma.addEventListener("input", () => set("max", ma.value || undefined));
        textField(body, t("axes.dateFormat"), a.dateFormat, (v) => set("dateFormat", v), { placeholder: "%Y-%m-%d" });
      } else {
        numInput(rr, typeof a.min === "number" ? a.min : undefined, (v) => set("min", v), { placeholder: t("ui.auto") });
        rr.createSpan({ text: "〜" });
        numInput(rr, typeof a.max === "number" ? a.max : undefined, (v) => set("max", v), { placeholder: t("ui.auto") });
      }
      toggleField(body, t("axes.auto"), a.auto === true, (v) => set("auto", v || undefined), t("axes.autoHint"));
      numField(body, t("axes.dtick"), a.dtick, (v) => set("dtick", v), { min: 0, hint: a.scale === "log" ? t("axes.logTickHint") : undefined });
      numField(body, t("axes.minorDtick"), a.minorDtick, (v) => set("minorDtick", v), { min: 0 });
      numField(body, t("axes.decimals"), a.decimals, (v) => set("decimals", v === undefined ? undefined : Math.floor(v)), { min: 0, max: 10 });
      toggleField(body, t("axes.reverse"), !!a.reverse, (v) => set("reverse", v || undefined));
      toggleField(body, t("axes.grid"), a.grid ?? this.spec.layout?.grid ?? true, (v) => set("grid", v));
      toggleField(body, t("axes.minorGrid"), !!a.minorGrid, (v) => set("minorGrid", v || undefined));
      toggleField(body, t("axes.zeroline"), a.zeroline ?? true, (v) => set("zeroline", v ? undefined : false));
    };
    axis("xAxis", t("axes.x"));
    axis("yAxis", t("axes.y"));
    const hasY2 = this.spec.series.some((s) => s.axis === "y2") || !!this.spec.y2Axis || this.spec.type === "pareto";
    axis("y2Axis", t("axes.y2"), !hasY2);
    const g = section(p, t("axes.general"));
    const L = this.spec.layout ?? {};
    const setL = (k: "equalAspect" | "originAxes", v: boolean) => this.change((s) => {
      s.layout = { ...(s.layout ?? {}), [k]: v || undefined };
    });
    toggleField(g, t("axes.equal"), !!L.equalAspect, (v) => setL("equalAspect", v), t("axes.equalHint"));
    toggleField(g, t("axes.origin"), !!L.originAxes, (v) => setL("originAxes", v));
  }

  // ---------------------------------------------------- 外観
  private panelAppearance(): void {
    const p = this.panelEl;
    const L = this.spec.layout ?? {};
    const setL = <K extends keyof NonNullable<PlotSpec["layout"]>>(k: K, v: NonNullable<PlotSpec["layout"]>[K], rerender = false) => this.change((s) => {
      const l = { ...(s.layout ?? {}) };
      if (v === undefined) delete l[k];
      else l[k] = v;
      if (Object.keys(l).length) s.layout = l;
      else delete s.layout;
    }, { key: `layout-${String(k)}`, rerender });
    const tt = section(p, t("app.titles"));
    textField(tt, t("app.title"), this.spec.title, (v) => this.change((s) => {
      s.title = v;
    }, { key: "title" }));
    textField(tt, t("app.subtitle"), this.spec.subtitle, (v) => this.change((s) => {
      s.subtitle = v;
    }, { key: "subtitle" }));
    numField(tt, t("app.titleFontSize"), L.titleFontSize, (v) => setL("titleFontSize", v), { min: 6, max: 72 });
    const ft = section(p, t("app.font"));
    numField(ft, t("app.fontSize"), L.fontSize, (v) => setL("fontSize", v), { min: 6, max: 48, placeholder: "13" });
    colorField(ft, t("app.fontColor"), L.fontColor, (v) => setL("fontColor", v), "#333333");
    const bg = section(p, t("app.colors"));
    colorField(bg, t("app.background"), L.background, (v) => setL("background", v), "#ffffff");
    colorField(bg, t("app.plotBackground"), L.plotBackground, (v) => setL("plotBackground", v), "#ffffff");
    const pal = row(bg, t("app.palette"));
    const curPal = typeof L.palette === "string" ? L.palette : Array.isArray(L.palette) ? "custom" : "default";
    selectInput(pal, [...PALETTE_NAMES.map((n) => [n, t(`palette.${n}`)] as [string, string]), ["custom", t("palette.custom")]], curPal, (v) => {
      if (v === "custom") setL("palette", [...resolvePalette(L.palette)], true);
      else setL("palette", v === "default" ? undefined : v, true);
    });
    const sw = bg.createDiv({ cls: "pe-palette-swatches" });
    resolvePalette(L.palette).forEach((c, k) => {
      if (Array.isArray(L.palette)) {
        const inp = sw.createEl("input", { type: "color" });
        inp.value = /^#[0-9a-f]{6}$/i.test(c) ? c : "#888888";
        inp.addEventListener("input", () => this.change((s) => {
          const arr = [...(s.layout!.palette as string[])];
          arr[k] = inp.value;
          s.layout!.palette = arr;
        }, { key: `pal-${k}` }));
      } else sw.createSpan({ cls: "pe-swatch" }).style.background = c;
    });
    for (const name of PALETTE_NAMES) void PALETTES[name];

    const lg = section(p, t("app.legend"));
    selectField(lg, t("app.legendShow"), [["auto", t("ui.auto")], ["show", t("ui.show")], ["hide", t("ui.hide")]], L.legend === undefined ? "auto" : L.legend ? "show" : "hide", (v) => setL("legend", v === "auto" ? undefined : v === "show"));
    selectField(lg, t("app.legendPos"), [["right", t("pos.right")], ["top", t("pos.top")], ["bottom", t("pos.bottom")], ["left", t("pos.left")], ["inside", t("pos.inside")]], L.legendPosition ?? "right", (v) => setL("legendPosition", v === "right" ? undefined : v));

    const sz = section(p, t("app.size"));
    const wr = row(sz, t("app.width"), t("app.widthHint"));
    const wIn = wr.createEl("input", { type: "text" });
    wIn.placeholder = "100%";
    wIn.value = L.width === undefined ? "" : String(L.width);
    wIn.addEventListener("input", () => {
      const v = wIn.value.trim();
      if (v === "") setL("width", undefined);
      else if (/^\d+(\.\d+)?%$/.test(v)) setL("width", v);
      else if (Number.isFinite(Number(v)) && Number(v) >= 100) setL("width", Number(v));
    });
    numField(sz, t("app.height"), L.height, (v) => setL("height", v), { min: 100, max: 4000, placeholder: String(this.plugin.settings.defaultHeight) });
    numField(sz, t("app.aspect"), L.aspectRatio, (v) => setL("aspectRatio", v), { min: 0.1, max: 10, hint: t("app.aspectHint") });
    const mr = row(sz, t("app.margin"));
    for (const side of ["l", "r", "t", "b"] as const) {
      mr.createSpan({ text: t(`app.margin.${side}`), cls: "pe-margin-label" });
      numInput(mr, L.margin?.[side], (v) => this.change((s) => {
        const l = { ...(s.layout ?? {}) };
        const m = { ...(l.margin ?? {}) };
        if (v === undefined) delete m[side];
        else m[side] = v;
        l.margin = Object.keys(m).length ? m : undefined;
        s.layout = l;
      }, { key: `margin-${side}` }), { min: 0, max: 400 });
    }
    const misc = section(p, t("app.misc"));
    toggleField(misc, t("app.border"), !!L.border, (v) => setL("border", v || undefined));
    toggleField(misc, t("app.grid"), L.grid ?? true, (v) => setL("grid", v ? undefined : false));
    if (["pie", "donut"].includes(this.spec.type)) rangeField(misc, t("app.hole"), L.hole ?? (this.spec.type === "donut" ? 0.45 : 0), 0, 0.9, 0.05, (v) => setL("hole", v));
    if (["column", "groupedColumn", "stackedColumn", "percentColumn", "combo", "bar", "area"].includes(this.spec.type)) {
      selectField(misc, t("app.barMode"), [["", t("ui.auto")], ["group", t("barmode.group")], ["stack", t("barmode.stack")], ["percent", t("barmode.percent")], ["overlay", t("barmode.overlay")]], L.barMode ?? "", (v) => setL("barMode", (v || undefined) as "group" | undefined));
    }
    toggleField(misc, t("app.toolbar"), L.toolbar !== false, (v) => setL("toolbar", v ? undefined : false));
    textButton(p, "rotate-ccw", t("app.reset"), () => this.change((s) => {
      delete s.layout;
      delete s.subtitle;
    }, { rerender: true }), "mod-warning");
  }

  // ---------------------------------------------------- 解析
  private panelAnalysis(): void {
    const p = this.panelEl;
    p.createDiv({ cls: "pe-panel-desc", text: t("an.desc") });
    const dataSeries = this.spec.series.map((s, i) => [s, i] as const).filter(([s]) => !isMath(s) && ["line", "scatter", "column", "bar", "area", "errorbar", "bubble"].includes(effectiveSeriesType(this.spec, s)));
    for (const [s, i] of dataSeries) {
      const body = section(p, `${t("an.series")}: ${s.name ?? `${t("fig.series")} ${i + 1}`}`);
      const stats = body.createDiv({ cls: "pe-check-row" });
      for (const k of ["mean", "max", "min", "std"] as StatKind[]) {
        const lab = stats.createEl("label");
        const cb = lab.createEl("input", { type: "checkbox" });
        cb.checked = !!s.stats?.includes(k);
        lab.appendText(" " + t(`an.stat.${k}`));
        cb.addEventListener("change", () => this.change((sp) => {
          const set = new Set(sp.series[i].stats ?? []);
          if (cb.checked) set.add(k);
          else set.delete(k);
          sp.series[i].stats = set.size ? [...set] : undefined;
        }));
      }
      (s.trendlines ?? []).forEach((tl, k) => {
        const r = body.createDiv({ cls: "pe-trend-row" });
        selectInput(r, (["linear", "polynomial", "exponential", "logarithmic", "power", "movingAverage"] as TrendType[]).map((x) => [x, t(`fig.trend.${x}`)] as [string, string]), tl.type, (v) => this.change((sp) => {
          sp.series[i].trendlines![k].type = v as TrendType;
        }, { rerender: true }));
        if (tl.type === "polynomial") {
          r.createSpan({ text: t("an.order") });
          numInput(r, tl.order ?? 2, (v) => this.change((sp) => {
            sp.series[i].trendlines![k].order = v;
          }, { key: `ord-${i}-${k}` }), { min: 2, max: 6 });
        }
        if (tl.type === "movingAverage") {
          r.createSpan({ text: t("an.period") });
          numInput(r, tl.period ?? 3, (v) => this.change((sp) => {
            sp.series[i].trendlines![k].period = v;
          }, { key: `per-${i}-${k}` }), { min: 2, max: 1000 });
        } else {
          const l1 = r.createEl("label");
          const c1 = l1.createEl("input", { type: "checkbox" });
          c1.checked = tl.showEquation !== false;
          l1.appendText(" " + t("an.showEq"));
          c1.addEventListener("change", () => this.change((sp) => {
            sp.series[i].trendlines![k].showEquation = c1.checked ? undefined : false;
          }));
          const l2 = r.createEl("label");
          const c2 = l2.createEl("input", { type: "checkbox" });
          c2.checked = tl.showR2 !== false;
          l2.appendText(" R²");
          c2.addEventListener("change", () => this.change((sp) => {
            sp.series[i].trendlines![k].showR2 = c2.checked ? undefined : false;
          }));
        }
        colorInput(r, tl.color, (v) => this.change((sp) => {
          sp.series[i].trendlines![k].color = v;
        }, { key: `tc-${i}-${k}` }));
        iconButton(r, "trash-2", t("ui.delete"), () => this.change((sp) => {
          sp.series[i].trendlines!.splice(k, 1);
          if (!sp.series[i].trendlines!.length) delete sp.series[i].trendlines;
        }, { rerender: true }));
      });
      textButton(body, "trending-up", t("an.addTrend"), () => this.change((sp) => {
        sp.series[i].trendlines = [...(sp.series[i].trendlines ?? []), { type: "linear" }];
      }, { rerender: true }));
    }
    if (dataSeries.length === 0) p.createDiv({ cls: "pe-panel-desc", text: t("an.noSeries") });

    // 基準線
    const rl = section(p, t("an.refLines"));
    (this.spec.referenceLines ?? []).forEach((l, k) => {
      const r = rl.createDiv({ cls: "pe-trend-row" });
      selectInput(r, [["reference", t("an.kind.reference")], ["upper", t("an.kind.upper")], ["lower", t("an.kind.lower")]], l.kind ?? "reference", (v) => this.change((s) => {
        s.referenceLines![k].kind = v as "reference";
      }));
      selectInput(r, [["y", "Y"], ["x", "X"], ["y2", "Y2"]], l.axis ?? "y", (v) => this.change((s) => {
        s.referenceLines![k].axis = v === "y" ? undefined : (v as "x");
      }));
      numInput(r, l.value, (v) => this.change((s) => {
        if (v !== undefined) s.referenceLines![k].value = v;
      }, { key: `rl-${k}` }), { placeholder: "0" });
      const lab = r.createEl("input", { type: "text", attr: { placeholder: t("an.label") } });
      lab.value = l.label ?? "";
      lab.addEventListener("input", () => this.change((s) => {
        s.referenceLines![k].label = lab.value || undefined;
      }, { key: `rll-${k}` }));
      colorInput(r, l.color, (v) => this.change((s) => {
        s.referenceLines![k].color = v;
      }, { key: `rlc-${k}` }), "#D35400");
      iconButton(r, "trash-2", t("ui.delete"), () => this.change((s) => {
        s.referenceLines!.splice(k, 1);
        if (!s.referenceLines!.length) delete s.referenceLines;
      }, { rerender: true }));
    });
    const rlb = rl.createDiv({ cls: "pe-btn-row" });
    textButton(rlb, "plus", t("an.addRef"), () => this.change((s) => {
      s.referenceLines = [...(s.referenceLines ?? []), { value: 0 }];
    }, { rerender: true }));
    textButton(rlb, "plus", t("an.addLimits"), () => this.change((s) => {
      const ys = s.series.flatMap((x) => toNumbers(x.y ?? x.values ?? [])).filter((v): v is number => v !== null);
      const hi = ys.length ? Math.max(...ys) : 1;
      const lo = ys.length ? Math.min(...ys) : 0;
      s.referenceLines = [...(s.referenceLines ?? []), { value: hi, kind: "upper" }, { value: lo, kind: "lower" }];
    }, { rerender: true }));

    // 許容範囲の帯
    const bd = section(p, t("an.bands"));
    (this.spec.bands ?? []).forEach((b, k) => {
      const r = bd.createDiv({ cls: "pe-trend-row" });
      selectInput(r, [["y", "Y"], ["x", "X"], ["y2", "Y2"]], b.axis ?? "y", (v) => this.change((s) => {
        s.bands![k].axis = v === "y" ? undefined : (v as "x");
      }));
      numInput(r, b.from, (v) => this.change((s) => {
        if (v !== undefined) s.bands![k].from = v;
      }, { key: `bf-${k}` }));
      r.createSpan({ text: "〜" });
      numInput(r, b.to, (v) => this.change((s) => {
        if (v !== undefined) s.bands![k].to = v;
      }, { key: `bt-${k}` }));
      const lab = r.createEl("input", { type: "text", attr: { placeholder: t("an.label") } });
      lab.value = b.label ?? "";
      lab.addEventListener("input", () => this.change((s) => {
        s.bands![k].label = lab.value || undefined;
      }, { key: `bl-${k}` }));
      colorInput(r, b.color, (v) => this.change((s) => {
        s.bands![k].color = v;
      }, { key: `bc-${k}` }), "#27AE60");
      iconButton(r, "trash-2", t("ui.delete"), () => this.change((s) => {
        s.bands!.splice(k, 1);
        if (!s.bands!.length) delete s.bands;
      }, { rerender: true }));
    });
    textButton(bd, "plus", t("an.addBand"), () => this.change((s) => {
      s.bands = [...(s.bands ?? []), { from: 0, to: 1, label: t("an.tolerance") }];
    }, { rerender: true }));

    // 注釈
    const an = section(p, t("an.annotations"));
    (this.spec.annotations ?? []).forEach((a, k) => {
      const r = an.createDiv({ cls: "pe-trend-row" });
      r.createSpan({ text: "x" });
      const xi = r.createEl("input", { type: "text", cls: "pe-num" });
      xi.value = String(a.x);
      xi.addEventListener("input", () => this.change((s) => {
        const n = Number(xi.value);
        s.annotations![k].x = xi.value.trim() !== "" && Number.isFinite(n) ? n : xi.value;
      }, { key: `ax-${k}` }));
      r.createSpan({ text: "y" });
      const yi = r.createEl("input", { type: "text", cls: "pe-num" });
      yi.value = String(a.y);
      yi.addEventListener("input", () => this.change((s) => {
        const n = Number(yi.value);
        s.annotations![k].y = yi.value.trim() !== "" && Number.isFinite(n) ? n : yi.value;
      }, { key: `ay-${k}` }));
      const ti = r.createEl("input", { type: "text", attr: { placeholder: t("an.text") } });
      ti.value = a.text;
      ti.addEventListener("input", () => this.change((s) => {
        s.annotations![k].text = ti.value;
      }, { key: `at-${k}` }));
      iconButton(r, "trash-2", t("ui.delete"), () => this.change((s) => {
        s.annotations!.splice(k, 1);
        if (!s.annotations!.length) delete s.annotations;
      }, { rerender: true }));
    });
    textButton(an, "plus", t("an.addAnnotation"), () => this.change((s) => {
      s.annotations = [...(s.annotations ?? []), { x: 0, y: 0, text: t("an.note") }];
    }, { rerender: true }));
    const info = section(p, t("an.info"));
    for (const line of this.figure?.info ?? []) info.createDiv({ cls: "pe-info-line", text: line });
    if (!this.figure?.info.length) info.createDiv({ cls: "pe-panel-desc", text: t("an.infoEmpty") });
  }

  // ---------------------------------------------------- ソース
  private sourceArea: HTMLTextAreaElement | null = null;
  private sourceFormat: "yaml" | "json" = "yaml";

  private panelSource(): void {
    const p = this.panelEl;
    p.createDiv({ cls: "pe-panel-desc", text: t("src.desc") });
    selectField(p, t("src.format"), [["yaml", "YAML"], ["json", "JSON"]], this.sourceFormat, (v) => {
      this.sourceFormat = v;
      this.updateSourceText();
    });
    const area = p.createEl("textarea", { cls: "pe-source", attr: { spellcheck: "false" } });
    this.sourceArea = area;
    const err = p.createDiv({ cls: "pe-source-error" });
    this.updateSourceText();
    const apply = debounce(() => {
      try {
        const r = parseSpec(area.value);
        err.setText(r.warnings.join("\n"));
        err.toggleClass("is-warning", r.warnings.length > 0);
        this.change((s) => {
          Object.keys(s).forEach((k) => delete (s as unknown as Record<string, unknown>)[k]);
          Object.assign(s, r.spec);
        }, { key: "source" });
        this.gridModel = null;
        void this.loadTableData().then(() => this.refreshPreview());
      } catch (e) {
        err.setText(e instanceof Error ? e.message : String(e));
        err.removeClass("is-warning");
      }
    }, 400, true);
    area.addEventListener("input", () => {
      area.dataset.editing = "1";
      apply();
    });
    area.addEventListener("blur", () => delete area.dataset.editing);
    area.addEventListener("keydown", (e) => {
      if (e.key === "Tab") {
        e.preventDefault();
        const st = area.selectionStart;
        area.setRangeText("  ", st, area.selectionEnd, "end");
        apply();
      }
    });
  }

  private updateSourceText(): void {
    if (!this.sourceArea || this.sourceArea.dataset.editing) return;
    this.sourceArea.value = this.sourceFormat === "json" ? serializeSpecJson(this.spec) : serializeSpec(this.spec);
  }

  // ---------------------------------------------------- エクスポート
  private exportContext(): ExportContext {
    return {
      app: this.app,
      notePath: this.opts.ref.sourcePath,
      folder: this.plugin.settings.exportFolder,
      scale: this.plugin.settings.exportScale,
      spec: this.spec,
      gd: this.gd,
      traces: this.figure?.data ?? [],
      table: this.table,
      background: readTheme(this.modalEl, true).background,
    };
  }

  private panelExport(): void {
    const p = this.panelEl;
    p.createDiv({ cls: "pe-panel-desc", text: t("exp.desc") });
    const files = section(p, t("exp.toVault"));
    const fr = files.createDiv({ cls: "pe-btn-row" });
    const fmts: [ExportFormat, string, string][] = [["png", "image", "PNG"], ["svg", "image", "SVG"], ["csv", "sheet", "CSV"], ["yaml", "file-code", "YAML"], ["json", "braces", "JSON"]];
    for (const [f, icon, label] of fmts) textButton(fr, icon, label, () => void exportToVault(this.exportContext(), f));
    selectField(files, t("set.exportScale"), [["1", "1x"], ["2", "2x"], ["3", "3x"], ["4", "4x"]], String(this.plugin.settings.exportScale), async (v) => {
      this.plugin.settings.exportScale = Number(v);
      await this.plugin.saveSettings();
    });
    const cp = section(p, t("exp.clipboard"));
    const cr = cp.createDiv({ cls: "pe-btn-row" });
    textButton(cr, "image", t("exp.copyImage"), () => void copyImage(this.exportContext()));
    textButton(cr, "table", t("exp.copyData"), () => void copyText(dataAsDelimited(this.exportContext(), "\t")));
    textButton(cr, "file-code", t("exp.copyYaml"), () => void copyText(serializeSpec(this.spec)));
    textButton(cr, "braces", t("exp.copyJson"), () => void copyText(serializeSpecJson(this.spec)));
  }
}

/** Vault内のCSV/TSV/Markdownファイル選択 */
class FileSuggest extends FuzzySuggestModal<TFile> {
  constructor(app: App, private onPick: (f: TFile) => void) {
    super(app);
    this.setPlaceholder(t("data.pickFile"));
  }

  getItems(): TFile[] {
    return this.app.vault.getFiles().filter((f) => ["csv", "tsv", "md", "txt"].includes(f.extension.toLowerCase()));
  }

  getItemText(f: TFile): string {
    return f.path;
  }

  onChooseItem(f: TFile): void {
    this.onPick(f);
  }
}

export type { ChartType };
