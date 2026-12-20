# 区分関数（piecewise）

カテゴリ: 技術

```plot-enhanced
version: 1
type: piecewise
title: 区分関数
xAxis:
  min: -3
  max: 3
series:
  - name: f(x)
    pieces:
      - expression: -x
        domain: [null, 0]
      - expression: x^2
        domain: [0, 1]
      - expression: "2"
        domain: [1, null]
```
