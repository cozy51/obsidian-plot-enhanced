import { describe, expect, it } from "vitest";
import { GridModel } from "../src/core/gridModel";
import { latexToMath } from "../src/core/latex";
import { compile1, createScope } from "../src/core/math";

describe("表モデル", () => {
  it("編集・Undo/Redo", () => {
    const g = new GridModel(["x", "y"], [[1, 2]]);
    g.set(0, 1, "5");
    expect(g.get(0, 1)).toBe(5);
    g.insertRow(1);
    g.set(1, 0, "abc");
    expect(g.height).toBe(2);
    g.undo();
    g.undo();
    expect(g.height).toBe(1);
    g.undo();
    expect(g.get(0, 1)).toBe(2);
    expect(g.canUndo()).toBe(false);
    g.redo();
    expect(g.get(0, 1)).toBe(5);
  });
  it("Excelからの複数セル貼り付け（行列を自動拡張）", () => {
    const g = new GridModel(["A"], [[null]]);
    const r = g.paste(0, 0, "荷重\t変位\r\n0\t0\r\n100\t0.48\r\n");
    expect(r).toEqual({ r0: 0, c0: 0, r1: 2, c1: 1 });
    expect(g.width).toBe(2);
    expect(g.rows).toEqual([["荷重", "変位"], [0, 0], [100, 0.48]]);
    g.undo();
    expect(g.rows).toEqual([[null]]);
  });
  it("1セルを範囲へ貼り付けると複製", () => {
    const g = new GridModel(["A", "B"], [[1, 2], [3, 4]]);
    g.paste(0, 0, "9", { r0: 0, c0: 0, r1: 1, c1: 1 });
    expect(g.rows).toEqual([[9, 9], [9, 9]]);
  });
  it("範囲コピーはTSV", () => {
    const g = new GridModel(["A", "B"], [[1, "a\tb"], [null, 4]]);
    expect(g.copy({ r0: 0, c0: 0, r1: 1, c1: 1 })).toBe('1\t"a\tb"\n\t4');
  });
  it("行・列の削除と範囲消去", () => {
    const g = new GridModel(["A", "B", "C"], [[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
    g.deleteColumns(1, 1);
    expect(g.columns).toEqual(["A", "C"]);
    g.deleteRows(0, 1);
    expect(g.rows).toEqual([[7, 9]]);
    g.clear({ r0: 0, c0: 0, r1: 0, c1: 0 });
    expect(g.rows).toEqual([[null, 9]]);
    g.insertColumn(1);
    expect(g.width).toBe(3);
    expect(new Set(g.columns).size).toBe(3);
  });
  it("末尾の空行は保存しない", () => {
    const g = new GridModel(["A"], [[1], [null], [null]]);
    expect(g.trimmedRows()).toEqual([[1]]);
  });
});

describe("LaTeX → math.js", () => {
  const ev = (latex: string, x: number) => compile1(latexToMath(latex), "x", createScope())(x);
  it.each([
    ["\\frac{1}{2}x", 4, 2],
    ["\\sqrt{x}", 9, 3],
    ["\\sqrt[3]{x}", 27, 3],
    ["x^{2}+2x+1", 2, 9],
    ["\\sin\\left(x\\right)", Math.PI / 2, 1],
    ["\\sin x", Math.PI / 2, 1],
    ["\\sin^{2}x+\\cos^{2}x", 0.3, 1],
    ["2\\pi x", 1, 2 * Math.PI],
    ["\\left|x\\right|", -3, 3],
    ["\\ln x", Math.E, 1],
    ["\\log_{2}(x)", 8, 3],
    ["e^{x}", 0, 1],
    ["x\\cdot 3", 2, 6],
    ["\\frac{\\sqrt{x}}{2}", 16, 2],
  ])("%s", (latex, x, expected) => {
    expect(ev(latex as string, x as number)).toBeCloseTo(expected as number, 10);
  });
  it("ギリシャ文字", () => {
    expect(latexToMath("\\theta+\\alpha")).toBe("theta + alpha");
  });
});
