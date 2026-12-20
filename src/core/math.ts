/**
 * 数式の解析・評価・サンプリング。
 *
 * 安全性: JavaScriptの eval / new Function は使用せず、math.js の式パーサで評価する。
 * さらに math.js の公式ドキュメントに従い、式の中から import / createUnit / evaluate /
 * parse などの危険な関数を呼べないようにした限定インスタンスを使用する。
 */
import { create, all, type MathJsInstance, type EvalFunction } from "mathjs";
import type { PiecewisePiece, VariableDef } from "./types";

const math: MathJsInstance = create(all, { number: "number" });
const limitedEvaluate = math.evaluate.bind(math);
const limitedParse = math.parse.bind(math);
const limitedCompile = math.compile.bind(math);

const blocked = (name: string) => () => {
  throw new Error(`関数 ${name} は数式内では使用できません`);
};
math.import(
  {
    import: blocked("import"),
    createUnit: blocked("createUnit"),
    evaluate: blocked("evaluate"),
    parse: blocked("parse"),
    simplify: blocked("simplify"),
    derivative: blocked("derivative"),
    resolve: blocked("resolve"),
    reviver: blocked("reviver"),
    compile: blocked("compile"),
    chain: blocked("chain"),
  },
  { override: true },
);

export type AngleMode = "rad" | "deg";

/** 数式の種類 */
export type EquationKind = "explicit" | "implicit" | "polar" | "explicitX";

export interface Equation {
  kind: EquationKind;
  /** 評価する式（陽関数: f(x), 陰関数: F(x,y) [=0], 極座標: r(θ)） */
  expr: string;
  /** 関数名（f(x)=... の f） */
  name?: string;
  /** 独立変数 */
  variable: string;
}

/** 入力の正規化（全角・数学記号を math.js の構文に変換） */
export function normalizeExpression(src: string): string {
  let s = src
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, " ")
    .replace(/[−–]/g, "-")
    .replace(/[×·⋅]/g, "*")
    .replace(/÷/g, "/")
    .replace(/π/g, "pi")
    .replace(/θ/g, "theta")
    .replace(/φ/g, "phi")
    .replace(/√\s*\(/g, "sqrt(")
    .replace(/√\s*([A-Za-z0-9_.]+)/g, "sqrt($1)")
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .replace(/≠/g, "!=");
  const sup: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-" };
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (m) => "^(" + [...m].map((c) => sup[c]).join("") + ")");
  return s.trim();
}

function containsSymbol(expr: string, sym: string): boolean {
  try {
    const node = limitedParse(expr);
    let found = false;
    node.traverse((n: any) => {
      if (n.isSymbolNode && n.name === sym) found = true;
    });
    return found;
  } catch {
    return new RegExp(`\\b${sym}\\b`).test(expr);
  }
}

/** 式内の自由変数（関数名・定数を除く）を列挙 */
export function freeSymbols(expr: string): string[] {
  const out = new Set<string>();
  try {
    const node = limitedParse(normalizeExpression(expr));
    node.traverse((n: any, _path: string, parent: any) => {
      if (n.isSymbolNode) {
        if (parent && parent.isFunctionNode && parent.fn === n) return;
        if (["pi", "e", "E", "PI", "i", "Infinity", "NaN", "true", "false", "phi", "tau"].includes(n.name)) return;
        out.add(n.name);
      }
    });
  } catch {
    /* noop */
  }
  return [...out];
}

/** 等号の位置（==, <=, >=, != を除く単独の = ）で分割 */
function splitEquals(s: string): [string, string] | null {
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== "=") continue;
    const prev = s[i - 1];
    const next = s[i + 1];
    if (prev === "<" || prev === ">" || prev === "!" || prev === "=" || next === "=") continue;
    return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
  }
  return null;
}

