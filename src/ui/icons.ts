/**
 * グラフ種類選択用のプレビューアイコン（SVG）。currentColor とアクセント色で描くためテーマに追従する。
 */
import type { ChartType } from "../core/types";

const A = "var(--pe-c1)";
const B = "var(--pe-c2)";
const C = "var(--pe-c3)";
const AX = `<path d="M6 4V32H58" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.2"/>`;

const bars = (hs: number[], color = A, w = 8, gap = 12, x0 = 10) =>
  hs.map((h, i) => `<rect x="${x0 + i * gap}" y="${32 - h}" width="${w}" height="${h}" fill="${color}"/>`).join("");

const poly = (pts: [number, number][], color = A, extra = "") =>
  `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" ${extra}/>`;

const fnPath = (f: (x: number) => number, x0 = 6, x1 = 58, color = A) => {
  const pts: string[] = [];
  for (let x = x0; x <= x1; x += 1) {
    const y = f(x);
    if (Number.isFinite(y) && y > 1 && y < 35) pts.push(`${x},${y.toFixed(1)}`);
  }
  return `<polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="2"/>`;
};

const arc = (cx: number, cy: number, r: number, a0: number, a1: number, color: string, hole = 0) => {
  const p = (a: number, rr: number) => [cx + rr * Math.cos(a), cy + rr * Math.sin(a)].map((v) => v.toFixed(2)).join(",");
  const large = a1 - a0 > Math.PI ? 1 : 0;
  if (hole > 0) {
    return `<path d="M${p(a0, r)} A${r},${r} 0 ${large} 1 ${p(a1, r)} L${p(a1, hole)} A${hole},${hole} 0 ${large} 0 ${p(a0, hole)} Z" fill="${color}"/>`;
  }
  return `<path d="M${cx},${cy} L${p(a0, r)} A${r},${r} 0 ${large} 1 ${p(a1, r)} Z" fill="${color}"/>`;
};

