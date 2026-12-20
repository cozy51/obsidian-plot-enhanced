import type { ThemeColors } from "../core/figure";

let probe: HTMLElement | null = null;

/** CSSの色をPlotlyが解釈できる rgb()/rgba() 形式に正規化 */
function normalizeColor(value: string, fallback: string, host: HTMLElement): string {
  const v = value.trim();
  if (!v) return fallback;
  if (!probe) {
    probe = document.createElement("span");
    probe.style.display = "none";
  }
  if (!probe.isConnected) host.ownerDocument.body.appendChild(probe);
  probe.style.color = "";
  probe.style.color = v;
  if (!probe.style.color) return fallback;
  const c = getComputedStyle(probe).color;
  return /^rgba?\(/.test(c) ? c : fallback;
}

/**
 * Obsidianのテーマ（ライト・ダーク・Minimal等）のCSS変数から配色を取得する。
 * 要素ごとに計算するため、ペイン単位でスタイルを変えるテーマにも追従する。
 */
export function readTheme(el: HTMLElement, opaque = false): ThemeColors {
  const cs = getComputedStyle(el.isConnected ? el : document.body);
  const v = (name: string) => cs.getPropertyValue(name);
  const dark = document.body.classList.contains("theme-dark");
  const bg = normalizeColor(v("--background-primary"), dark ? "rgb(30,30,30)" : "rgb(255,255,255)", el);
  return {
    text: normalizeColor(v("--text-normal"), dark ? "rgb(220,221,222)" : "rgb(34,34,34)", el),
    muted: normalizeColor(v("--text-muted"), dark ? "rgb(153,153,153)" : "rgb(102,102,102)", el),
    grid: normalizeColor(v("--background-modifier-border"), dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.1)", el),
    axis: normalizeColor(v("--text-faint"), dark ? "rgba(255,255,255,0.45)" : "rgba(0,0,0,0.45)", el),
    background: opaque ? bg : "rgba(0,0,0,0)",
    plotBackground: opaque ? bg : "rgba(0,0,0,0)",
    fontFamily: (v("--font-text") || cs.fontFamily || "sans-serif").replace(/\s+/g, " ").trim() || "sans-serif",
    hoverBackground: bg,
  };
}
