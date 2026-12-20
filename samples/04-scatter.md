# 散布図（scatter）

カテゴリ: 基本

```plot-enhanced
version: 1
type: scatter
title: 荷重と変位の関係
xAxis:
  title: 荷重
  unit: N
  min: 0
  max: 500
yAxis:
  title: 変位
  unit: mm
  min: 0
  max: 3
series:
  - name: 実測値
    type: scatter
    color: "#007C83"
    x: [0, 100, 200, 300, 400, 500]
    y: [0, 0.48, 1.02, 1.49, 2.01, 2.52]
    trendlines:
      - type: linear
  - name: 理論値
    type: function
    color: "#E67E22"
    expression: y = 0.005 * x
layout:
  height: 400
  legend: true
  grid: true
```
