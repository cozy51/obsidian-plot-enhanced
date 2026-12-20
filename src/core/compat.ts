/**
 * 既存プラグインの保存形式との互換レイヤー。
 *
 * - obsidian-plotly (MIT, Copyright (c) 2021 Dmitriy Shulha): ```plotly ブロック
 *   （data / layout / config を持つ YAML/JSON）
 * - obsidian-functionplot (MIT, Copyright (c) 2022 Leonhard Masche): ```functionplot ブロック
 *   （--- で囲まれた YAMLヘッダー + 1行1関数）
 *
 * 形式の仕様は上記プラグインのソースコードを参照して実装した。コードの直接の複製は行っていない。
 */
import { parse as yamlParse } from "yaml";
import { SPEC_VERSION, type ChartType, type PlotSpec, type SeriesSpec, type SeriesType } from "./types";

export function looksLikePlotly(o: Record<string, unknown>): boolean {
  return Array.isArray(o.data) && !("series" in o);
}

const FP_HEADER = /^\s*---\s*\r?\n([\s\S]*?)\r?\n\s*---\s*(?:\r?\n|$)/;

export function looksLikeFunctionPlot(source: string): boolean {
  const m = FP_HEADER.exec(source);
  if (m) {
    const rest = source.slice(m[0].length);
    if (/^\s*series\s*:/m.test(rest) || /^\s*series\s*:/m.test(m[1])) return false;
    return /\b(bounds|xLabel|yLabel|disableZoom)\s*:/.test(m[1]) || /^\s*\w+\s*\(\s*x\s*\)\s*=/m.test(rest) || /fn\s*=/.test(rest);
  }
  const lines = source.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.length > 0 && lines.every((l) => /^[A-Za-z_]\w*\s*\(\s*x\s*\)\s*=/.test(l) || /^fn\s*=/.test(l));
}

