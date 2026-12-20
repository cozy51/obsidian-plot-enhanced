import type { Cell, DataTable, MissingMode, Role, SeriesSpec } from "./types";

/** 欠損値として扱う文字列 */
const MISSING_TOKENS = new Set(["", "na", "n/a", "nan", "null", "-", "#n/a", "#value!", "#div/0!", "欠測", "欠損"]);

/** 全角英数字・記号を半角に変換 */
export function toHalfWidth(s: string): string {
  return s
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, " ")
    .replace(/[−ー―‐]/g, (c) => (c === "ー" ? c : "-"));
}

/**
 * セル文字列を値へ変換する。数値として解釈できれば number、欠損なら null、それ以外は文字列。
 * Excelからの貼り付けで現れる桁区切り（1,234）、パーセント（12%）、全角数字に対応。
 */
export function parseCell(raw: unknown): Cell {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "boolean") return raw ? 1 : 0;
  const s0 = String(raw).trim();
  if (MISSING_TOKENS.has(s0.toLowerCase())) return null;
  const s = toHalfWidth(s0).trim();
  if (/^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d+)?$/.test(s) || /^[+-]?\.\d+([eE][+-]?\d+)?$/.test(s)) {
    return Number(s.replace(/,/g, ""));
  }
  if (/^[+-]?\d+(\.\d+)?%$/.test(s)) return Number(s.slice(0, -1)) / 100;
  if (/^[+-]?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/.test(s)) return Number(s);
  return s0;
}

export function cellToString(c: Cell): string {
  if (c === null || c === undefined) return "";
  return String(c);
}

/** 区切り文字の自動判定 */
export function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 10);
  const cands = ["\t", ",", ";", "|"];
  let best = ",";
  let bestScore = 0;
  for (const d of cands) {
    const counts = lines.map((l) => splitDelimited(l, d).length);
    if (counts.length === 0) continue;
    const multi = counts.filter((c) => c > 1);
    if (multi.length === 0) continue;
    const sorted = [...multi].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const consistent = multi.filter((c) => c === median).length;
    const score = consistent * median + multi.length;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function splitDelimited(line: string, d: string): string[] {
  return parseDelimited(line, d)[0] ?? [];
}

/** RFC4180準拠のCSV/TSVパーサ（引用符・改行を含むセルに対応） */
export function parseDelimited(text: string, delimiter?: string): string[][] {
  const d = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let i = 0;
  const src = text.replace(/^\uFEFF/, "");
  while (i < src.length) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === d) {
      row.push(cell);
      cell = "";
      i++;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (ch === "\r" && src[i + 1] === "\n") i++;
      i++;
      continue;
    }
    cell += ch;
    i++;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  // 末尾の空行を除去
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c.trim() === "")) rows.pop();
  return rows;
}

export interface ParsedTable {
  columns: string[];
  rows: Cell[][];
}

/** 行配列を見出し付きの表へ変換 */
export function toTable(raw: string[][], header = true): ParsedTable {
  if (raw.length === 0) return { columns: [], rows: [] };
  const width = Math.max(...raw.map((r) => r.length));
  let columns: string[];
  let body: string[][];
  if (header) {
    columns = Array.from({ length: width }, (_, i) => (raw[0][i] ?? "").trim() || defaultColumnName(i));
    body = raw.slice(1);
  } else {
    columns = Array.from({ length: width }, (_, i) => defaultColumnName(i));
    body = raw;
  }
  const rows = body.map((r) => Array.from({ length: width }, (_, i) => parseCell(r[i] ?? "")));
  return { columns, rows };
}

