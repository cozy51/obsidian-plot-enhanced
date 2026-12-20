/**
 * 日本語 / 英語 UI文字列。Obsidian API に依存しない。
 */
export type Locale = "ja" | "en";

let current: Locale = "ja";

export function setLocale(l: Locale): void {
  current = l;
}

export function getLocale(): Locale {
  return current;
}

const ja = {
  // グラフ種類
  "chart.line": "折れ線",
  "chart.column": "縦棒",
  "chart.bar": "横棒",
  "chart.scatter": "散布図",
  "chart.area": "面",
  "chart.pie": "円",
  "chart.donut": "ドーナツ",
  "chart.groupedColumn": "集合縦棒",
  "chart.stackedColumn": "積み上げ縦棒",
  "chart.percentColumn": "100%積み上げ",
  "chart.combo": "複合",
  "chart.radar": "レーダー",
  "chart.waterfall": "ウォーターフォール",
  "chart.pareto": "パレート図",
  "chart.histogram": "ヒストグラム",
  "chart.box": "箱ひげ図",
  "chart.violin": "バイオリン",
  "chart.errorbar": "誤差棒",
  "chart.function": "数式",
  "chart.implicit": "陰関数",
  "chart.parametric": "媒介変数",
  "chart.piecewise": "区分関数",
  "chart.polar": "極座標",
  "chart.vector": "ベクトル",
  "chart.vectorField": "ベクトル場",
  "chart.heatmap": "ヒートマップ",
  "chart.contour": "等高線",
  "chart.bubble": "バブル",
  "chart.funnel": "ファネル",
  "chart.treemap": "ツリーマップ",
  "cat.basic": "基本",
  "cat.compare": "比較",
  "cat.stats": "統計",
  "cat.tech": "技術",
  "cat.other": "その他",
  // 系列種類
  "stype.line": "折れ線",
  "stype.scatter": "散布図（マーカー）",
  "stype.column": "縦棒",
  "stype.bar": "横棒",
  "stype.area": "面",
  "stype.pie": "円",
  "stype.donut": "ドーナツ",
  "stype.histogram": "ヒストグラム",
  "stype.box": "箱ひげ",
  "stype.violin": "バイオリン",
  "stype.errorbar": "誤差棒",
  "stype.bubble": "バブル",
  "stype.function": "陽関数 y=f(x)",
  "stype.implicit": "陰関数 F(x,y)=0",
  "stype.parametric": "媒介変数 (x(t), y(t))",
  "stype.piecewise": "区分関数",
  "stype.polar": "極座標 r=f(θ)",
  "stype.polarData": "極座標データ",
  "stype.vector": "ベクトル",
  "stype.vectorField": "ベクトル場",
  "stype.heatmap": "ヒートマップ",
  "stype.contour": "等高線",
  "stype.radar": "レーダー",
  "stype.waterfall": "ウォーターフォール",
  "stype.funnel": "ファネル",
  "stype.treemap": "ツリーマップ",
  "stype.pareto": "パレート",
  "stype.auto": "（グラフの種類に従う）",
  // 役割
  "role.x": "X軸",
  "role.y": "Y軸（値）",
  "role.labels": "カテゴリ／ラベル",
  "role.values": "値",
  "role.size": "バブルサイズ",
  "role.error": "誤差範囲（±/上側）",
  "role.errorMinus": "誤差範囲（下側）",
  "role.color": "色分け",
  "role.parents": "親カテゴリ",
  "role.u": "成分 u (x方向)",
  "role.v": "成分 v (y方向)",
  "role.r": "半径 r",
  "role.theta": "角度 θ",
  "role.z": "Z値",
  "role.measure": "種別 (relative/total)",
  // 図中ラベル
  "fig.mean": "平均",
  "fig.max": "最大",
  "fig.min": "最小",
  "fig.std": "平均±σ",
  "fig.cumulative": "累積比率",
  "fig.trend.linear": "線形近似",
  "fig.trend.polynomial": "多項式近似",
  "fig.trend.exponential": "指数近似",
  "fig.trend.logarithmic": "対数近似",
  "fig.trend.power": "累乗近似",
  "fig.trend.movingAverage": "移動平均",
  "fig.series": "系列",
  "fig.upper": "上限",
  "fig.lower": "下限",
  "fig.reference": "基準線",
  "fig.total": "合計",
  "fig.noData": "データがありません。ツールバーの「データ」または「数式」から追加してください。",
  "fig.exprError": "数式エラー",
};

