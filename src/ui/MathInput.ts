/**
 * 数式入力欄。テキスト（math.js構文）を正とし、MathLive による視覚的な数式エディタと相互変換する。
 * MathLive はエディタを開いたときに初めて読み込む（起動時間とメモリへの影響を抑える）。
 */
import { setIcon } from "obsidian";
import { expressionToLatex, validateExpression } from "../core/math";
import { latexToMath } from "../core/latex";
import { t } from "../i18n";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mathliveLoaded: Promise<any> | null = null;

function loadMathLive() {
  if (!mathliveLoaded) {
    mathliveLoaded = import("mathlive").then((ml) => {
      // ネットワークへのフォント・音声の取得を行わない（オフライン動作）
      const MFE = ml.MathfieldElement;
      try {
        MFE.fontsDirectory = null;
        MFE.soundsDirectory = null;
      } catch {
        /* noop */
      }
      return ml;
    });
  }
  return mathliveLoaded;
}

export interface MathInputOptions {
  placeholder?: string;
  /** 構文チェックを行うか */
  validate?: boolean;
  /** 1行の短い入力（定義域など） */
  compact?: boolean;
}

export class MathInput {
  readonly el: HTMLDivElement;
  readonly input: HTMLInputElement;
  private msg: HTMLDivElement;
  private visual: HTMLElement | null = null;
  private visualWrap: HTMLDivElement;
  private syncing = false;

  constructor(parent: HTMLElement, value: string, private onChange: (v: string) => void, private opts: MathInputOptions = {}) {
    this.el = parent.createDiv({ cls: "pe-math-input" });
    const row = this.el.createDiv({ cls: "pe-math-row" });
    this.input = row.createEl("input", { type: "text", cls: "pe-math-text", attr: { spellcheck: "false", placeholder: opts.placeholder ?? "y = sin(x)" } });
    this.input.value = value;
    const btn = row.createEl("button", { cls: "pe-icon-btn", attr: { "aria-label": t("math.visual") } });
    setIcon(btn, "sigma");
    btn.addEventListener("click", () => this.toggleVisual());
    this.visualWrap = this.el.createDiv({ cls: "pe-math-visual" });
    this.msg = this.el.createDiv({ cls: "pe-math-msg" });
    this.input.addEventListener("input", () => {
      this.check();
      this.onChange(this.input.value);
      this.pushToVisual();
    });
    this.check();
  }

  get value(): string {
    return this.input.value;
  }

  private check(): void {
    if (this.opts.validate === false || !this.input.value.trim()) {
      this.msg.setText("");
      this.el.removeClass("has-error");
      return;
    }
    const err = validateExpression(this.input.value);
    this.msg.setText(err ? `${t("fig.exprError")}: ${err}` : "");
    this.el.toggleClass("has-error", !!err);
  }

  private pushToVisual(): void {
    if (!this.visual || this.syncing) return;
    this.syncing = true;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (this.visual as any).value = expressionToLatex(this.input.value);
    } finally {
      this.syncing = false;
    }
  }

  private async toggleVisual(): Promise<void> {
    if (this.visual) {
      this.visual.remove();
      this.visual = null;
      this.visualWrap.removeClass("is-open");
      return;
    }
    this.visualWrap.addClass("is-open");
    this.visualWrap.setText(t("math.loading"));
    try {
      await loadMathLive();
    } catch (e) {
      this.visualWrap.setText(t("math.loadFailed"));
      return;
    }
    this.visualWrap.empty();
    const mf = document.createElement("math-field") as HTMLElement;
    mf.addClass("pe-mathfield");
    this.visualWrap.appendChild(mf);
    this.visual = mf;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anyMf = mf as any;
    try {
      anyMf.smartFence = true;
      anyMf.mathVirtualKeyboardPolicy = "manual";
    } catch {
      /* noop */
    }
    this.pushToVisual();
    mf.addEventListener("input", () => {
      if (this.syncing) return;
      const expr = latexToMath(anyMf.value ?? "");
      this.input.value = expr;
      this.check();
      this.onChange(expr);
    });
    this.visualWrap.createDiv({ cls: "pe-math-hint", text: t("math.visualHint") });
    mf.focus();
  }
}
