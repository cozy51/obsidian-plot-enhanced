/**
 * グラフ種類の変更。互換性のあるデータ（x/y ⇔ labels/values など）は保持する。
 */
import { chartInfo, isSeriesCompatible } from "./chartTypes";
import { cloneSpec } from "./spec";
import type { ChartType, PlotSpec, Role, SeriesSpec } from "./types";

type Style = "xy" | "labelValue" | "values" | "math" | "matrix" | "vector" | "polar";

function styleOf(type: ChartType): Style {
  switch (type) {
    case "pie":
    case "donut":
    case "funnel":
    case "treemap":
    case "radar":
    case "waterfall":
    case "pareto":
      return "labelValue";
    case "histogram":
    case "box":
    case "violin":
      return "values";
    case "function":
    case "implicit":
    case "parametric":
    case "piecewise":
      return "math";
    case "polar":
      return "polar";
    case "heatmap":
    case "contour":
      return "matrix";
    case "vector":
    case "vectorField":
      return "vector";
    default:
      return "xy";
  }
}

function move(s: SeriesSpec, from: Role, to: Role): void {
  const sAny = s as Record<string, unknown>;
  if (sAny[to] === undefined && sAny[from] !== undefined) {
    sAny[to] = sAny[from];
    delete sAny[from];
  }
  if (s.columns && s.columns[from] !== undefined && s.columns[to] === undefined) {
    s.columns[to] = s.columns[from];
    delete s.columns[from];
  }
}

function hasData(s: SeriesSpec, role: Role): boolean {
  return (s as Record<string, unknown>)[role] !== undefined || s.columns?.[role] !== undefined;
}

/** 種類を変更した新しい spec を返す（元の spec は変更しない） */
export function changeChartType(spec: PlotSpec, newType: ChartType): PlotSpec {
  const out = cloneSpec(spec);
  const from = styleOf(spec.type);
  const to = styleOf(newType);
  out.type = newType;
  out.series = out.series.map((s0) => {
    const s = { ...s0, columns: s0.columns ? { ...s0.columns } : undefined };
    if (s.type && !isSeriesCompatible(newType, s.type)) delete s.type;
    const isMath = !!(s.expression || s.xExpression || s.pieces || s.uExpression);
    if (isMath) return cleanup(s);
    if (to === "labelValue") {
      move(s, "x", "labels");
      move(s, "y", "values");
    } else if (to === "values") {
      if (!hasData(s, "values")) {
        move(s, "y", "values");
        if (from === "labelValue" || hasData(s, "x")) move(s, "x", "labels");
      }
    } else if (to === "xy" || to === "math" || to === "vector") {
      move(s, "labels", "x");
      move(s, "values", "y");
      // 極座標データ → 直交
      move(s, "theta", "x");
      move(s, "r", "y");
    } else if (to === "polar") {
      move(s, "labels", "x");
      move(s, "values", "y");
    }
    if (newType === "combo" && !s.type) {
      // 複合グラフ: 2系列目以降は折れ線を既定に
      const idx = out.series.indexOf(s0);
      if (idx > 0) s.type = "line";
    }
    return cleanup(s);
  });
  if (newType === "donut" && out.layout?.hole === undefined) {
    /* 穴の大きさは既定値を使う */
  }
  if (chartInfo(newType).domain !== "cartesian" && out.layout) {
    delete out.layout.equalAspect;
  }
  return out;
}

function cleanup(s: SeriesSpec): SeriesSpec {
  if (s.columns && Object.keys(s.columns).length === 0) delete s.columns;
  if (s.columns === undefined) delete s.columns;
  return s;
}
