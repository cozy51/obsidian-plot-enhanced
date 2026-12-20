import { describe, expect, it } from "vitest";
import { computeStats, fitTrend, movingAverage, polyfit } from "../src/core/regression";

const xs = [1, 2, 3, 4, 5, 6];
describe("近似", () => {
  it("線形近似（完全一致でR²=1）", () => {
    const f = fitTrend("linear", xs, xs.map((x) => 2 * x + 1))!;
    expect(f.coefficients[0]).toBeCloseTo(2, 10);
    expect(f.coefficients[1]).toBeCloseTo(1, 10);
    expect(f.r2).toBeCloseTo(1, 10);
    expect(f.equation).toBe("y = 2x + 1");
  });
  it("多項式近似", () => {
    const c = polyfit(xs, xs.map((x) => 3 * x * x - 2 * x + 5), 2)!;
    expect(c[0]).toBeCloseTo(5, 8);
    expect(c[1]).toBeCloseTo(-2, 8);
    expect(c[2]).toBeCloseTo(3, 8);
    const f = fitTrend("polynomial", xs, xs.map((x) => x ** 3), 3)!;
    expect(f.r2).toBeCloseTo(1, 8);
  });
  it("大きなx値でも多項式近似が安定", () => {
    const big = [1000, 1001, 1002, 1003, 1004];
    const c = polyfit(big, big.map((x) => 0.5 * x * x + 3), 2)!;
    expect(c[2]).toBeCloseTo(0.5, 6);
  });
  it("指数・対数・累乗近似", () => {
    expect(fitTrend("exponential", xs, xs.map((x) => 2 * Math.exp(0.3 * x)))!.coefficients[1]).toBeCloseTo(0.3, 8);
    expect(fitTrend("logarithmic", xs, xs.map((x) => 1 + 2 * Math.log(x)))!.coefficients[1]).toBeCloseTo(2, 8);
    expect(fitTrend("power", xs, xs.map((x) => 3 * x ** 1.5))!.coefficients[1]).toBeCloseTo(1.5, 8);
  });
  it("不正値・欠損値を除外", () => {
    const f = fitTrend("exponential", [1, 2, 3, 4], [-1, null, Math.E ** 2, Math.E ** 3]);
    expect(f).not.toBeNull();
    expect(fitTrend("linear", [1], [1])).toBeNull();
  });
  it("R² は既知の値と一致", () => {
    // y = [1,2,1.3,3.75,2.25] の線形回帰 R² ≈ 0.3929
    const f = fitTrend("linear", [1, 2, 3, 4, 5], [1, 2, 1.3, 3.75, 2.25])!;
    expect(f.r2).toBeCloseTo(0.3929, 3);
  });
});

describe("統計", () => {
  it("平均・標準偏差・最大最小", () => {
    const s = computeStats([2, 4, 4, 4, 5, 5, 7, 9, null])!;
    expect(s.mean).toBe(5);
    expect(s.stdP).toBe(2);
    expect(s.std).toBeCloseTo(2.138, 3);
    expect(s.max).toBe(9);
    expect(s.min).toBe(2);
    expect(s.median).toBe(4.5);
  });
  it("移動平均", () => {
    expect(movingAverage([1, 2, 3, 4], [1, 2, 3, 4], 2).y).toEqual([1.5, 2.5, 3.5]);
  });
});
