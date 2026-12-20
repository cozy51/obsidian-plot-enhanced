# 理論値と実測値の重ね描き

片持ち梁のたわみ δ = P L³ / (3 E I) の理論曲線と測定値を同じグラフに描き、
許容値の上限線と公差帯を重ねる例です。変数 `E` はスライダーで変更できます。

```plot-enhanced
version: 1
type: scatter
title: 片持ち梁の先端たわみ
subtitle: L = 300 mm, I = 2.0e4 mm⁴
variables:
  L: 300
  I: 20000
  E: { value: 206000, min: 150000, max: 230000, step: 1000, slider: true }
xAxis: { title: 荷重 P, unit: N, min: 0, max: 200 }
yAxis: { title: たわみ δ, unit: mm, min: 0, decimals: 2 }
series:
  - name: 理論値
    type: function
    expression: y = x * L^3 / (3 * E * I)
  - name: 実測値
    type: scatter
    x: [0, 25, 50, 75, 100, 125, 150, 175, 200]
    y: [0, 0.06, 0.11, 0.17, 0.23, 0.28, 0.34, 0.40, 0.45]
    trendlines:
      - type: linear
        showEquation: true
        showR2: true
referenceLines:
  - axis: y
    value: 0.5
    label: 許容たわみ
    color: "#E03131"
    dash: dash
bands:
  - axis: y
    from: 0.4
    to: 0.5
    label: 注意域
    color: "#E0A800"
    opacity: 0.12
```
