/**
 * PlotSpec → Plotly の figure（data / layout / config）への変換。
 * DOMに依存しない純粋関数として実装し、単体テストで全グラフ種類を検証する。
 */
import { chartInfo, seriesDomain } from "./chartTypes";
import {
  buildArrows,
  compile1,
  compile2,
  createScope,
  defineFunction,
  parseEquation,
  sampleCount,
  sampleExplicit,
  sampleGrid,
  sampleImplicit,
  sampleParametric,
  samplePiecewise,
  samplePolar,
  sampleVectorField,
  linspace,
} from "./math";
import { resolvePalette, withAlpha } from "./palette";
import { computeStats, fitTrend, fmt, movingAverage } from "./regression";
import { applyMissing, resolveRole, toNumbers, type ParsedTable } from "./table";
import type { AxisSpec, Cell, ChartType, PlotSpec, Role, SeriesSpec, SeriesType } from "./types";
import { t } from "../i18n";

export type Trace = Record<string, unknown>;

export interface ThemeColors {
  text: string;
  muted: string;
  grid: string;
  axis: string;
  background: string;
  plotBackground: string;
  fontFamily: string;
  hoverBackground?: string;
}

export const DEFAULT_THEME: ThemeColors = {
  text: "#222222",
  muted: "#666666",
  grid: "rgba(128,128,128,0.25)",
  axis: "rgba(128,128,128,0.8)",
  background: "rgba(0,0,0,0)",
  plotBackground: "rgba(0,0,0,0)",
  fontFamily: "sans-serif",
};

export interface FigureContext {
  theme?: ThemeColors;
  /** 外部参照を解決済みのデータ表 */
  table?: ParsedTable | null;
  /** ユーザー操作で変化した表示範囲（数式の再サンプリング用） */
  view?: { x?: [number, number]; y?: [number, number] };
  /** 変数のスライダー値（spec.variables を上書き） */
  variableOverrides?: Record<string, number>;
  /** ロケール（plotly config 用） */
  locale?: string;
  scrollZoom?: boolean;
  /** 間引きを行う点数のしきい値 */
  decimateThreshold?: number;
  /** 既定の高さ */
  defaultHeight?: number;
  /** 数式の既定サンプリング数 */
  defaultSamples?: number;
  /** 静的出力（エクスポート）用か */
  staticPlot?: boolean;
}

export interface Figure {
  data: Trace[];
  layout: Record<string, unknown>;
  config: Record<string, unknown>;
  warnings: string[];
  /** 統計量・回帰式など補助情報 */
  info: string[];
}

/** 系列の実効種類 */
export function effectiveSeriesType(spec: PlotSpec, s: SeriesSpec): SeriesType {
  if (s.type) return s.type;
  if (s.xExpression && s.yExpression) return "parametric";
  if (s.uExpression && s.vExpression) return "vectorField";
  if (s.pieces && s.pieces.length) return "piecewise";
  if (s.expression) {
    const ct = spec.type;
    if (ct === "implicit") return "implicit";
    if (ct === "polar") return "polar";
    if (ct === "heatmap" || ct === "contour") return ct;
    try {
      const eq = parseEquation(s.expression);
      if (eq.kind === "implicit" || eq.kind === "explicitX") return "implicit";
      if (eq.kind === "polar") return chartInfo(ct).domain === "polar" ? "polar" : "polar";
    } catch {
      /* noop */
    }
    return "function";
  }
  if (spec.type === "polar" && (s.r || s.columns?.r || s.x || s.y || s.columns?.x)) return "polarData";
  const dflt = chartInfo(spec.type).seriesType;
  // 数式系グラフに数式を持たないデータ系列がある場合は散布図として表示（理論値＋実測値）
  if (["function", "implicit", "parametric", "piecewise", "polar", "vectorField"].includes(dflt)) return "scatter";
  if ((dflt === "heatmap" || dflt === "contour") && !s.z && (s.x || s.columns?.x) && (s.y || s.columns?.y) && !s.expression) return "scatter";
  return dflt;
}

function axisTitle(a: AxisSpec | undefined): string | undefined {
  if (!a) return undefined;
  const title = a.title ?? "";
  if (a.unit) return title ? `${title} [${a.unit}]` : `[${a.unit}]`;
  return title || undefined;
}

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function numOrDate(v: unknown): number | string | undefined {
  if (isNum(v)) return v;
  if (typeof v === "string" && v.trim() !== "") return v;
  return undefined;
}

/** 軸の設定を Plotly の axis オブジェクトへ変換 */
export function buildAxis(a: AxisSpec | undefined, theme: ThemeColors, opts: { grid: boolean; border: boolean; fontSize: number }): Record<string, unknown> {
  const ax: Record<string, unknown> = {
    title: { text: axisTitle(a) ?? "", font: { size: opts.fontSize + 1 } },
    gridcolor: theme.grid,
    zerolinecolor: theme.axis,
    linecolor: theme.axis,
    tickcolor: theme.axis,
    showgrid: a?.grid ?? opts.grid,
    zeroline: a?.zeroline ?? true,
    automargin: true,
    ticks: "outside",
    showline: opts.border,
    mirror: opts.border ? "ticks" : false,
    exponentformat: "power",
    hoverformat: "",
  };
  const scale = a?.scale ?? "linear";
  if (scale !== "linear") ax.type = scale;
  const isLog = scale === "log";
  const conv = (v: number | string | undefined): number | string | undefined => {
    if (v === undefined) return undefined;
    if (isLog) {
      if (!isNum(v) || v <= 0) return undefined;
      return Math.log10(v);
    }
    return v;
  };
  const min = conv(numOrDate(a?.min));
  const max = conv(numOrDate(a?.max));
  const reverse = !!a?.reverse;
  const auto = a?.auto;
  if (min !== undefined && max !== undefined && auto !== true) {
    // 範囲を厳密に指定（機械設計用途での正確な表示倍率）
    ax.range = reverse ? [max, min] : [min, max];
    ax.autorange = false;
  } else if ((min !== undefined || max !== undefined) && auto !== true) {
    ax.autorange = reverse ? "reversed" : true;
    const aro: Record<string, unknown> = {};
    if (min !== undefined) aro.minallowed = min;
    if (max !== undefined) aro.maxallowed = max;
    ax.autorangeoptions = aro;
  } else if (reverse) {
    ax.autorange = "reversed";
  }
  if (isNum(a?.dtick) && a!.dtick! > 0) {
    ax.dtick = isLog && a!.dtick! > 1 ? Math.log10(a!.dtick!) : a!.dtick;
    ax.tickmode = "linear";
    const m0 = numOrDate(a?.min);
    if (!isLog) ax.tick0 = m0 !== undefined ? m0 : 0;
  }
  if ((isNum(a?.minorDtick) && a!.minorDtick! > 0) || a?.minorGrid) {
    const minor: Record<string, unknown> = { ticks: "outside", ticklen: 3, showgrid: a?.minorGrid ?? true, gridcolor: withAlpha(theme.grid.startsWith("#") ? theme.grid : "#888888", 0.12) };
    if (isNum(a?.minorDtick) && a!.minorDtick! > 0) {
      minor.dtick = isLog && a!.minorDtick! > 1 ? Math.log10(a!.minorDtick!) : a!.minorDtick;
      minor.tickmode = "linear";
      if (!isLog) minor.tick0 = numOrDate(a?.min) ?? 0;
    }
    ax.minor = minor;
  }
  if (isNum(a?.decimals) && a!.decimals! >= 0) {
    ax.tickformat = `.${Math.min(10, Math.floor(a!.decimals!))}f`;
    ax.hoverformat = `.${Math.min(10, Math.floor(a!.decimals!) + 2)}f`;
  }
  if (scale === "date" && a?.dateFormat) ax.tickformat = a.dateFormat;
  return ax;
}

