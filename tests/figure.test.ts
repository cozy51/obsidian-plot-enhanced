import { describe, expect, it } from "vitest";
import { buildFigure, buildAxis, DEFAULT_THEME, decimateMinMax, effectiveSeriesType, type ThemeColors } from "../src/core/figure";
import { SAMPLES } from "../src/core/samples";
import { CHART_TYPES } from "../src/core/chartTypes";
import { parseSpec, serializeSpec } from "../src/core/spec";
import { changeChartType } from "../src/core/convert";
import type { PlotSpec } from "../src/core/types";

const expectedTrace: Record<string, string> = {
  line: "scatter", column: "bar", bar: "bar", scatter: "scatter", area: "scatter", pie: "pie", donut: "pie",
  groupedColumn: "bar", stackedColumn: "bar", percentColumn: "bar", combo: "bar", radar: "scatterpolar",
  waterfall: "waterfall", pareto: "bar", histogram: "histogram", box: "box", violin: "violin", errorbar: "scatter",
  function: "scatter", implicit: "scatter", parametric: "scatter", piecewise: "scatter", polar: "scatterpolar",
  vector: "scatter", vectorField: "scatter", heatmap: "heatmap", contour: "contour", bubble: "scatter",
  funnel: "funnel", treemap: "treemap",
};

describe("全グラフ種類のサンプルが警告なしで描画データを生成する", () => {
  it("30種類すべてにサンプルがある", () => {
    expect(CHART_TYPES.length).toBe(30);
    for (const c of CHART_TYPES) expect(SAMPLES[c.id]).toBeDefined();
  });
  for (const c of CHART_TYPES) {
    it(`${c.id}`, () => {
      const spec = SAMPLES[c.id];
      const fig = buildFigure(spec);
      expect(fig.warnings).toEqual([]);
      expect(fig.data.length).toBeGreaterThan(0);
      expect(fig.data[0].type).toBe(expectedTrace[c.id]);
      // 数値データにNaN/Infinityが含まれない（nullで欠損を表す）
      for (const tr of fig.data) {
        for (const k of ["x", "y", "r", "values"]) {
          const arr = tr[k];
          if (Array.isArray(arr)) for (const v of arr) if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
        }
      }
      // YAML往復後も同じ図になる
      const again = buildFigure(parseSpec(serializeSpec(spec)).spec);
      expect(JSON.stringify(again.data)).toBe(JSON.stringify(fig.data));
    });
  }
});

describe("軸の正確な設定", () => {
  it("min/maxを厳密な範囲として設定", () => {
    const ax = buildAxis({ min: 0, max: 500, dtick: 100, minorDtick: 20, decimals: 1 }, DEFAULT_THEME, { grid: true, border: false, fontSize: 12 });
    expect(ax.range).toEqual([0, 500]);
    expect(ax.autorange).toBe(false);
    expect(ax.dtick).toBe(100);
    expect(ax.tick0).toBe(0);
    expect((ax.minor as Record<string, unknown>).dtick).toBe(20);
    expect(ax.tickformat).toBe(".1f");
  });
  it("対数軸の範囲はlog10で指定", () => {
    const ax = buildAxis({ scale: "log", min: 1, max: 1000 }, DEFAULT_THEME, { grid: true, border: false, fontSize: 12 });
    expect(ax.type).toBe("log");
    expect(ax.range).toEqual([0, 3]);
  });
  it("反転・片側のみ指定", () => {
    expect(buildAxis({ min: 0, max: 10, reverse: true }, DEFAULT_THEME, { grid: true, border: false, fontSize: 12 }).range).toEqual([10, 0]);
    const half = buildAxis({ min: 0 }, DEFAULT_THEME, { grid: true, border: false, fontSize: 12 });
    expect(half.autorangeoptions).toEqual({ minallowed: 0 });
  });
  it("単位付きタイトル", () => {
    const ax = buildAxis({ title: "荷重", unit: "N" }, DEFAULT_THEME, { grid: true, border: false, fontSize: 12 });
    expect((ax.title as { text: string }).text).toBe("荷重 [N]");
  });
  it("等倍表示と第2軸", () => {
    const fig = buildFigure({ ...SAMPLES.combo, layout: { equalAspect: true } });
    expect((fig.layout.yaxis as Record<string, unknown>).scaleanchor).toBe("x");
    expect((fig.layout.yaxis2 as Record<string, unknown>).overlaying).toBe("y");
    expect(fig.data[1].yaxis).toBe("y2");
  });
  it("日付軸・カテゴリ軸", () => {
    const fig = buildFigure({ version: 1, type: "line", xAxis: { scale: "date", dateFormat: "%m/%d" }, series: [{ x: ["2024-01-01", "2024-01-02"], y: [1, 2] }] });
    expect((fig.layout.xaxis as Record<string, unknown>).type).toBe("date");
    expect((fig.layout.xaxis as Record<string, unknown>).tickformat).toBe("%m/%d");
  });
});