/**
 * 数式文字列を解析し、種類を判定する。
 * - "y = 0.005*x" / "f(x) = x^2" / "x^2"          → 陽関数
 * - "x^2 + y^2 = 1"                               → 陰関数
 * - "r = 1 + cos(theta)" / "r(θ) = ..."          → 極座標
 * - "x = y^2" (右辺に x が無い)                   → x = g(y) 型
 */
export function parseEquation(src: string, hint?: EquationKind): Equation {
  const s = normalizeExpression(src);
  const parts = splitEquals(s);
  if (!parts) {
    if (hint === "implicit") return { kind: "implicit", expr: s, variable: "x" };
    if (hint === "polar") return { kind: "polar", expr: s, variable: "theta" };
    const v = containsSymbol(s, "x") ? "x" : containsSymbol(s, "t") && !containsSymbol(s, "y") ? "t" : "x";
    if (hint !== "explicit" && containsSymbol(s, "y") && containsSymbol(s, "x")) return { kind: "implicit", expr: s, variable: "x" };
    return { kind: "explicit", expr: s, variable: v };
  }
  const [lhs, rhs] = parts;
  const fn = /^([A-Za-z_]\w*)\s*\(\s*([A-Za-z_]\w*)\s*\)$/.exec(lhs);
  if (fn) {
    const [, name, variable] = fn;
    if (variable === "theta" || name === "r") return { kind: "polar", expr: rhs, name, variable };
    return { kind: "explicit", expr: rhs, name, variable };
  }
  if (lhs === "y" && !containsSymbol(rhs, "y")) return { kind: hint === "implicit" ? "implicit" : "explicit", expr: hint === "implicit" ? `y - (${rhs})` : rhs, variable: "x" };
  if (lhs === "r" && !containsSymbol(rhs, "r")) return { kind: "polar", expr: rhs, variable: containsSymbol(rhs, "t") && !containsSymbol(rhs, "theta") ? "t" : "theta" };
  if (lhs === "x" && !containsSymbol(rhs, "x") && containsSymbol(rhs, "y") && hint !== "implicit") {
    return { kind: "explicitX", expr: rhs, variable: "y" };
  }
  return { kind: "implicit", expr: `(${lhs}) - (${rhs})`, variable: "x" };
}

const DEG = Math.PI / 180;

/** 度数法用の三角関数（スコープで上書き） */
function degreeFunctions(): Record<string, (v: number) => number> {
  return {
    sin: (v) => Math.sin(v * DEG),
    cos: (v) => Math.cos(v * DEG),
    tan: (v) => Math.tan(v * DEG),
    cot: (v) => 1 / Math.tan(v * DEG),
    sec: (v) => 1 / Math.cos(v * DEG),
    csc: (v) => 1 / Math.sin(v * DEG),
    asin: (v) => Math.asin(v) / DEG,
    acos: (v) => Math.acos(v) / DEG,
    atan: (v) => Math.atan(v) / DEG,
  };
}

export interface ScopeOptions {
  angle?: AngleMode;
  variables?: Record<string, number | VariableDef | string>;
}

/** 変数・定数の値を解決（文字列は他の変数を参照できる式として評価） */
export function resolveVariables(vars: Record<string, number | VariableDef | string> | undefined, angle: AngleMode = "rad"): Record<string, number> {
  const out: Record<string, number> = {};
  if (!vars) return out;
  const scope: Record<string, unknown> = angle === "deg" ? { ...degreeFunctions() } : {};
  for (const [k, v] of Object.entries(vars)) {
    if (!/^[A-Za-z_]\w*$/.test(k)) continue;
    let val: number = NaN;
    if (typeof v === "number") val = v;
    else if (typeof v === "string") {
      try {
        const r = limitedEvaluate(normalizeExpression(v), { ...scope, ...out });
        val = typeof r === "number" ? r : NaN;
      } catch {
        val = NaN;
      }
    } else if (v && typeof v === "object" && typeof v.value === "number") val = v.value;
    if (Number.isFinite(val)) out[k] = val;
  }
  return out;
}

