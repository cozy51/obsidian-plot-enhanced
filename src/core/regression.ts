/**
 * 近似曲線（回帰）と統計量。元データは変更せず、新しい配列を返す。
 */
import type { TrendType } from "./types";

export interface FitResult {
  type: TrendType;
  /** 係数（式の種類ごとに意味が異なる） */
  coefficients: number[];
  /** 決定係数 */
  r2: number;
  /** 予測関数 */
  predict: (x: number) => number;
  /** 表示用の式 */
  equation: string;
}

function pairs(xs: (number | null)[], ys: (number | null)[], filter?: (x: number, y: number) => boolean): [number[], number[]] {
  const x: number[] = [];
  const y: number[] = [];
  const n = Math.min(xs.length, ys.length);
  for (let i = 0; i < n; i++) {
    const a = xs[i];
    const b = ys[i];
    if (typeof a === "number" && typeof b === "number" && Number.isFinite(a) && Number.isFinite(b)) {
      if (filter && !filter(a, b)) continue;
      x.push(a);
      y.push(b);
    }
  }
  return [x, y];
}

/** 決定係数 R² = 1 - SSres/SStot（元のy空間で評価） */
export function rSquared(x: number[], y: number[], predict: (x: number) => number): number {
  const mean = y.reduce((s, v) => s + v, 0) / (y.length || 1);
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < x.length; i++) {
    const p = predict(x[i]);
    ssRes += (y[i] - p) ** 2;
    ssTot += (y[i] - mean) ** 2;
  }
  if (ssTot === 0) return ssRes === 0 ? 1 : 0;
  return 1 - ssRes / ssTot;
}

/** 連立一次方程式 A·c = b をガウスの消去法（部分ピボット選択）で解く */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-14) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** 多項式最小二乗法。coefficients[k] は x^k の係数 */
export function polyfit(x: number[], y: number[], order: number): number[] | null {
  const m = order + 1;
  if (x.length < m) return null;
  // 数値安定性のため x を中心化・スケーリングしてから解き、元の係数へ戻す
  const mean = x.reduce((s, v) => s + v, 0) / x.length;
  const sd = Math.sqrt(x.reduce((s, v) => s + (v - mean) ** 2, 0) / x.length) || 1;
  const xs = x.map((v) => (v - mean) / sd);
  const A: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
  const b = new Array(m).fill(0);
  for (let i = 0; i < xs.length; i++) {
    const pw = [1];
    for (let k = 1; k < 2 * m; k++) pw.push(pw[k - 1] * xs[i]);
    for (let r = 0; r < m; r++) {
      b[r] += pw[r] * y[i];
      for (let c = 0; c < m; c++) A[r][c] += pw[r + c];
    }
  }
  const cs = solveLinear(A, b);
  if (!cs) return null;
  // p(t) with t=(x-mean)/sd → 展開
  const out = new Array(m).fill(0);
  for (let k = 0; k < m; k++) {
    // cs[k] * ((x - mean)/sd)^k = cs[k]/sd^k * Σ C(k,j) x^j (-mean)^(k-j)
    const f = cs[k] / sd ** k;
    for (let j = 0; j <= k; j++) out[j] += f * binom(k, j) * (-mean) ** (k - j);
  }
  return out;
}

function binom(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

export function fmt(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return String(v);
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) return v.toExponential(digits - 1).replace("e", "×10^").replace("+", "");
  return Number(v.toPrecision(digits)).toString();
}

function signed(v: number, digits = 4): string {
  return v < 0 ? ` − ${fmt(-v, digits)}` : ` + ${fmt(v, digits)}`;
}

