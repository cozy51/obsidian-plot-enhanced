/* eslint-disable @typescript-eslint/no-var-requires */
// 2Dグラフ専用のPlotly.jsカスタムバンドル。
// 3D/地図/GL系トレースを含めないことでファイルサイズとメモリ使用量を抑える。
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import Plotly from "plotly.js/lib/core";
// @ts-ignore
import scatter from "plotly.js/lib/scatter";
// @ts-ignore
import bar from "plotly.js/lib/bar";
// @ts-ignore
import pie from "plotly.js/lib/pie";
// @ts-ignore
import histogram from "plotly.js/lib/histogram";
// @ts-ignore
import box from "plotly.js/lib/box";
// @ts-ignore
import violin from "plotly.js/lib/violin";
// @ts-ignore
import heatmap from "plotly.js/lib/heatmap";
// @ts-ignore
import contour from "plotly.js/lib/contour";
// @ts-ignore
import scatterpolar from "plotly.js/lib/scatterpolar";
// @ts-ignore
import waterfall from "plotly.js/lib/waterfall";
// @ts-ignore
import funnel from "plotly.js/lib/funnel";
// @ts-ignore
import treemap from "plotly.js/lib/treemap";
// @ts-ignore
import localeJa from "plotly.js/lib/locales/ja";

Plotly.register([scatter, bar, pie, histogram, box, violin, heatmap, contour, scatterpolar, waterfall, funnel, treemap, localeJa]);

export default Plotly as any;
