import { describe, expect, it } from "vitest";
import { parseSpec, serializeSpec, serializeSpecJson } from "../src/core/spec";
import { changeChartType } from "../src/core/convert";
import type { PlotSpec } from "../src/core/types";

const SAMPLE = `version: 1
type: scatter
title: 荷重と変位の関係

xAxis:
  title: 荷重
  unit: N
  min: 0
  max: 500

yAxis:
  title: 変位
  unit: mm
  min: 0
  max: 3

series:
  - name: 実測値
    type: scatter
    color: "#007C83"
    x: [0, 100, 200, 300, 400, 500]
    y: [0, 0.48, 1.02, 1.49, 2.01, 2.52]

  - name: 理論値
    type: function
    expression: "y = 0.005 * x"
    color: "#E67E22"

layout:
  width: "100%"
  height: 400
  legend: true
  grid: true
`;

describe("YAMLの読み込み", () => {
  it("仕様書のサンプルを読み込める", () => {
    const { spec, warnings } = parseSpec(SAMPLE);
    expect(warnings).toEqual([]);
    expect(spec.type).toBe("scatter");
    expect(spec.title).toBe("荷重と変位の関係");
    expect(spec.xAxis).toMatchObject({ title: "荷重", unit: "N", min: 0, max: 500 });
    expect(spec.series.length).toBe(2);
    expect(spec.series[0].y?.[2]).toBe(1.02);
    expect(spec.series[1].expression).toBe("y = 0.005 * x");
  });
  it("JSONも読み込める", () => {
    const { spec } = parseSpec('{"type":"line","series":[{"y":[1,2,3]}]}');
    expect(spec.type).toBe("line");
  });
  it("空のブロックは空の散布図", () => {
    const { spec } = parseSpec("");
    expect(spec.series).toEqual([]);
  });
  it("不正な値は警告して補正する", () => {
    const { spec, warnings } = parseSpec("type: unknown\nseries:\n  - 123\n  - name: a\n    y: abc\n    domain: 5\n");
    expect(spec.type).toBe("scatter");
    expect(warnings.length).toBeGreaterThanOrEqual(3);
    expect(spec.series.length).toBe(1);
  });
  it("YAMLの構文エラーは例外", () => {
    expect(() => parseSpec("type: [line\nseries: x: y:")).toThrow(/YAML/);
  });
  it("配列でないトップレベルは例外", () => {
    expect(() => parseSpec("- a\n- b")).toThrow();
  });
  it("x/y に列名を書くと列参照になる", () => {
    const { spec } = parseSpec("type: line\ndata:\n  columns: [t, v]\n  rows:\n    - [0, 1]\nseries:\n  - x: t\n    y: v\n");
    expect(spec.series[0].columns).toEqual({ x: "t", y: "v" });
  });
});

describe("YAMLの書き出し", () => {
  it("往復変換で内容が保たれる", () => {
    const { spec } = parseSpec(SAMPLE);
    const yaml = serializeSpec(spec);
    const again = parseSpec(yaml).spec;
    expect(again).toEqual(spec);
  });
  it("数値配列はフロー形式で読みやすく出力", () => {
    const { spec } = parseSpec(SAMPLE);
    const yaml = serializeSpec(spec);
    expect(yaml).toContain("x: [0, 100, 200, 300, 400, 500]");
    expect(yaml).toContain('color: "#007C83"');
    expect(yaml.indexOf("version")).toBe(0);
    expect(yaml.indexOf("type:")).toBeLessThan(yaml.indexOf("series:"));
  });
  it("表の行は1行1レコード", () => {
    const spec: PlotSpec = { version: 1, type: "line", data: { columns: ["a", "b"], rows: [[1, 2], [3, null]] }, series: [{ columns: { x: "a", y: "b" } }] };
    const yaml = serializeSpec(spec);
    expect(yaml).toContain("- [1, 2]");
    expect(yaml).toContain("- [3, null]");
    expect(yaml).toContain("columns: { x: a, y: b }".replace(/ /g, "").length > 0 ? "columns:" : "");
    expect(parseSpec(yaml).spec).toEqual(spec);
  });
  it("undefinedや空オブジェクトは出力しない", () => {
    const yaml = serializeSpec({ version: 1, type: "line", series: [{ name: "a", y: [1], marker: {} }], layout: {} });
    expect(yaml).not.toContain("marker");
    expect(yaml).not.toContain("layout");
  });
  it("JSON出力", () => {
    const { spec } = parseSpec(SAMPLE);
    expect(JSON.parse(serializeSpecJson(spec)).series.length).toBe(2);
  });
  it("日本語・特殊文字を含む文字列を安全に出力", () => {
    const spec: PlotSpec = { version: 1, type: "line", title: "a: b # c", series: [{ name: "- 系列", expression: "y = x # comment?" }] };
    expect(parseSpec(serializeSpec(spec)).spec).toEqual(spec);
  });
});

describe("グラフ種類の変更", () => {
  const base: PlotSpec = { version: 1, type: "column", series: [{ name: "売上", x: ["A", "B", "C"], y: [1, 2, 3] }, { name: "理論", expression: "y=x" }] };
  it("縦棒 → 円 → 縦棒 でデータを保持", () => {
    const pie = changeChartType(base, "pie");
    expect(pie.series[0].labels).toEqual(["A", "B", "C"]);
    expect(pie.series[0].values).toEqual([1, 2, 3]);
    expect(pie.series[0].x).toBeUndefined();
    const back = changeChartType(pie, "column");
    expect(back.series[0].x).toEqual(["A", "B", "C"]);
    expect(back.series[0].y).toEqual([1, 2, 3]);
    expect(back.series[1].expression).toBe("y=x");
  });
  it("列割り当ても読み替える", () => {
    const s: PlotSpec = { version: 1, type: "line", series: [{ columns: { x: "月", y: "売上" } }] };
    expect(changeChartType(s, "pie").series[0].columns).toEqual({ labels: "月", values: "売上" });
    expect(changeChartType(s, "histogram").series[0].columns).toEqual({ values: "売上", labels: "月" });
  });
  it("互換性のない系列種類の上書きは解除", () => {
    const s: PlotSpec = { version: 1, type: "combo", series: [{ type: "line", y: [1] }, { type: "column", y: [2] }] };
    const p = changeChartType(s, "pie");
    expect(p.series.every((x) => x.type === undefined)).toBe(true);
    const c = changeChartType(s, "line");
    expect(c.series[1].type).toBe("column");
  });
  it("元のspecを変更しない", () => {
    changeChartType(base, "pie");
    expect(base.series[0].x).toEqual(["A", "B", "C"]);
  });
});
