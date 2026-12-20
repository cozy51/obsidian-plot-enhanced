/**
 * グラフ種類ごとのサンプル（新規作成時のテンプレート、サンプルMarkdown、テストで共用）。
 */
import type { ChartType, PlotSpec } from "./types";

const months = ["1月", "2月", "3月", "4月", "5月", "6月"];

export const SAMPLES: Record<ChartType, PlotSpec> = {
  line: {
    version: 1,
    type: "line",
    title: "月別気温",
    xAxis: { title: "月" },
    yAxis: { title: "気温", unit: "℃" },
    series: [
      { name: "東京", x: months, y: [5.4, 6.1, 9.4, 14.3, 18.8, 21.9], marker: { symbol: "circle", size: 6 } },
      { name: "札幌", x: months, y: [-3.6, -3.1, 0.6, 7.1, 12.4, 16.7], marker: { symbol: "square", size: 6 } },
    ],
  },
  column: {
    version: 1,
    type: "column",
    title: "製品別売上",
    yAxis: { title: "売上", unit: "万円" },
    series: [{ name: "売上", x: ["製品A", "製品B", "製品C", "製品D"], y: [120, 95, 150, 80], dataLabels: true }],
  },
  bar: {
    version: 1,
    type: "bar",
    title: "部署別人数",
    yAxis: { title: "人数" },
    series: [{ name: "人数", x: ["設計", "製造", "品質保証", "営業", "総務"], y: [24, 58, 12, 18, 7] }],
  },
  scatter: {
    version: 1,
    type: "scatter",
    title: "荷重と変位の関係",
    xAxis: { title: "荷重", unit: "N", min: 0, max: 500 },
    yAxis: { title: "変位", unit: "mm", min: 0, max: 3 },
    series: [
      { name: "実測値", type: "scatter", color: "#007C83", x: [0, 100, 200, 300, 400, 500], y: [0, 0.48, 1.02, 1.49, 2.01, 2.52], trendlines: [{ type: "linear" }] },
      { name: "理論値", type: "function", expression: "y = 0.005 * x", color: "#E67E22" },
    ],
    layout: { height: 400, legend: true, grid: true },
  },
  area: {
    version: 1,
    type: "area",
    title: "アクセス数の推移",
    series: [
      { name: "PC", x: months, y: [320, 340, 310, 400, 450, 480] },
      { name: "スマートフォン", x: months, y: [200, 260, 300, 380, 420, 510] },
    ],
  },
  pie: {
    version: 1,
    type: "pie",
    title: "費用の内訳",
    series: [{ name: "費用", labels: ["材料費", "労務費", "外注費", "経費"], values: [45, 30, 15, 10] }],
  },
  donut: {
    version: 1,
    type: "donut",
    title: "不良の内訳",
    series: [{ name: "不良", labels: ["寸法", "外観", "機能", "その他"], values: [42, 28, 18, 12] }],
    layout: { hole: 0.5 },
  },
  groupedColumn: {
    version: 1,
    type: "groupedColumn",
    title: "四半期別売上",
    data: {
      columns: ["四半期", "2024年", "2025年"],
      rows: [["Q1", 120, 135], ["Q2", 150, 160], ["Q3", 130, 170], ["Q4", 180, 190]],
    },
    series: [
      { name: "2024年", columns: { x: "四半期", y: "2024年" } },
      { name: "2025年", columns: { x: "四半期", y: "2025年" } },
    ],
  },
  stackedColumn: {
    version: 1,
    type: "stackedColumn",
    title: "地域別売上（積み上げ）",
    series: [
      { name: "東日本", x: ["Q1", "Q2", "Q3", "Q4"], y: [50, 60, 55, 70] },
      { name: "西日本", x: ["Q1", "Q2", "Q3", "Q4"], y: [40, 45, 50, 60] },
      { name: "海外", x: ["Q1", "Q2", "Q3", "Q4"], y: [20, 25, 35, 40] },
    ],
  },
  percentColumn: {
    version: 1,
    type: "percentColumn",
    title: "構成比の推移",
    yAxis: { title: "構成比", unit: "%" },
    series: [
      { name: "製品A", x: ["2022", "2023", "2024"], y: [50, 45, 40] },
      { name: "製品B", x: ["2022", "2023", "2024"], y: [30, 35, 35] },
      { name: "製品C", x: ["2022", "2023", "2024"], y: [20, 20, 25] },
    ],
  },
  combo: {
    version: 1,
    type: "combo",
    title: "売上と利益率",
    yAxis: { title: "売上", unit: "万円" },
    y2Axis: { title: "利益率", unit: "%", min: 0, max: 30 },
    series: [
      { name: "売上", type: "column", x: months, y: [300, 320, 280, 350, 400, 420] },
      { name: "利益率", type: "line", axis: "y2", x: months, y: [12, 14, 10, 16, 18, 21], marker: { symbol: "circle", size: 7 } },
    ],
  },
  radar: {
    version: 1,
    type: "radar",
    title: "製品評価",
    yAxis: { min: 0, max: 5 },
    series: [
      { name: "製品A", labels: ["性能", "価格", "品質", "デザイン", "サポート"], values: [4, 3, 5, 4, 3] },
      { name: "製品B", labels: ["性能", "価格", "品質", "デザイン", "サポート"], values: [3, 5, 3, 3, 4] },
    ],
  },
  waterfall: {
    version: 1,
    type: "waterfall",
    title: "営業利益の増減要因",
    series: [{ name: "利益", labels: ["前年", "売上増", "原価増", "経費削減", "今年"], values: [100, 40, -25, 15, 0], measure: ["absolute", "relative", "relative", "relative", "total"], dataLabels: true }],
  },
  pareto: {
    version: 1,
    type: "pareto",
    title: "不良原因のパレート図",
    yAxis: { title: "件数" },
    series: [{ name: "件数", labels: ["キズ", "寸法不良", "汚れ", "変形", "その他", "欠け"], values: [45, 30, 12, 8, 3, 5] }],
  },
  histogram: {
    version: 1,
    type: "histogram",
    title: "加工寸法のばらつき",
    xAxis: { title: "寸法", unit: "mm" },
    yAxis: { title: "度数" },
    series: [{ name: "寸法", bins: 10, values: [9.98, 10.01, 10.02, 9.99, 10.0, 10.03, 9.97, 10.01, 10.0, 10.02, 9.99, 10.01, 10.04, 9.96, 10.0, 10.01, 9.98, 10.02, 10.0, 9.99] }],
  },
  box: {
    version: 1,
    type: "box",
    title: "ロット別強度",
    yAxis: { title: "引張強さ", unit: "MPa" },
    series: [
      { name: "ロットA", values: [410, 415, 420, 418, 405, 425, 430, 412] },
      { name: "ロットB", values: [400, 398, 410, 405, 395, 402, 415, 390] },
      { name: "ロットC", values: [420, 428, 435, 422, 440, 431, 426, 438] },
    ],
  },
  violin: {
    version: 1,
    type: "violin",
    title: "測定値の分布",
    series: [
      { name: "装置1", values: [1.2, 1.5, 1.3, 1.8, 1.6, 1.4, 1.7, 1.5, 1.3, 1.6] },
      { name: "装置2", values: [1.0, 1.1, 1.4, 1.2, 1.3, 1.1, 1.0, 1.2, 1.5, 1.2] },
    ],
  },
  errorbar: {
    version: 1,
    type: "errorbar",
    title: "温度と抵抗値（誤差付き）",
    xAxis: { title: "温度", unit: "℃" },
    yAxis: { title: "抵抗", unit: "Ω" },
    series: [{ name: "測定値", x: [20, 40, 60, 80, 100], y: [100, 107.8, 115.6, 123.5, 131.2], error: [0.8, 1.0, 1.1, 1.3, 1.6] }],
  },
  function: {
    version: 1,
    type: "function",
    title: "三角関数",
    xAxis: { min: -6.3, max: 6.3 },
    yAxis: { min: -3, max: 3 },
    variables: { a: { value: 1, min: 0, max: 3, step: 0.1, slider: true } },
    series: [
      { name: "a·sin(x)", expression: "y = a*sin(x)" },
      { name: "tan(x)", expression: "y = tan(x)", dash: "dash" },
    ],
  },
  implicit: {
    version: 1,
    type: "implicit",
    title: "陰関数（円と双曲線）",
    xAxis: { min: -3, max: 3 },
    yAxis: { min: -3, max: 3 },
    layout: { equalAspect: true },
    series: [
      { name: "円", expression: "x^2 + y^2 = 4" },
      { name: "双曲線", expression: "x^2 - y^2 = 1" },
    ],
  },
  parametric: {
    version: 1,
    type: "parametric",
    title: "リサージュ曲線",
    layout: { equalAspect: true },
    series: [{ name: "リサージュ", xExpression: "sin(3*t)", yExpression: "sin(2*t)", domain: [0, 6.2832] }],
  },
  piecewise: {
    version: 1,
    type: "piecewise",
    title: "区分関数",
    xAxis: { min: -3, max: 3 },
    series: [
      {
        name: "f(x)",
        pieces: [
          { expression: "-x", domain: [null, 0] },
          { expression: "x^2", domain: [0, 1] },
          { expression: "2", domain: [1, null] },
        ],
      },
    ],
  },
  polar: {
    version: 1,
    type: "polar",
    title: "カージオイドとバラ曲線",
    series: [
      { name: "カージオイド", expression: "r = 1 + cos(theta)" },
      { name: "バラ曲線", expression: "r = 2*sin(3*theta)" },
    ],
  },
  vector: {
    version: 1,
    type: "vector",
    title: "力のベクトル",
    layout: { equalAspect: true },
    xAxis: { min: -1, max: 5 },
    yAxis: { min: -1, max: 5 },
    series: [{ name: "力", x: [0, 1, 2, 3], y: [0, 1, 0, 2], u: [1, 1, 2, -1], v: [2, 1, 1, 2] }],
  },
  vectorField: {
    version: 1,
    type: "vectorField",
    title: "回転場",
    layout: { equalAspect: true },
    xAxis: { min: -2, max: 2 },
    yAxis: { min: -2, max: 2 },
    series: [{ name: "(-y, x)", uExpression: "-y", vExpression: "x", grid: 13 }],
  },
  heatmap: {
    version: 1,
    type: "heatmap",
    title: "温度分布",
    series: [{ name: "温度", x: ["A", "B", "C", "D"], y: ["1", "2", "3"], z: [[20, 22, 25, 23], [21, 24, 28, 26], [19, 21, 23, 22]], dataLabels: true }],
  },
  contour: {
    version: 1,
    type: "contour",
    title: "z = sin(x)·cos(y)",
    xAxis: { min: -3.14, max: 3.14 },
    yAxis: { min: -3.14, max: 3.14 },
    series: [{ name: "z", expression: "z = sin(x)*cos(y)", colorscale: "RdBu" }],
  },
  bubble: {
    version: 1,
    type: "bubble",
    title: "市場規模と成長率",
    xAxis: { title: "市場規模", unit: "億円" },
    yAxis: { title: "成長率", unit: "%" },
    series: [{ name: "事業", x: [10, 25, 40, 55, 70], y: [12, 8, 15, 4, 9], size: [30, 80, 50, 120, 60] }],
  },
  funnel: {
    version: 1,
    type: "funnel",
    title: "受注までのプロセス",
    series: [{ name: "件数", labels: ["問い合わせ", "商談", "見積", "受注"], values: [500, 240, 120, 45] }],
  },
  treemap: {
    version: 1,
    type: "treemap",
    title: "部品コスト構成",
    series: [
      {
        name: "コスト",
        labels: ["本体", "駆動部", "制御部", "モーター", "減速機", "基板", "ケーブル"],
        parents: ["", "本体", "本体", "駆動部", "駆動部", "制御部", "制御部"],
        values: [0, 0, 0, 40, 25, 20, 8],
      },
    ],
  },
};

/** 新規作成用の空テンプレート（系列を1つ含む） */
export function templateFor(type: ChartType): PlotSpec {
  return JSON.parse(JSON.stringify(SAMPLES[type])) as PlotSpec;
}
