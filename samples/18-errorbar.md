# 誤差棒（errorbar）

カテゴリ: 統計

```plot-enhanced
version: 1
type: errorbar
title: 温度と抵抗値（誤差付き）
xAxis:
  title: 温度
  unit: ℃
yAxis:
  title: 抵抗
  unit: Ω
series:
  - name: 測定値
    x: [20, 40, 60, 80, 100]
    y: [100, 107.8, 115.6, 123.5, 131.2]
    error: [0.8, 1, 1.1, 1.3, 1.6]
```