/** 近似計算 */
export function fitTrend(type: TrendType, xs: (number | null)[], ys: (number | null)[], order = 2): FitResult | null {
  switch (type) {
    case "linear": {
      const [x, y] = pairs(xs, ys);
      const c = polyfit(x, y, 1);
      if (!c) return null;
      const [b, a] = c;
      const predict = (v: number) => a * v + b;
      return { type, coefficients: [a, b], predict, r2: rSquared(x, y, predict), equation: `y = ${fmt(a)}x${signed(b)}` };
    }
    case "polynomial": {
      const ord = Math.max(2, Math.min(6, Math.floor(order || 2)));
      const [x, y] = pairs(xs, ys);
      const c = polyfit(x, y, ord);
      if (!c) return null;
      const predict = (v: number) => c.reduce((s, ck, k) => s + ck * v ** k, 0);
      let eq = "y = ";
      for (let k = ord; k >= 0; k--) {
        const ck = c[k];
        const term = k === 0 ? "" : k === 1 ? "x" : `x^${k}`;
        if (k === ord) eq += `${fmt(ck)}${term}`;
        else eq += `${signed(ck)}${term}`;
      }
      return { type, coefficients: c, predict, r2: rSquared(x, y, predict), equation: eq };
    }
    case "exponential": {
      // y = a·e^(bx)  ←  ln y = ln a + b x （y > 0 のデータのみ）
      const [x, y] = pairs(xs, ys, (_a, b) => b > 0);
      const c = polyfit(x, y.map(Math.log), 1);
      if (!c) return null;
      const a = Math.exp(c[0]);
      const b = c[1];
      const predict = (v: number) => a * Math.exp(b * v);
      return { type, coefficients: [a, b], predict, r2: rSquared(x, y, predict), equation: `y = ${fmt(a)}e^(${fmt(b)}x)` };
    }
    case "logarithmic": {
      // y = a + b ln x （x > 0）
      const [x, y] = pairs(xs, ys, (a) => a > 0);
      const c = polyfit(x.map(Math.log), y, 1);
      if (!c) return null;
      const [a, b] = c;
      const predict = (v: number) => a + b * Math.log(v);
      return { type, coefficients: [a, b], predict, r2: rSquared(x, y, predict), equation: `y = ${fmt(b)}ln(x)${signed(a)}` };
    }
    case "power": {
      // y = a x^b  ← ln y = ln a + b ln x （x>0, y>0）
      const [x, y] = pairs(xs, ys, (a, b) => a > 0 && b > 0);
      const c = polyfit(x.map(Math.log), y.map(Math.log), 1);
      if (!c) return null;
      const a = Math.exp(c[0]);
      const b = c[1];
      const predict = (v: number) => a * v ** b;
      return { type, coefficients: [a, b], predict, r2: rSquared(x, y, predict), equation: `y = ${fmt(a)}x^${fmt(b)}` };
    }
    default:
      return null;
  }
}

/** 移動平均（区間 period の後方移動平均。欠損は除外） */
export function movingAverage(xs: (number | null)[], ys: (number | null)[], period: number): { x: (number | null)[]; y: (number | null)[] } {
  const p = Math.max(2, Math.floor(period || 2));
  const outX: (number | null)[] = [];
  const outY: (number | null)[] = [];
  for (let i = p - 1; i < ys.length; i++) {
    let s = 0;
    let c = 0;
    for (let k = i - p + 1; k <= i; k++) {
      const v = ys[k];
      if (typeof v === "number" && Number.isFinite(v)) {
        s += v;
        c++;
      }
    }
    outX.push(xs[i] ?? i);
    outY.push(c > 0 ? s / c : null);
  }
  return { x: outX, y: outY };
}

export interface Stats {
  count: number;
  mean: number;
  min: number;
  max: number;
  /** 標本標準偏差（n-1） */
  std: number;
  /** 母標準偏差（n） */
  stdP: number;
  median: number;
  sum: number;
}

export function computeStats(values: (number | null)[]): Stats | null {
  const v = values.filter((a): a is number => typeof a === "number" && Number.isFinite(a));
  if (v.length === 0) return null;
  const sum = v.reduce((s, a) => s + a, 0);
  const mean = sum / v.length;
  const ss = v.reduce((s, a) => s + (a - mean) ** 2, 0);
  const sorted = [...v].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  let min = Infinity;
  let max = -Infinity;
  for (const a of v) {
    if (a < min) min = a;
    if (a > max) max = a;
  }
  return {
    count: v.length,
    mean,
    min,
    max,
    std: v.length > 1 ? Math.sqrt(ss / (v.length - 1)) : 0,
    stdP: Math.sqrt(ss / v.length),
    median,
    sum,
  };
}
