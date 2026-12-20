/**
 * Plotly.js の遅延読み込み。グラフを最初に表示するときに初めてモジュールを評価するため、
 * Obsidian の起動時間に影響しない。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PlotlyLib = any;

let p: Promise<PlotlyLib> | null = null;
let lib: PlotlyLib | null = null;

export function getPlotly(): Promise<PlotlyLib> {
  if (!p) {
    p = import("./plotlyBundle").then((m) => {
      lib = m.default;
      return lib;
    });
  }
  return p;
}

/** 読み込み済みなら同期的に返す */
export function plotlySync(): PlotlyLib | null {
  return lib;
}
