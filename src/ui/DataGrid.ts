/**
 * Excel風の表形式入力コンポーネント。
 * - セルの直接編集（ダブルクリック / Enter / F2 / 文字入力で開始）
 * - マウスドラッグ・Shift+クリック・Shift+矢印による範囲選択、行・列見出しで行列選択
 * - コピー / 切り取り / 貼り付け（Excel・TSV・CSV、複数セル）
 * - 行・列の追加と削除（右クリックメニュー）
 * - Undo / Redo（Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z）
 */
import { Menu } from "obsidian";
import { GridModel, normRange, type Range } from "../core/gridModel";
import { cellToString } from "../core/table";
import { t } from "../i18n";

const MAX_RENDER_ROWS = 2000;

export interface DataGridOptions {
  /** 列見出しの編集を許可 */
  editableHeader?: boolean;
  /** 列の追加・削除を許可 */
  allowColumnEdit?: boolean;
  /** 列見出しの補足ラベル（役割名など） */
  headerHint?: (c: number) => string | undefined;
  minRows?: number;
}

export class DataGrid {
  readonly el: HTMLDivElement;
  private table!: HTMLTableElement;
  private sel: Range = { r0: 0, c0: 0, r1: 0, c1: 0 };
  private anchor = { r: 0, c: 0 };
  private dragging = false;
  private editor: HTMLInputElement | null = null;
  private editing: { r: number; c: number } | null = null;
  private headerEditing = false;
  private cleanup: (() => void)[] = [];

  constructor(parent: HTMLElement, readonly model: GridModel, private opts: DataGridOptions = {}) {
    this.el = parent.createDiv({ cls: "pe-grid", attr: { tabindex: "0" } });
    const onModel = () => this.render();
    this.model.onChange(onModel);
    this.cleanup.push(() => this.model.offChange(onModel));
    this.el.addEventListener("keydown", (e) => this.onKey(e));
    this.el.addEventListener("copy", (e) => this.onCopy(e, false));
    this.el.addEventListener("cut", (e) => this.onCopy(e, true));
    this.el.addEventListener("paste", (e) => this.onPaste(e));
    const up = () => (this.dragging = false);
    window.addEventListener("mouseup", up);
    this.cleanup.push(() => window.removeEventListener("mouseup", up));
    this.render();
  }

  destroy(): void {
    for (const c of this.cleanup) c();
    this.el.remove();
  }

  get selection(): Range {
    return normRange(this.sel);
  }

