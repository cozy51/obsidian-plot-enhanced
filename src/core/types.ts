/**
 * Plot Enhanced のグラフ定義（コードブロックに保存されるYAMLの型）。
 *
 * このモジュールおよび src/core 配下は Obsidian API に依存しない純粋なロジックで構成し、
 * Node.js上の単体テストから直接検証できるようにしている。
 */

export const SPEC_VERSION = 1;

/** グラフ全体の種類（Excelの「グラフの種類」に相当） */
export type ChartType =
  | "line"
  | "column"
  | "bar"
  | "scatter"
  | "area"
  | "pie"
  | "donut"
  | "groupedColumn"
  | "stackedColumn"
  | "percentColumn"
  | "combo"
  | "radar"
  | "waterfall"
  | "pareto"
  | "histogram"
  | "box"
  | "violin"
  | "errorbar"
  | "function"
  | "implicit"
  | "parametric"
  | "piecewise"
  | "polar"
  | "vector"
  | "vectorField"
  | "heatmap"
  | "contour"
  | "bubble"
  | "funnel"
  | "treemap";

/** 系列ごとの描画種類 */
export type SeriesType =
  | "line"
  | "scatter"
  | "column"
  | "bar"
  | "area"
  | "pie"
  | "donut"
  | "histogram"
  | "box"
  | "violin"
  | "errorbar"
  | "bubble"
  | "function"
  | "implicit"
  | "parametric"
  | "piecewise"
  | "polar"
  | "polarData"
  | "vector"
  | "vectorField"
  | "heatmap"
  | "contour"
  | "radar"
  | "waterfall"
  | "funnel"
  | "treemap"
  | "pareto";

export type Cell = number | string | null;

/** データ列の役割（列の割り当て） */
export type Role =
  | "x"
  | "y"
  | "labels"
  | "values"
  | "size"
  | "error"
  | "errorMinus"
  | "color"
  | "parents"
  | "u"
  | "v"
  | "r"
  | "theta"
  | "z"
  | "measure";

export type MissingMode = "gap" | "zero" | "interpolate" | "skip";

export interface DataTable {
  /** 列名 */
  columns?: string[];
  /** 行データ（rows[行][列]） */
  rows?: Cell[][];
  /** Vault内ファイル参照（CSV/TSV/Markdown） */
  source?: string;
  /** Markdown参照時のテーブル番号（1始まり） */
  table?: number;
  /** CSVの区切り文字（省略時は自動判定） */
  delimiter?: string;
  /** 1行目を見出しとして扱うか（既定: true） */
  header?: boolean;
  /** 欠損値の扱い */
  missing?: MissingMode;
}

export interface MarkerStyle {
  symbol?: string;
  size?: number;
}

export type TrendType = "linear" | "polynomial" | "exponential" | "logarithmic" | "power" | "movingAverage";

export interface Trendline {
  type: TrendType;
  /** 多項式の次数 */
  order?: number;
  /** 移動平均の区間 */
  period?: number;
  showEquation?: boolean;
  showR2?: boolean;
  color?: string;
  dash?: string;
  name?: string;
}

export type StatKind = "mean" | "max" | "min" | "std";

export interface PiecewisePiece {
  expression: string;
  /** [開始, 終了]。null/省略は無限 */
  domain?: [number | null, number | null];
  /** 条件式（例: "x < 0"）。domainより優先 */
  when?: string;
}

export interface SeriesSpec {
  id?: string;
  name?: string;
  type?: SeriesType;
  visible?: boolean;
  color?: string;
  opacity?: number;
  lineWidth?: number;
  dash?: "solid" | "dot" | "dash" | "longdash" | "dashdot" | "longdashdot";
  marker?: MarkerStyle;
  fill?: boolean;
  dataLabels?: boolean;
  axis?: "y" | "y2";
  /** 列の割り当て（role → 列名 または 列番号） */
  columns?: Partial<Record<Role, string | number>>;

  // ---- 直接入力データ ----
  x?: Cell[];
  y?: Cell[];
  labels?: Cell[];
  values?: Cell[];
  size?: Cell[];
  error?: Cell[];
  errorMinus?: Cell[];
  color_by?: Cell[];
  parents?: Cell[];
  u?: Cell[];
  v?: Cell[];
  r?: Cell[];
  theta?: Cell[];
  z?: Cell[][];
  measure?: Cell[];

