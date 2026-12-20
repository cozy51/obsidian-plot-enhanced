# 既存Plotプラグイン形式の互換表示

設定の「互換表示」で `plotly` / `functionplot` を有効にすると、既存プラグインの記法のブロックも
Plot Enhanced で表示・編集できます（元プラグインと同時に有効にすると二重に処理されるため、既定ではオフです）。
GUI で保存すると `plot-enhanced` 形式に変換されます。コマンド「旧形式のブロックを変換」でも変換できます。

## obsidian-functionplot 形式

```functionplot
---
title: 関数の比較
xLabel: x
yLabel: y
bounds: [-5, 5, -2, 10]
grid: true
---
f(x)=x^2
g(x)=2*sin(x)+3
```

## obsidian-plotly 形式

```plotly
data:
  - x: [1, 2, 3, 4]
    y: [10, 15, 13, 17]
    type: scatter
  - x: [1, 2, 3, 4]
    y: [16, 5, 11, 9]
    type: bar
layout:
  title: Plotly 互換
```