  render(): void {
    const scroll = { top: this.el.scrollTop, left: this.el.scrollLeft };
    this.el.empty();
    const m = this.model;
    const minRows = this.opts.minRows ?? 8;
    const rowCount = Math.max(m.height + 1, minRows);
    this.table = this.el.createEl("table", { cls: "pe-grid-table" });
    const thead = this.table.createEl("thead");
    const hr = thead.createEl("tr");
    hr.createEl("th", { cls: "pe-grid-corner", text: "" }).addEventListener("click", () => this.select({ r0: 0, c0: 0, r1: Math.max(0, m.height - 1), c1: m.width - 1 }));
    for (let c = 0; c < m.width; c++) {
      const th = hr.createEl("th", { cls: "pe-grid-colhead" });
      th.createSpan({ text: m.columns[c], cls: "pe-grid-colname" });
      const hint = this.opts.headerHint?.(c);
      if (hint) th.createSpan({ text: hint, cls: "pe-grid-colhint" });
      th.dataset.c = String(c);
      th.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        this.select({ r0: 0, c0: e.shiftKey ? this.anchor.c : c, r1: Math.max(0, m.height - 1), c1: c }, !e.shiftKey);
      });
      if (this.opts.editableHeader !== false) th.addEventListener("dblclick", () => this.editHeader(th, c));
      th.addEventListener("contextmenu", (e) => this.contextMenu(e, -1, c));
    }
    const tbody = this.table.createEl("tbody");
    const shown = Math.min(rowCount, MAX_RENDER_ROWS);
    for (let r = 0; r < shown; r++) {
      const tr = tbody.createEl("tr");
      const rh = tr.createEl("th", { cls: "pe-grid-rowhead", text: String(r + 1) });
      rh.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        this.select({ r0: e.shiftKey ? this.anchor.r : r, c0: 0, r1: r, c1: m.width - 1 }, !e.shiftKey);
      });
      rh.addEventListener("contextmenu", (e) => this.contextMenu(e, r, -1));
      for (let c = 0; c < m.width; c++) {
        const v = r < m.height ? m.get(r, c) : null;
        const td = tr.createEl("td", { cls: "pe-grid-cell" });
        td.dataset.r = String(r);
        td.dataset.c = String(c);
        if (typeof v === "number") td.addClass("is-number");
        if (v === null && r < m.height) td.addClass("is-empty");
        td.setText(cellToString(v));
        td.addEventListener("mousedown", (e) => this.onCellDown(e, r, c));
        td.addEventListener("mouseenter", () => {
          if (this.dragging) this.select({ ...this.sel, r1: r, c1: c }, false);
        });
        td.addEventListener("dblclick", () => this.startEdit(r, c));
        td.addEventListener("contextmenu", (e) => this.contextMenu(e, r, c));
      }
    }
    if (rowCount > MAX_RENDER_ROWS) {
      this.el.createDiv({ cls: "pe-grid-more", text: t("grid.truncated", { n: MAX_RENDER_ROWS, total: m.height }) });
    }
    this.el.scrollTop = scroll.top;
    this.el.scrollLeft = scroll.left;
    this.paintSelection();
  }

  private onCellDown(e: MouseEvent, r: number, c: number): void {
    if (e.button !== 0) return;
    if (this.editing) this.commitEdit();
    e.preventDefault();
    this.el.focus({ preventScroll: true });
    if (e.shiftKey) this.select({ r0: this.anchor.r, c0: this.anchor.c, r1: r, c1: c }, false);
    else {
      this.select({ r0: r, c0: c, r1: r, c1: c });
      this.dragging = true;
    }
  }

  select(r: Range, setAnchor = true): void {
    this.sel = { ...r };
    if (setAnchor) this.anchor = { r: r.r0, c: r.c0 };
    this.paintSelection();
  }

  private paintSelection(): void {
    const s = normRange(this.sel);
    this.table?.querySelectorAll<HTMLElement>("td.pe-grid-cell").forEach((td) => {
      const r = Number(td.dataset.r);
      const c = Number(td.dataset.c);
      const inSel = r >= s.r0 && r <= s.r1 && c >= s.c0 && c <= s.c1;
      td.toggleClass("is-selected", inSel);
      td.toggleClass("is-active", r === this.sel.r1 && c === this.sel.c1);
    });
    this.table?.querySelectorAll<HTMLElement>("th.pe-grid-colhead").forEach((th) => {
      const c = Number(th.dataset.c);
      th.toggleClass("is-selected", c >= s.c0 && c <= s.c1);
    });
  }

  private cellEl(r: number, c: number): HTMLElement | null {
    return this.table.querySelector(`td[data-r="${r}"][data-c="${c}"]`);
  }

  startEdit(r: number, c: number, initial?: string): void {
    const td = this.cellEl(r, c);
    if (!td) return;
    this.editing = { r, c };
    const input = createEl("input", { cls: "pe-grid-editor", type: "text" });
    input.value = initial ?? cellToString(this.model.get(r, c));
    td.empty();
    td.appendChild(input);
    this.editor = input;
    input.focus();
    if (initial === undefined) input.select();
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        this.commitEdit();
        this.move(e.shiftKey ? -1 : 1, 0, false);
        this.el.focus();
      } else if (e.key === "Tab") {
        e.preventDefault();
        this.commitEdit();
        this.move(0, e.shiftKey ? -1 : 1, false);
        this.el.focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.editing = null;
        this.editor = null;
        this.render();
        this.el.focus();
      }
    });
    input.addEventListener("blur", () => {
      if (this.editing) this.commitEdit();
    });
  }

  private commitEdit(): void {
    if (!this.editing || !this.editor) return;
    const { r, c } = this.editing;
    const value = this.editor.value;
    this.editing = null;
    this.editor = null;
    this.model.set(r, c, value);
    this.render();
  }

  private editHeader(th: HTMLElement, c: number): void {
    if (this.headerEditing) return;
    this.headerEditing = true;
    const input = createEl("input", { cls: "pe-grid-editor", type: "text" });
    input.value = this.model.columns[c];
    th.empty();
    th.appendChild(input);
    input.focus();
    input.select();
    const done = (commit: boolean) => {
      if (!this.headerEditing) return;
      this.headerEditing = false;
      const v = input.value.trim();
      if (commit && v && v !== this.model.columns[c]) this.model.setColumnName(c, v);
      else this.render();
      this.el.focus();
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") done(true);
      if (e.key === "Escape") done(false);
    });
    input.addEventListener("blur", () => done(true));
  }

  private move(dr: number, dc: number, extend: boolean): void {
    const m = this.model;
    const r = Math.max(0, Math.min(Math.max(m.height, (this.opts.minRows ?? 8)) , this.sel.r1 + dr));
    const c = Math.max(0, Math.min(m.width - 1, this.sel.c1 + dc));
    if (extend) this.select({ r0: this.anchor.r, c0: this.anchor.c, r1: r, c1: c }, false);
    else this.select({ r0: r, c0: c, r1: r, c1: c });
    this.cellEl(r, c)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  private onKey(e: KeyboardEvent): void {
    if (this.editing || this.headerEditing) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if (mod && (k === "z" || k === "Z")) {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) this.model.redo();
      else this.model.undo();
      return;
    }
    if (mod && (k === "y" || k === "Y")) {
      e.preventDefault();
      e.stopPropagation();
      this.model.redo();
      return;
    }
    if (mod && (k === "a" || k === "A")) {
      e.preventDefault();
      this.select({ r0: 0, c0: 0, r1: Math.max(0, this.model.height - 1), c1: this.model.width - 1 });
      return;
    }
    if (mod) return; // コピー・貼り付けはブラウザのイベントで処理
    switch (k) {
      case "ArrowUp":
        e.preventDefault();
        this.move(-1, 0, e.shiftKey);
        return;
      case "ArrowDown":
        e.preventDefault();
        this.move(1, 0, e.shiftKey);
        return;
      case "ArrowLeft":
        e.preventDefault();
        this.move(0, -1, e.shiftKey);
        return;
      case "ArrowRight":
        e.preventDefault();
        this.move(0, 1, e.shiftKey);
        return;
      case "Tab":
        e.preventDefault();
        this.move(0, e.shiftKey ? -1 : 1, false);
        return;
      case "Enter":
      case "F2":
        e.preventDefault();
        this.startEdit(this.sel.r1, this.sel.c1);
        return;
      case "Delete":
      case "Backspace":
        e.preventDefault();
        this.model.clear(this.sel);
        return;
    }
    if (k.length === 1 && !e.altKey) {
      e.preventDefault();
      this.startEdit(this.sel.r1, this.sel.c1, k);
    }
  }

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    if (this.editing || this.headerEditing) return;
    e.preventDefault();
    e.clipboardData?.setData("text/plain", this.model.copy(this.sel));
    if (cut) this.model.clear(this.sel);
  }

  private onPaste(e: ClipboardEvent): void {
    if (this.editing || this.headerEditing) return;
    const text = e.clipboardData?.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    const s = normRange(this.sel);
    const r = this.model.paste(s.r0, s.c0, text, this.sel);
    this.select(r);
  }

  /** 選択範囲をクリップボードへ（メニューから） */
  async copySelection(withHeader = false): Promise<void> {
    await navigator.clipboard.writeText(this.model.copy(this.sel, withHeader));
  }

  async pasteFromClipboard(): Promise<void> {
    const text = await navigator.clipboard.readText();
    if (!text) return;
    const s = normRange(this.sel);
    this.select(this.model.paste(s.r0, s.c0, text, this.sel));
  }

  private contextMenu(e: MouseEvent, r: number, c: number): void {
    e.preventDefault();
    const s = normRange(this.sel);
    if (r >= 0 && c >= 0 && !(r >= s.r0 && r <= s.r1 && c >= s.c0 && c <= s.c1)) this.select({ r0: r, c0: c, r1: r, c1: c });
    const sel = normRange(this.sel);
    const menu = new Menu();
    menu.addItem((i) => i.setTitle(t("grid.copy")).setIcon("copy").onClick(() => this.copySelection(false)));
    menu.addItem((i) => i.setTitle(t("grid.copyWithHeader")).setIcon("copy").onClick(() => this.copySelection(true)));
    menu.addItem((i) => i.setTitle(t("grid.paste")).setIcon("clipboard-paste").onClick(() => this.pasteFromClipboard()));
    menu.addItem((i) => i.setTitle(t("grid.clear")).setIcon("eraser").onClick(() => this.model.clear(sel)));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(t("grid.insertRowAbove")).setIcon("arrow-up").onClick(() => this.model.insertRow(sel.r0)));
    menu.addItem((i) => i.setTitle(t("grid.insertRowBelow")).setIcon("arrow-down").onClick(() => this.model.insertRow(sel.r1 + 1)));
    menu.addItem((i) => i.setTitle(t("grid.deleteRows")).setIcon("trash").onClick(() => this.model.deleteRows(sel.r0, sel.r1)));
    if (this.opts.allowColumnEdit !== false) {
      menu.addSeparator();
      menu.addItem((i) => i.setTitle(t("grid.insertColLeft")).setIcon("arrow-left").onClick(() => this.model.insertColumn(sel.c0)));
      menu.addItem((i) => i.setTitle(t("grid.insertColRight")).setIcon("arrow-right").onClick(() => this.model.insertColumn(sel.c1 + 1)));
      menu.addItem((i) => i.setTitle(t("grid.deleteCols")).setIcon("trash").onClick(() => this.model.deleteColumns(sel.c0, sel.c1)));
    }
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(t("grid.undo")).setIcon("undo").setDisabled(!this.model.canUndo()).onClick(() => this.model.undo()));
    menu.addItem((i) => i.setTitle(t("grid.redo")).setIcon("redo").setDisabled(!this.model.canRedo()).onClick(() => this.model.redo()));
    menu.showAtMouseEvent(e);
  }
}
