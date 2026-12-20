/** カラーパレット */
export const PALETTES: Record<string, string[]> = {
  default: ["#007C83", "#E67E22", "#2E86DE", "#C0392B", "#8E44AD", "#27AE60", "#D4AC0D", "#7F8C8D", "#E84393", "#16A085"],
  office: ["#4472C4", "#ED7D31", "#A5A5A5", "#FFC000", "#5B9BD5", "#70AD47", "#264478", "#9E480E", "#636363", "#997300"],
  colorblind: ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#CC79A7", "#56B4E9", "#F0E442", "#000000"],
  tableau: ["#4E79A7", "#F28E2B", "#E15759", "#76B7B2", "#59A14F", "#EDC948", "#B07AA1", "#FF9DA7", "#9C755F", "#BAB0AC"],
  pastel: ["#8DD3C7", "#FDB462", "#80B1D3", "#FB8072", "#BEBADA", "#B3DE69", "#FCCDE5", "#BC80BD", "#CCEBC5", "#FFED6F"],
  mono: ["#1F2D3D", "#4A5B6C", "#76879A", "#A3B1C0", "#2C3E50", "#5D6D7E", "#85929E", "#ABB2B9"],
  vivid: ["#E6194B", "#3CB44B", "#4363D8", "#F58231", "#911EB4", "#42D4F4", "#F032E6", "#BFEF45", "#469990", "#9A6324"],
};

export const PALETTE_NAMES = Object.keys(PALETTES);

export const COLORSCALES = ["Viridis", "Cividis", "Plasma", "Inferno", "Jet", "RdBu", "Bluered", "Portland", "Hot", "Greys", "YlGnBu", "Electric"];

export function resolvePalette(p: string | string[] | undefined): string[] {
  if (Array.isArray(p) && p.length > 0) return p.map(String);
  if (typeof p === "string" && PALETTES[p]) return PALETTES[p];
  return PALETTES.default;
}

/** #RRGGBB / rgb() に透明度を適用 */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(color.trim());
  if (rgb) {
    const parts = rgb[1].split(",").map((s) => s.trim());
    return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${a})`;
  }
  return color;
}
