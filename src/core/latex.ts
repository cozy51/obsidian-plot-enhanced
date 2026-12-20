/**
 * MathLive が出力する LaTeX を math.js の式構文へ変換する。
 * 代表的な記法（分数・根号・三角関数・指数・ギリシャ文字・絶対値）に対応する。
 */

const FUNCS: Record<string, string> = {
  sin: "sin", cos: "cos", tan: "tan", cot: "cot", sec: "sec", csc: "csc",
  arcsin: "asin", arccos: "acos", arctan: "atan", sinh: "sinh", cosh: "cosh", tanh: "tanh",
  ln: "log", log: "log10", exp: "exp", lg: "log10", max: "max", min: "min", det: "det",
};

const GREEK = ["alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta", "eta", "theta", "vartheta", "iota", "kappa", "lambda", "mu", "nu", "xi", "rho", "sigma", "tau", "upsilon", "phi", "varphi", "chi", "psi", "omega", "Gamma", "Delta", "Theta", "Lambda", "Xi", "Sigma", "Phi", "Psi", "Omega"];

/** 対応する閉じ括弧の位置 */
function matchBrace(s: string, open: number): number {
  const o = s[open];
  const c = o === "{" ? "}" : o === "[" ? "]" : ")";
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === o) depth++;
    else if (s[i] === c) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** 位置 i から {…} または単一トークンの引数を読む */
function readArg(s: string, i: number): [string, number] {
  while (s[i] === " ") i++;
  if (s[i] === "{") {
    const e = matchBrace(s, i);
    if (e < 0) return [s.slice(i + 1), s.length];
    return [s.slice(i + 1, e), e + 1];
  }
  if (s[i] === "\\") {
    const m = /^\\[A-Za-z]+/.exec(s.slice(i));
    if (m) return [m[0], i + m[0].length];
  }
  return [s[i] ?? "", i + 1];
}

export function latexToMath(latex: string): string {
  return convert(latex.trim());
}

function convert(src: string): string {
  let s = src
    .replace(/\\left\s*\\?([([|.])/g, (_m, p) => (p === "." ? "" : p === "|" ? "\\abs{" : p))
    .replace(/\\right\s*\\?([)\]|.])/g, (_m, p) => (p === "." ? "" : p === "|" ? "}" : p))
    .replace(/\\left\\lvert|\\lvert/g, "\\abs{")
    .replace(/\\right\\rvert|\\rvert/g, "}")
    .replace(/\\[,;:!]|\\quad|\\qquad|~/g, " ")
    .replace(/\\(?:mathrm|operatorname|text|mathit)\{([^}]*)\}/g, "$1")
    .replace(/\\cdot|\\times/g, "*")
    .replace(/\\div/g, "/")
    .replace(/\\(?:le|leq|leqslant)\b/g, "<=")
    .replace(/\\(?:ge|geq|geqslant)\b/g, ">=")
    .replace(/\\(?:ne|neq)\b/g, "!=")
    .replace(/\\lt\b/g, "<")
    .replace(/\\gt\b/g, ">")
    .replace(/\\infty/g, "Infinity")
    .replace(/\\pi\b/g, " pi ")
    .replace(/\\exponentialE/g, "e")
    .replace(/\\imaginaryI/g, "i")
    .replace(/\\placeholder\{\}/g, "");
  for (const g of GREEK) s = s.replace(new RegExp(`\\\\${g}(?![A-Za-z])`, "g"), ` ${g.replace(/^var/, "")} `);

  let out = "";
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\\") {
      const m = /^\\([A-Za-z]+)/.exec(s.slice(i));
      if (!m) {
        i++;
        continue;
      }
      const cmd = m[1];
      i += m[0].length;
      if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
        const [a, j] = readArg(s, i);
        const [b, k] = readArg(s, j);
        out += `((${convert(a)})/(${convert(b)}))`;
        i = k;
      } else if (cmd === "sqrt") {
        let n: string | null = null;
        while (s[i] === " ") i++;
        if (s[i] === "[") {
          const e = matchBrace(s, i);
          n = s.slice(i + 1, e);
          i = e + 1;
        }
        const [a, j] = readArg(s, i);
        out += n ? `nthRoot(${convert(a)}, ${convert(n)})` : `sqrt(${convert(a)})`;
        i = j;
      } else if (cmd === "abs") {
        const [a, j] = readArg(s, i);
        out += `abs(${convert(a)})`;
        i = j;
      } else if (FUNCS[cmd] !== undefined) {
        let fn = FUNCS[cmd];
        // \log_{b} → log(x, b)
        let base: string | null = null;
        if (s[i] === "_") {
          const [b, j] = readArg(s, i + 1);
          base = convert(b);
          i = j;
        }
        // \sin^{2} x → sin(x)^2
        let power: string | null = null;
        if (s[i] === "^") {
          const [p, j] = readArg(s, i + 1);
          power = convert(p);
          i = j;
        }
        while (s[i] === " ") i++;
        let arg: string;
        if (s[i] === "(") {
          const e = matchBrace(s, i);
          arg = convert(s.slice(i + 1, e < 0 ? s.length : e));
          i = e < 0 ? s.length : e + 1;
        } else if (s[i] === "{") {
          const [a, j] = readArg(s, i);
          arg = convert(a);
          i = j;
        } else {
          // 括弧なしの引数（\sin x, \sin 2x）
          const m2 = /^([0-9.]*[A-Za-z]?(?:\^\{[^}]*\}|\^[0-9A-Za-z])?)/.exec(s.slice(i));
          const tok = m2 ? m2[1] : "";
          arg = convert(tok);
          i += tok.length;
        }
        if (base !== null) {
          if (base === "10") fn = "log10";
          else if (base === "2") fn = "log2";
          else {
            out += `log(${arg}, ${base})`;
            if (power) out += `^(${power})`;
            continue;
          }
        }
        out += `${fn}(${arg})`;
        if (power) out += `^(${power})`;
      } else {
        out += ` ${cmd} `;
      }
      continue;
    }
    if (ch === "^") {
      const [p, j] = readArg(s, i + 1);
      out += `^(${convert(p)})`;
      i = j;
      continue;
    }
    if (ch === "_") {
      const [p, j] = readArg(s, i + 1);
      out += `_${p.replace(/[^A-Za-z0-9]/g, "")}`;
      i = j;
      continue;
    }
    if (ch === "{") {
      const e = matchBrace(s, i);
      out += `(${convert(s.slice(i + 1, e < 0 ? s.length : e))})`;
      i = e < 0 ? s.length : e + 1;
      continue;
    }
    if (ch === "}") {
      i++;
      continue;
    }
    if (ch === "|") {
      // |x| → abs(x)
      const e = s.indexOf("|", i + 1);
      if (e > i) {
        out += `abs(${convert(s.slice(i + 1, e))})`;
        i = e + 1;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out.replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
}