describe("数式と実測値の重ね描き", () => {
  it("理論値は表示範囲（0〜500）で描画され、実測値と同じ軸に載る", () => {
    const fig = buildFigure(SAMPLES.scatter);
    const fn = fig.data.find((d) => d.name === "理論値")!;
    const xs = (fn.x as number[]).filter((v) => v !== null);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBe(500);
    expect((fn.y as number[])[xs.length - 1]).toBeCloseTo(2.5);
    expect(fig.data[0].mode).toBe("markers");
    // 線形近似と R²
    expect(fig.info.some((s) => s.includes("R²"))).toBe(true);
  });
  it("スライダー変数の上書き", () => {
    const fig = buildFigure(SAMPLES.function, { variableOverrides: { a: 2 } });
    const ys = (fig.data[0].y as (number | null)[]).filter((v): v is number => v !== null);
    expect(Math.max(...ys)).toBeCloseTo(2, 2);
  });
  it("表示範囲の変更で再サンプリング", () => {
    const fig = buildFigure(SAMPLES.function, { view: { x: [100, 110] } });
    const xs = (fig.data[0].x as (number | null)[]).filter((v): v is number => v !== null);
    expect(Math.min(...xs)).toBeLessThan(100);
    expect(Math.max(...xs)).toBeGreaterThan(110);
  });
  it("度数法", () => {
    const fig = buildFigure({ version: 1, type: "function", math: { angle: "deg" }, xAxis: { min: 0, max: 360 }, series: [{ expression: "y = sin(x)" }] });
    const ys = (fig.data[0].y as number[]).filter((v) => v !== null);
    expect(Math.max(...ys)).toBeCloseTo(1, 3);
  });
  it("ユーザー定義関数を他の系列から参照", () => {
    const fig = buildFigure({ version: 1, type: "function", xAxis: { min: 0, max: 2 }, series: [{ expression: "f(x) = x^2" }, { expression: "y = f(x) + 1" }] });
    expect(fig.warnings).toEqual([]);
    const ys = (fig.data[1].y as number[]).filter((v) => v !== null);
    expect(ys[ys.length - 1]).toBeCloseTo(5);
  });
});

describe("不正な入力への耐性", () => {
  it("不正な数式は警告を出して他の系列は描画", () => {
    const fig = buildFigure({ version: 1, type: "function", series: [{ name: "bad", expression: "y = (x +" }, { name: "ok", expression: "y = x" }] });
    expect(fig.warnings.length).toBe(1);
    expect(fig.warnings[0]).toContain("bad");
    expect(fig.data.length).toBe(1);
  });
  it("数式のない数式系列", () => {
    const fig = buildFigure({ version: 1, type: "line", series: [{ type: "parametric" }] });
    expect(fig.warnings.length).toBe(1);
  });
  it("文字列や欠損を含むデータ", () => {
    const fig = buildFigure({ version: 1, type: "line", series: [{ x: [1, 2, 3, 4], y: [1, "abc", null, 4] }] });
    expect(fig.data[0].y).toEqual([1, null, null, 4]);
  });
  it("データなしでもエラーにならない", () => {
    const fig = buildFigure({ version: 1, type: "scatter", series: [] });
    expect(fig.data).toEqual([]);
    expect((fig.layout.annotations as unknown[]).length).toBe(1);
  });
  it("HTMLを含むタイトルはエスケープ", () => {
    const fig = buildFigure({ version: 1, type: "line", title: "<img src=x onerror=alert(1)>", series: [] });
    expect(JSON.stringify(fig.layout.title)).not.toContain("<img");
  });
});

