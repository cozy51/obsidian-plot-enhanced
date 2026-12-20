# サードパーティ通知 / Third-party notices

Plot Enhanced の配布物 `main.js` には以下のオープンソースソフトウェアが同梱されています。
各ライセンスの全文は、それぞれのパッケージ（`node_modules/<name>/LICENSE*`）または配布元リポジトリを参照してください。

## 主要ライブラリ

| ライブラリ | 用途 | ライセンス | 著作権者 |
|---|---|---|---|
| [plotly.js](https://github.com/plotly/plotly.js) 4.3.1 | グラフ描画（2Dトレースのみのカスタムバンドル） | MIT | Copyright (c) 2016-2024 Plotly Technologies Inc. |
| [math.js](https://github.com/josdejong/mathjs) 15.3.0 | 数式の構文解析・評価（eval を使わない） | Apache-2.0 | Copyright (C) 2013-2026 Jos de Jong |
| [MathLive](https://github.com/arnog/mathlive) 0.111.4 | 数式のGUI入力 | MIT | Copyright (c) 2017 - present Arno Gourdol |
| [yaml](https://github.com/eemeli/yaml) 2.9.1 | YAML の読み書き | ISC | Copyright Eemeli Aro |

math.js は Apache License 2.0 で配布されています。本プラグインは math.js のソースコードを改変せず、
`create()` によって機能を制限したインスタンスを生成して利用しています。
ライセンス全文: https://www.apache.org/licenses/LICENSE-2.0

## 参考にした既存プラグイン

以下のプラグインのコードブロック形式との互換読み込み（`src/core/compat.ts`）を実装する際に、
ソースコードと記法を調査しました。コードの直接の複製は行っていませんが、記法の解釈方法を参考にしています。

| プラグイン | ライセンス | 著作権者 |
|---|---|---|
| [obsidian-plotly](https://github.com/Dmytro-Shulha/obsidian-plotly) | MIT | Copyright (c) 2021 Dmitriy Shulha |
| [obsidian-functionplot](https://github.com/leonhma/obsidian-functionplot) | MIT | Copyright (c) 2022 Leonhard Masche |

[obsidian-charts](https://github.com/phibr0/obsidian-charts)（AGPL-3.0）は機能比較のために調査しましたが、
ライセンスの互換性の観点からコードは一切利用していません。

## 同梱パッケージの一覧

`node scripts/bundled-licenses.mjs` で生成（推移的依存を含む）。

| パッケージ | バージョン | ライセンス |
|---|---|---|
| @babel/runtime | 7.29.20 | MIT |
| @plotly/d3 | 3.8.2 | BSD-3-Clause |
| base64-arraybuffer | 1.0.2 | MIT |
| complex.js | 2.4.2 | MIT |
| culori | 4.0.2 | MIT |
| d3-color | 3.1.1 | ISC |
| d3-format | 1.4.5 | BSD-3-Clause |
| d3-hierarchy | 1.1.9 | BSD-3-Clause |
| d3-interpolate | 3.0.2 | ISC |
| d3-time | 1.1.0 | BSD-3-Clause |
| d3-time-format | 2.3.0 | BSD-3-Clause |
| decimal.js | 10.6.0 | MIT |
| escape-latex | 1.2.0 | MIT |
| fast-isnumeric | 1.1.4 | MIT |
| fraction.js | 5.2.1 | MIT |
| gl-mat4 | 1.2.0 | Zlib |
| has-hover | 1.0.1 | MIT |
| has-passive-events | 1.0.0 | MIT |
| is-browser | 2.1.0 | MIT |
| is-mobile | 5.0.0 | MIT |
| is-string-blank | 1.0.1 | MIT |
| javascript-natural-sort | 0.7.1 | MIT |
| mathjs | 15.3.0 | Apache-2.0 |
| mathlive | 0.111.4 | MIT |
| mouse-event-offset | 3.0.2 | MIT |
| native-promise-only | 0.8.1 | MIT |
| parse-svg-path | 0.2.0 | MIT |
| plotly.js | 4.3.1 | MIT |
| point-in-polygon | 1.1.0 | MIT |
| polybooljs | 1.2.2 | MIT |
| seedrandom | 3.0.5 | MIT |
| tiny-emitter | 2.1.0 | MIT |
| typed-function | 4.2.1 | MIT |
| yaml | 2.9.1 | ISC |
