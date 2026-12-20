/**
 * コードブロック（YAML/JSON）⇔ PlotSpec の相互変換。
 */
import { Document, isMap, isSeq, isScalar, parse as yamlParse, visit, type Node as YamlNode } from "yaml";
import { CHART_TYPE_IDS, ALL_SERIES_TYPES } from "./chartTypes";
import { fromFunctionPlot, fromPlotly, looksLikeFunctionPlot, looksLikePlotly } from "./compat";
import { SPEC_VERSION, type ChartType, type ParseResult, type PlotSpec, type SeriesSpec } from "./types";

export const CODE_BLOCK_LANG = "plot-enhanced";

/** キーの出力順（可読性のため固定） */
const TOP_ORDER = [
  "version", "type", "title", "subtitle", "data", "variables", "math",
  "xAxis", "yAxis", "y2Axis", "series", "referenceLines", "bands", "annotations", "layout",
];
const SERIES_ORDER = [
  "id", "name", "type", "visible", "axis", "color", "opacity", "lineWidth", "dash", "marker", "fill", "dataLabels",
  "columns", "expression", "xExpression", "yExpression", "uExpression", "vExpression", "pieces", "domain", "samples", "step", "grid", "scale",
  "x", "y", "labels", "values", "parents", "measure", "size", "error", "errorMinus", "color_by", "u", "v", "r", "theta", "z",
  "bins", "colorscale", "trendlines", "stats",
];

export function defaultSpec(type: ChartType = "scatter"): PlotSpec {
  return { version: SPEC_VERSION, type, series: [] };
}

class SpecError extends Error {}

/** YAMLまたはJSONを解析 */
function parseText(source: string): unknown {
  const t = source.trim();
  if (t === "") return {};
  if (t.startsWith("{")) {
    try {
      return JSON.parse(t);
    } catch {
      /* YAMLとして再試行（YAMLはJSONの上位互換） */
    }
  }
  return yamlParse(t, { prettyErrors: true, uniqueKeys: false });
}

/**
 * コードブロックの内容を PlotSpec へ変換する。
 * 不正な値は可能な限り補正し、warnings に内容を記録する（描画は継続する）。
 */