/** スコープ（変数 + 度数法の関数 + ユーザー定義関数）を作成 */
export function createScope(opts: ScopeOptions = {}): Map<string, unknown> {
  const scope = new Map<string, unknown>();
  if (opts.angle === "deg") for (const [k, f] of Object.entries(degreeFunctions())) scope.set(k, f);
  for (const [k, v] of Object.entries(resolveVariables(opts.variables, opts.angle))) scope.set(k, v);
  return scope;
}

/** ユーザー定義関数（f(x) = ...）をスコープに登録 */
export function defineFunction(scope: Map<string, unknown>, name: string, variable: string, expr: string): void {
  if (!/^[A-Za-z_]\w*$/.test(name) || !/^[A-Za-z_]\w*$/.test(variable)) return;
  if (["x", "y", "t", "r", "theta"].includes(name)) return;
  try {
    limitedEvaluate(`${name}(${variable}) = ${normalizeExpression(expr)}`, scope);
  } catch {
    /* 定義できない場合は無視 */
  }
}

export type Fn1 = (v: number) => number;
export type Fn2 = (x: number, y: number) => number;

const cache = new Map<string, EvalFunction>();
function compileCached(expr: string): EvalFunction {
  let c = cache.get(expr);
  if (!c) {
    c = limitedCompile(expr);
    if (cache.size > 500) cache.clear();
    cache.set(expr, c);
  }
  return c;
}

function toNum(r: unknown): number {
  if (typeof r === "number") return r;
  if (typeof r === "boolean") return r ? 1 : 0;
  return NaN; // 複素数・行列・単位などは描画対象外
}

