# 複合（combo）

カテゴリ: 比較

```plot-enhanced
version: 1
type: combo
title: 売上と利益率
yAxis:
  title: 売上
  unit: 万円
y2Axis:
  title: 利益率
  unit: "%"
  min: 0
  max: 30
series:
  - name: 売上
    type: column
    x: [1月, 2月, 3月, 4月, 5月, 6月]
    y: [300, 320, 280, 350, 400, 420]
  - name: 利益率
    type: line
    axis: y2
    marker: {symbol: circle, size: 7}
    x: [1月, 2月, 3月, 4月, 5月, 6月]
    y: [12, 14, 10, 16, 18, 21]
```
