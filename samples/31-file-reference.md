# 外部CSVファイル参照

`data.source` に Vault 内の CSV/TSV/Markdown ファイルを指定すると、そのファイルを読み込みます。
ファイルを書き換えると、グラフは自動的に更新されます。

```plot-enhanced
version: 1
type: line
title: 引張試験（CSV参照）
data:
  source: "[[data-tensile.csv]]"
  header: true
xAxis:
  title: ひずみ
  decimals: 3
yAxis:
  title: 応力
  unit: MPa
  min: 0
series:
  - name: 試験片A
    columns: { x: ひずみ, y: 応力_試験片A }
  - name: 試験片B
    columns: { x: ひずみ, y: 応力_試験片B }
    dash: dash
```

## Markdown の表を参照する例

| 回転数 | トルク |
|---:|---:|
| 1000 | 12.1 |
| 2000 | 14.8 |
| 3000 | 15.6 |
| 4000 | 14.9 |
| 5000 | 13.2 |

```plot-enhanced
version: 1
type: line
title: トルク曲線（このノートの表を参照）
data:
  source: "[[31-file-reference]]"
  table: 1
xAxis: { title: 回転数, unit: rpm }
yAxis: { title: トルク, unit: N·m }
series:
  - name: トルク
    columns: { x: 回転数, y: トルク }
```