interface Extents {
  x: [number, number] | null;
  y: [number, number] | null;
}

function extend(e: [number, number] | null, vals: (number | null)[]): [number, number] | null {
  let lo = e ? e[0] : Infinity;
  let hi = e ? e[1] : -Infinity;
  for (const v of vals) {
    if (typeof v === "number" && Number.isFinite(v)) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  return lo <= hi ? [lo, hi] : e;
}

function numericRange(a: AxisSpec | undefined): [number | undefined, number | undefined] {
  return [isNum(a?.min) ? (a!.min as number) : undefined, isNum(a?.max) ? (a!.max as number) : undefined];
}

/** min/max 間引き（折れ線の大量データ用、見た目を保ったまま点数を削減） */
export function decimateMinMax(x: (number | null)[], y: (number | null)[], buckets: number): { x: (number | null)[]; y: (number | null)[] } {
  const n = y.length;
  if (n <= buckets * 2) return { x, y };
  const size = n / buckets;
  const ox: (number | null)[] = [];
  const oy: (number | null)[] = [];
  for (let b = 0; b < buckets; b++) {
    const s = Math.floor(b * size);
    const e = Math.min(n, Math.floor((b + 1) * size));
    let iMin = -1;
    let iMax = -1;
    let hasGap = false;
    for (let i = s; i < e; i++) {
      const v = y[i];
      if (v === null || !Number.isFinite(v)) {
        hasGap = true;
        continue;
      }
      if (iMin < 0 || v < (y[iMin] as number)) iMin = i;
      if (iMax < 0 || v > (y[iMax] as number)) iMax = i;
    }
    if (iMin >= 0) {
      const [a, c] = iMin < iMax ? [iMin, iMax] : [iMax, iMin];
      ox.push(x[a]);
      oy.push(y[a]);
      if (c !== a) {
        ox.push(x[c]);
        oy.push(y[c]);
      }
    }
    if (hasGap) {
      ox.push(null);
      oy.push(null);
    }
  }
  return { x: ox, y: oy };
}

const DASHES = ["solid", "dot", "dash", "longdash", "dashdot", "longdashdot"];

/**
 * 図の構築。
 */
/**
 * データラベルを背景色で縁取り、グリッド線と重なっても読めるようにする書式。
 * 候補のうち最初の透明でない色を使う（背景色が分からなければ縁取りしない）。
 */
function textHalo(backgrounds: (string | undefined)[]): { shadow: string } | undefined {
  const bg = backgrounds.find((c) => c && c !== "transparent" && c !== "rgba(0,0,0,0)");
  if (!bg) return undefined;
  const offsets = [[2, 0], [-2, 0], [0, 2], [0, -2], [1.5, 1.5], [1.5, -1.5], [-1.5, 1.5], [-1.5, -1.5]];
  return { shadow: offsets.map(([x, y]) => `${x}px ${y}px 1px ${bg}`).join(", ") };
}

export function buildFigure(spec: PlotSpec, ctx: FigureContext = {}): Figure {
  const theme = ctx.theme ?? DEFAULT_THEME;
  const warnings: string[] = [];
  const info: string[] = [];
  const data: Trace[] = [];
  const shapes: Record<string, unknown>[] = [];
  const annotations: Record<string, unknown>[] = [];
  const layoutSpec = spec.layout ?? {};
  const palette = resolvePalette(layoutSpec.palette);
  const fontSize = layoutSpec.fontSize ?? 13;
  const fontColor = layoutSpec.fontColor ?? theme.text;
  const showGrid = layoutSpec.grid ?? true;
  const labelHalo = textHalo([layoutSpec.plotBackground, theme.plotBackground, layoutSpec.background, theme.background, theme.hoverBackground]);
  const border = layoutSpec.border ?? false;
  const table = ctx.table ?? null;
  const missing = spec.data?.missing ?? "gap";
  const info0 = chartInfo(spec.type);
  const horizontal = spec.type === "bar";

  // ---- 数式スコープ ----
  const angle = spec.math?.angle ?? "rad";
  const vars: Record<string, number | import("./types").VariableDef | string> = { ...(spec.variables ?? {}) };
  if (ctx.variableOverrides) for (const [k, v] of Object.entries(ctx.variableOverrides)) vars[k] = v;
  const scope = createScope({ angle, variables: vars });
  // f(x)=... 形式の関数を先に登録し、他の系列から参照できるようにする
  for (const s of spec.series) {
    if (!s.expression) continue;
    try {
      const eq = parseEquation(s.expression);
      if (eq.name && eq.kind === "explicit") defineFunction(scope, eq.name, eq.variable, eq.expr);
    } catch {
      /* noop */
    }
  }

  // ---- データ範囲（数式の描画範囲を決めるため） ----
  const ext: Extents = { x: null, y: null };
  const resolved = spec.series.map((s) => {
    const type = effectiveSeriesType(spec, s);
    const get = (r: Role): Cell[] | undefined => resolveRole(s, r, table);
    return { s, type, get };
  });
  for (const r of resolved) {
    if (seriesDomain(r.type) !== "cartesian") continue;
    if (["function", "implicit", "parametric", "piecewise", "polar", "vectorField", "heatmap", "contour"].includes(r.type)) continue;
    const xs = toNumbers(r.get("x"));
    const ys = toNumbers(r.get("y"));
    ext.x = extend(ext.x, xs);
    ext.y = extend(ext.y, ys);
  }
  const [axMin, axMax] = numericRange(spec.xAxis);
  const [ayMin, ayMax] = numericRange(spec.yAxis);
  const defaultSpan: [number, number] = [-10, 10];
  const baseX: [number, number] = [axMin ?? ext.x?.[0] ?? defaultSpan[0], axMax ?? ext.x?.[1] ?? defaultSpan[1]];
  const sameY = layoutSpec.equalAspect && ayMin === undefined && ayMax === undefined && !ext.y;
  const baseY: [number, number] = sameY ? [...baseX] as [number, number] : [ayMin ?? ext.y?.[0] ?? defaultSpan[0], ayMax ?? ext.y?.[1] ?? defaultSpan[1]];
  if (!(baseX[1] > baseX[0])) baseX[1] = baseX[0] + 1;
  if (!(baseY[1] > baseY[0])) baseY[1] = baseY[0] + 1;
  // ユーザーがズーム・パンした範囲がある場合は少し広めに再サンプリング
  const padRange = (r: [number, number], f = 0.15): [number, number] => {
    const w = r[1] - r[0];
    return [r[0] - w * f, r[1] + w * f];
  };
  const mathX: [number, number] = ctx.view?.x ? padRange(ctx.view.x) : baseX;
  const mathY: [number, number] = ctx.view?.y ? padRange(ctx.view.y) : baseY;
  const defaultSamples = spec.math?.samples ?? ctx.defaultSamples ?? 600;

  let colorIdx = 0;
  let needY2 = false;
  let polarUsed = false;
  let pieCount = 0;
  const pieTotal = resolved.filter((r) => seriesDomain(r.type) === "pie").length;
  const hasHistogram = resolved.some((r) => r.type === "histogram");

  const nameOf = (s: SeriesSpec, i: number) => s.name ?? (s.expression ? s.expression : `${t("fig.series")} ${i + 1}`);

  resolved.forEach(({ s, type, get }, i) => {
    const color = s.color ?? palette[colorIdx++ % palette.length];
    const name = nameOf(s, i);
    const visible = s.visible === false ? "legendonly" : true;
    const yaxis = s.axis === "y2" ? "y2" : "y";
    if (yaxis === "y2" && seriesDomain(type) === "cartesian") needY2 = true;
    const lineWidth = s.lineWidth ?? 2;
    const dash = s.dash && DASHES.includes(s.dash) ? s.dash : "solid";
    const opacity = typeof s.opacity === "number" ? Math.max(0, Math.min(1, s.opacity)) : undefined;
    const common: Trace = { name, visible, legendgroup: s.id ?? `g${i}` };
    if (opacity !== undefined) common.opacity = opacity;
    const markerBase = { color, size: s.marker?.size ?? 7, symbol: s.marker?.symbol ?? "circle" };

    const pushMathLine = (poly: { x: (number | null)[]; y: (number | null)[] }, extra: Trace = {}) => {
      data.push({
        ...common,
        type: "scatter",
        mode: s.marker ? "lines+markers" : "lines",
        x: poly.x,
        y: poly.y,
        yaxis,
        line: { color, width: lineWidth, dash, shape: "linear" },
        marker: s.marker ? markerBase : undefined,
        connectgaps: false,
        fill: s.fill ? "tozeroy" : undefined,
        fillcolor: s.fill ? withAlpha(color, 0.2) : undefined,
        hovertemplate: `${escapeHtml(name)}<br>x=%{x:.4g}<br>y=%{y:.4g}<extra></extra>`,
        ...extra,
      });
    };

    try {
      switch (type) {
        // ================= 数式系 =================
        case "function": {
          if (!s.expression) throw new Error(t("fig.exprError") + ": expression");
          const eq = parseEquation(s.expression, "explicit");
          if (eq.kind === "polar") {
            // 直交座標上での極座標曲線
            const [a, b] = mathDomain(s, angle === "deg" ? [0, 360] : [0, 2 * Math.PI]);
            const fr = compile1(eq.expr, eq.variable, scope);
            const n = sampleCount(a, b, s.samples, s.step, defaultSamples);
            const pr = samplePolar(fr, a, b, n);
            const k = angle === "deg" ? Math.PI / 180 : 1;
            pushMathLine({ x: pr.r.map((r, j) => (r === null ? null : r * Math.cos(pr.theta[j] * k))), y: pr.r.map((r, j) => (r === null ? null : r * Math.sin(pr.theta[j] * k))) });
            break;
          }
          if (eq.kind === "implicit" || eq.kind === "explicitX") {
            const expr = eq.kind === "explicitX" ? `x - (${eq.expr})` : eq.expr;
            const F = compile2(expr, scope);
            const g = s.grid ?? 160;
            pushMathLine(sampleImplicit(F, mathX[0], mathX[1], mathY[0], mathY[1], g, g));
            break;
          }
          const f = compile1(eq.expr, eq.variable === "t" ? "t" : eq.variable, scope);
          const [a, b] = clipDomain(s.domain, mathX);
          const n = sampleCount(a, b, s.samples, s.step, defaultSamples);
          pushMathLine(sampleExplicit(f, a, b, n));
          break;
        }
        case "implicit": {
          if (!s.expression) throw new Error(t("fig.exprError"));
          const eq = parseEquation(s.expression, "implicit");
          const expr = eq.kind === "explicitX" ? `x - (${eq.expr})` : eq.kind === "explicit" ? `y - (${eq.expr})` : eq.expr;
          const F = compile2(expr, scope);
          const g = s.grid ?? 160;
          pushMathLine(sampleImplicit(F, mathX[0], mathX[1], mathY[0], mathY[1], g, g));
          break;
        }
        case "parametric": {
          let xe = s.xExpression;
          let ye = s.yExpression;
          if ((!xe || !ye) && s.expression) {
            // "x = cos(t); y = sin(t)" 形式
            const m = /x\s*=\s*([^;]+);\s*y\s*=\s*(.+)/.exec(s.expression);
            if (m) {
              xe = m[1];
              ye = m[2];
            }
          }
          if (!xe || !ye) throw new Error(t("fig.exprError") + ": xExpression / yExpression");
          const fx = compile1(stripLhs(xe), "t", scope);
          const fy = compile1(stripLhs(ye), "t", scope);
          const [a, b] = mathDomain(s, angle === "deg" ? [0, 360] : [0, 2 * Math.PI]);
          const n = sampleCount(a, b, s.samples, s.step, defaultSamples);
          pushMathLine(sampleParametric(fx, fy, a, b, n));
          break;
        }
        case "piecewise": {
          const pieces = s.pieces ?? [];
          if (!pieces.length) throw new Error(t("fig.exprError") + ": pieces");
          const [a, b] = clipDomain(s.domain, mathX);
          const n = sampleCount(a, b, s.samples, s.step, defaultSamples);
          pushMathLine(samplePiecewise(pieces, scope, a, b, n));
          break;
        }
        case "polar": {
          if (!s.expression) throw new Error(t("fig.exprError"));
          const eq = parseEquation(s.expression, "polar");
          const fr = compile1(eq.expr, eq.variable === "t" ? "t" : "theta", scope);
          const [a, b] = mathDomain(s, angle === "deg" ? [0, 360] : [0, 2 * Math.PI]);
          const n = sampleCount(a, b, s.samples, s.step, defaultSamples);
          const pr = samplePolar(fr, a, b, n);
          if (info0.domain === "polar") {
            polarUsed = true;
            data.push({
              ...common,
              type: "scatterpolar",
              mode: "lines",
              r: pr.r,
              theta: pr.theta,
              thetaunit: angle === "deg" ? "degrees" : "radians",
              line: { color, width: lineWidth, dash },
              fill: s.fill ? "toself" : undefined,
              connectgaps: false,
            });
          } else {
            const k = angle === "deg" ? Math.PI / 180 : 1;
            pushMathLine({
              x: pr.r.map((r, j) => (r === null ? null : r * Math.cos(pr.theta[j] * k))),
              y: pr.r.map((r, j) => (r === null ? null : r * Math.sin(pr.theta[j] * k))),
            });
          }
          break;
        }
        case "vectorField": {
          let ue = s.uExpression;
          let ve = s.vExpression;
          if ((!ue || !ve) && s.expression) {
            const m = /u\s*=\s*([^;]+);\s*v\s*=\s*(.+)/.exec(s.expression);
            if (m) {
              ue = m[1];
              ve = m[2];
            }
          }
          if (!ue || !ve) throw new Error(t("fig.exprError") + ": uExpression / vExpression");
          const U = compile2(stripLhs(ue), scope);
          const V = compile2(stripLhs(ve), scope);
          const arrows = sampleVectorField(U, V, mathX[0], mathX[1], mathY[0], mathY[1], s.grid ?? 15, s.scale ?? 1);
          pushMathLine({ x: arrows.x, y: arrows.y }, { hoverinfo: "skip", mode: "lines", marker: undefined });
          data.push({
            type: "scatter",
            mode: "markers",
            x: arrows.baseX,
            y: arrows.baseY,
            customdata: arrows.u.map((u, j) => [u, arrows.v[j]]),
            marker: { size: 3, color },
            showlegend: false,
            legendgroup: common.legendgroup,
            visible,
            hovertemplate: `(%{x:.3g}, %{y:.3g})<br>u=%{customdata[0]:.3g}, v=%{customdata[1]:.3g}<extra>${escapeHtml(name)}</extra>`,
          });
          break;
        }
        case "vector": {
          const bx = toNumbers(get("x")) as number[];
          const by = toNumbers(get("y")) as number[];
          const u = toNumbers(get("u")) as number[];
          const v = toNumbers(get("v")) as number[];
          const arrows = buildArrows(bx, by, u, v, s.scale ?? 1, 0.15);
          pushMathLine({ x: arrows.x, y: arrows.y }, { hoverinfo: "skip", mode: "lines", marker: undefined });
          data.push({
            type: "scatter",
            mode: "markers",
            x: arrows.baseX,
            y: arrows.baseY,
            customdata: arrows.u.map((uu, j) => [uu, arrows.v[j]]),
            marker: { size: 5, color },
            showlegend: false,
            legendgroup: common.legendgroup,
            visible,
            hovertemplate: `(%{x:.3g}, %{y:.3g})<br>u=%{customdata[0]:.3g}, v=%{customdata[1]:.3g}<extra>${escapeHtml(name)}</extra>`,
          });
          break;
        }
        case "heatmap":
        case "contour": {
          let x: unknown[] | undefined;
          let y: unknown[] | undefined;
          let z: (number | null)[][] | undefined;
          if (s.expression) {
            const eq = parseEquation(s.expression, "explicit");
            const expr = /^\s*z\s*=/.test(s.expression) ? s.expression.replace(/^\s*z\s*=/, "") : eq.kind === "implicit" ? eq.expr : eq.expr;
            const F = compile2(expr, scope);
            const g = s.grid ?? 80;
            const r = sampleGrid(F, baseX[0], baseX[1], baseY[0], baseY[1], g, g);
            x = r.x;
            y = r.y;
            z = r.z;
          } else if (s.z) {
            z = s.z.map((row) => toNumbers(row as Cell[]));
            x = s.x;
            y = s.y;
          } else if (table) {
            // 表全体を行列として使う（1列目が文字列なら行ラベル）
            const firstIsLabel = table.rows.some((r) => typeof r[0] === "string");
            const cols = firstIsLabel ? table.columns.slice(1) : table.columns;
            z = table.rows.map((r) => toNumbers((firstIsLabel ? r.slice(1) : r) as Cell[]));
            x = cols;
            y = firstIsLabel ? table.rows.map((r) => r[0]) : undefined;
          }
          if (!z) throw new Error("z");
          data.push({
            ...common,
            type,
            x,
            y,
            z,
            colorscale: s.colorscale ?? "Viridis",
            showscale: true,
            colorbar: { outlinewidth: 0, tickfont: { color: fontColor } },
            hoverongaps: false,
            ...(type === "contour" ? { contours: { coloring: "heatmap", showlabels: !!s.dataLabels, labelfont: { color: "#fff" } }, line: { width: 0.5 } } : {}),
            ...(s.dataLabels && type === "heatmap" ? { texttemplate: "%{z:.3g}" } : {}),
          });
          break;
        }

        // ================= データ系 =================
        case "pie":
        case "donut": {
          const labels = get("labels") ?? get("x");
          const values = toNumbers(get("values") ?? get("y"));
          const cols = Math.ceil(Math.sqrt(pieTotal));
          const rows = Math.ceil(pieTotal / cols);
          const c = pieCount % cols;
          const r = Math.floor(pieCount / cols);
          pieCount++;
          const hole = type === "donut" || spec.type === "donut" ? layoutSpec.hole ?? 0.45 : 0;
          data.push({
            ...common,
            visible: s.visible === false ? false : true,
            type: "pie",
            labels: labels ?? values.map((_, j) => String(j + 1)),
            values,
            hole,
            sort: false,
            direction: "clockwise",
            textinfo: s.dataLabels === false ? "none" : "percent",
            textposition: "auto",
            marker: { colors: s.color ? undefined : palette, line: { color: theme.background === "rgba(0,0,0,0)" ? "rgba(255,255,255,0.6)" : theme.background, width: 1 } },
            domain: { x: [c / cols + 0.01, (c + 1) / cols - 0.01], y: [1 - (r + 1) / rows + 0.02, 1 - r / rows - 0.02] },
            title: pieTotal > 1 ? { text: name } : undefined,
            hovertemplate: "%{label}<br>%{value} (%{percent})<extra></extra>",
          });
          break;
        }
        case "funnel": {
          const labels = get("labels") ?? get("x");
          const values = toNumbers(get("values") ?? get("y"));
          data.push({ ...common, type: "funnel", y: labels, x: values, marker: { color: s.color ? color : undefined }, textinfo: "value+percent initial" });
          break;
        }
        case "treemap": {
          const labels = (get("labels") ?? []).map((v) => (v === null ? "" : String(v)));
          const values = toNumbers(get("values"));
          const parentsRaw = get("parents");
          const parents = labels.map((_, j) => (parentsRaw && parentsRaw[j] !== null && parentsRaw[j] !== undefined ? String(parentsRaw[j]) : ""));
          data.push({ ...common, type: "treemap", labels, parents, values: values.map((v) => v ?? 0), textinfo: "label+value+percent root", marker: { colors: palette.concat(palette) }, branchvalues: "remainder" });
          break;
        }
        case "waterfall": {
          const labels = get("labels") ?? get("x");
          const values = toNumbers(get("values") ?? get("y"));
          const measure = (get("measure") ?? []).map((m) => (m === "total" || m === "合計" ? "total" : m === "absolute" ? "absolute" : "relative"));
          data.push({
            ...common,
            type: "waterfall",
            x: labels ?? values.map((_, j) => j + 1),
            y: values,
            measure: values.map((_, j) => measure[j] ?? "relative"),
            connector: { line: { color: theme.axis, width: 1, dash: "dot" } },
            increasing: { marker: { color: "#2E8B57" } },
            decreasing: { marker: { color: "#C0392B" } },
            totals: { marker: { color } },
            textposition: "outside",
            outsidetextfont: s.dataLabels ? labelHalo : undefined,
            text: s.dataLabels ? values.map((v) => (v === null ? "" : fmt(v))) : undefined,
            yaxis,
          });
          break;
        }
        case "pareto": {
          const labels = get("labels") ?? get("x") ?? [];
          const values = toNumbers(get("values") ?? get("y"));
          const items = values
            .map((v, j) => ({ label: labels[j] ?? String(j + 1), v: v ?? 0 }))
            .sort((a, b) => b.v - a.v);
          const total = items.reduce((acc, it) => acc + it.v, 0) || 1;
          let cum = 0;
          const cumPct = items.map((it) => {
            cum += it.v;
            return (cum / total) * 100;
          });
          data.push({ ...common, type: "bar", x: items.map((it) => it.label), y: items.map((it) => it.v), marker: { color }, text: s.dataLabels ? items.map((it) => fmt(it.v)) : undefined, outsidetextfont: s.dataLabels ? labelHalo : undefined });
          data.push({
            type: "scatter",
            mode: "lines+markers",
            name: t("fig.cumulative"),
            x: items.map((it) => it.label),
            y: cumPct,
            yaxis: "y2",
            line: { color: palette[(colorIdx + 0) % palette.length], width: 2 },
            marker: { size: 6 },
            hovertemplate: "%{x}<br>%{y:.1f}%<extra></extra>",
          });
          colorIdx++;
          needY2 = true;
          break;
        }
        case "radar": {
          polarUsed = true;
          const labels = (get("labels") ?? get("x") ?? []).map((v) => (v === null ? "" : String(v)));
          const values = toNumbers(get("values") ?? get("y"));
          data.push({
            ...common,
            type: "scatterpolar",
            r: [...values, values[0]],
            theta: [...labels, labels[0]],
            fill: s.fill === false ? "none" : "toself",
            fillcolor: withAlpha(color, 0.2),
            line: { color, width: lineWidth, dash },
            marker: { size: s.marker?.size ?? 5, color, symbol: s.marker?.symbol ?? "circle" },
            mode: s.dataLabels ? "lines+markers+text" : "lines+markers",
            text: s.dataLabels ? [...values, values[0]].map((v) => (v === null ? "" : fmt(v))) : undefined,
            textfont: s.dataLabels ? labelHalo : undefined,
          });
          break;
        }
        case "polarData": {
          polarUsed = true;
          data.push({
            ...common,
            type: "scatterpolar",
            r: toNumbers(get("r") ?? get("y")),
            theta: toNumbers(get("theta") ?? get("x")),
            thetaunit: angle === "deg" ? "degrees" : "radians",
            mode: s.lineWidth === 0 ? "markers" : "lines+markers",
            line: { color, width: lineWidth, dash },
            marker: markerBase,
          });
          break;
        }
        case "histogram": {
          const values = toNumbers(get("values") ?? get("y") ?? get("x"));
          data.push({ ...common, type: "histogram", x: values, nbinsx: s.bins, marker: { color, line: { color: theme.background === "rgba(0,0,0,0)" ? "rgba(255,255,255,0.5)" : theme.background, width: 1 } }, opacity: opacity ?? (resolved.filter((r) => r.type === "histogram").length > 1 ? 0.65 : 1), yaxis });
          break;
        }
        case "box":
        case "violin": {
          const values = toNumbers(get("values") ?? get("y"));
          const groups = get("labels") ?? get("x");
          const tr: Trace = { ...common, type, y: values, marker: { color }, line: { color }, yaxis };
          if (groups) tr.x = groups;
          if (type === "box") {
            tr.boxmean = "sd";
            tr.boxpoints = s.marker ? "all" : "outliers";
          } else {
            tr.box = { visible: true };
            tr.meanline = { visible: true };
            tr.points = s.marker ? "all" : false;
            tr.fillcolor = withAlpha(color, 0.35);
          }
          data.push(tr);
          break;
        }
        default: {
          // line / scatter / area / column / bar / errorbar / bubble
          let xRaw = get("x");
          let yRaw = get("y");
          if (!yRaw && get("values")) yRaw = get("values");
          if (!xRaw && get("labels")) xRaw = get("labels");
          const y = applyMissing(yRaw ?? [], missing);
          const n = y.length;
          let x: Cell[] = xRaw ?? Array.from({ length: n }, (_, j) => j + 1);
          const yNum = toNumbers(y);
          let xs: (number | string | null)[] = x.map((v) => (typeof v === "number" || typeof v === "string" ? v : null));
          let ys: (number | null)[] = yNum;
          let errs = toNumbers(get("error"));
          let errsMinus = toNumbers(get("errorMinus"));
          let sizes = toNumbers(get("size"));
          let colorsBy = get("color");
          if (missing === "skip") {
            const keep = ys.map((v, j) => v !== null && xs[j] !== null);
            const f = <T,>(arr: T[]) => arr.filter((_, j) => keep[j]);
            xs = f(xs);
            ys = f(ys);
            errs = errs.length ? f(errs) : errs;
            errsMinus = errsMinus.length ? f(errsMinus) : errsMinus;
            sizes = sizes.length ? f(sizes) : sizes;
            colorsBy = colorsBy ? f(colorsBy) : colorsBy;
            x = xs;
          }
          const isBar = type === "column" || type === "bar";
          const tr: Trace = { ...common, yaxis };
          if (isBar) {
            tr.type = "bar";
            const hz = type === "bar" || horizontal;
            if (hz) {
              tr.orientation = "h";
              tr.y = xs;
              tr.x = ys;
              tr.xaxis = "x";
              tr.yaxis = "y";
            } else {
              tr.x = xs;
              tr.y = ys;
            }
            tr.marker = { color, line: { width: 0 } };
            if (s.dataLabels) {
              tr.text = ys.map((v) => (v === null ? "" : fmt(v)));
              tr.textposition = spec.type === "stackedColumn" || spec.type === "percentColumn" ? "inside" : "outside";
              tr.outsidetextfont = labelHalo;
            }
          } else {
            tr.type = "scatter";
            let mode: string;
            if (type === "scatter" || type === "bubble") mode = s.lineWidth && s.lineWidth > 0 ? "lines+markers" : "markers";
            else if (type === "errorbar") mode = s.lineWidth === 0 ? "markers" : "lines+markers";
            else mode = s.marker ? "lines+markers" : "lines";
            if (s.dataLabels) mode += "+text";
            tr.mode = mode;
            tr.connectgaps = missing === "interpolate";
            const isLineHeavy = mode.startsWith("lines") && !mode.includes("markers") && ys.length > (ctx.decimateThreshold ?? 20000) && xs.every((v) => typeof v === "number" || v === null);
            if (isLineHeavy) {
              const d = decimateMinMax(xs as (number | null)[], ys, 4000);
              tr.x = d.x;
              tr.y = d.y;
              info.push(`${name}: ${ys.length}点 → ${d.y.length}点に間引いて表示`);
            } else {
              tr.x = xs;
              tr.y = ys;
            }
            tr.line = { color, width: lineWidth, dash };
            tr.marker = { ...markerBase };
            if (type === "area" || s.fill) {
              tr.fill = spec.type === "area" && i > 0 && layoutSpec.barMode === "stack" ? "tonexty" : "tozeroy";
              tr.fillcolor = withAlpha(color, type === "area" ? 0.35 : 0.2);
              if (layoutSpec.barMode === "stack" && type === "area") tr.stackgroup = "area";
            }
            if (s.dataLabels) {
              tr.text = ys.map((v) => (v === null ? "" : fmt(v)));
              tr.textposition = "top center";
              tr.textfont = labelHalo;
            }
            if (type === "bubble") {
              const maxSize = Math.max(1e-12, ...sizes.filter(isNum).map(Math.abs));
              tr.marker = {
                ...markerBase,
                size: sizes.map((v) => (v === null ? 0 : Math.abs(v))),
                sizemode: "area",
                sizeref: (2 * maxSize) / 45 ** 2,
                sizemin: 2,
                opacity: opacity ?? 0.7,
                line: { width: 1, color: theme.background === "rgba(0,0,0,0)" ? "rgba(255,255,255,0.7)" : theme.background },
              };
              tr.customdata = sizes;
              tr.hovertemplate = `${escapeHtml(name)}<br>x=%{x}<br>y=%{y}<br>size=%{customdata}<extra></extra>`;
            }
          }
          if (errs.length && errs.some((v) => v !== null)) {
            const err: Trace = { type: "data", array: errs, visible: true, color, thickness: 1.5, width: 4 };
            if (errsMinus.length && errsMinus.some((v) => v !== null)) {
              err.symmetric = false;
              err.arrayminus = errsMinus;
            }
            if (tr.orientation === "h") tr.error_x = err;
            else tr.error_y = err;
          }
          // 色分け
          if (colorsBy && colorsBy.length && !isBar) {
            const numeric = colorsBy.every((v) => v === null || typeof v === "number");
            if (numeric) {
              (tr.marker as Trace).color = colorsBy;
              (tr.marker as Trace).colorscale = s.colorscale ?? "Viridis";
              (tr.marker as Trace).showscale = true;
              (tr.marker as Trace).colorbar = { thickness: 12, outlinewidth: 0 };
              data.push(tr);
            } else {
              const cats = [...new Set(colorsBy.map((v) => String(v ?? "")))];
              cats.forEach((cat, ci) => {
                const idx = colorsBy!.map((v, j) => (String(v ?? "") === cat ? j : -1)).filter((j) => j >= 0);
                const pick = <T,>(arr: T[] | unknown) => (Array.isArray(arr) ? idx.map((j) => (arr as T[])[j]) : arr);
                const c2 = palette[(i + ci) % palette.length];
                const m = tr.marker as Trace;
                data.push({
                  ...tr,
                  name: `${name}: ${cat}`,
                  legendgroup: `${common.legendgroup}-${cat}`,
                  x: pick(tr.x),
                  y: pick(tr.y),
                  marker: { ...m, color: c2, size: Array.isArray(m.size) ? pick(m.size) : m.size },
                  line: { ...(tr.line as Trace), color: c2 },
                  customdata: pick(tr.customdata),
                });
              });
            }
          } else {
            data.push(tr);
          }

          // ---- 近似曲線・統計 ----
          const xNum = xs.map((v, j) => (typeof v === "number" ? v : typeof v === "string" ? j + 1 : null));
          addTrendlines(s, name, color, xNum, ys, yaxis, xs.some((v) => typeof v === "string"));
          addStats(s, name, color, xs, ys, yaxis);
          break;
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      warnings.push(`${name}: ${msg}`);
    }
  });

  function addTrendlines(s: SeriesSpec, name: string, color: string, xNum: (number | null)[], ys: (number | null)[], yaxis: string, categorical: boolean) {
    for (const tl of s.trendlines ?? []) {
      const label = tl.name ?? `${t(("fig.trend." + tl.type) as never)} (${name})`;
      const tcolor = tl.color ?? color;
      const tdash = tl.dash ?? "dash";
      if (tl.type === "movingAverage") {
        const ma = movingAverage(xNum, ys, tl.period ?? 3);
        data.push({ type: "scatter", mode: "lines", name: `${label} [${tl.period ?? 3}]`, x: categorical ? ma.x.map((v) => v) : ma.x, y: ma.y, yaxis, line: { color: tcolor, width: 2, dash: tdash } });
        continue;
      }
      const fit = fitTrend(tl.type, xNum, ys, tl.order ?? 2);
      if (!fit) {
        warnings.push(`${label}: 近似に必要なデータが不足しています`);
        continue;
      }
      const xv = xNum.filter(isNum);
      const lo = Math.min(...xv);
      const hi = Math.max(...xv);
      let xsFit = linspace(lo, hi, tl.type === "linear" ? 2 : 120);
      if (tl.type === "logarithmic" || tl.type === "power") xsFit = xsFit.filter((v) => v > 0);
      const parts = [label];
      const eqText: string[] = [];
      if (tl.showEquation !== false) eqText.push(fit.equation);
      if (tl.showR2 !== false) eqText.push(`R² = ${fit.r2.toFixed(4)}`);
      if (eqText.length) parts.push(eqText.join(", "));
      info.push(`${label}: ${fit.equation}, R² = ${fit.r2.toFixed(6)}`);
      data.push({
        type: "scatter",
        mode: "lines",
        name: parts.join("<br>"),
        x: xsFit,
        y: xsFit.map(fit.predict),
        yaxis,
        line: { color: tcolor, width: 1.8, dash: tdash },
        hovertemplate: `${escapeHtml(fit.equation)}<br>x=%{x:.4g}<br>y=%{y:.4g}<extra></extra>`,
      });
    }
  }

  function addStats(s: SeriesSpec, name: string, color: string, xs: (number | string | null)[], ys: (number | null)[], yaxis: string) {
    if (!s.stats || !s.stats.length) return;
    const st = computeStats(ys);
    if (!st) return;
    const xFinite = xs.filter((v) => v !== null);
    if (xFinite.length === 0) return;
    const x0 = xFinite[0];
    const x1 = xFinite[xFinite.length - 1];
    const line = (label: string, v: number, d: string) => {
      data.push({ type: "scatter", mode: "lines", name: `${label} (${name}) = ${fmt(v, 5)}`, x: [x0, x1], y: [v, v], yaxis, line: { color, width: 1.2, dash: d }, hovertemplate: `${label}: ${fmt(v, 6)}<extra></extra>` });
    };
    for (const k of s.stats) {
      if (k === "mean") line(t("fig.mean"), st.mean, "dash");
      else if (k === "max") line(t("fig.max"), st.max, "dot");
      else if (k === "min") line(t("fig.min"), st.min, "dot");
      else if (k === "std") {
        const hiV = st.mean + st.std;
        const loV = st.mean - st.std;
        data.push({ type: "scatter", mode: "lines", x: [x0, x1], y: [loV, loV], yaxis, line: { width: 0, color }, showlegend: false, hoverinfo: "skip" });
        data.push({ type: "scatter", mode: "lines", name: `${t("fig.std")} (${name}) σ=${fmt(st.std, 5)}`, x: [x0, x1], y: [hiV, hiV], yaxis, fill: "tonexty", fillcolor: withAlpha(color, 0.12), line: { width: 0, color }, hovertemplate: `σ=${fmt(st.std, 6)}<extra></extra>` });
      }
    }
    info.push(`${name}: n=${st.count}, ${t("fig.mean")}=${fmt(st.mean, 6)}, ${t("fig.max")}=${fmt(st.max, 6)}, ${t("fig.min")}=${fmt(st.min, 6)}, σ=${fmt(st.std, 6)}`);
  }

  // ---- 基準線・上下限線・許容範囲 ----
  for (const rl of spec.referenceLines ?? []) {
    if (!rl || !isNum(rl.value)) continue;
    const axis = rl.axis ?? "y";
    const kindColor = rl.kind === "upper" || rl.kind === "lower" ? "#D35400" : theme.muted;
    const label = rl.label ?? (rl.kind === "upper" ? t("fig.upper") : rl.kind === "lower" ? t("fig.lower") : t("fig.reference"));
    const shape: Record<string, unknown> = {
      type: "line",
      line: { color: rl.color ?? kindColor, width: rl.width ?? 1.5, dash: rl.dash ?? (rl.kind === "reference" || !rl.kind ? "dash" : "solid") },
      label: { text: `${label} ${fmt(rl.value, 6)}`, textposition: axis === "x" ? "end" : "end", font: { size: fontSize - 1, color: rl.color ?? kindColor }, yanchor: "bottom" },
    };
    if (axis === "x") Object.assign(shape, { xref: "x", x0: rl.value, x1: rl.value, yref: "paper", y0: 0, y1: 1 });
    else Object.assign(shape, { yref: axis === "y2" ? "y2" : "y", y0: rl.value, y1: rl.value, xref: "paper", x0: 0, x1: 1 });
    if (axis === "y2") needY2 = true;
    shapes.push(shape);
  }
  for (const b of spec.bands ?? []) {
    if (!b || !isNum(b.from) || !isNum(b.to)) continue;
    const axis = b.axis ?? "y";
    const c = b.color ?? "#27AE60";
    const shape: Record<string, unknown> = {
      type: "rect",
      layer: "below",
      line: { width: 0 },
      fillcolor: withAlpha(c, b.opacity ?? 0.15),
      label: b.label ? { text: b.label, textposition: "top left", font: { size: fontSize - 1, color: c } } : undefined,
    };
    if (axis === "x") Object.assign(shape, { xref: "x", x0: b.from, x1: b.to, yref: "paper", y0: 0, y1: 1 });
    else Object.assign(shape, { yref: axis === "y2" ? "y2" : "y", y0: b.from, y1: b.to, xref: "paper", x0: 0, x1: 1 });
    shapes.push(shape);
  }
  for (const an of spec.annotations ?? []) {
    if (!an || an.text === undefined) continue;
    annotations.push({
      x: an.x,
      y: an.y,
      yref: an.axis === "y2" ? "y2" : "y",
      text: escapeHtml(String(an.text)),
      showarrow: an.arrow !== false,
      arrowhead: 2,
      arrowcolor: theme.muted,
      ax: 20,
      ay: -30,
      font: { size: fontSize, color: fontColor },
      bgcolor: theme.background === "rgba(0,0,0,0)" ? undefined : theme.background,
    });
  }
  if (layoutSpec.originAxes) {
    shapes.push({ type: "line", xref: "x", x0: 0, x1: 0, yref: "paper", y0: 0, y1: 1, line: { color: theme.text, width: 1.2 }, layer: "below" });
    shapes.push({ type: "line", yref: "y", y0: 0, y1: 0, xref: "paper", x0: 0, x1: 1, line: { color: theme.text, width: 1.2 }, layer: "below" });
  }

  // ---- レイアウト ----
  const titleText = spec.title ? escapeHtml(spec.title) : "";
  const layout: Record<string, unknown> = {
    font: { family: theme.fontFamily, size: fontSize, color: fontColor },
    paper_bgcolor: layoutSpec.background ?? theme.background,
    plot_bgcolor: layoutSpec.plotBackground ?? theme.plotBackground,
    colorway: palette,
    hovermode: "closest",
    dragmode: "zoom",
    uirevision: "plot-enhanced",
    hoverlabel: { font: { family: theme.fontFamily } },
    separators: ".,",
    shapes,
    annotations,
  };
  if (titleText || spec.subtitle) {
    layout.title = {
      text: titleText,
      font: { size: layoutSpec.titleFontSize ?? fontSize + 5 },
      x: 0.5,
      xanchor: "center",
      subtitle: spec.subtitle ? { text: escapeHtml(spec.subtitle), font: { size: fontSize, color: theme.muted } } : undefined,
    };
  }
  const m = layoutSpec.margin ?? {};
  layout.margin = {
    l: m.l ?? 60,
    r: m.r ?? (needY2 ? 60 : 24),
    t: m.t ?? (titleText ? (spec.subtitle ? 78 : 56) : 24),
    b: m.b ?? 48,
    pad: 2,
  };
  const height = layoutSpec.height ?? ctx.defaultHeight ?? 400;
  layout.height = height;
  layout.autosize = true;
  if (typeof layoutSpec.width === "number") {
    layout.width = layoutSpec.width;
    layout.autosize = false;
  }

  // 凡例
  const legendNeeded = data.filter((d) => d.showlegend !== false).length > 1 || pieTotal > 0 || data.some((d) => typeof d.name === "string" && String(d.name).includes("<br>"));
  const showLegend = layoutSpec.legend ?? legendNeeded;
  layout.showlegend = showLegend;
  // 近似式など長い凡例はプロット領域を狭めないよう既定で下に配置
  const longLegend = data.some((d) => typeof d.name === "string" && String(d.name).replace(/<br>/g, "").length > 28);
  const pos = layoutSpec.legendPosition ?? (longLegend ? "bottom" : "right");
  const legendBg = theme.background === "rgba(0,0,0,0)" ? "rgba(0,0,0,0)" : theme.background;
  switch (pos) {
    case "top":
      layout.legend = { orientation: "h", x: 0, xanchor: "left", y: 1.02, yanchor: "bottom", bgcolor: legendBg };
      break;
    case "bottom":
      layout.legend = { orientation: "h", x: 0.5, xanchor: "center", y: -0.18, yanchor: "top", bgcolor: legendBg };
      break;
    case "left":
      layout.legend = { x: -0.12, xanchor: "right", y: 1, bgcolor: legendBg };
      break;
    case "inside":
      layout.legend = { x: 0.99, xanchor: "right", y: 0.99, yanchor: "top", bgcolor: withAlpha("#888888", 0.08), bordercolor: theme.grid, borderwidth: 1 };
      break;
    default:
      layout.legend = { x: 1.02, xanchor: "left", y: 1, bgcolor: legendBg };
  }
  (layout.legend as Record<string, unknown>).itemclick = "toggle";
  (layout.legend as Record<string, unknown>).itemdoubleclick = "toggleothers";

  const domain = info0.domain;
  const axisOpts = { grid: showGrid, border, fontSize };
  if (domain === "cartesian" || data.some((d) => d.type === "scatter" || d.type === "bar")) {
    // 横棒グラフではカテゴリ軸（xAxis設定）が縦方向になる
    const xSpec = horizontal ? spec.yAxis : spec.xAxis;
    const ySpec = horizontal ? spec.xAxis : spec.yAxis;
    layout.xaxis = buildAxis(xSpec, theme, axisOpts);
    layout.yaxis = buildAxis(ySpec, theme, axisOpts);
    if (horizontal && !ySpec?.reverse && (layout.yaxis as Record<string, unknown>).autorange !== false) (layout.yaxis as Record<string, unknown>).autorange = "reversed";
    if (needY2) {
      const y2 = buildAxis(spec.y2Axis, theme, { ...axisOpts, grid: false });
      y2.overlaying = "y";
      y2.side = "right";
      y2.zeroline = false;
      if (y2.tickmode === undefined) y2.tickmode = "auto";
      if (resolved.some((r) => r.type === "pareto")) {
        y2.range = [0, 105];
        y2.autorange = false;
        y2.ticksuffix = "%";
      }
      layout.yaxis2 = y2;
    }
    if (layoutSpec.equalAspect) {
      const ya = layout.yaxis as Record<string, unknown>;
      ya.scaleanchor = "x";
      ya.scaleratio = 1;
      ya.constrain = "domain";
      (layout.xaxis as Record<string, unknown>).constrain = "domain";
    }
    const bm = layoutSpec.barMode ?? barModeFor(spec.type);
    if (bm === "percent") {
      layout.barmode = "stack";
      layout.barnorm = "percent";
    } else layout.barmode = hasHistogram && resolved.filter((r) => r.type === "histogram").length > 1 ? "overlay" : bm;
    if (spec.type === "box" || spec.type === "violin") {
      layout.boxmode = "group";
      layout.violinmode = "group";
    }
    if (resolved.length > 0 && resolved.every((r) => ["box", "violin"].includes(r.type)) && !resolved.some((r) => r.get("labels") || r.get("x"))) {
      (layout.xaxis as Record<string, unknown>).zeroline = false;
    }
  }
  if (domain !== "cartesian" && !data.some((d) => d.type === "scatter" || d.type === "bar")) {
    layout.xaxis = { visible: false };
    layout.yaxis = { visible: false };
  }
  if (polarUsed) {
    const ra: Record<string, unknown> = { gridcolor: theme.grid, linecolor: theme.axis, tickfont: { size: fontSize - 2 }, angle: 90, tickangle: 90 };
    const [rmin, rmax] = numericRange(spec.yAxis);
    if (rmin !== undefined || rmax !== undefined) ra.range = [rmin ?? 0, rmax ?? undefined];
    if (spec.yAxis?.title) ra.title = { text: axisTitle(spec.yAxis) };
    if (isNum(spec.yAxis?.dtick)) ra.dtick = spec.yAxis!.dtick;
    layout.polar = {
      bgcolor: layoutSpec.plotBackground ?? theme.plotBackground,
      radialaxis: ra,
      angularaxis: { gridcolor: theme.grid, linecolor: theme.axis, direction: spec.type === "radar" ? "clockwise" : "counterclockwise", rotation: spec.type === "radar" ? 90 : 0, thetaunit: angle === "deg" ? "degrees" : "radians" },
    };
  }
  if (data.length === 0 && warnings.length === 0) {
    annotations.push({ text: t("fig.noData"), xref: "paper", yref: "paper", x: 0.5, y: 0.5, showarrow: false, font: { size: fontSize, color: theme.muted } });
    layout.xaxis = { ...(layout.xaxis as object), showgrid: false, zeroline: false, showticklabels: false };
    layout.yaxis = { ...(layout.yaxis as object), showgrid: false, zeroline: false, showticklabels: false };
  }
  if (border && layout.xaxis && !(layout.xaxis as Record<string, unknown>).showline) {
    (layout.xaxis as Record<string, unknown>).showline = true;
  }

  const config: Record<string, unknown> = {
    responsive: true,
    displaylogo: false,
    scrollZoom: ctx.scrollZoom ?? true,
    doubleClick: false,
    displayModeBar: "hover",
    locale: ctx.locale ?? "ja",
    modeBarButtonsToRemove: ["sendDataToCloud", "lasso2d", "select2d", "toImage"],
    staticPlot: ctx.staticPlot ?? false,
  };

  return { data: data.map(stripUndefined), layout, config, warnings, info };
}

function barModeFor(type: ChartType): "group" | "stack" | "percent" | "overlay" {
  switch (type) {
    case "stackedColumn":
      return "stack";
    case "percentColumn":
      return "percent";
    default:
      return "group";
  }
}

function clipDomain(d: [number | null, number | null] | undefined, range: [number, number]): [number, number] {
  let a = range[0];
  let b = range[1];
  if (d) {
    if (isNum(d[0])) a = Math.max(a, d[0]);
    if (isNum(d[1])) b = Math.min(b, d[1]);
  }
  if (!(b > a)) {
    // 定義域が表示範囲外の場合も定義域そのものを描画
    if (d && isNum(d[0]) && isNum(d[1]) && d[1] > d[0]) return [d[0], d[1]];
    b = a + 1e-9;
  }
  return [a, b];
}

function mathDomain(s: SeriesSpec, dflt: [number, number]): [number, number] {
  const d = s.domain;
  const a = d && isNum(d[0]) ? d[0] : dflt[0];
  const b = d && isNum(d[1]) ? d[1] : dflt[1];
  return b > a ? [a, b] : dflt;
}

function stripLhs(e: string): string {
  const m = /^\s*[A-Za-z_]\w*(\s*\(\s*\w+\s*\))?\s*=(?!=)\s*(.+)$/.exec(e);
  return m ? m[2] : e;
}

function stripUndefined(o: Trace): Trace {
  const out: Trace = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