/** 列名の既定値（A, B, C, ... Z, AA, AB...） */
export function defaultColumnName(i: number): string {
  let s = "";
  let n = i;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export function parseCsv(text: string, delimiter?: string, header = true): ParsedTable {
  return toTable(parseDelimited(text, delimiter), header);
}

/** 1行目が見出しらしいか（数値でないセルが含まれる）を推定 */
export function looksLikeHeader(raw: string[][]): boolean {
  if (raw.length < 2) return false;
  const first = raw[0].map(parseCell);
  const second = raw[1].map(parseCell);
  const firstText = first.some((c) => typeof c === "string");
  const secondNumeric = second.some((c) => typeof c === "number");
  return firstText && secondNumeric;
}

/** Markdown内のテーブルをすべて抽出 */
export function parseMarkdownTables(md: string): ParsedTable[] {
  const lines = md.split(/\r?\n/);
  const tables: ParsedTable[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (isTableRow(line) && i + 1 < lines.length && isSeparatorRow(lines[i + 1])) {
      const headerCells = splitMdRow(line);
      const body: string[][] = [];
      let j = i + 2;
      while (j < lines.length && isTableRow(lines[j])) {
        body.push(splitMdRow(lines[j]));
        j++;
      }
      tables.push(toTable([headerCells, ...body], true));
      i = j - 1;
    }
  }
  return tables;
}

function isTableRow(line: string): boolean {
  const t = line.trim();
  return t.includes("|") && t.length > 1;
}

function isSeparatorRow(line: string): boolean {
  return /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(line);
}

function splitMdRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "\\" && t[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (t[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else cur += t[i];
  }
  cells.push(cur.trim());
  return cells;
}

/** 表をCSV/TSV文字列へ変換 */
export function toDelimited(columns: string[] | null, rows: Cell[][], delimiter = ","): string {
  const esc = (v: string) => {
    if (v.includes(delimiter) || v.includes('"') || v.includes("\n") || v.includes("\r")) {
      return '"' + v.replace(/"/g, '""') + '"';
    }
    return v;
  };
  const out: string[] = [];
  if (columns) out.push(columns.map(esc).join(delimiter));
  for (const r of rows) out.push(r.map((c) => esc(cellToString(c))).join(delimiter));
  return out.join("\n");
}

/** 表をMarkdownテーブル文字列へ変換 */
export function toMarkdownTable(columns: string[], rows: Cell[][]): string {
  const esc = (s: string) => s.replace(/\|/g, "\\|");
  const head = "| " + columns.map(esc).join(" | ") + " |";
  const sep = "| " + columns.map(() => "---").join(" | ") + " |";
  const body = rows.map((r) => "| " + columns.map((_, i) => esc(cellToString(r[i] ?? null))).join(" | ") + " |");
  return [head, sep, ...body].join("\n");
}

/** 列名または列番号から列インデックスを求める */
export function columnIndex(columns: string[], ref: string | number | undefined): number {
  if (ref === undefined || ref === null || ref === "") return -1;
  if (typeof ref === "number") return ref >= 0 && ref < columns.length ? ref : -1;
  const exact = columns.indexOf(ref);
  if (exact >= 0) return exact;
  const trimmed = columns.findIndex((c) => c.trim() === String(ref).trim());
  if (trimmed >= 0) return trimmed;
  // A, B, C... 形式の列参照
  if (/^[A-Z]{1,2}$/.test(ref)) {
    let n = 0;
    for (const ch of ref) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1 < columns.length ? n - 1 : -1;
  }
  return -1;
}

export function getColumn(table: ParsedTable, ref: string | number | undefined): Cell[] | undefined {
  const idx = columnIndex(table.columns, ref);
  if (idx < 0) return undefined;
  return table.rows.map((r) => (r[idx] === undefined ? null : r[idx]));
}

/** 系列の役割に対応する値配列を取り出す（列割り当てが優先、なければ直接入力） */
export function resolveRole(series: SeriesSpec, role: Role, table: ParsedTable | null): Cell[] | undefined {
  const ref = series.columns?.[role];
  if (table && ref !== undefined) {
    const col = getColumn(table, ref);
    if (col) return col;
  }
  const key = (role === "color" ? "color_by" : role) as keyof SeriesSpec;
  const inline = series[key];
  if (Array.isArray(inline)) return inline as Cell[];
  return undefined;
}

/** 欠損値処理 */
export function applyMissing(values: Cell[], mode: MissingMode = "gap"): Cell[] {
  switch (mode) {
    case "zero":
      return values.map((v) => (v === null || v === undefined || (typeof v === "number" && !Number.isFinite(v)) ? 0 : v));
    case "interpolate": {
      const out = values.slice();
      for (let i = 0; i < out.length; i++) {
        if (out[i] !== null && out[i] !== undefined) continue;
        let a = i - 1;
        while (a >= 0 && typeof out[a] !== "number") a--;
        let b = i + 1;
        while (b < out.length && typeof values[b] !== "number") b++;
        if (a >= 0 && b < out.length) {
          const va = out[a] as number;
          const vb = values[b] as number;
          out[i] = va + ((vb - va) * (i - a)) / (b - a);
        }
      }
      return out;
    }
    default:
      return values;
  }
}

/** 数値配列へ変換（数値以外はnull） */
export function toNumbers(values: Cell[] | undefined): (number | null)[] {
  if (!values) return [];
  return values.map((v) => {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (v === null || v === undefined) return null;
    const p = parseCell(v);
    return typeof p === "number" ? p : null;
  });
}

export function emptyTable(cols = 2, rows = 5): DataTable {
  return {
    columns: Array.from({ length: cols }, (_, i) => defaultColumnName(i)),
    rows: Array.from({ length: rows }, () => Array.from({ length: cols }, () => null)),
  };
}