describe("統計・補助情報", () => {
  const base: PlotSpec = { version: 1, type: "scatter", series: [{ name: "d", x: [1, 2, 3, 4, 5], y: [2, 4, 6, 8, 10], stats: ["mean", "max", "min", "std"], trendlines: [{ type: "polynomial", order: 2 }, { type: "movingAverage", period: 2 }] }], referenceLines: [{ value: 9, kind: "upper" }, { value: 1, kind: "lower" }, { axis: "x", value: 3 }], bands: [{ from: 3, to: 7, label: "許容範囲" }], annotations: [{ x: 3, y: 6, text: "注目" }] };
  it("元データを変更せず追加系列として表示", () => {
    const copy = JSON.parse(JSON.stringify(base));
    const fig = buildFigure(base);
    expect(base).toEqual(copy);
    expect(fig.data[0].y).toEqual([2, 4, 6, 8, 10]);
    expect(fig.data.some((d) => String(d.name).startsWith("平均"))).toBe(true);
    expect(fig.data.some((d) => String(d.name).startsWith("多項式近似"))).toBe(true);
    expect(fig.data.some((d) => String(d.name).startsWith("移動平均"))).toBe(true);
    expect((fig.layout.shapes as unknown[]).length).toBe(4);
    expect((fig.layout.annotations as unknown[]).length).toBe(1);
  });
  it("色分け（カテゴリ）で系列を分割", () => {
    const fig = buildFigure({ version: 1, type: "scatter", series: [{ name: "s", x: [1, 2, 3], y: [1, 2, 3], color_by: ["A", "B", "A"] }] });
    expect(fig.data.length).toBe(2);
    expect(fig.data[0].x).toEqual([1, 3]);
  });
  it("パレート図の累積比率", () => {
    const fig = buildFigure(SAMPLES.pareto);
    const cum = fig.data[1].y as number[];
    expect(cum[cum.length - 1]).toBeCloseTo(100);
    expect(fig.data[0].y).toEqual([45, 30, 12, 8, 5, 3]);
  });
  it("共有データ表の列参照", () => {
    const fig = buildFigure(SAMPLES.groupedColumn, { table: { columns: SAMPLES.groupedColumn.data!.columns!, rows: SAMPLES.groupedColumn.data!.rows! } });
    expect(fig.data[1].y).toEqual([135, 160, 170, 190]);
    expect(fig.data[0].x).toEqual(["Q1", "Q2", "Q3", "Q4"]);
  });
  it("100%積み上げ", () => {
    const fig = buildFigure(SAMPLES.percentColumn);
    expect(fig.layout.barnorm).toBe("percent");
    expect(fig.layout.barmode).toBe("stack");
  });
});

describe("グラフ種類の変更後も描画できる", () => {
  for (const to of CHART_TYPES.map((c) => c.id)) {
    it(`column → ${to}`, () => {
      const spec = changeChartType(SAMPLES.column, to);
      const fig = buildFigure(spec);
      // データ系の種類は警告なし（数式専用グラフでは散布図として表示）
      expect(fig.warnings.filter((w) => !w.includes("z"))).toEqual([]);
    });
  }
  it("数式グラフ上のデータ系列は散布図", () => {
    expect(effectiveSeriesType({ version: 1, type: "function", series: [] }, { x: [1], y: [1] })).toBe("scatter");
  });
});

describe("大量データの描画性能", () => {
  it("20万点の折れ線を間引いて高速に生成", () => {
    const n = 200000;
    const x = Array.from({ length: n }, (_, i) => i);
    const y = x.map((v) => Math.sin(v / 1000) + (v % 97) / 1000);
    const t0 = performance.now();
    const fig = buildFigure({ version: 1, type: "line", series: [{ x, y }] });
    const dt = performance.now() - t0;
    expect((fig.data[0].y as unknown[]).length).toBeLessThanOrEqual(8000);
    expect(dt).toBeLessThan(1500);
  });
  it("min/max間引きは極値を保持", () => {
    const y = Array.from({ length: 10000 }, (_, i) => (i === 5000 ? 100 : 0));
    const x = y.map((_, i) => i);
    const d = decimateMinMax(x, y, 100);
    expect(d.y.includes(100)).toBe(true);
  });
  it("陽関数10万サンプル", () => {
    const t0 = performance.now();
    buildFigure({ version: 1, type: "function", series: [{ expression: "y = sin(x)*exp(-x/10)", samples: 100000 }] });
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe("データラベルの縁取り", () => {
  const theme: ThemeColors = { ...DEFAULT_THEME, hoverBackground: "rgb(1,2,3)" };
  const spec = SAMPLES.column;
  const shadow = (sp: PlotSpec, th = theme) => (buildFigure(sp, { theme: th }).data[0].outsidetextfont as { shadow: string } | undefined)?.shadow;
  it("透明な背景ではノートの背景色で縁取る", () => {
    expect(shadow(spec)).toContain("rgb(1,2,3)");
  });
  it("指定したプロット領域の背景色を優先する", () => {
    const s = shadow({ ...spec, layout: { ...spec.layout, background: "#aaaaaa", plotBackground: "#bbbbbb" } });
    expect(s).toContain("#bbbbbb");
    expect(s).not.toContain("#aaaaaa");
  });
  it("背景色が分からない場合は縁取りしない", () => {
    expect(shadow(spec, DEFAULT_THEME)).toBeUndefined();
  });
});
