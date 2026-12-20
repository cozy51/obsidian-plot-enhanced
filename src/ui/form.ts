/** エディタ用の小さなフォーム部品 */
import { setIcon } from "obsidian";
import { t } from "../i18n";

export function section(parent: HTMLElement, title: string, opts: { collapsed?: boolean; cls?: string } = {}): HTMLDivElement {
  const sec = parent.createDiv({ cls: `pe-section ${opts.cls ?? ""}` });
  const head = sec.createDiv({ cls: "pe-section-head" });
  const chevron = head.createSpan({ cls: "pe-section-chevron" });
  setIcon(chevron, "chevron-down");
  head.createSpan({ text: title });
  const body = sec.createDiv({ cls: "pe-section-body" });
  if (opts.collapsed) sec.addClass("is-collapsed");
  head.addEventListener("click", () => sec.toggleClass("is-collapsed", !sec.hasClass("is-collapsed")));
  return body;
}

export function row(parent: HTMLElement, label: string, hint?: string): HTMLDivElement {
  const r = parent.createDiv({ cls: "pe-field" });
  const l = r.createEl("label", { cls: "pe-field-label", text: label });
  if (hint) l.setAttr("title", hint);
  return r.createDiv({ cls: "pe-field-control" });
}

export function textField(parent: HTMLElement, label: string, value: string | undefined, onChange: (v: string | undefined) => void, opts: { placeholder?: string; hint?: string } = {}): HTMLInputElement {
  const c = row(parent, label, opts.hint);
  const input = c.createEl("input", { type: "text" });
  input.value = value ?? "";
  if (opts.placeholder) input.placeholder = opts.placeholder;
  input.addEventListener("input", () => onChange(input.value === "" ? undefined : input.value));
  return input;
}

/** 数値入力。空欄は undefined（自動） */
export function numField(
  parent: HTMLElement,
  label: string,
  value: number | null | undefined,
  onChange: (v: number | undefined) => void,
  opts: { min?: number; max?: number; step?: number | "any"; placeholder?: string; hint?: string } = {},
): HTMLInputElement {
  const c = row(parent, label, opts.hint);
  return numInput(c, value, onChange, opts);
}

export function numInput(
  parent: HTMLElement,
  value: number | null | undefined,
  onChange: (v: number | undefined) => void,
  opts: { min?: number; max?: number; step?: number | "any"; placeholder?: string } = {},
): HTMLInputElement {
  const input = parent.createEl("input", { type: "text", cls: "pe-num" });
  input.inputMode = "decimal";
  input.value = value === null || value === undefined ? "" : String(value);
  input.placeholder = opts.placeholder ?? t("ui.auto");
  input.addEventListener("input", () => {
    const s = input.value.trim().replace(/[０-９．－]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
    if (s === "") {
      input.removeClass("is-invalid");
      onChange(undefined);
      return;
    }
    const n = Number(s);
    const ok = Number.isFinite(n) && (opts.min === undefined || n >= opts.min) && (opts.max === undefined || n <= opts.max);
    input.toggleClass("is-invalid", !ok);
    if (ok) onChange(n);
  });
  return input;
}

export function selectField<T extends string>(parent: HTMLElement, label: string, options: [T, string][], value: T | undefined, onChange: (v: T) => void, hint?: string): HTMLSelectElement {
  const c = row(parent, label, hint);
  return selectInput(c, options, value, onChange);
}

export function selectInput<T extends string>(parent: HTMLElement, options: [T, string][], value: T | undefined, onChange: (v: T) => void): HTMLSelectElement {
  const sel = parent.createEl("select", { cls: "dropdown" });
  for (const [v, l] of options) sel.createEl("option", { value: v, text: l });
  if (value !== undefined) sel.value = value;
  sel.addEventListener("change", () => onChange(sel.value as T));
  return sel;
}

export function toggleField(parent: HTMLElement, label: string, value: boolean, onChange: (v: boolean) => void, hint?: string): HTMLInputElement {
  const c = row(parent, label, hint);
  const wrap = c.createDiv({ cls: "checkbox-container" + (value ? " is-enabled" : "") });
  const input = wrap.createEl("input", { type: "checkbox" });
  input.checked = value;
  input.tabIndex = 0;
  const set = (v: boolean) => {
    input.checked = v;
    wrap.toggleClass("is-enabled", v);
    onChange(v);
  };
  wrap.addEventListener("click", (e) => {
    e.preventDefault();
    set(!input.checked);
  });
  return input;
}

/** 色入力（空=自動） */
export function colorField(parent: HTMLElement, label: string, value: string | undefined, onChange: (v: string | undefined) => void, placeholder = "#007C83"): void {
  const c = row(parent, label);
  colorInput(c, value, onChange, placeholder);
}

export function colorInput(parent: HTMLElement, value: string | undefined, onChange: (v: string | undefined) => void, placeholder = "#007C83"): void {
  const wrap = parent.createDiv({ cls: "pe-color" });
  const picker = wrap.createEl("input", { type: "color" });
  const text = wrap.createEl("input", { type: "text", cls: "pe-color-text" });
  text.placeholder = t("ui.auto");
  const toHex = (v: string | undefined) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : placeholder);
  picker.value = toHex(value);
  text.value = value ?? "";
  picker.addEventListener("input", () => {
    text.value = picker.value;
    onChange(picker.value);
  });
  text.addEventListener("input", () => {
    const v = text.value.trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) picker.value = v;
    onChange(v === "" ? undefined : v);
  });
  const clear = wrap.createEl("button", { cls: "pe-icon-btn", attr: { "aria-label": t("ui.auto") } });
  setIcon(clear, "x");
  clear.addEventListener("click", () => {
    text.value = "";
    onChange(undefined);
  });
}

export function rangeField(parent: HTMLElement, label: string, value: number, min: number, max: number, step: number, onChange: (v: number) => void): void {
  const c = row(parent, label);
  const input = c.createEl("input", { type: "range" });
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  const out = c.createSpan({ cls: "pe-range-value", text: String(value) });
  input.addEventListener("input", () => {
    out.setText(input.value);
    onChange(Number(input.value));
  });
}

export function iconButton(parent: HTMLElement, icon: string, label: string, onClick: (e: MouseEvent) => void, cls = ""): HTMLButtonElement {
  const b = parent.createEl("button", { cls: `pe-icon-btn ${cls}`, attr: { "aria-label": label, title: label } });
  setIcon(b, icon);
  b.addEventListener("click", (e) => {
    e.preventDefault();
    onClick(e);
  });
  return b;
}

export function textButton(parent: HTMLElement, icon: string, label: string, onClick: (e: MouseEvent) => void, cls = ""): HTMLButtonElement {
  const b = parent.createEl("button", { cls: `pe-text-btn ${cls}` });
  const i = b.createSpan({ cls: "pe-text-btn-icon" });
  setIcon(i, icon);
  b.createSpan({ text: label });
  b.addEventListener("click", (e) => {
    e.preventDefault();
    onClick(e);
  });
  return b;
}