const ICONS: Record<ChartType, string> = {
  line: AX + poly([[8, 26], [18, 18], [28, 22], [40, 10], [54, 14]]) + poly([[8, 30], [18, 27], [28, 28], [40, 22], [54, 20]], B),
  column: AX + bars([14, 22, 10, 26]),
  bar: `<path d="M6 4V32" stroke="currentColor" stroke-opacity=".45"/>` + [18, 40, 28, 12].map((w, i) => `<rect x="6" y="${6 + i * 7}" width="${w}" height="5" fill="${A}"/>`).join(""),
  scatter: AX + [[12, 26], [18, 22], [24, 23], [30, 16], [36, 15], [44, 10], [52, 8]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="${A}"/>`).join("") + `<line x1="10" y1="28" x2="56" y2="6" stroke="${B}" stroke-width="1.5"/>`,
  area: AX + `<path d="M6 32 L6 22 L18 16 L30 20 L42 10 L58 14 L58 32Z" fill="${A}" fill-opacity=".45"/>` + `<path d="M6 32 L6 28 L18 26 L30 27 L42 22 L58 24 L58 32Z" fill="${B}" fill-opacity=".6"/>`,
  pie: arc(32, 18, 14, -Math.PI / 2, 0.6, A) + arc(32, 18, 14, 0.6, 2.4, B) + arc(32, 18, 14, 2.4, 1.5 * Math.PI, C),
  donut: arc(32, 18, 14, -Math.PI / 2, 0.6, A, 7) + arc(32, 18, 14, 0.6, 2.4, B, 7) + arc(32, 18, 14, 2.4, 1.5 * Math.PI, C, 7),
  groupedColumn: AX + bars([14, 20, 12], A, 6, 16, 9) + bars([20, 24, 18], B, 6, 16, 15),
  stackedColumn: AX + bars([10, 14, 12, 16]) + [10, 14, 12, 16].map((h, i) => `<rect x="${10 + i * 12}" y="${32 - h - 10}" width="8" height="10" fill="${B}"/>`).join(""),
  percentColumn: AX + [0, 1, 2, 3].map((i) => `<rect x="${10 + i * 12}" y="6" width="8" height="${8 + i * 2}" fill="${B}"/><rect x="${10 + i * 12}" y="${14 + i * 2}" width="8" height="${18 - i * 2}" fill="${A}"/>`).join(""),
  combo: AX + bars([14, 20, 12, 24]) + poly([[14, 16], [26, 10], [38, 14], [50, 6]], B),
  radar: `<polygon points="32,3 47,14 41,32 23,32 17,14" fill="none" stroke="currentColor" stroke-opacity=".35"/><polygon points="32,8 42,15 37,27 26,26 22,15" fill="${A}" fill-opacity=".4" stroke="${A}" stroke-width="1.5"/>`,
  waterfall: AX + `<rect x="9" y="12" width="8" height="20" fill="${A}"/><rect x="20" y="6" width="8" height="6" fill="#2E8B57"/><rect x="31" y="6" width="8" height="10" fill="#C0392B"/><rect x="42" y="16" width="8" height="16" fill="${A}"/>`,
  pareto: AX + bars([24, 16, 10, 6, 3], A, 7, 10, 9) + poly([[12, 14], [22, 9], [32, 6], [42, 5], [52, 4]], B),
  histogram: AX + bars([4, 10, 18, 24, 16, 8, 3], A, 7, 7, 8),
  box: AX + `<line x1="20" y1="6" x2="20" y2="30" stroke="${A}"/><rect x="14" y="12" width="12" height="12" fill="${A}" fill-opacity=".4" stroke="${A}"/><line x1="14" y1="17" x2="26" y2="17" stroke="${A}" stroke-width="2"/><line x1="42" y1="10" x2="42" y2="28" stroke="${B}"/><rect x="36" y="14" width="12" height="9" fill="${B}" fill-opacity=".4" stroke="${B}"/>`,
  violin: AX + `<path d="M22 4 C30 12 28 18 26 22 C25 26 30 28 22 32 C14 28 19 26 18 22 C16 18 14 12 22 4Z" fill="${A}" fill-opacity=".5" stroke="${A}"/><path d="M44 8 C50 16 50 20 48 24 C46 28 48 30 44 32 C40 30 42 28 40 24 C38 20 38 16 44 8Z" fill="${B}" fill-opacity=".5" stroke="${B}"/>`,
  errorbar: AX + poly([[12, 26], [24, 20], [36, 15], [50, 8]]) + [[12, 26, 4], [24, 20, 5], [36, 15, 4], [50, 8, 5]].map(([x, y, e]) => `<line x1="${x}" y1="${y - e}" x2="${x}" y2="${y + e}" stroke="${B}" stroke-width="1.5"/><line x1="${x - 2}" y1="${y - e}" x2="${x + 2}" y2="${y - e}" stroke="${B}"/><line x1="${x - 2}" y1="${y + e}" x2="${x + 2}" y2="${y + e}" stroke="${B}"/>`).join(""),
  function: `<path d="M4 18H60M32 2V34" stroke="currentColor" stroke-opacity=".35"/>` + fnPath((x) => 18 - 11 * Math.sin((x - 32) / 6)) + `<text x="40" y="10" font-size="8" fill="currentColor" font-style="italic">f(x)</text>`,
  implicit: `<path d="M4 18H60M32 2V34" stroke="currentColor" stroke-opacity=".35"/><circle cx="32" cy="18" r="12" fill="none" stroke="${A}" stroke-width="2"/><path d="M6 4 Q24 18 6 32 M58 4 Q40 18 58 32" fill="none" stroke="${B}" stroke-width="2"/>`,
  parametric: `<path d="M4 18H60M32 2V34" stroke="currentColor" stroke-opacity=".35"/>` + (() => {
    const pts: string[] = [];
    for (let k = 0; k <= 100; k++) {
      const tt = (k / 100) * 2 * Math.PI;
      pts.push(`${(32 + 22 * Math.sin(3 * tt)).toFixed(1)},${(18 + 13 * Math.sin(2 * tt)).toFixed(1)}`);
    }
    return `<polyline points="${pts.join(" ")}" fill="none" stroke="${A}" stroke-width="1.8"/>`;
  })(),
  piecewise: AX + poly([[6, 10], [24, 28]]) + `<path d="M24 28 Q32 26 38 16" fill="none" stroke="${A}" stroke-width="2"/>` + poly([[40, 8], [58, 8]]) + `<circle cx="38" cy="16" r="2" fill="${A}"/><circle cx="40" cy="8" r="2" fill="none" stroke="${A}"/>`,
  polar: `<circle cx="32" cy="18" r="15" fill="none" stroke="currentColor" stroke-opacity=".3"/><circle cx="32" cy="18" r="8" fill="none" stroke="currentColor" stroke-opacity=".3"/>` + (() => {
    const pts: string[] = [];
    for (let k = 0; k <= 120; k++) {
      const th = (k / 120) * 2 * Math.PI;
      const r = 7 * (1 + Math.cos(th));
      pts.push(`${(32 + r * Math.cos(th) - 5).toFixed(1)},${(18 - r * Math.sin(th)).toFixed(1)}`);
    }
    return `<polyline points="${pts.join(" ")}" fill="none" stroke="${A}" stroke-width="1.8"/>`;
  })(),
  vector: AX + [[10, 28, 18, 14], [24, 26, 40, 18], [36, 30, 50, 8]].map(([x0, y0, x1, y1]) => {
    const a = Math.atan2(y1 - y0, x1 - x0);
    const h = 5;
    const p1 = [x1 - h * Math.cos(a - 0.45), y1 - h * Math.sin(a - 0.45)];
    const p2 = [x1 - h * Math.cos(a + 0.45), y1 - h * Math.sin(a + 0.45)];
    return `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${A}" stroke-width="2"/><polygon points="${x1},${y1} ${p1.join(",")} ${p2.join(",")}" fill="${A}"/>`;
  }).join(""),
  vectorField: [0, 1, 2, 3, 4].flatMap((i) => [0, 1, 2].map((j) => {
    const x = 8 + i * 12;
    const y = 7 + j * 11;
    const u = -(y - 18) / 4;
    const v = (x - 32) / 8;
    return `<line x1="${x}" y1="${y}" x2="${(x + u).toFixed(1)}" y2="${(y - v).toFixed(1)}" stroke="${A}" stroke-width="1.6" stroke-linecap="round"/><circle cx="${(x + u).toFixed(1)}" cy="${(y - v).toFixed(1)}" r="1.2" fill="${A}"/>`;
  })).join(""),
  heatmap: [0, 1, 2, 3].flatMap((i) => [0, 1, 2].map((j) => `<rect x="${8 + i * 12}" y="${3 + j * 10}" width="12" height="10" fill="${[A, B, C][(i + j) % 3]}" fill-opacity="${0.35 + ((i * 3 + j) % 4) * 0.2}"/>`)).join(""),
  contour: [14, 10, 6].map((r, k) => `<ellipse cx="30" cy="18" rx="${r * 1.7}" ry="${r}" fill="none" stroke="${[C, B, A][k]}" stroke-width="1.8"/>`).join(""),
  bubble: AX + `<circle cx="16" cy="22" r="5" fill="${A}" fill-opacity=".6"/><circle cx="32" cy="14" r="8" fill="${B}" fill-opacity=".6"/><circle cx="48" cy="22" r="4" fill="${C}" fill-opacity=".6"/>`,
  funnel: [52, 40, 28, 16].map((w, i) => `<rect x="${32 - w / 2}" y="${3 + i * 8}" width="${w}" height="6.5" fill="${A}" fill-opacity="${1 - i * 0.18}"/>`).join(""),
  treemap: `<rect x="6" y="3" width="30" height="30" fill="${A}"/><rect x="37" y="3" width="21" height="17" fill="${B}"/><rect x="37" y="21" width="10" height="12" fill="${C}"/><rect x="48" y="21" width="10" height="12" fill="${A}" fill-opacity=".5"/>`,
};

export function chartIconSvg(type: ChartType): string {
  return `<svg viewBox="0 0 64 36" width="64" height="36" xmlns="http://www.w3.org/2000/svg" class="pe-chart-icon">${ICONS[type] ?? ""}</svg>`;
}

/** SVG文字列から要素を生成（innerHTMLを使わずDOMParserで安全に生成） */
export function chartIconEl(type: ChartType): SVGElement {
  const doc = new DOMParser().parseFromString(chartIconSvg(type), "image/svg+xml");
  return document.importNode(doc.documentElement, true) as unknown as SVGElement;
}