export type I18nKey = keyof typeof ja;

const en: Partial<Record<I18nKey, string>> = {
  "chart.line": "Line",
  "chart.column": "Column",
  "chart.bar": "Bar",
  "chart.scatter": "Scatter",
  "chart.area": "Area",
  "chart.pie": "Pie",
  "chart.donut": "Donut",
  "chart.groupedColumn": "Clustered column",
  "chart.stackedColumn": "Stacked column",
  "chart.percentColumn": "100% stacked",
  "chart.combo": "Combo",
  "chart.radar": "Radar",
  "chart.waterfall": "Waterfall",
  "chart.pareto": "Pareto",
  "chart.histogram": "Histogram",
  "chart.box": "Box plot",
  "chart.violin": "Violin",
  "chart.errorbar": "Error bars",
  "chart.function": "Function",
  "chart.implicit": "Implicit",
  "chart.parametric": "Parametric",
  "chart.piecewise": "Piecewise",
  "chart.polar": "Polar",
  "chart.vector": "Vector",
  "chart.vectorField": "Vector field",
  "chart.heatmap": "Heatmap",
  "chart.contour": "Contour",
  "chart.bubble": "Bubble",
  "chart.funnel": "Funnel",
  "chart.treemap": "Treemap",
  "cat.basic": "Basic",
  "cat.compare": "Comparison",
  "cat.stats": "Statistics",
  "cat.tech": "Technical",
  "cat.other": "Other",
  "stype.auto": "(follow chart type)",
  "stype.scatter": "Scatter (markers)",
  "stype.function": "Function y=f(x)",
  "stype.implicit": "Implicit F(x,y)=0",
  "stype.parametric": "Parametric (x(t), y(t))",
  "stype.piecewise": "Piecewise",
  "stype.polar": "Polar r=f(θ)",
  "stype.polarData": "Polar data",
  "role.x": "X axis",
  "role.y": "Y axis (value)",
  "role.labels": "Category / label",
  "role.values": "Values",
  "role.size": "Bubble size",
  "role.error": "Error (± / plus)",
  "role.errorMinus": "Error (minus)",
  "role.color": "Color by",
  "role.parents": "Parent",
  "fig.mean": "Mean",
  "fig.max": "Max",
  "fig.min": "Min",
  "fig.std": "Mean±σ",
  "fig.cumulative": "Cumulative %",
  "fig.trend.linear": "Linear fit",
  "fig.trend.polynomial": "Polynomial fit",
  "fig.trend.exponential": "Exponential fit",
  "fig.trend.logarithmic": "Logarithmic fit",
  "fig.trend.power": "Power fit",
  "fig.trend.movingAverage": "Moving average",
  "fig.series": "Series",
  "fig.upper": "Upper limit",
  "fig.lower": "Lower limit",
  "fig.reference": "Reference",
  "fig.total": "Total",
  "fig.noData": "No data. Use “Data” or “Formula” on the toolbar to add some.",
  "fig.exprError": "Formula error",
};

const extraJa: Record<string, string> = {};
const extraEn: Record<string, string> = {};

/** UIモジュールから文字列を追加登録する */
export function registerStrings(jaStrings: Record<string, string>, enStrings: Record<string, string>): void {
  Object.assign(extraJa, jaStrings);
  Object.assign(extraEn, enStrings);
}

export function t(key: I18nKey | string, vars?: Record<string, string | number>): string {
  let s: string | undefined;
  if (current === "en") s = (en as Record<string, string>)[key] ?? extraEn[key];
  if (s === undefined) s = (ja as Record<string, string>)[key] ?? extraJa[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