/** functionplot ブロックを変換 */
export function fromFunctionPlot(source: string): { spec: PlotSpec; warnings: string[] } {
  const warnings: string[] = [];
  let header: Record<string, unknown> = {};
  let body = source;
  const m = FP_HEADER.exec(source);
  if (m) {
    try {
      header = (yamlParse(m[1]) as Record<string, unknown>) ?? {};
    } catch (e) {
      warnings.push("functionplot ヘッダーの解析に失敗しました");
    }
    body = source.slice(m[0].length);
  }
  const series: SeriesSpec[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (/^fn\s*=/.test(line) || line.includes("@")) {
      const props: Record<string, string> = {};
      for (const part of line.split("@")) {
        const idx = part.indexOf("=");
        if (idx < 0) continue;
        props[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
      }
      const fn = props.fn ?? Object.entries(props).find(([k]) => /\(x\)$/.test(k))?.[1];
      if (!fn) continue;
      const s: SeriesSpec = { type: "function", expression: `y = ${fn}` };
      if (props.color) s.color = props.color;
      if (props.nSamples) s.samples = Number(props.nSamples);
      if (props.range) {
        try {
          const r = JSON.parse(props.range);
          if (Array.isArray(r) && r.length === 2) s.domain = [Number(r[0]), Number(r[1])];
        } catch {
          /* noop */
        }
      }
      if (props.graphType === "scatter") s.marker = { symbol: "circle", size: 4 };
      series.push(s);
    } else {
      const fm = /^([A-Za-z_]\w*)\s*\(\s*x\s*\)\s*=\s*(.+)$/.exec(line);
      if (fm) series.push({ name: `${fm[1]}(x)`, type: "function", expression: `${fm[1]}(x) = ${fm[2]}` });
      else series.push({ type: "function", expression: line });
    }
  }
  const spec: PlotSpec = { version: SPEC_VERSION, type: "function", series };
  if (typeof header.title === "string" && header.title) spec.title = header.title;
  const bounds = Array.isArray(header.bounds) ? (header.bounds as unknown[]).map(Number) : [-10, 10, -10, 10];
  spec.xAxis = { title: typeof header.xLabel === "string" && header.xLabel ? header.xLabel : undefined, min: bounds[0], max: bounds[1] };
  spec.yAxis = { title: typeof header.yLabel === "string" && header.yLabel ? header.yLabel : undefined, min: bounds[2], max: bounds[3] };
  spec.layout = { grid: header.grid !== false };
  return { spec, warnings };
}

type Trace = Record<string, unknown>;

function traceToSeries(t: Trace, layout: Record<string, unknown>): SeriesSpec {
  const s: SeriesSpec = {};
  if (typeof t.name === "string") s.name = t.name;
  const type = (t.type as string) ?? "scatter";
  const mode = (t.mode as string) ?? "";
  let st: SeriesType = "line";
  switch (type) {
    case "scatter":
    case "scattergl":
      if (t.fill === "tozeroy" || t.fill === "tonexty") st = "area";
      else if (mode && !mode.includes("lines")) st = "scatter";
      else st = "line";
      if (isObj(t.marker) && Array.isArray((t.marker as Trace).size)) st = "bubble";
      break;
    case "bar":
      st = t.orientation === "h" ? "bar" : "column";
      break;
    case "pie":
      st = typeof t.hole === "number" && t.hole > 0 ? "donut" : "pie";
      break;
    case "scatterpolar":
      st = t.fill === "toself" ? "radar" : "polarData";
      break;
    case "histogram":
    case "box":
    case "violin":
    case "heatmap":
    case "contour":
    case "waterfall":
    case "funnel":
    case "treemap":
      st = type as SeriesType;
      break;
    default:
      st = "line";
  }
  s.type = st;
  const arr = (k: string) => (Array.isArray(t[k]) ? (t[k] as never[]) : undefined);
  if (st === "pie" || st === "donut") {
    s.labels = arr("labels");
    s.values = arr("values");
  } else if (st === "treemap") {
    s.labels = arr("labels");
    s.values = arr("values");
    s.parents = arr("parents");
  } else if (st === "funnel" || st === "waterfall") {
    const horizontal = t.orientation === "h" || st === "funnel";
    s.labels = horizontal ? arr("y") : arr("x");
    s.values = horizontal ? arr("x") : arr("y");
    if (st === "waterfall") s.measure = arr("measure");
  } else if (st === "radar" || st === "polarData") {
    if (st === "radar") {
      s.labels = arr("theta");
      s.values = arr("r");
    } else {
      s.r = arr("r");
      s.theta = arr("theta");
    }
  } else if (st === "histogram" || st === "box" || st === "violin") {
    s.values = arr("y") ?? arr("x");
  } else if (st === "heatmap" || st === "contour") {
    s.z = Array.isArray(t.z) ? (t.z as never) : undefined;
    s.x = arr("x");
    s.y = arr("y");
  } else if (st === "bar") {
    s.x = arr("y");
    s.y = arr("x");
  } else {
    s.x = arr("x");
    s.y = arr("y");
    if (st === "bubble" && isObj(t.marker)) s.size = (t.marker as Trace).size as never;
  }
  const marker = isObj(t.marker) ? (t.marker as Trace) : undefined;
  const line = isObj(t.line) ? (t.line as Trace) : undefined;
  const color = (line?.color ?? marker?.color) as unknown;
  if (typeof color === "string") s.color = color;
  if (typeof line?.width === "number") s.lineWidth = line.width;
  if (typeof line?.dash === "string") s.dash = line.dash as SeriesSpec["dash"];
  if (typeof t.opacity === "number") s.opacity = t.opacity;
  if (t.yaxis === "y2") s.axis = "y2";
  if (t.visible === false || t.visible === "legendonly") s.visible = false;
  const ey = isObj(t.error_y) ? (t.error_y as Trace) : undefined;
  if (ey && Array.isArray(ey.array)) {
    s.error = ey.array as never;
    if (Array.isArray(ey.arrayminus)) s.errorMinus = ey.arrayminus as never;
    if (s.type === "scatter" || s.type === "line") s.type = "errorbar";
  }
  void layout;
  return s;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function axisTitle(a: unknown): string | undefined {
  if (!isObj(a)) return undefined;
  const t = a.title;
  if (typeof t === "string") return t;
  if (isObj(t) && typeof t.text === "string") return t.text;
  return undefined;
}

/** plotly ブロック（data/layout/config）を変換 */
export function fromPlotly(o: Record<string, unknown>): {
  spec: PlotSpec;
  warnings: string[];
  rawPlotly: { data: unknown[]; layout?: Record<string, unknown>; config?: Record<string, unknown> };
} {
  const warnings: string[] = [];
  const data = (o.data as unknown[]).filter(isObj) as Trace[];
  const layout = isObj(o.layout) ? o.layout : {};
  const series = data.map((t) => traceToSeries(t, layout));
  const types = new Set(series.map((s) => s.type));
  let chart: ChartType = "scatter";
  const first = series[0]?.type;
  const barmode = layout.barmode as string | undefined;
  if (types.size > 1) chart = "combo";
  else if (first === "column") chart = barmode === "stack" ? (layout.barnorm ? "percentColumn" : "stackedColumn") : "column";
  else if (first === "polarData") chart = "polar";
  else if (first) chart = first as ChartType;
  if (chart === "combo" && [...types].some((t) => t === "pie" || t === "donut" || t === "treemap")) {
    warnings.push("円グラフ等と他の種類の混在は一部のみ変換されます");
  }
  if (types.size === 1) for (const s of series) delete s.type;
  const spec: PlotSpec = { version: SPEC_VERSION, type: chart, series };
  const title = layout.title;
  if (typeof title === "string") spec.title = title;
  else if (isObj(title) && typeof title.text === "string") spec.title = title.text;
  const xa = layout.xaxis as Record<string, unknown> | undefined;
  const ya = layout.yaxis as Record<string, unknown> | undefined;
  const conv = (a: Record<string, unknown> | undefined) => {
    if (!isObj(a)) return undefined;
    const out: Record<string, unknown> = {};
    const t = axisTitle(a);
    if (t) out.title = t;
    if (Array.isArray(a.range) && a.range.length === 2) {
      out.min = a.range[0];
      out.max = a.range[1];
    }
    if (a.type === "log" || a.type === "date" || a.type === "category") out.scale = a.type;
    if (typeof a.dtick === "number") out.dtick = a.dtick;
    if (a.autorange === "reversed") out.reverse = true;
    return Object.keys(out).length ? out : undefined;
  };
  spec.xAxis = conv(xa);
  spec.yAxis = conv(ya);
  spec.y2Axis = conv(layout.yaxis2 as Record<string, unknown>);
  const lay: Record<string, unknown> = {};
  if (typeof layout.height === "number") lay.height = layout.height;
  if (typeof layout.width === "number") lay.width = layout.width;
  if (layout.showlegend === false) lay.legend = false;
  if (Object.keys(lay).length) spec.layout = lay;
  return {
    spec,
    warnings,
    rawPlotly: { data: o.data as unknown[], layout: layout as Record<string, unknown>, config: isObj(o.config) ? o.config : undefined },
  };
}
