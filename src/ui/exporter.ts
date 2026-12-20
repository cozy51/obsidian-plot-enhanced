/**
 * エクスポート（PNG / SVG / CSV / YAML / JSON）とクリップボードへのコピー。
 * ファイルはVault内（設定のフォルダ、未設定時はノートと同じフォルダ）に保存する。
 */
import { Notice, normalizePath, type App } from "obsidian";
import { getPlotly } from "../render/plotly";
import { toDelimited } from "../core/table";
import { serializeSpec, serializeSpecJson } from "../core/spec";
import type { Cell, PlotSpec } from "../core/types";
import type { Trace } from "../core/figure";
import { t } from "../i18n";

export type ExportFormat = "png" | "svg" | "csv" | "yaml" | "json";

export interface ExportContext {
  app: App;
  notePath: string;
  folder: string;
  scale: number;
  spec: PlotSpec;
  /** 描画済みの Plotly 要素 */
  gd: HTMLElement | null;
  /** 現在の図のデータ（CSV出力用） */
  traces: Trace[];
  /** 共有データ表 */
  table: { columns: string[]; rows: Cell[][] } | null;
  /** 画像出力時の背景色 */
  background: string;
}

function baseName(spec: PlotSpec, notePath: string): string {
  const note = notePath.split("/").pop()?.replace(/\.md$/, "") ?? "plot";
  const title = (spec.title ?? "").replace(/[\\/:*?"<>|#^[\]]/g, "").trim().slice(0, 40);
  const stamp = window.moment ? window.moment().format("YYYYMMDD-HHmmss") : String(Date.now());
  return `${title || note}-${stamp}`;
}

async function uniquePath(app: App, folder: string, name: string, ext: string): Promise<string> {
  const dir = folder ? normalizePath(folder) : "";
  if (dir && !app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir).catch(() => undefined);
  let p = normalizePath(`${dir ? dir + "/" : ""}${name}.${ext}`);
  let i = 1;
  while (app.vault.getAbstractFileByPath(p)) p = normalizePath(`${dir ? dir + "/" : ""}${name}-${i++}.${ext}`);
  return p;
}

function dataUrlToBytes(url: string): ArrayBuffer {
  const b64 = url.slice(url.indexOf(",") + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** 画像を生成（背景を不透明にして出力） */
export async function renderImage(ctx: ExportContext, format: "png" | "svg"): Promise<string> {
  if (!ctx.gd) throw new Error("no plot");
  const gd = ctx.gd as HTMLElement & { layout?: Record<string, unknown>; data?: unknown[] };
  const w = gd.clientWidth || 800;
  const h = gd.clientHeight || 400;
  const layout = gd.layout ?? {};
  const prevPaper = layout.paper_bgcolor;
  const prevPlot = layout.plot_bgcolor;
  const Plotly = await getPlotly();
  const transparent = (c: unknown) => !c || c === "rgba(0,0,0,0)" || c === "transparent";
  try {
    if (transparent(prevPaper) || transparent(prevPlot)) {
      await Plotly.relayout(gd, {
        paper_bgcolor: transparent(prevPaper) ? ctx.background : prevPaper,
        plot_bgcolor: transparent(prevPlot) ? ctx.background : prevPlot,
      });
    }
    return await Plotly.toImage(gd, { format, width: w, height: h, scale: format === "png" ? ctx.scale : 1 });
  } finally {
    if (transparent(prevPaper) || transparent(prevPlot)) await Plotly.relayout(gd, { paper_bgcolor: prevPaper, plot_bgcolor: prevPlot });
  }
}

/** 図のデータを表形式へ（数式系列はサンプリング結果を出力） */
export function tracesToTable(traces: Trace[]): { columns: string[]; rows: Cell[][] } {
  const cols: { name: string; values: Cell[] }[] = [];
  traces.forEach((tr, i) => {
    const name = String(tr.name ?? `trace${i + 1}`).replace(/<br>.*/, "");
    const pick = (k: string) => (Array.isArray(tr[k]) ? (tr[k] as Cell[]) : null);
    if (tr.type === "pie" || tr.type === "treemap") {
      const labels = pick("labels");
      const values = pick("values");
      if (labels) cols.push({ name: `${name} label`, values: labels });
      if (values) cols.push({ name: `${name} value`, values });
      return;
    }
    if (tr.type === "scatterpolar") {
      const r = pick("r");
      const th = pick("theta");
      if (th) cols.push({ name: `${name} θ`, values: th });
      if (r) cols.push({ name: `${name} r`, values: r });
      return;
    }
    if (tr.type === "heatmap" || tr.type === "contour") {
      const z = tr.z as Cell[][] | undefined;
      if (z) z.forEach((row, j) => cols.push({ name: `${name} z[${j}]`, values: row }));
      return;
    }
    const x = pick("x");
    const y = pick("y");
    if (x) cols.push({ name: `${name} x`, values: x });
    if (y) cols.push({ name: `${name} y`, values: y });
  });
  const n = Math.max(0, ...cols.map((c) => c.values.length));
  const rows: Cell[][] = [];
  for (let r = 0; r < n; r++) rows.push(cols.map((c) => (c.values[r] === undefined ? null : c.values[r])));
  return { columns: cols.map((c) => c.name), rows };
}

export function dataAsDelimited(ctx: ExportContext, delimiter: string): string {
  const tbl = ctx.table ?? tracesToTable(ctx.traces.filter((tr) => tr.showlegend !== false || tr.type !== "scatter"));
  return toDelimited(tbl.columns, tbl.rows, delimiter);
}

export async function exportToVault(ctx: ExportContext, format: ExportFormat): Promise<string | null> {
  const name = baseName(ctx.spec, ctx.notePath);
  const folder = ctx.folder || (ctx.notePath.includes("/") ? ctx.notePath.slice(0, ctx.notePath.lastIndexOf("/")) : "");
  try {
    const path = await uniquePath(ctx.app, folder, name, format);
    switch (format) {
      case "png": {
        const url = await renderImage(ctx, "png");
        await ctx.app.vault.createBinary(path, dataUrlToBytes(url));
        break;
      }
      case "svg": {
        const url = await renderImage(ctx, "svg");
        const svg = decodeURIComponent(url.slice(url.indexOf(",") + 1));
        await ctx.app.vault.create(path, svg);
        break;
      }
      case "csv":
        await ctx.app.vault.create(path, "\uFEFF" + dataAsDelimited(ctx, ","));
        break;
      case "yaml":
        await ctx.app.vault.create(path, serializeSpec(ctx.spec));
        break;
      case "json":
        await ctx.app.vault.create(path, serializeSpecJson(ctx.spec));
        break;
    }
    new Notice(t("msg.exported", { path }));
    return path;
  } catch (e) {
    new Notice(t("msg.exportFailed", { err: e instanceof Error ? e.message : String(e) }));
    return null;
  }
}

export async function copyImage(ctx: ExportContext): Promise<void> {
  try {
    const url = await renderImage(ctx, "png");
    const blob = await (await fetch(url)).blob();
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    } else {
      // Electron のクリップボードAPIへフォールバック
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { clipboard, nativeImage } = require("electron");
      clipboard.writeImage(nativeImage.createFromDataURL(url));
    }
    new Notice(t("msg.copiedImage"));
  } catch (e) {
    new Notice(t("msg.copyFailed", { err: e instanceof Error ? e.message : String(e) }));
  }
}

export async function copyText(text: string, msgKey = "msg.copied"): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    new Notice(t(msgKey));
  } catch (e) {
    new Notice(t("msg.copyFailed", { err: e instanceof Error ? e.message : String(e) }));
  }
}