/** 式の構文チェック。エラーメッセージを返す（正常時は null） */
export function validateExpression(src: string): string | null {
  try {
    const eq = parseEquation(src);
    limitedParse(eq.expr);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** 1変数関数へコンパイル */
export function compile1(expr: string, variable: string, scope: Map<string, unknown>): Fn1 {
  const c = compileCached(normalizeExpression(expr));
  const local = new Map(scope);
  return (v: number) => {
    local.set(variable, v);
    try {
      return toNum(c.evaluate(local));
    } catch {
      return NaN;
    }
  };
}

/** 2変数関数へコンパイル */
export function compile2(expr: string, scope: Map<string, unknown>, vx = "x", vy = "y"): Fn2 {
  const c = compileCached(normalizeExpression(expr));
  const local = new Map(scope);
  return (x: number, y: number) => {
    local.set(vx, x);
    local.set(vy, y);
    try {
      return toNum(c.evaluate(local));
    } catch {
      return NaN;
    }
  };
}

/** 条件式（真偽）へコンパイル */
export function compileCondition(expr: string, variable: string, scope: Map<string, unknown>): (v: number) => boolean {
  const c = compileCached(normalizeExpression(expr));
  const local = new Map(scope);
  return (v: number) => {
    local.set(variable, v);
    try {
      const r = c.evaluate(local);
      return r === true || (typeof r === "number" && r !== 0);
    } catch {
      return false;
    }
  };
}

export interface Polyline {
  x: (number | null)[];
  y: (number | null)[];
}

export function linspace(a: number, b: number, n: number): number[] {
  if (n <= 1) return [a];
  const out = new Array<number>(n);
  const h = (b - a) / (n - 1);
  for (let i = 0; i < n; i++) out[i] = a + h * i;
  out[n - 1] = b;
  return out;
}

/** サンプリング数を決定（step指定優先、上限あり） */
export function sampleCount(a: number, b: number, samples?: number, step?: number, fallback = 500): number {
  if (step && step > 0 && Number.isFinite(step)) {
    return Math.min(100000, Math.max(2, Math.floor(Math.abs(b - a) / step) + 1));
  }
  const n = samples && samples > 1 ? Math.floor(samples) : fallback;
  return Math.min(100000, Math.max(2, n));
}

function percentileSpan(ys: number[]): number {
  const f = ys.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (f.length < 2) return 1;
  const lo = f[Math.floor(f.length * 0.05)];
  const hi = f[Math.min(f.length - 1, Math.floor(f.length * 0.95))];
  const span = hi - lo;
  return span > 0 ? span : Math.max(Math.abs(hi), 1);
}

/**
 * 区間 [a,b] で関数値が不連続か判定する。区間を二分し、ジャンプ量が
 * 区間を細かくしても減少しない場合を不連続（漸近線・段差）とみなす。
 */
function isDiscontinuous(f: Fn1, a: number, b: number, fa: number, fb: number, thr: number, depth: number): boolean {
  if (Math.abs(fb - fa) <= thr) return false;
  if (depth <= 0) return true;
  const m = (a + b) / 2;
  const fm = f(m);
  if (!Number.isFinite(fm)) return true;
  const left = Math.abs(fm - fa);
  const right = Math.abs(fb - fm);
  if (left >= right) return isDiscontinuous(f, a, m, fa, fm, thr, depth - 1);
  return isDiscontinuous(f, m, b, fm, fb, thr, depth - 1);
}

/**
 * 陽関数 y=f(x) をサンプリングする。不連続点・漸近線では null を挿入して線を切る。
 */
export function sampleExplicit(f: Fn1, a: number, b: number, n: number): Polyline {
  const xs = linspace(a, b, n);
  const ys = xs.map((x) => f(x));
  const span = percentileSpan(ys);
  const thr = span * 0.08;
  const outX: (number | null)[] = [];
  const outY: (number | null)[] = [];
  for (let i = 0; i < xs.length; i++) {
    const y = ys[i];
    const finite = Number.isFinite(y);
    if (i > 0 && finite && Number.isFinite(ys[i - 1])) {
      if (isDiscontinuous(f, xs[i - 1], xs[i], ys[i - 1], y, thr, 10)) {
        outX.push(null);
        outY.push(null);
      }
    }
    outX.push(xs[i]);
    outY.push(finite ? y : null);
  }
  return { x: outX, y: outY };
}

/** 媒介変数関数 (x(t), y(t)) をサンプリング */
export function sampleParametric(fx: Fn1, fy: Fn1, a: number, b: number, n: number): Polyline {
  const ts = linspace(a, b, n);
  const x: (number | null)[] = [];
  const y: (number | null)[] = [];
  for (const t of ts) {
    const vx = fx(t);
    const vy = fy(t);
    if (Number.isFinite(vx) && Number.isFinite(vy)) {
      x.push(vx);
      y.push(vy);
    } else if (x.length > 0 && x[x.length - 1] !== null) {
      x.push(null);
      y.push(null);
    }
  }
  return { x, y };
}

/** 極座標関数 r(θ) をサンプリング（rとθの配列を返す） */
export function samplePolar(fr: Fn1, a: number, b: number, n: number): { r: (number | null)[]; theta: number[] } {
  const ts = linspace(a, b, n);
  return { theta: ts, r: ts.map((t) => {
    const v = fr(t);
    return Number.isFinite(v) ? v : null;
  }) };
}

/** 区分関数をサンプリング */
export function samplePiecewise(
  pieces: PiecewisePiece[],
  scope: Map<string, unknown>,
  a: number,
  b: number,
  n: number,
): Polyline {
  const x: (number | null)[] = [];
  const y: (number | null)[] = [];
  for (const p of pieces) {
    if (!p || !p.expression) continue;
    const eq = parseEquation(p.expression, "explicit");
    const f = compile1(eq.expr, eq.variable === "t" ? "t" : "x", scope);
    let lo = a;
    let hi = b;
    if (!p.when && p.domain) {
      if (typeof p.domain[0] === "number") lo = Math.max(a, p.domain[0]);
      if (typeof p.domain[1] === "number") hi = Math.min(b, p.domain[1]);
    }
    if (!(hi > lo)) continue;
    const cnt = Math.max(2, Math.round((n * (hi - lo)) / Math.max(1e-12, b - a)));
    let seg: Polyline;
    if (p.when) {
      const cond = compileCondition(p.when, "x", scope);
      seg = sampleExplicit((v) => (cond(v) ? f(v) : NaN), lo, hi, cnt);
    } else {
      seg = sampleExplicit(f, lo, hi, cnt);
    }
    if (x.length > 0) {
      x.push(null);
      y.push(null);
    }
    x.push(...seg.x);
    y.push(...seg.y);
  }
  return { x, y };
}

/**
 * 陰関数 F(x,y)=0 をマーチングスクエア法で等値線化する。
 * 隣接する線分を連結し、ポリラインを null で区切って返す。
 */
export function sampleImplicit(F: Fn2, x0: number, x1: number, y0: number, y1: number, nx = 160, ny = 160): Polyline {
  const dx = (x1 - x0) / nx;
  const dy = (y1 - y0) / ny;
  const vals: number[][] = [];
  for (let j = 0; j <= ny; j++) {
    const row: number[] = [];
    const yy = y0 + j * dy;
    for (let i = 0; i <= nx; i++) row.push(F(x0 + i * dx, yy));
    vals.push(row);
  }
  const segs: [number, number, number, number][] = [];
  const keys: [string, string][] = [];
  // 値がちょうど0の格子点上の交点は格子点の識別子を使う
  const vk = (va: number, vb: number, edge: string, pa: string, pb: string) => (va === 0 ? pa : vb === 0 ? pb : edge);
  const interp = (xa: number, ya: number, va: number, xb: number, yb: number, vb: number): [number, number] => {
    const t = va / (va - vb);
    return [xa + (xb - xa) * t, ya + (yb - ya) * t];
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const xa = x0 + i * dx;
      const ya = y0 + j * dy;
      const v00 = vals[j][i];
      const v10 = vals[j][i + 1];
      const v11 = vals[j + 1][i + 1];
      const v01 = vals[j + 1][i];
      if (![v00, v10, v11, v01].every(Number.isFinite)) continue;
      const pts: [number, number][] = [];
      const ek: string[] = [];
      // 辺の識別子（隣接セルと共有するため座標ではなく格子番号で表す）
      if (v00 * v10 < 0 || (v00 === 0 && v10 !== 0)) {
        pts.push(interp(xa, ya, v00, xa + dx, ya, v10));
        ek.push(vk(v00, v10, `h${i},${j}`, `p${i},${j}`, `p${i + 1},${j}`));
      }
      if (v10 * v11 < 0 || (v10 === 0 && v11 !== 0)) {
        pts.push(interp(xa + dx, ya, v10, xa + dx, ya + dy, v11));
        ek.push(vk(v10, v11, `v${i + 1},${j}`, `p${i + 1},${j}`, `p${i + 1},${j + 1}`));
      }
      if (v11 * v01 < 0 || (v11 === 0 && v01 !== 0)) {
        pts.push(interp(xa + dx, ya + dy, v11, xa, ya + dy, v01));
        ek.push(vk(v11, v01, `h${i},${j + 1}`, `p${i + 1},${j + 1}`, `p${i},${j + 1}`));
      }
      if (v01 * v00 < 0 || (v01 === 0 && v00 !== 0)) {
        pts.push(interp(xa, ya + dy, v01, xa, ya, v00));
        ek.push(vk(v01, v00, `v${i},${j}`, `p${i},${j + 1}`, `p${i},${j}`));
      }
      const maxAbs = Math.max(Math.abs(v00), Math.abs(v10), Math.abs(v11), Math.abs(v01));
      const addSeg = (a: number, b: number) => {
        const p = pts[a];
        const q = pts[b];
        // 極（符号反転を伴う発散）を誤って結ばないよう中点で検証
        const vm = F((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
        if (!Number.isFinite(vm) || Math.abs(vm) > maxAbs * 1.5) return;
        segs.push([p[0], p[1], q[0], q[1]]);
        keys.push([ek[a], ek[b]]);
      };
      if (pts.length === 2) addSeg(0, 1);
      else if (pts.length === 4) {
        const center = F(xa + dx / 2, ya + dy / 2);
        if (center * v00 > 0) {
          addSeg(0, 1);
          addSeg(2, 3);
        } else {
          addSeg(0, 3);
          addSeg(1, 2);
        }
      }
    }
  }
  return joinSegments(segs, Math.min(Math.abs(dx), Math.abs(dy)) * 1e-6, keys);
}

/** 線分をポリラインに連結 */
export function joinSegments(segs: [number, number, number, number][], eps: number, endKeys?: [string, string][]): Polyline {
  const coordKey = (x: number, y: number) => `${Math.round(x / (eps || 1e-9))},${Math.round(y / (eps || 1e-9))}`;
  // 端点の識別子（指定がなければ座標から生成）
  const ends: [string, string][] = endKeys ?? segs.map((s) => [coordKey(s[0], s[1]), coordKey(s[2], s[3])]);
  const adj = new Map<string, number[]>();
  segs.forEach((_s, idx) => {
    for (const k of ends[idx]) {
      const a = adj.get(k);
      if (a) a.push(idx);
      else adj.set(k, [idx]);
    }
  });
  const used = new Uint8Array(segs.length);
  const outX: (number | null)[] = [];
  const outY: (number | null)[] = [];
  /** 端点キー k から続く未使用線分 → [index, 線分の始点側で接続しているか] */
  const nextFrom = (k: string): [number, boolean] | null => {
    const list = adj.get(k);
    if (!list) return null;
    for (const idx of list) {
      if (used[idx]) continue;
      return [idx, ends[idx][0] === k];
    }
    return null;
  };
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const line: [number, number][] = [[segs[i][0], segs[i][1]], [segs[i][2], segs[i][3]]];
    let tail = ends[i][1];
    let head = ends[i][0];
    // 前方へ延長
    for (;;) {
      const n = nextFrom(tail);
      if (!n) break;
      used[n[0]] = 1;
      const s = segs[n[0]];
      line.push(n[1] ? [s[2], s[3]] : [s[0], s[1]]);
      tail = n[1] ? ends[n[0]][1] : ends[n[0]][0];
    }
    // 後方へ延長
    for (;;) {
      const n = nextFrom(head);
      if (!n) break;
      used[n[0]] = 1;
      const s = segs[n[0]];
      line.unshift(n[1] ? [s[2], s[3]] : [s[0], s[1]]);
      head = n[1] ? ends[n[0]][1] : ends[n[0]][0];
    }
    if (outX.length > 0) {
      outX.push(null);
      outY.push(null);
    }
    for (const [x, y] of line) {
      outX.push(x);
      outY.push(y);
    }
  }
  return { x: outX, y: outY };
}

/** 2変数関数を格子上で評価（ヒートマップ・等高線用） */
export function sampleGrid(F: Fn2, x0: number, x1: number, y0: number, y1: number, nx = 60, ny = 60): { x: number[]; y: number[]; z: (number | null)[][] } {
  const xs = linspace(x0, x1, nx);
  const ys = linspace(y0, y1, ny);
  const z = ys.map((y) => xs.map((x) => {
    const v = F(x, y);
    return Number.isFinite(v) ? v : null;
  }));
  return { x: xs, y: ys, z };
}

export interface ArrowSet {
  /** 矢印の線（null区切り） */
  x: (number | null)[];
  y: (number | null)[];
  /** ホバー用の基点と成分 */
  baseX: number[];
  baseY: number[];
  u: number[];
  v: number[];
}

/**
 * ベクトル（基点 + 成分）を矢印のポリラインに変換する。
 * @param scale 長さの倍率
 * @param headRatio 矢じりの長さ（矢印長に対する比率）
 */
export function buildArrows(bx: number[], by: number[], u: number[], v: number[], scale = 1, headRatio = 0.25, aspect = 1): ArrowSet {
  const x: (number | null)[] = [];
  const y: (number | null)[] = [];
  const outBX: number[] = [];
  const outBY: number[] = [];
  const outU: number[] = [];
  const outV: number[] = [];
  const n = Math.min(bx.length, by.length, u.length, v.length);
  for (let i = 0; i < n; i++) {
    const x0 = bx[i];
    const y0 = by[i];
    const du = u[i] * scale;
    const dv = v[i] * scale;
    if (![x0, y0, du, dv].every(Number.isFinite)) continue;
    const x1 = x0 + du;
    const y1 = y0 + dv;
    // 矢じり（表示上の縦横比を考慮して角度を算出）
    const len = Math.hypot(du, dv / aspect);
    x.push(x0, x1);
    y.push(y0, y1);
    if (len > 0) {
      const ang = Math.atan2(dv / aspect, du);
      const h = len * headRatio;
      for (const s of [1, -1]) {
        const a = ang + Math.PI - s * (Math.PI / 7);
        x.push(null, x1, x1 + h * Math.cos(a));
        y.push(null, y1, y1 + h * Math.sin(a) * aspect);
      }
    }
    x.push(null);
    y.push(null);
    outBX.push(x0);
    outBY.push(y0);
    outU.push(u[i]);
    outV.push(v[i]);
  }
  return { x, y, baseX: outBX, baseY: outBY, u: outU, v: outV };
}

/** ベクトル場を格子上で評価し、最大長がセル幅に収まるよう自動スケールする */
export function sampleVectorField(
  U: Fn2,
  V: Fn2,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  n = 15,
  scale = 1,
): ArrowSet {
  const xs = linspace(x0, x1, n);
  const ys = linspace(y0, y1, n);
  const bx: number[] = [];
  const by: number[] = [];
  const us: number[] = [];
  const vs: number[] = [];
  for (const yy of ys) {
    for (const xx of xs) {
      const uu = U(xx, yy);
      const vv = V(xx, yy);
      if (!Number.isFinite(uu) || !Number.isFinite(vv)) continue;
      bx.push(xx);
      by.push(yy);
      us.push(uu);
      vs.push(vv);
    }
  }
  const cellX = (x1 - x0) / Math.max(1, n - 1);
  const cellY = (y1 - y0) / Math.max(1, n - 1);
  const aspect = cellX !== 0 ? cellY / cellX : 1;
  let maxLen = 0;
  for (let i = 0; i < us.length; i++) maxLen = Math.max(maxLen, Math.hypot(us[i], vs[i] / (aspect || 1)));
  const auto = maxLen > 0 ? (cellX * 0.9) / maxLen : 1;
  return buildArrows(bx, by, us, vs, auto * scale, 0.3, aspect || 1);
}

/** 数式をLaTeXへ変換（MathLive表示用） */
export function expressionToLatex(src: string): string {
  const s = normalizeExpression(src);
  const parts = splitEquals(s);
  try {
    if (parts) {
      const lhs = /^[A-Za-z_]\w*(\s*\(\s*[A-Za-z_]\w*\s*\))?$/.test(parts[0]) ? texSymbol(parts[0]) : limitedParse(parts[0]).toTex({ parenthesis: "auto" });
      return `${lhs}=${limitedParse(parts[1]).toTex({ parenthesis: "auto" })}`;
    }
    return limitedParse(s).toTex({ parenthesis: "auto" });
  } catch {
    return s;
  }
}

function texSymbol(s: string): string {
  return s.replace(/\btheta\b/g, "\\theta").replace(/\s+/g, "");
}

export { math as mathInstance };