export function parseSpec(source: string): ParseResult {
  if (looksLikeFunctionPlot(source)) {
    const r = fromFunctionPlot(source);
    return { ...r, spec: normalizeSpec(r.spec, r.warnings), importedFrom: "functionplot" };
  }
  let obj: unknown;
  try {
    obj = parseText(source);
  } catch (e) {
    throw new SpecError(`YAMLの構文エラー: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (obj === null || obj === undefined) obj = {};
  if (typeof obj !== "object" || Array.isArray(obj)) throw new SpecError("グラフ定義はキーと値の組（YAMLマップ）で記述してください");
  if (looksLikePlotly(obj as Record<string, unknown>)) {
    const r = fromPlotly(obj as Record<string, unknown>);
    return { ...r, spec: normalizeSpec(r.spec, r.warnings), importedFrom: "plotly" };
  }
  const warnings: string[] = [];
  const spec = normalizeSpec(obj as Record<string, unknown>, warnings);
  return { spec, warnings };
}

export { SpecError };

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** 値の型を補正しつつ PlotSpec を構築 */
export function normalizeSpec(input: Record<string, unknown> | PlotSpec, warnings: string[] = []): PlotSpec {
  const o = { ...(input as Record<string, unknown>) };
  const spec: PlotSpec = { ...(o as unknown as PlotSpec) };
  spec.version = typeof o.version === "number" ? o.version : SPEC_VERSION;
  if (spec.version > SPEC_VERSION) warnings.push(`未対応のバージョン ${spec.version} です。互換モードで表示します`);
  const type = o.type as ChartType;
  if (!CHART_TYPE_IDS.includes(type)) {
    if (o.type !== undefined) warnings.push(`不明なグラフ種類「${String(o.type)}」のため散布図として表示します`);
    spec.type = inferChartType(o);
  }
  if (o.title !== undefined && typeof o.title !== "string") spec.title = String(o.title);
  if (o.subtitle !== undefined && typeof o.subtitle !== "string") spec.subtitle = String(o.subtitle);
  let series = o.series;
  if (series === undefined || series === null) series = [];
  if (!Array.isArray(series)) {
    if (isObj(series)) series = [series];
    else {
      warnings.push("series はリストで記述してください");
      series = [];
    }
  }
  spec.series = (series as unknown[])
    .filter((s, i) => {
      if (!isObj(s)) {
        warnings.push(`系列 ${i + 1} の形式が不正なため無視しました`);
        return false;
      }
      return true;
    })
    .map((s, i) => normalizeSeries(s as Record<string, unknown>, i, warnings));
  for (const k of ["xAxis", "yAxis", "y2Axis", "layout", "math", "data"] as const) {
    if (o[k] !== undefined && !isObj(o[k])) {
      warnings.push(`${k} の形式が不正なため無視しました`);
      delete (spec as unknown as Record<string, unknown>)[k];
    }
  }
  if (spec.data && spec.data.rows && !Array.isArray(spec.data.rows)) {
    warnings.push("data.rows はリストで記述してください");
    delete spec.data.rows;
  }
  if (spec.data?.rows) spec.data.rows = spec.data.rows.map((r) => (Array.isArray(r) ? r : [r as never]));
  for (const k of ["referenceLines", "bands", "annotations"] as const) {
    const v = o[k];
    if (v !== undefined && !Array.isArray(v)) {
      warnings.push(`${k} はリストで記述してください`);
      delete (spec as unknown as Record<string, unknown>)[k];
    }
  }
  return spec;
}

function inferChartType(o: Record<string, unknown>): ChartType {
  const s = Array.isArray(o.series) ? (o.series as Record<string, unknown>[]) : [];
  if (s.length > 0 && s.every((x) => isObj(x) && (x.expression || x.type === "function"))) return "function";
  return "scatter";
}

function normalizeSeries(s: Record<string, unknown>, i: number, warnings: string[]): SeriesSpec {
  const out: SeriesSpec = { ...(s as SeriesSpec) };
  if (s.type !== undefined && !ALL_SERIES_TYPES.includes(s.type as never)) {
    warnings.push(`系列 ${i + 1}: 不明な系列種類「${String(s.type)}」は無視しました`);
    delete out.type;
  }
  if (out.name !== undefined && typeof out.name !== "string") out.name = String(out.name);
  if (out.expression !== undefined && typeof out.expression !== "string") out.expression = String(out.expression);
  for (const k of ["x", "y", "labels", "values", "size", "error", "errorMinus", "color_by", "parents", "u", "v", "r", "theta", "measure"] as const) {
    const v = s[k];
    if (v === undefined) continue;
    if (!Array.isArray(v)) {
      if (typeof v === "string" && (k === "x" || k === "y")) {
        // x: "荷重" のように列名が書かれた場合は列参照として扱う
        out.columns = { ...(out.columns ?? {}), [k]: v };
        delete out[k];
      } else if (typeof v === "number") {
        out[k] = [v];
      } else {
        warnings.push(`系列 ${i + 1}: ${k} はリストで記述してください`);
        delete out[k];
      }
    }
  }
  if (s.domain !== undefined) {
    const d = s.domain;
    if (!Array.isArray(d) || d.length !== 2) {
      warnings.push(`系列 ${i + 1}: domain は [開始, 終了] で記述してください`);
      delete out.domain;
    } else out.domain = [toNumOrNull(d[0]), toNumOrNull(d[1])];
  }
  return out;
}

function toNumOrNull(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** 空の値を取り除く（undefined / 空オブジェクト / 空配列は省略） */
function prune(v: unknown, keepEmptyArray = false): unknown {
  if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : prune(x, true)));
  if (isObj(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) {
      if (val === undefined) continue;
      const p = prune(val);
      if (p === undefined) continue;
      if (isObj(p) && Object.keys(p).length === 0) continue;
      if (Array.isArray(p) && p.length === 0 && !keepEmptyArray && k !== "series") continue;
      out[k] = p;
    }
    return out;
  }
  if (typeof v === "number" && !Number.isFinite(v)) return null;
  return v;
}

function ordered(obj: Record<string, unknown>, order: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of order) if (k in obj) out[k] = obj[k];
  for (const k of Object.keys(obj)) if (!(k in out)) out[k] = obj[k];
  return out;
}

/**
 * PlotSpec を可読性の高いYAMLへ変換する。
 * 数値・文字列の配列はフロー形式（[1, 2, 3]）、表の行は1行1レコードで出力する。
 */
/** 編集画面が内部的に付与した系列IDを取り除く（ユーザーが書いたIDは残す） */
function stripInternalIds(spec: PlotSpec): PlotSpec {
  if (!spec.series?.some((s) => s.id?.startsWith(INTERNAL_ID_PREFIX))) return spec;
  return { ...spec, series: spec.series.map((s) => (s.id?.startsWith(INTERNAL_ID_PREFIX) ? { ...s, id: undefined } : s)) };
}

export function serializeSpec(spec: PlotSpec): string {
  const clean = prune(stripInternalIds(spec)) as Record<string, unknown>;
  if (Array.isArray(clean.series)) {
    clean.series = (clean.series as Record<string, unknown>[]).map((s) => ordered(s, SERIES_ORDER));
  }
  const obj = ordered(clean, TOP_ORDER);
  const doc = new Document(obj);
  visit(doc, {
    Seq(_key, node) {
      const n = node as unknown as { items: YamlNode[]; flow?: boolean };
      if (n.items.every((it) => isScalar(it))) n.flow = true;
    },
    Map(_key, node, path) {
      // 小さなマップ（marker, domain相当, margin, columns）はフロー形式
      const parent = path[path.length - 1] as unknown as { key?: { value?: string } } | undefined;
      const keyName = parent && "key" in parent ? (parent.key as { value?: string } | undefined)?.value : undefined;
      if (keyName && ["marker", "margin", "columns"].includes(keyName) && isMap(node) && node.items.every((p) => isScalar(p.value))) {
        (node as unknown as { flow: boolean }).flow = true;
      }
    },
  });
  // series のリストやテーブル行の外側はブロック形式を維持
  visit(doc, {
    Seq(_key, node) {
      const n = node as unknown as { items: YamlNode[]; flow?: boolean };
      if (n.items.some((it) => isSeq(it) || isMap(it))) n.flow = false;
    },
  });
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false, indentSeq: true });
}

/** JSON形式で出力 */
export function serializeSpecJson(spec: PlotSpec): string {
  return JSON.stringify(prune(stripInternalIds(spec)), null, 2);
}

/** ディープコピー */
export function cloneSpec<T>(spec: T): T {
  return JSON.parse(JSON.stringify(spec)) as T;
}

const INTERNAL_ID_PREFIX = "__pe";
let idCounter = 0;
/** 編集画面用の一時的な系列ID（保存時には出力されない） */
export function newSeriesId(): string {
  idCounter = (idCounter + 1) % 1e6;
  return `${INTERNAL_ID_PREFIX}${Date.now().toString(36).slice(-4)}${idCounter.toString(36)}`;
}
