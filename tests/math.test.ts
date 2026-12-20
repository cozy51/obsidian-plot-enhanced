import { describe, expect, it } from "vitest";
import {
  compile1, compile2, createScope, normalizeExpression, parseEquation, sampleExplicit, sampleImplicit,
  sampleParametric, samplePiecewise, sampleVectorField, validateExpression, resolveVariables, freeSymbols, expressionToLatex,
} from "../src/core/math";

describe("数式の解析", () => {
  it("陽関数の各表記を判定する", () => {
    expect(parseEquation("y = 0.005 * x")).toMatchObject({ kind: "explicit", expr: "0.005 * x", variable: "x" });
    expect(parseEquation("f(x) = x^2")).toMatchObject({ kind: "explicit", name: "f", expr: "x^2" });
    expect(parseEquation("sin(x)")).toMatchObject({ kind: "explicit", variable: "x" });
  });
  it("陰関数・極座標・x=g(y) を判定する", () => {
    expect(parseEquation("x^2 + y^2 = 1").kind).toBe("implicit");
    expect(parseEquation("r = 1 + cos(theta)").kind).toBe("polar");
    expect(parseEquation("r(θ) = 2").kind).toBe("polar");
    expect(parseEquation("x = y^2").kind).toBe("explicitX");
    expect(parseEquation("x*y")).toMatchObject({ kind: "implicit" });
  });
  it("全角・数学記号を正規化する", () => {
    expect(normalizeExpression("２×π÷３")).toBe("2*pi/3");
    expect(normalizeExpression("x²+√x")).toBe("x^(2)+sqrt(x)");
    expect(normalizeExpression("sin(θ)")).toBe("sin(theta)");
  });
  it("不正な数式を検出する", () => {
    expect(validateExpression("y = (x + ")).not.toBeNull();
    expect(validateExpression("y = x^2")).toBeNull();
  });
  it("危険な関数を数式内から呼び出せない", () => {
    const scope = createScope();
    const f = compile1("evaluate(\"1+1\")", "x", scope);
    expect(Number.isNaN(f(0))).toBe(true);
    const g = compile1("import({}, {})", "x", scope);
    expect(Number.isNaN(g(0))).toBe(true);
    const h = compile1("parse(\"x\")", "x", scope);
    expect(Number.isNaN(h(0))).toBe(true);
  });
  it("自由変数を列挙する", () => {
    expect(freeSymbols("a*x^2 + b*sin(x) + pi").sort()).toEqual(["a", "b", "x"]);
  });
  it("LaTeXへ変換できる", () => {
    expect(expressionToLatex("y = sqrt(x)/2")).toContain("\\frac");
  });
});

describe("評価", () => {
  it("変数・定数を使える", () => {
    const scope = createScope({ variables: { a: 2, b: { value: 3, min: 0, max: 10 }, c: "a*b" } });
    expect(compile1("a*x + b + c", "x", scope)(1)).toBe(2 + 3 + 6);
    expect(resolveVariables({ g: "9.8", h: "g*2" })).toEqual({ g: 9.8, h: 19.6 });
  });
  it("度数法と弧度法を切り替えられる", () => {
    const deg = createScope({ angle: "deg" });
    expect(compile1("sin(x)", "x", deg)(30)).toBeCloseTo(0.5, 12);
    expect(compile1("asin(x)", "x", deg)(0.5)).toBeCloseTo(30, 10);
    const rad = createScope({ angle: "rad" });
    expect(compile1("sin(x)", "x", rad)(Math.PI / 6)).toBeCloseTo(0.5, 12);
  });
  it("複素数になる値はNaNとして扱う", () => {
    expect(Number.isNaN(compile1("sqrt(x)", "x", createScope())(-1))).toBe(true);
  });
  it("2変数関数", () => {
    expect(compile2("x^2 + y^2", createScope())(3, 4)).toBe(25);
  });
});

describe("サンプリング", () => {
  it("tan(x) の漸近線で線を切る", () => {
    const f = compile1("tan(x)", "x", createScope());
    const p = sampleExplicit(f, -5, 5, 400);
    const breaks = p.y.filter((v, i) => v === null && p.x[i] === null).length;
    // -3π/2, -π/2, π/2, 3π/2 の4本
    expect(breaks).toBe(4);
  });
  it("1/x の x=0 で線を切る", () => {
    const f = compile1("1/x", "x", createScope());
    const p = sampleExplicit(f, -1, 1, 201);
    expect(p.x.some((v) => v === null) || p.y.some((v) => v === null)).toBe(true);
  });
  it("連続な急勾配関数は切らない", () => {
    const f = compile1("100*x", "x", createScope());
    const p = sampleExplicit(f, -1, 1, 50);
    expect(p.x.every((v) => v !== null)).toBe(true);
  });
  it("段差（floor）で線を切る", () => {
    const f = compile1("floor(x)", "x", createScope());
    const p = sampleExplicit(f, 0, 3, 300);
    expect(p.x.filter((v) => v === null).length).toBeGreaterThanOrEqual(2);
  });
  it("陰関数（円）を等値線化する", () => {
    const F = compile2("x^2 + y^2 - 1", createScope());
    const p = sampleImplicit(F, -2, 2, -2, 2, 80, 80);
    const pts = p.x.map((x, i) => [x, p.y[i]]).filter(([x, y]) => x !== null && y !== null) as number[][];
    expect(pts.length).toBeGreaterThan(50);
    for (const [x, y] of pts) expect(Math.hypot(x, y)).toBeCloseTo(1, 2);
    // 1本の閉曲線に連結される
    expect(p.x.filter((v) => v === null).length).toBe(0);
  });
  it("陰関数で tan の極を結ばない", () => {
    const F = compile2("y - tan(x)", createScope());
    const p = sampleImplicit(F, -3, 3, -5, 5, 120, 120);
    for (let i = 1; i < p.x.length; i++) {
      if (p.y[i] !== null && p.y[i - 1] !== null) expect(Math.abs((p.y[i] as number) - (p.y[i - 1] as number))).toBeLessThan(2);
    }
  });
  it("媒介変数（円）", () => {
    const s = createScope();
    const p = sampleParametric(compile1("cos(t)", "t", s), compile1("sin(t)", "t", s), 0, 2 * Math.PI, 100);
    expect(p.x.length).toBe(100);
    expect(p.x[0]).toBeCloseTo(1);
  });
  it("区分関数（定義域・条件）", () => {
    const s = createScope();
    const p = samplePiecewise([{ expression: "-x", domain: [null, 0] }, { expression: "x^2", domain: [0, null] }], s, -2, 2, 101);
    expect(p.x.includes(null)).toBe(true);
    const last = p.y.filter((v) => v !== null).at(-1);
    expect(last).toBeCloseTo(4);
    const q = samplePiecewise([{ expression: "1", when: "x < 0" }, { expression: "2", when: "x >= 0" }], s, -1, 1, 50);
    expect(q.y.filter((v) => v === 1).length).toBeGreaterThan(0);
    expect(q.y.filter((v) => v === 2).length).toBeGreaterThan(0);
  });
  it("ベクトル場は最大長がセル幅に収まる", () => {
    const s = createScope();
    const a = sampleVectorField(compile2("-y", s), compile2("x", s), -2, 2, -2, 2, 5);
    expect(a.baseX.length).toBe(25);
    // 矢印の軸（最初の2点）の長さはセル幅(1) * 0.9 以下
    expect(Math.abs((a.x[1] as number) - (a.x[0] as number))).toBeLessThanOrEqual(0.9 + 1e-9);
  });
});
