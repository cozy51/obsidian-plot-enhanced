/**
 * 表形式入力のデータモデル（DOMに依存しない）。
 * セル編集・行列の追加削除・範囲コピー＆ペースト・Undo/Redo を提供する。
 */
import { cellToString, defaultColumnName, parseCell, parseDelimited } from "./table";
import type { Cell } from "./types";

export interface Range {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

interface Snapshot {
  columns: string[];
  rows: Cell[][];
}

export function normRange(r: Range): Range {
  return { r0: Math.min(r.r0, r.r1), c0: Math.min(r.c0, r.c1), r1: Math.max(r.r0, r.r1), c1: Math.max(r.c0, r.c1) };
}

export class GridModel {
  columns: string[];
  rows: Cell[][];
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private listeners: (() => void)[] = [];
  readonly maxHistory = 200;

  constructor(columns: string[] = [], rows: Cell[][] = []) {
    this.columns = columns.length ? [...columns] : ["A", "B"];
    const w = this.columns.length;
    this.rows = rows.map((r) => Array.from({ length: w }, (_, i) => (r[i] === undefined ? null : r[i])));
  }

  get width(): number {
    return this.columns.length;
  }

  get height(): number {
    return this.rows.length;
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  offChange(fn: () => void): void {
    this.listeners = this.listeners.filter((l) => l !== fn);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  private snapshot(): Snapshot {
    return { columns: [...this.columns], rows: this.rows.map((r) => [...r]) };
  }

  /** 変更前に呼び出して履歴へ積む */
  private checkpoint(): void {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
    this.redoStack = [];
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    const s = this.undoStack.pop();
    if (!s) return false;
    this.redoStack.push(this.snapshot());
    this.columns = s.columns;
    this.rows = s.rows;
    this.emit();
    return true;
  }

  redo(): boolean {
    const s = this.redoStack.pop();
    if (!s) return false;
    this.undoStack.push(this.snapshot());
    this.columns = s.columns;
    this.rows = s.rows;
    this.emit();
    return true;
  }

  get(r: number, c: number): Cell {
    return this.rows[r]?.[c] ?? null;
  }

  /** セルに値を設定（文字列は数値・欠損へ自動変換） */
  set(r: number, c: number, raw: string | Cell): void {
    const v = typeof raw === "string" ? parseCell(raw) : raw;
    if (this.get(r, c) === v) return;
    this.checkpoint();
    this.ensureSize(r + 1, c + 1);
    this.rows[r][c] = v;
    this.emit();
  }

  setColumnName(c: number, name: string): void {
    if (this.columns[c] === name) return;
    this.checkpoint();
    this.columns[c] = name;
    this.emit();
  }

  private ensureSize(h: number, w: number): void {
    while (this.columns.length < w) this.columns.push(this.uniqueColumnName(this.columns.length));
    for (const row of this.rows) while (row.length < this.columns.length) row.push(null);
    while (this.rows.length < h) this.rows.push(Array.from({ length: this.columns.length }, () => null));
  }

  private uniqueColumnName(i: number): string {
    let name = defaultColumnName(i);
    let k = i;
    while (this.columns.includes(name)) name = defaultColumnName(++k);
    return name;
  }

  insertRow(at: number, count = 1): void {
    this.checkpoint();
    const idx = Math.max(0, Math.min(at, this.rows.length));
    const blank = () => Array.from({ length: this.width }, () => null as Cell);
    this.rows.splice(idx, 0, ...Array.from({ length: count }, blank));
    this.emit();
  }

  deleteRows(r0: number, r1: number): void {
    const a = Math.max(0, Math.min(r0, r1));
    const b = Math.min(this.rows.length - 1, Math.max(r0, r1));
    if (b < a) return;
    this.checkpoint();
    this.rows.splice(a, b - a + 1);
    this.emit();
  }

  insertColumn(at: number, name?: string): void {
    this.checkpoint();
    const idx = Math.max(0, Math.min(at, this.width));
    this.columns.splice(idx, 0, name ?? this.uniqueColumnName(this.width));
    for (const r of this.rows) r.splice(idx, 0, null);
    this.emit();
  }

  deleteColumns(c0: number, c1: number): void {
    const a = Math.max(0, Math.min(c0, c1));
    const b = Math.min(this.width - 1, Math.max(c0, c1));
    if (b < a || this.width - (b - a + 1) < 1) return;
    this.checkpoint();
    this.columns.splice(a, b - a + 1);
    for (const r of this.rows) r.splice(a, b - a + 1);
    this.emit();
  }

  /** 範囲内のセルを消去 */
  clear(range: Range): void {
    const r = normRange(range);
    this.checkpoint();
    for (let i = r.r0; i <= r.r1 && i < this.height; i++) for (let j = r.c0; j <= r.c1 && j < this.width; j++) this.rows[i][j] = null;
    this.emit();
  }

  /** 範囲をTSV文字列として取得（Excelへの貼り付け互換） */
  copy(range: Range, withHeader = false): string {
    const r = normRange(range);
    const lines: string[] = [];
    if (withHeader) lines.push(this.columns.slice(r.c0, r.c1 + 1).join("\t"));
    for (let i = r.r0; i <= r.r1; i++) {
      const cells: string[] = [];
      for (let j = r.c0; j <= r.c1; j++) {
        const s = cellToString(this.get(i, j));
        cells.push(/[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
      }
      lines.push(cells.join("\t"));
    }
    return lines.join("\n");
  }

  /**
   * TSV/CSV文字列を (r, c) を左上として貼り付ける。必要に応じて行・列を拡張する。
   * 1セルの値を複数セル選択範囲に貼り付けた場合は範囲全体に複製する（Excel互換）。
   * @returns 貼り付け後の範囲
   */
  paste(r: number, c: number, text: string, selection?: Range): Range {
    const delimiter = text.includes("\t") ? "\t" : text.includes(",") && !/\d,\d{3}(?!\d)/.test(text) ? "," : "\t";
    const raw = parseDelimited(text.replace(/\r\n/g, "\n"), delimiter);
    if (raw.length === 0) return { r0: r, c0: c, r1: r, c1: c };
    this.checkpoint();
    const sel = selection ? normRange(selection) : null;
    if (sel && raw.length === 1 && raw[0].length === 1 && (sel.r1 > sel.r0 || sel.c1 > sel.c0)) {
      const v = parseCell(raw[0][0]);
      this.ensureSize(sel.r1 + 1, sel.c1 + 1);
      for (let i = sel.r0; i <= sel.r1; i++) for (let j = sel.c0; j <= sel.c1; j++) this.rows[i][j] = v;
      this.emit();
      return sel;
    }
    const h = raw.length;
    const w = Math.max(...raw.map((x) => x.length));
    this.ensureSize(r + h, c + w);
    for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) this.rows[r + i][c + j] = parseCell(raw[i][j] ?? "");
    this.emit();
    return { r0: r, c0: c, r1: r + h - 1, c1: c + w - 1 };
  }

  /** 表全体を置き換え（ファイル読み込み時など） */
  replaceAll(columns: string[], rows: Cell[][]): void {
    this.checkpoint();
    this.columns = columns.length ? [...columns] : ["A"];
    this.rows = rows.map((r) => Array.from({ length: this.columns.length }, (_, i) => (r[i] === undefined ? null : r[i])));
    this.emit();
  }

  /** 末尾の空行を除いたデータ */
  trimmedRows(): Cell[][] {
    let end = this.rows.length;
    while (end > 0 && this.rows[end - 1].every((v) => v === null || v === "")) end--;
    return this.rows.slice(0, end).map((r) => [...r]);
  }

  column(c: number): Cell[] {
    return this.trimmedRows().map((r) => r[c] ?? null);
  }
}