  // ---- 数式 ----
  expression?: string;
  xExpression?: string;
  yExpression?: string;
  uExpression?: string;
  vExpression?: string;
  pieces?: PiecewisePiece[];
  /** 陽関数のx定義域 / 媒介変数・極座標のパラメータ範囲 */
  domain?: [number | null, number | null];
  /** サンプリング数 */
  samples?: number;
  /** サンプリング間隔（指定時はsamplesより優先） */
  step?: number;
  /** ベクトル場・陰関数の格子数 */
  grid?: number;

  // ---- 統計・近似 ----
  trendlines?: Trendline[];
  stats?: StatKind[];
  bins?: number;
  /** ヒートマップ・等高線のカラースケール */
  colorscale?: string;
  /** ベクトルの表示倍率 */
  scale?: number;
}

export type AxisScale = "linear" | "log" | "date" | "category";

export interface AxisSpec {
  title?: string;
  unit?: string;
  min?: number | string | null;
  max?: number | string | null;
  /** false のとき min/max を厳密に使用（既定: min/max未指定なら自動） */
  auto?: boolean;
  dtick?: number | null;
  minorDtick?: number | null;
  decimals?: number | null;
  scale?: AxisScale;
  reverse?: boolean;
  grid?: boolean;
  minorGrid?: boolean;
  zeroline?: boolean;
  /** 日付軸の表示書式（例: %Y-%m-%d） */
  dateFormat?: string;
}

export interface ReferenceLine {
  axis?: "x" | "y" | "y2";
  value: number;
  label?: string;
  color?: string;
  dash?: string;
  width?: number;
  kind?: "reference" | "upper" | "lower";
}

export interface Band {
  axis?: "x" | "y" | "y2";
  from: number;
  to: number;
  label?: string;
  color?: string;
  opacity?: number;
}

export interface Annotation {
  x: number | string;
  y: number | string;
  text: string;
  arrow?: boolean;
  axis?: "y" | "y2";
}

export type LegendPosition = "right" | "left" | "top" | "bottom" | "inside";

export interface LayoutSpec {
  width?: number | string;
  height?: number;
  aspectRatio?: number | null;
  legend?: boolean;
  legendPosition?: LegendPosition;
  grid?: boolean;
  background?: string;
  plotBackground?: string;
  fontSize?: number;
  fontColor?: string;
  titleFontSize?: number;
  border?: boolean;
  margin?: { l?: number; r?: number; t?: number; b?: number };
  palette?: string | string[];
  /** X軸とY軸の等倍表示 */
  equalAspect?: boolean;
  /** 原点を通る軸線を描く */
  originAxes?: boolean;
  /** ドーナツの穴の大きさ (0-0.9) */
  hole?: number;
  /** 棒グラフの重ね方（chart typeの既定を上書き） */
  barMode?: "group" | "stack" | "percent" | "overlay";
  /** 編集ツールバーを常に表示するか */
  toolbar?: boolean;
}

export interface MathSettings {
  angle?: "rad" | "deg";
  samples?: number;
}

export interface VariableDef {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  /** スライダー表示 */
  slider?: boolean;
}

export interface PlotSpec {
  version: number;
  type: ChartType;
  title?: string;
  subtitle?: string;
  data?: DataTable;
  variables?: Record<string, number | VariableDef>;
  math?: MathSettings;
  xAxis?: AxisSpec;
  yAxis?: AxisSpec;
  y2Axis?: AxisSpec;
  series: SeriesSpec[];
  referenceLines?: ReferenceLine[];
  bands?: Band[];
  annotations?: Annotation[];
  layout?: LayoutSpec;
}

/** パース結果 */
export interface ParseResult {
  spec: PlotSpec;
  warnings: string[];
  /** 既存形式（plotly/functionplot）から変換した場合の元形式 */
  importedFrom?: "plotly" | "functionplot";
  /** plotly互換形式のまま描画する生データ */
  rawPlotly?: { data: unknown[]; layout?: Record<string, unknown>; config?: Record<string, unknown> };
}
