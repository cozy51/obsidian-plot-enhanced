import { describe, expect, it } from "vitest";
import { parseSpec } from "../src/core/spec";
import { buildFigure } from "../src/core/figure";

describe("obsidian-plotly 形式", () => {
  it("YAML形式を変換", () => {
    const r = parseSpec("data:\n- x: [0,1,2]\n  y: [0,1,0]\nlayout:\n  title: テスト\n  xaxis:\n    title: X\n    range: [0, 2]\n");
    expect(r.importedFrom).toBe("plotly");
    expect(r.spec.type).toBe("line");
    expect(r.spec.title).toBe("テスト");
    expect(r.spec.xAxis).toMatchObject({ title: "X", min: 0, max: 2 });
    expect(r.spec.series[0].y).toEqual([0, 1, 0]);
    expect(r.rawPlotly?.data.length).toBe(1);
  });
  it("JSON形式・各種トレース", () => {
    const r = parseSpec(JSON.stringify({ data: [{ type: "bar", x: ["a", "b"], y: [1, 2] }, { type: "scatter", mode: "markers", x: [1], y: [2] }], layout: { barmode: "stack" } }));
    expect(r.spec.type).toBe("combo");
    expect(r.spec.series[0].type).toBe("column");
    expect(r.spec.series[1].type).toBe("scatter");
    const pie = parseSpec(JSON.stringify({ data: [{ type: "pie", labels: ["a"], values: [1], hole: 0.4 }] }));
    expect(pie.spec.type).toBe("donut");
    expect(pie.spec.series[0].labels).toEqual(["a"]);
  });
});

describe("obsidian-functionplot 形式", () => {
  it("ヘッダーと関数行を変換", () => {
    const src = "---\ntitle: The random graph\nxLabel: Time\nyLabel: Cost\nbounds: [0, 10, 0, 50]\ndisableZoom: 1\ngrid: true\n---\ng(x)=x^PI\nf(x)=E+log(x)*2\n";
    const r = parseSpec(src);
    expect(r.importedFrom).toBe("functionplot");
    expect(r.spec.type).toBe("function");
    expect(r.spec.title).toBe("The random graph");
    expect(r.spec.xAxis).toMatchObject({ title: "Time", min: 0, max: 10 });
    expect(r.spec.yAxis).toMatchObject({ title: "Cost", min: 0, max: 50 });
    expect(r.spec.series.map((s) => s.expression)).toEqual(["g(x) = x^PI", "f(x) = E+log(x)*2"]);
    const fig = buildFigure(r.spec);
    expect(fig.warnings).toEqual([]);
    const ys = (fig.data[1].y as (number | null)[]).filter((v) => v !== null) as number[];
    // f(10) = e + 2 ln 10
    expect(ys[ys.length - 1]).toBeCloseTo(Math.E + 2 * Math.log(10), 6);
  });
  it("fn= 形式のプロパティ", () => {
    const r = parseSpec("fn=x^2@color=red@range=[0,1]");
    expect(r.spec.series[0]).toMatchObject({ expression: "y = x^2", color: "red", domain: [0, 1] });
  });
  it("YAMLの plot-enhanced 形式を誤検出しない", () => {
    expect(parseSpec("---\ntype: line\nseries:\n  - y: [1]\n").importedFrom).toBeUndefined();
  });
});
