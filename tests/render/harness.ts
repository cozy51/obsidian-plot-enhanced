// レンダリング確認用ハーネス（実際のPlotlyカスタムバンドルで全サンプルを描画）
import Plotly from "../../src/render/plotlyBundle";
import { buildFigure, type ThemeColors } from "../../src/core/figure";
import { SAMPLES } from "../../src/core/samples";
import { CHART_TYPES } from "../../src/core/chartTypes";

const dark = location.hash.includes("dark");
const theme: ThemeColors = dark
  ? { text: "#dadada", muted: "#999", grid: "rgba(255,255,255,0.12)", axis: "rgba(255,255,255,0.45)", background: "#1e1e1e", plotBackground: "#1e1e1e", fontFamily: "sans-serif" }
  : { text: "#222", muted: "#666", grid: "rgba(0,0,0,0.1)", axis: "rgba(0,0,0,0.5)", background: "#ffffff", plotBackground: "#ffffff", fontFamily: "sans-serif" };
document.body.style.background = theme.background;
const errors: string[] = [];
(async () => {
  for (const c of CHART_TYPES) {
    const div = document.createElement("div");
    div.className = "cell";
    div.dataset.type = c.id;
    document.body.appendChild(div);
    const spec = SAMPLES[c.id];
    const table = spec.data?.rows ? { columns: spec.data.columns ?? [], rows: spec.data.rows } : null;
    const fig = buildFigure(spec, { theme, table, defaultHeight: 320 });
    fig.layout.height = 320;
    try {
      await Plotly.newPlot(div, fig.data, fig.layout, { ...fig.config, responsive: false });
    } catch (e) {
      errors.push(`${c.id}: ${e}`);
    }
    if (fig.warnings.length) errors.push(`${c.id}: ${fig.warnings.join(";")}`);
  }
  (window as any).__done = true;
  (window as any).__errors = errors;
})();
