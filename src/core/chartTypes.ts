import type { ChartType, Role, SeriesType } from "./types";

export type ChartCategory = "basic" | "compare" | "stats" | "tech" | "other";

/** 描画座標系 */
export type Domain = "cartesian" | "polar" | "pie" | "funnel" | "treemap";

export interface ChartTypeInfo {
  id: ChartType;
  category: ChartCategory;
  /** 系列の既定種類 */
  seriesType: SeriesType;
  domain: Domain;
}

export const CHART_TYPES: ChartTypeInfo[] = [
  { id: "line", category: "basic", seriesType: "line", domain: "cartesian" },
  { id: "column", category: "basic", seriesType: "column", domain: "cartesian" },
  { id: "bar", category: "basic", seriesType: "bar", domain: "cartesian" },
  { id: "scatter", category: "basic", seriesType: "scatter", domain: "cartesian" },
  { id: "area", category: "basic", seriesType: "area", domain: "cartesian" },
  { id: "pie", category: "basic", seriesType: "pie", domain: "pie" },
  { id: "donut", category: "basic", seriesType: "donut", domain: "pie" },
  { id: "groupedColumn", category: "compare", seriesType: "column", domain: "cartesian" },
  { id: "stackedColumn", category: "compare", seriesType: "column", domain: "cartesian" },
  { id: "percentColumn", category: "compare", seriesType: "column", domain: "cartesian" },
  { id: "combo", category: "compare", seriesType: "column", domain: "cartesian" },
  { id: "radar", category: "compare", seriesType: "radar", domain: "polar" },
  { id: "waterfall", category: "compare", seriesType: "waterfall", domain: "cartesian" },
  { id: "pareto", category: "compare", seriesType: "pareto", domain: "cartesian" },
  { id: "histogram", category: "stats", seriesType: "histogram", domain: "cartesian" },
  { id: "box", category: "stats", seriesType: "box", domain: "cartesian" },
  { id: "violin", category: "stats", seriesType: "violin", domain: "cartesian" },
  { id: "errorbar", category: "stats", seriesType: "errorbar", domain: "cartesian" },
  { id: "function", category: "tech", seriesType: "function", domain: "cartesian" },
  { id: "implicit", category: "tech", seriesType: "implicit", domain: "cartesian" },
  { id: "parametric", category: "tech", seriesType: "parametric", domain: "cartesian" },
  { id: "piecewise", category: "tech", seriesType: "piecewise", domain: "cartesian" },
  { id: "polar", category: "tech", seriesType: "polar", domain: "polar" },
  { id: "vector", category: "tech", seriesType: "vector", domain: "cartesian" },
  { id: "vectorField", category: "tech", seriesType: "vectorField", domain: "cartesian" },
  { id: "heatmap", category: "tech", seriesType: "heatmap", domain: "cartesian" },
  { id: "contour", category: "tech", seriesType: "contour", domain: "cartesian" },
  { id: "bubble", category: "other", seriesType: "bubble", domain: "cartesian" },
  { id: "funnel", category: "other", seriesType: "funnel", domain: "funnel" },
  { id: "treemap", category: "other", seriesType: "treemap", domain: "treemap" },
];

export const CHART_TYPE_IDS = CHART_TYPES.map((c) => c.id);

export function chartInfo(type: ChartType): ChartTypeInfo {
  return CHART_TYPES.find((c) => c.id === type) ?? CHART_TYPES[3];
}

export const ALL_SERIES_TYPES: SeriesType[] = [
  "line", "scatter", "column", "bar", "area", "pie", "donut", "histogram", "box", "violin",
  "errorbar", "bubble", "function", "implicit", "parametric", "piecewise", "polar", "polarData",
  "vector", "vectorField", "heatmap", "contour", "radar", "waterfall", "funnel", "treemap", "pareto",
];

/** 系列種類ごとの座標系 */
export function seriesDomain(t: SeriesType): Domain {
  switch (t) {
    case "pie":
    case "donut":
      return "pie";
    case "radar":
    case "polar":
    case "polarData":
      return "polar";
    case "funnel":
      return "funnel";
    case "treemap":
      return "treemap";
    default:
      return "cartesian";
  }
}

/** 数式系の系列か */
export function isMathSeries(t: SeriesType): boolean {
  return ["function", "implicit", "parametric", "piecewise", "polar", "vectorField"].includes(t);
}

/** 系列種類ごとのデータ列の役割（GUIでは必要なものだけ表示する） */
export function rolesFor(t: SeriesType): { required: Role[]; optional: Role[] } {
  switch (t) {
    case "line":
    case "scatter":
    case "area":
      return { required: ["y"], optional: ["x", "error", "color"] };
    case "column":
    case "bar":
      return { required: ["y"], optional: ["x", "error"] };
    case "errorbar":
      return { required: ["x", "y", "error"], optional: ["errorMinus"] };
    case "bubble":
      return { required: ["x", "y", "size"], optional: ["color"] };
    case "pie":
    case "donut":
    case "funnel":
    case "pareto":
      return { required: ["labels", "values"], optional: [] };
    case "waterfall":
      return { required: ["labels", "values"], optional: ["measure"] };
    case "treemap":
      return { required: ["labels", "values"], optional: ["parents"] };
    case "radar":
      return { required: ["labels", "values"], optional: [] };
    case "histogram":
      return { required: ["values"], optional: [] };
    case "box":
    case "violin":
      return { required: ["values"], optional: ["labels"] };
    case "polarData":
      return { required: ["r", "theta"], optional: [] };
    case "vector":
      return { required: ["x", "y", "u", "v"], optional: [] };
    case "heatmap":
    case "contour":
      return { required: [], optional: ["x", "y"] };
    default:
      return { required: [], optional: [] };
  }
}

/**
 * 種類変更時の互換性判定。互換性のない系列は種類の上書きをリセットし、
 * データ列（x, y, labels, values…）は保持したまま新しい種類へ読み替える。
 */
export function isSeriesCompatible(chart: ChartType, s: SeriesType): boolean {
  const d = chartInfo(chart).domain;
  const sd = seriesDomain(s);
  if (d !== sd) return false;
  if (d === "cartesian") {
    // 統計系や行列系は専用グラフ以外では種類上書きを解除
    const specialized: SeriesType[] = ["histogram", "box", "violin", "waterfall", "pareto", "heatmap", "contour"];
    if (specialized.includes(s)) return chartInfo(chart).seriesType === s || chart === "combo";
  }
  return true;
}
